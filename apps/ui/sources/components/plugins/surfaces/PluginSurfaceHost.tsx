import { resolveInstalledPluginText } from '@/sync/domains/plugins/ui/installedPluginText';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';
import * as React from 'react';
import { randomUUID } from '@/platform/randomUUID';
import { PluginCompanionOpenedFromContext } from '@/components/plugins/pages/pluginPageNavigationContext';
import { resolveQualifiedPluginPageArtifact } from '@/components/plugins/pages/pluginPages';
import { PluginSideColumnPluginContext, pluginSurfacePageOwnsMachineChip } from './pluginSurfaceMachineChip';
import { readCurrentPluginUiRendererProjection, resolveBundledPluginUiRendererArtifact } from '@/sync/domains/plugins/availability/bundledPluginUiRendererArtifact';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useProjectContext } from '@/components/projects/useProjectContext';
import { useSupporterRingsForHome } from '@/components/account/useSupporterRingsForHome';
import { useProjectAccountWorkspaceRef } from '@/sync/domains/workspaces/projectAccountRows';
import type { ProjectWidgetAreaContextV1 } from '@/sync/domains/widgets/projectWidgetAreaContext';
import type { PluginPageLaunchOpen } from '@/components/plugins/pages/pluginPageNavigation';
import { cloneStrictPluginJsonValue } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { usePluginSurfaceActionApproval } from './usePluginSurfaceActionApproval';
import { usePluginSurfaceUnsavedChanges } from './usePluginSurfaceUnsavedChanges';
import { areServerProfileIdentifiersEquivalent, getServerProfileById, subscribeServerProfiles } from '@/sync/domains/server/serverProfiles';
import { useFindSurfaceRegistrationHost } from '@/keyboard/KeyboardShortcutProvider';
import { usePluginHostReadiness, useWidgetPresentation, type PassiveDocumentProps } from '@happier-dev/plugin-ui';
import type { PluginUiPresentationHost, PluginUiResourceStore, PluginUiWidgetAreaPresentation } from '@happier-dev/plugin-ui/advanced';
import { PluginUiHostPresentationScope } from '@happier-dev/plugin-ui/advanced';
import { useEntityDragDropRuntime } from '@/components/ui/treeDragDrop/entityDragDropHooks';
import { getInstalledPluginUiClientExecutableComposition, resolvePluginUiClientDragSourceRegistration, resolvePluginUiClientDropTargetRegistration } from '@/components/plugins/reactNative/clientExecutableContributions';
import { readPluginUiAccountExecutableOrigin, type PluginUiAccountExecutableOrigin } from '@/components/plugins/reactNative/executableModuleHost';
import { buildPluginsHomeRoute } from '@/components/settings/plugins/model/pluginsSurfaceRoutes';
import { isUiAccountActionForeignMachine } from '@/sync/ops/actions/accountActionDeps';
import { useAppShellPluginUiProjectionSubscription } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { resolvePluginUiClientExecutablePlatform } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';
import { DESIGN_PLUGIN_ID } from '@happier-dev/plugins-design/action-ids';
import { DATABASE_PLUGIN_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { useExpressionMediaSourceContext } from '@/components/expressions/useExpressionMediaSources';
import { createHostedExpressionHandlers } from './hostedExpressionHandlers';
import { createHostedEntityDragDropHandlers } from '@/components/plugins/hostApi/hostedEntityDragDrop';
import { createPluginEntityDragDropBinding, executeMountedPluginEntityDropAction, type PluginEntityDragDropBinding } from './entityDragDrop/pluginEntityDragDropBinding';
import { PluginEntityDragSourceView, PluginEntityDropTargetView } from './entityDragDrop/PluginEntityDragDropView';
import { PluginLiveStreamViewer } from './PluginLiveStreamViewer';
import { usePaneRegionPluginSurfaceOpener, usePluginSurfaceDestinationNavigationBinding } from './pluginSurfaceDestinationNavigation';
import { InputTypePickerHostProvider } from '@/components/sessions/actions/InputTypePickerHostProvider';
import { SurfaceStateSizeProvider, useSurfaceStateCardSize, useSurfaceStateQuietActions } from '@/components/ui/surfaces/surfaceStateSize';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useScopedHomeEndpointStatus } from '@/components/navigation/connectionStatus/HomeReachabilityGate';
import { useUnistyles } from 'react-native-unistyles';
import { useGlassMaterialColorResolver } from '@/components/ui/glass/useGlassSurfaceColor';
import { useContainingGlassSurfaceGroup } from '@/components/ui/glass/GlassSurface';

import { BrowserViewTargetV1Schema, type BrowserViewTargetV1 } from '@happier-dev/protocol/browser/target/v1';
import { PluginHostedHtmlSourceV1Schema, type PluginHostedHtmlSourceV1 } from '@happier-dev/protocol/plugins/contributions/ui/hostedHtmlSourceV1';
import { UiSurfaceNetworkRequestV1Schema, normalizeUiSurfaceCapabilityRequestV1, intersectUiSurfaceNetworkPoliciesV1, type UiSurfaceNetworkRequestV1 } from '@happier-dev/protocol/plugins/contributions/ui/hostedHtmlCapabilitiesV1';
import type { ComposerRefV1 } from '@happier-dev/protocol/plugins/ui/composerRef';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import type { ComposerSnapshotV1 } from '@happier-dev/protocol/plugins/ui/composer';
import type { PluginUiTargetedSurfaceMountCoreV1, DaemonContributionRegistryProjectionMountedTargetV1, PluginProjectionV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { PluginDeclarativePreparedTargetedSurfaceInventoryEntryV1 } from '@happier-dev/protocol/plugins/contributions/ui/declarativeDocument';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import { arePluginMachineExecutionOriginsEqual, getPluginMachineExecutionOriginRef, getPluginMachineExecutionRouting, type PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { PluginMachineExecutionOriginSelectorView, usePluginMachineExecutionOriginPagePicker, usePluginMachineExecutionOriginPickerOpener } from '@/components/settings/machines/PluginMachineExecutionOriginSelector';
import { MACHINES_ADD_ROUTE } from '@/components/settings/machines/collection/machineCollectionModel';
import { useMissingMachineRecovery } from '@/components/machines/add/useMissingMachineRecovery';
import { readPluginSurfaceMachineDemand, usePluginSurfaceExecutionOrigin } from './pluginSurfaceExecutionOrigin';
import { useIsWidgetFrameBody } from '@/components/widgets/frame/widgetFrameBody';
import { useWidgetFrameHeaderBinding, WidgetFrameHeaderAction } from '@/components/widgets/frame/widgetFrameHeaderBinding';
import {
    PluginSurfaceSourceCauseContext,
    PluginSurfaceMachineRecoveryContext,
    isPluginSurfaceMachineConnectionPending,
    isPluginSurfaceSelectionOffline,
    resolvePluginSurfaceSourceCause,
} from '@/components/plugins/shared/pluginSurfaceInteractionAvailability';
import { getPluginExecutionOriginCandidateOrigin, type PluginExecutionOriginContextualTarget } from '@/sync/domains/machines/administration/pluginExecutionOrigin';
import type { SessionExecutionTargetV1 } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';
import { qualifyPluginContributionReferenceV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import {
    buildPluginHostedWebStaticAssetPreviewId,
    isPluginUiSurfaceBindingAdmittedAtRuntimeV1,
    PluginUiFallbackRefV1Schema,
    resolvePluginUiInlineSurfaceSlotV1,
    resolvePluginUiHostedHtmlCapabilityRequestV1,
    type PluginUiChannelV1,
    type PluginUiDestinationRuntimeFormFactorV1,
    type PluginUiFallbackRefV1,
    type PluginUiHostApiRequestEnvelopeV1,
    type PluginUiArtifactDigestV1,
    selectPluginUiDestinationBindingRendererV1,
    selectPluginUiInlineSurfaceBindingRendererV1,
    type PluginUiInstanceKeyV1,
    type PluginUiInlineSurfaceMountV1,
    type PluginUiInlineSurfaceRoleV1,
    type PluginUiSurfaceBindingV1,
    type PluginUiJsonValueV1,
    type PluginUiLaunchInputV1,
    type PluginUiReviewContextV1,
    type PluginUiOpenConnectedAccountsRequestV1,
    type PluginUiResourceSubscriptionEventV1,
    type PluginUiSubPathV1,
    type PluginUiPlatformV1,
    type PluginUiSurfaceContextV1,
    type PluginUiTargetedContributionsV1,
} from '@happier-dev/protocol/plugins/ui';
import type {
    PluginSurfaceTarget,
    RenderContext,
    SurfaceContext,
} from '@happier-dev/plugin-sdk/ui';
import { projectHappierUiEnvironment } from '@happier-dev/plugin-ui/environment';
import { usePluginUiMediaStage } from './usePluginUiMediaStage';
import { PluginHostApiProvider, PluginUiSurfaceNoticeContext } from '@happier-dev/plugin-ui/advanced';
import { useClaimedHostFailureNotice } from '@/components/ui/surfaces/claimableSurfaceNotice';
import type { PluginUiDataClient } from '@happier-dev/plugin-ui/data';

import { resolveNegotiatedPluginSurfaceHostApiMethods } from '@/components/plugins/hostApi/negotiatedMethods';
import { useUiSurfaceRendererMount } from '@/components/plugins/hostApi/useUiSurfaceRendererMount';
import { MountedPluginActionControls } from './MountedPluginActionControls';
import type { HostedMountedRenderScope } from './mountedRenderReceiver';
import { useUiSurfaceOwnerLifetime } from '@/components/plugins/hostApi/useUiSurfaceOwnerLifetime';
import { PluginHostedWebPane } from '@/components/plugins/hostedWeb/PluginHostedWebPane';
import { PluginHostedWebArtifactAdoptionPane } from '@/components/plugins/hostedWeb/ArtifactTransactionPanes';
import {
    createComposerPresentationHostHandlers,
    createComposerPresentationTransactionApplier,
    type ComposerPresentationHostOwner,
} from '@/components/sessions/presentation/sessionComposerPresentationTargets';
import {
    useLayoutPresentationActive,
    usePluginSurfaceFocusEligibility,
} from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import {
    readCurrentUiContextMountLifecycleActive,
    useCurrentUiContextMountLifecycleActive,
    useCurrentUiContextMountEligibility,
    useCurrentUiContextMountPublisher,
    useOptionalCurrentUiContextReader,
} from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import type { CurrentUiContextMountPublication } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import type { CurrentUiContextMountedEnrichment } from '@/components/appShell/currentUiContext/currentUiContextModel';
import { useHostActivelyViewed } from '@/utils/runtime/useHostActivelyViewed';
import { SurfaceStateCard, type SurfaceStateAction } from '@/components/ui/surfaces/SurfaceStateCard';
import { PluginSurfaceConnectingLine } from './PluginSurfaceConnectingLine';
import {
    isUiSurfaceRendererKind,
    UiSurfaceRendererHost,
} from '@/components/ui/surfaces/UiSurfaceRendererHost';
import type { PluginReactNativeBundleCacheIdentity } from '@/components/plugins/reactNative/bundleCache';
import {
    PluginReactNativeSurface,
    type PluginReactNativeSurfaceModule,
} from '@/components/plugins/reactNative/PluginReactNativeSurface';
import { PluginUiBoundary } from '@/components/plugins/reactNative/PluginUiBoundary';
import type { PluginReactNativeCompatibilityDecision } from '@/sync/domains/plugins/ui/reactNativeRuntime';
import type { PluginReactNativeLoaderBackend } from '@/components/plugins/reactNative/loader';
import { resolveDefaultReactNativeLoaderBackend } from '@/components/plugins/reactNative/resolveDefaultReactNativeLoaderBackend';
import type { PluginReactNativeLoaderPolicyInput } from '@/components/plugins/reactNative/loaderPolicy';
import {
    createCanonicalPluginReactNativeHostApiAdapter,
} from '@/components/plugins/reactNative/hostApi';
import { PluginSurfaceFallback, resolvePluginSurfaceStateAction } from '@/components/sessions/panes/PluginSurfaceFallback';
import { readPluginSurfaceTransferFailureCodes } from '@/components/plugins/shared/pluginSurfaceDiagnosticLog';
import {
    resolvePluginSurfaceStatePresentation,
    type PluginSurfacePresentationState,
} from '@/sync/domains/surfaces/copy';
import { getPreferredLanguage, t } from '@/text';
import { useActiveServerAccountScopeLifetime, useMachineDisplayNamesById, useServerScopedMachine } from '@/sync/store/hooks';
import { useHomeMachineReachability } from '@/sync/domains/machines/reachability/useHomeMachineReachability';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { stableJsonStringify } from '@/utils/json/stableJsonStringify';
import { resolvePluginDisplayString } from '@/components/plugins/surfaces/resolvePluginDisplayString';
import {
    selectLocalServicePreviewByBrowserTarget,
    type LocalServicePreviewState,
} from '@/sync/domains/local/services/preview/store';
import type { LocalServicePreviewPlatform } from '@/sync/domains/local/services/preview/url';
import {
    EMPTY_PLUGIN_UI_PROJECTION,
    createPluginUiProjectedActionResolver,
    readCompletePluginUiResourceDeclarations,
} from '@/sync/domains/plugins/ui/projection';
import type {
    PluginUiHostedWebProjection,
    PluginUiProjectedActionResolver,
    PluginUiProjectionModel,
    PluginUiSettingsPageProjection,
    PluginUiPhysicalSurfacePlacementProjection,
    PluginUiInlineSurfacePlacementProjection,
} from '@/sync/domains/plugins/ui/projection';
import type { PluginProjectionEntry } from '@/agents/backendCatalog/daemonContributionRegistryProjectionAdapters';
import {
    createInstalledPluginUiProjectionPublication,
    readPluginUiContributionOrigin,
    readPluginUiContributionSupplies,
    readPluginUiProjectionEntryExecutionOrigin,
} from '@/sync/domains/plugins/ui/projectionUnion';
import {
    createPluginUiReactNativeInstalledArtifactLoad,
    isPluginUiReactNativeArtifactTechnicallyAdmitted,
    readPluginUiGeneratedArtifactGraph,
    readPluginUiDaemonProjectionSelection,
    readPluginUiArtifactDaemonSources,
    readPluginUiGeneratedReactNativeModuleReference,
    readPluginUiReactNativeBundleCacheIdentity,
    resolvePluginUiRendererTechnicalAdmission,
    resolvePluginUiHostedWebArtifactTechnicalAdmission,
    type PluginUiHostedWebArtifactTechnicalAdmission,
    type PluginUiRendererTechnicalAdmission,
} from '@/sync/domains/plugins/ui/artifactAdoption';
import type { PluginAccountHostedArtifactPublicationResult } from '@/sync/domains/plugins/availability/accountHostedArtifactPublication';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { ScopedPluginUiOriginPublicationContext } from '@/components/plugins/projection/useScopedPluginUiProjection';
import { readPluginAccountAvailability, usePluginAccountAvailabilityReader } from '@/sync/domains/plugins/availability/projection';
import type { PluginAccountAvailabilityReader } from '@/sync/domains/plugins/availability/reader';
import { readPluginActionInputSelectionPresenceSnapshot, type PluginActionInputSelectionSnapshot } from './pluginActionInputSelectionFacts';
import {
    useMountedTargetedContributions,
    type MountedTargetedContributionsState,
} from './mountedTargetedContributions';
import {
    usePluginLocalizedTextResolver,
    usePluginUiTranslationBundle,
} from '@/sync/domains/plugins/ui/i18n';
import type { PluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { bindMountedPluginUiActivity, type PluginSurfaceHostApiV1 } from './createPluginSurfaceHostApi';
import { createPluginSurfaceManagedMachineConfigurationHandler } from './pluginSurfaceManagedMachineConfiguration';
import { createPluginSurfaceOpenDeploymentHandler } from './pluginSurfaceOpenDeployment';
import { readMountedWorkspaceFileViewerLaunch, readPluginSurfaceFileViewerHostPurpose } from './pluginSurfaceOpenableContent';
import {
    isMountedPluginPageForeign,
    readRequiredPluginSurfaceHostMethods,
    useBoundPluginSurfaceController,
    usePluginSurfaceDaemonInteraction,
    type BoundPluginSurfaceBinding,
    type BoundPluginSurfaceController,
    type BoundPluginSurfaceFacts,
    type BoundPluginSurfaceMountedHostApiHandlersFactory,
    type BoundPluginSurfaceMountLifetime,
} from './boundPluginSurfaceController';
import { composeMountedHostApiHandlerFactories } from './composeMountedHostApiHandlers';
import {
    createPluginSurfaceContext,
    getPluginSurfaceTargetAuthorityKey,
    resolvePluginSurfaceTarget,
    usePluginSurfaceAccountEncryptionMode,
    usePluginSurfaceEnvironment,
    usePluginSurfacePreferredAgent,
    usePluginSessionSurfaceTarget,
    type PluginSurfaceEnvironment,
    type PluginSurfaceTargetFacts,
    type PluginSurfaceTargetResolution,
} from './pluginSurfaceContext';
import { resolvePluginSidebarResourceContext } from './pluginSurfaceMountBinding';
import { readPluginUiHostTypography, usePluginUiHostPalette } from './pluginUiThemeProjection';
import { useNavigationBackControl } from '@/components/ui/layout/NavigationBackChrome';
import { NavigationLargeTitleProvider, useNavigationChromeShowsBack, useNavigationLeavesLargeTitle } from '@/components/ui/layout/navigationTitleChrome';
import { usePluginPageBackStep } from '@/components/plugins/shared/PluginPageBackStep';
import { useNavigationTitleChromeShowsTitle } from '@/components/ui/layout/PageHeader';
import { usePluginPageBar } from './pluginPageBar';
import { useNavigationTitleChromePublisher } from '@/components/ui/layout/navigationTitleChrome';
import { PluginArtifactHostingStatusProvider, renderPluginListScope, renderPluginNavigationActions, renderPluginSearchToggle } from './pluginPageHeaderActions';
import { useLayoutMaxWidth } from '@/components/ui/layout/layout';
import {
    createPluginSurfaceComposerMountContext,
    createPluginSurfaceEphemeralMountContext,
    createPluginSurfaceDestinationMountContext,
    createPluginSurfaceInlineMountContext,
    createPluginSurfaceTargetedMountContext,
    readPluginSurfaceMountBinding,
    type PluginSurfaceComposerMountBinding,
    type PluginSurfaceEphemeralMountBinding,
    type PluginSurfaceTargetedMountBinding,
} from './pluginSurfaceMountBinding';
import {
    buildTargetedPluginSurfaceReadyTestId,
    createTargetedPluginSurfaceBoundFacts,
    TargetedPluginSurfaceHost,
    type TargetedPluginSurfaceMountRequest,
} from './TargetedPluginSurfaceHost';
import { resolveTargetedChildPresentation } from './targetedChildPresentation';
import {
    createPluginUiPolicyEvaluationContext,
    type PluginUiPolicyEvaluationContext,
} from '@/sync/domains/plugins/ui/policy';
import { resolvePluginSurfaceState, type PluginSurfaceRenderGateDecision } from './pluginSurfaceDestinations';
import { resolveResourceScope } from '@/sync/domains/plugins/ui/scope/resolveResourceScope';
import { readSelectedPluginUiResourceCapability } from '@/sync/domains/plugins/ui/resourceCapability';
import { resolvePluginUiProjectionContributionId } from '@/sync/domains/plugins/ui/projectionRefs';
import { DeclarativePluginSurface } from './DeclarativePluginSurface';
import { admitDeclarativeStaticModel } from './declarativeStaticModel';
import {
    projectDeclarativeTargetedSurfaceInventory,
    useDeclarativeDocumentSource,
    type DeclarativeDocumentSourcePresentation,
    type DeclarativeDocumentSourceMountScope,
} from './DeclarativeDocumentSource';
import { createMountedPluginUiPresentationHost } from './mountedPluginUiPresentationHost';
import {
    type PluginDestinationRowInput,
    type PluginUiPrivateBrandTarget,
    type PluginUiPresentationBrand,
    type PluginUiPrivateTargetedSurfacePresentation,
} from './pluginUiPrivatePresentationHost';
import { resolvePressTriggerAnchor } from '@/components/ui/popover/resolvePointerMenuAnchor';
import type { PopoverAnchor } from '@/components/ui/popover/_types';
import { renderPluginSessionPart } from './PluginSessionPartHost';
import { createDeclarativeWidgetAreaRender, type DeclarativeWidgetAreaRender } from './declarativeWidgetArea';
import { usePluginDestinationRowRenderer } from '@/components/appShell/workspace/usePluginDestinationRowRenderer';
import { useIsBeneathPluginSurfaceNestingBoundary } from './pluginSurfaceNesting';
import { captureActiveServerAccountScopeLifetime, type ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { useServerCredentialAccountScopeBindings } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { derivePluginUiEphemeralSharedScopeIdentity, usePluginUiEphemeralSharedScopeBinding } from './pluginUiEphemeralSharedScope';
import {
    pluginUiProjectionAdmissionTargetKey,
    readPluginUiProjectionTargetedAdmissionSnapshot,
} from '@/sync/domains/plugins/ui/projectionWarmCache';
import { createPluginUiDataClient } from '@/sync/api/plugins/data/pluginUiDataClient';
import { createHostedWebAccountDataBridge } from '@/sync/api/plugins/data/hostedWebAccountDataBridge';
import { createHostedWebArtifactBinary, type HostedJoinedArtifact } from '@/sync/api/plugins/data/hostedWebArtifactBinary';
import type { ScopedPluginSettingsDaemonTarget } from '@/sync/domains/plugins/settings/scopedPluginSettingsAdapter';
import { resolvePluginUiRuntimeFormFactor } from '@/components/appShell/panes/layout/resolveMultiPaneDeviceType';
import { useDetailsPaneSlotBinding } from '@/components/appShell/panes/details/DetailsPaneSlot';
import { usePaneHeaderSlotBinding } from '@/components/appShell/panes/paneHeaderSlot';
import { resolvePluginUiFrameworkTranslations } from './pluginUiFrameworkTranslations';
import { useDeviceType } from '@/utils/platform/responsive';
import { HEADER_BAND_HORIZONTAL_PADDING_PX } from '@/components/ui/layout/headerBand';
import { HappierColumnEdgeContext } from '@happier-dev/plugin-ui/presentation';
import { openPluginConnectedAccountSheet } from './openPluginConnectedAccountSheet';

type PluginSurfaceHostDescriptor = PluginUiPhysicalSurfacePlacementProjection | PluginUiSettingsPageProjection;

const surfaceHostStyles = StyleSheet.create({
    // Content-sized under a scroller, it grows into a region its frame bounds (a Files panel that owns its one
    // scroller, QB-55/81): the basis stays the content, so nothing stretches where the parent has no height.
    targetedReadyDiagnosticRoot: {
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
    },
    targetedReadyDiagnosticFill: {
        flex: 1,
    },
    executionOriginBand: {
        paddingVertical: 8,
        alignItems: 'flex-start',
    },
    executionOriginBandInWidget: { paddingHorizontal: 0 },
});

/**
 * A non-accessible device-QA observation of the incumbent mount lifetime. It
 * owns no identity or state: the exact admitted mount supplies the text and
 * the bound controller remains the sole currentness publisher.
 */
function TargetedPluginSurfaceReadyDiagnostic(props: Readonly<{
    mount: PluginUiTargetedSurfaceMountCoreV1;
    mountLifetime: BoundPluginSurfaceMountLifetime;
    children: React.ReactElement;
}>): React.ReactElement | null {
    const subscribe = React.useCallback((onRetire: () => void) => {
        const retirement = props.mountLifetime.onRetire(onRetire);
        return () => retirement.dispose();
    }, [props.mountLifetime]);
    const current = React.useSyncExternalStore(
        subscribe,
        props.mountLifetime.isCurrent,
        props.mountLifetime.isCurrent,
    );
    return (
        <View
            testID={current ? buildTargetedPluginSurfaceReadyTestId(props.mount) : undefined}
            accessible={false}
            collapsable={false}
            style={[
                surfaceHostStyles.targetedReadyDiagnosticRoot,
                props.mount.presentation === 'fill'
                    ? surfaceHostStyles.targetedReadyDiagnosticFill
                    : null,
            ]}
        >
            {props.children}
        </View>
    );
}

/**
 * Host-only props for the bundled provider. The public provider declaration
 * stays author-safe; this cast is used solely after the host has established
 * an exact declarative mount and never widens RenderContext.
 */
type PluginHostApiProviderPrivateResourceProps = React.ComponentProps<typeof PluginHostApiProvider> & Readonly<{
    accountLifetime?: DeclarativeDocumentSourceMountScope['accountLifetime'];
    resourceStoreGeneration?: string;
    resourceStore?: PluginUiResourceStore;
    mountedPluginId?: string;
    composerRef?: ComposerRefV1;
    surfaceActivity?: Readonly<{ active: boolean }>;
}>;

/** The one existing physical renderer-to-document publication seam. */
export type PluginSurfaceComposerSubscriptionPublisher = (input: Readonly<{
    subscriptionId: string;
    snapshot: ComposerSnapshotV1;
}>) => boolean;

const PluginHostApiProviderWithPrivateResourceBinding = PluginHostApiProvider as unknown as React.ComponentType<
    PluginHostApiProviderPrivateResourceProps
>;

function createPluginUiPrivateResourceMountScope(input: Readonly<{
    pluginId: string;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
    mountLifetime: Pick<BoundPluginSurfaceMountLifetime, 'isCurrent'>;
    occurrenceId?: string;
}>): DeclarativeDocumentSourceMountScope {
    const capturedLifetime = input.accountLifetime;
    const capturedMountLifetime = input.mountLifetime;
    // Do not pass `ActiveServerAccountScopeLifetime` itself: it includes its
    // Account scope. The artifact needs only currentness and cancellation.
    const accountLifetime = capturedLifetime
        ? Object.freeze({
            isCurrent: (): boolean => capturedLifetime.isCurrent(),
            onRetire: (cancel: () => void) => capturedLifetime.onRetire(cancel),
        })
        : null;
    return Object.freeze({
        pluginId: input.pluginId,
        accountLifetime,
        // The document adapter needs this exact existing mount observation to
        // reject a Resource snapshot delivered before passive adoption when
        // the physical surface has since retired. It creates no lifecycle.
        mountLifetime: Object.freeze({
            isCurrent: (): boolean => capturedMountLifetime.isCurrent(),
        }),
        occurrenceId: input.occurrenceId,
    });
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Readonly<Record<string, unknown>>
        : null;
}

function readOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** The selected physical placement carries the registry-stamped occurrence. */
function readMountedTarget(input: Readonly<{
    pluginId: string | null | undefined;
    occurrenceId: string | null | undefined;
}>): DaemonContributionRegistryProjectionMountedTargetV1 | null {
    const pluginId = readOptionalString(input.pluginId);
    const occurrenceId = readOptionalString(input.occurrenceId);
    return pluginId && occurrenceId
        ? Object.freeze({ pluginId, occurrenceId })
        : null;
}

type MountedTargetProjectionFallback = Readonly<{
    state: Extract<PluginSurfacePresentationState, 'loading' | 'unavailable'>;
    reasonCode: string;
}>;

/**
 * Projects the target read's state into presentation only. Admission remains
 * owned by the target snapshot; this never fabricates a snapshot. A failed
 * read keeps its classified reason so the fallback says what happened.
 */
function resolveMountedTargetProjectionFallback(
    state: MountedTargetedContributionsState,
): MountedTargetProjectionFallback {
    switch (state.phase) {
        case 'loading':
            return Object.freeze({ state: 'loading', reasonCode: 'targeted_contributions_loading' });
        case 'idle':
            return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_scope_unavailable' });
        case 'ready':
            // A current snapshot for a newer occurrence: the shell projection
            // has not caught up yet, and the mount will follow it.
            return Object.freeze({ state: 'loading', reasonCode: 'targeted_contributions_loading' });
        case 'failed':
            switch (state.failure?.reason) {
                case 'not-supported':
                    return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_unsupported' });
                case 'timeout':
                    return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_timeout' });
                case 'aborted':
                    return Object.freeze({ state: 'loading', reasonCode: 'targeted_contributions_loading' });
                case 'invalid-response':
                    return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_invalid_response' });
                case ACCOUNT_MODE_DOWNGRADE_UNVERIFIED:
                    return Object.freeze({ state: 'unavailable', reasonCode: ACCOUNT_MODE_DOWNGRADE_UNVERIFIED });
                case 'unavailable':
                    if (state.failure.code === 'plugin_targeted_contributions_unavailable'
                        || state.failure.code === 'plugin_targeted_contributions_target_stale') {
                        return Object.freeze({ state: 'loading', reasonCode: state.failure.code });
                    }
                    return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_target_unavailable' });
                default:
                    return Object.freeze({ state: 'unavailable', reasonCode: 'targeted_contributions_error' });
            }
    }
}

const EMPTY_PREPARED_TARGETED_SURFACE_MOUNTS: NonNullable<
    MountedTargetedContributionsState['preparedTargetedSurfaceMounts']
> = Object.freeze([]);

/** Only a transient failure can change when asked again. */
function isRetryableMountedTargetFailure(state: MountedTargetedContributionsState): boolean {
    return state.phase === 'failed'
        && (state.failure?.reason === 'timeout' || state.failure?.reason === 'error');
}

function hasExactMountedTargetedContributions(
    snapshot: PluginUiTargetedContributionsV1 | null | undefined,
    mountedTarget: DaemonContributionRegistryProjectionMountedTargetV1 | null,
): snapshot is PluginUiTargetedContributionsV1 {
    return mountedTarget !== null
        && snapshot?.target.pluginId === mountedTarget.pluginId
        && snapshot.target.occurrenceId === mountedTarget.occurrenceId;
}

/**
 * Mounted child rendering consumes only the exact cold semantic mount list.
 * The public target snapshot remains a Host API context projection, never a
 * second admission input for a targeted renderer.
 */
function hasExactMountedTargetedSurfaceMounts<
    TMount extends Readonly<{ target: DaemonContributionRegistryProjectionMountedTargetV1 }>,
>(
    mounts: readonly TMount[] | undefined,
    mountedTarget: DaemonContributionRegistryProjectionMountedTargetV1 | null,
): mounts is readonly TMount[] {
    return mountedTarget !== null
        && mounts !== undefined
        && mounts.every((mount) => (
            mount.target.pluginId === mountedTarget.pluginId
            && mount.target.occurrenceId === mountedTarget.occurrenceId
        ));
}

function readFallbackRef(value: unknown): PluginUiFallbackRefV1 | undefined {
    const parsed = PluginUiFallbackRefV1Schema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
}

function readStringArray(value: unknown): readonly string[] {
    return Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
        : [];
}

/**
 * The private brand presenter consumes only package identity and declared brand
 * facts. This key deliberately excludes the projection object's identity so an
 * equivalent Availability refresh cannot retire a mounted presentation host.
 */
function readInstalledPackageBrandTargetIdentity(
    installedPackagesById: PluginUiProjectionModel['installedPackagesById'] | null | undefined,
): string {
    return JSON.stringify(Object.keys(installedPackagesById ?? {}).sort().map((key) => {
        const installedPackage = installedPackagesById?.[key];
        const brand = installedPackage?.brand;
        return [
            key,
            installedPackage?.id ?? null,
            installedPackage?.displayName ?? null,
            installedPackage?.version ?? null,
            installedPackage?.enabled ?? null,
            installedPackage?.source.kind ?? null,
            installedPackage?.source.locator ?? null,
            brand?.state ?? null,
            brand?.state === 'available' ? brand.resource.pluginId : null,
            brand?.state === 'available' ? brand.resource.localId : null,
            brand?.state === 'available' ? brand.width : null,
            brand?.state === 'available' ? brand.height : null,
            brand?.state === 'available' ? brand.digest : null,
            brand?.state === 'available' ? brand.monochrome === true : null,
        ];
    }));
}

function createInstalledPackageBrandTargetResolver(
    installedPackagesById: PluginUiProjectionModel['installedPackagesById'] | null | undefined,
): ((pluginId: string) => PluginUiPrivateBrandTarget | undefined) | undefined {
    if (!installedPackagesById) return undefined;
    const targetsById = Object.freeze(Object.fromEntries(
        Object.entries(installedPackagesById).flatMap(([pluginId, targetPackage]) => (
            targetPackage
                ? [[pluginId, Object.freeze({
                    displayName: targetPackage.displayName,
                    installedPackage: targetPackage,
                })] as const]
                : []
        )),
    ));
    return (pluginId: string): PluginUiPrivateBrandTarget | undefined => {
        return Object.prototype.hasOwnProperty.call(targetsById, pluginId)
            ? targetsById[pluginId]
            : undefined;
    };
}

/**
 * The live-document adapter deliberately wraps the existing declarative
 * renderer rather than becoming a renderer itself. It supplies only an adopted
 * model; action, settings, accessibility and visual node rendering stay owned
 * by `DeclarativePluginSurface`.
 */
type DeclarativePluginSurfaceWithDocumentSourceProps = Readonly<{
    pluginId: string;
    unavailableAction?: SurfaceStateAction;
    staticModel: Readonly<Record<string, unknown>>;
    documentSource: unknown;
    /** The exact Registry container published through the public SDK context. */
    surfaceMount: SurfaceContext['mount'];
    surfaceTarget: PluginSurfaceTarget;
    accountEncryptionMode: SurfaceContext['accountEncryptionMode'];
    /** The one parent-mounted environment snapshot for both static and document declarative paths. */
    environment: PluginSurfaceEnvironment;
    surfaceTranslations: Readonly<Record<string, string>>;
    targetedContributions: SurfaceContext['targetedContributions'];
    /** Current host-private mount inventory from the same parent target response. */
    preparedTargetedSurfaces?: readonly PluginDeclarativePreparedTargetedSurfaceInventoryEntryV1[];
    /** The one normalized-node bridge into the exact correlated child mount. */
    renderTargetedSurface?: (
        node: Readonly<Record<string, unknown>>,
        fallback: React.ReactNode,
    ) => React.ReactNode;
    /** The B mount owns diagnostics for its intentionally unavailable C bridge. */
    reportUnsupportedNestedTargetedSurface?: () => void;
    /** The page's declared widget areas, through this mount's one area facade. */
    renderWidgetArea?: DeclarativeWidgetAreaRender;
    /** `content` stays in the parent's scroll owner; root `fill` owns its own. */
    embeddedPresentation?: 'content' | 'fill';
    /** A host-stamped Composer ref is private and exists only for Composer mounts. */
    composerRef?: ComposerRefV1;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
    dataClient: PluginUiDataClient | null;
    machineId?: string | null;
    serverId?: string | null;
    /** Explicit Settings-route daemon target; `null` intentionally disables origin fallback. */
    daemonSettingsTarget?: ScopedPluginSettingsDaemonTarget | null;
    /** Portable selected-server identity for Account perActiveServer bindings. */
    perActiveServerIdentityId?: string | null;
    isDaemonSettingsTargetCurrent?: (target: ScopedPluginSettingsDaemonTarget) => boolean;
    /** Settings-only availability is independent of this mount's action bridge. */
    settingsScopesEnabled?: Readonly<{ account: boolean; daemon: boolean }>;
    /** Current Account/local admission for the declarative presentation boundary. */
    interactionEnabled: boolean;
    /** One outer physical mount eligibility fact for retained declarative content. */
    focusEligible?: boolean;
    /** Daemon-only admission for declarative actions and daemon settings. */
    daemonInteractionEnabled: boolean;
    controller: BoundPluginSurfaceController;
    resolveContributedAction: PluginUiProjectedActionResolver;
    pluginUiProjection?: PluginUiProjectionModel | null;
    policyContext?: PluginUiPolicyEvaluationContext;
}>;

function resolveDeclarativeDocumentPluginSurfaceState(
    presentation: DeclarativeDocumentSourcePresentation,
): PluginSurfacePresentationState {
    switch (presentation) {
        case 'initialLoading':
            return 'loading';
        case 'inactive':
        case 'fresh':
            return 'available';
        case 'refreshingLkg':
            return 'refreshing';
        case 'staleReconnectingLkg':
            return 'stale';
        case 'terminalUnavailable':
            return 'unavailable';
        case 'invalidDocument':
            return 'failedRetry';
    }
}

function DeclarativePluginSurfaceDocumentContent(
    props: DeclarativePluginSurfaceWithDocumentSourceProps & Readonly<{
        documentMountScope: DeclarativeDocumentSourceMountScope;
        /** The same activity fact the mounted Resource store reads under (`PluginHostApiProvider`). */
        readsActive: boolean;
        contrast: SurfaceContext['contrast'];
        presentationEnvironment: ReturnType<typeof projectHappierUiEnvironment>;
    }>,
) {
    const document = useDeclarativeDocumentSource({
        pluginId: props.pluginId,
        staticModel: props.staticModel,
        documentSource: props.documentSource,
        mountScope: props.documentMountScope,
        readsActive: props.readsActive,
        ...(props.preparedTargetedSurfaces === undefined
            ? {}
            : { preparedTargetedSurfaces: props.preparedTargetedSurfaces }),
    });
    // Nothing can load while the host holds this surface's reads for a Machine it does not have. The widget frame's
    // missing-Machine card then is the body's one state: claim it and draw it here, as every plugin body does, so the
    // placeholder model is not drawn beside it.
    const hostNotice = React.useContext(PluginUiSurfaceNoticeContext);
    const claimedMissingMachine = useClaimedHostFailureNotice(
        document.presentation === 'inactive' && hostNotice?.replacement != null, false,
    );
    const documentSurfacePresentation = resolvePluginSurfaceStatePresentation({
        state: resolveDeclarativeDocumentPluginSurfaceState(document.presentation),
        reasonCode: document.invalidDocument
            ? 'plugin_declarative_document_invalid'
            : document.resourceError?.code,
        diagnostics: document.resourceError?.diagnostics,
        // The packaged static model paints immediately and remains the valid
        // LKG until a complete dynamic document is atomically adopted.
        hasRetainedContent: true,
    });
    if (claimedMissingMachine?.replacement) return <>{claimedMissingMachine.replacement}</>;
    return (
        <DeclarativePluginSurface
            environment={props.presentationEnvironment}
            useSharedSpinner
            pluginId={props.pluginId}
            model={document.model}
            machineId={props.machineId}
            serverId={props.serverId}
            daemonSettingsTarget={props.daemonSettingsTarget}
            perActiveServerIdentityId={props.perActiveServerIdentityId}
            isDaemonSettingsTargetCurrent={props.isDaemonSettingsTargetCurrent}
            settingsScopesEnabled={props.settingsScopesEnabled}
            interactionEnabled={props.interactionEnabled}
            focusEligible={props.focusEligible}
            daemonInteractionEnabled={props.daemonInteractionEnabled}
            dispatchAction={props.controller.dispatchAction}
            resolveContributedAction={props.resolveContributedAction}
            actionAvailable={props.controller.installedMethods.includes('executeAction')}
            actionsReadOnly={props.controller.actionsReadOnly}
            {...(props.composerRef === undefined ? {} : { composerRef: props.composerRef })}
            applyComposer={props.controller.applyComposer}
            composerApplyAvailable={props.controller.installedMethods.includes('applyComposer')}
            pluginUiProjection={props.pluginUiProjection}
            policyContext={props.policyContext}
            openSurface={props.controller.openSurface}
            openSurfaceAvailable={props.controller.installedMethods.includes('openSurface')}
            accountLifetime={props.accountLifetime}
            dataClient={props.dataClient}
            documentSourcePresentation={{
                presentation: documentSurfacePresentation,
                action: resolvePluginSurfaceStateAction({
                    recoveryAction: documentSurfacePresentation.recoveryAction,
                    onRetry: document.retry,
                    manageAction: props.unavailableAction,
                }),
            }}
            documentSourceSnapshot={{ current: document.presentation === 'fresh', readIdentity: document.readIdentity,
                readAuthorized: document.readAuthorized, digest: document.digest, refresh: document.retry }}
            captureIsCurrent={props.controller.isCurrent}
            renderTargetedSurface={props.renderTargetedSurface}
            reportUnsupportedNestedTargetedSurface={props.reportUnsupportedNestedTargetedSurface}
            {...(props.renderWidgetArea ? { renderWidgetArea: props.renderWidgetArea } : {})}
            embeddedPresentation={props.embeddedPresentation}
            contrast={props.contrast}
        />
    );
}

function DeclarativePluginSurfaceWithDocumentSource(
    props: DeclarativePluginSurfaceWithDocumentSourceProps,
) {
    const environment = props.environment;
    const presented = useLayoutPresentationActive();
    const preferredAgent = usePluginSurfacePreferredAgent(props.accountLifetime);
    const surface = React.useMemo(() => createPluginSurfaceContext({
        mount: props.surfaceMount,
        target: props.surfaceTarget,
        accountEncryptionMode: props.accountEncryptionMode,
        accountLifetime: props.accountLifetime,
        preferredAgent,
        environment,
        translations: props.surfaceTranslations,
        targetedContributions: props.targetedContributions,
    }), [
        environment,
        preferredAgent,
        props.accountEncryptionMode,
        props.accountLifetime,
        props.surfaceMount,
        props.surfaceTarget,
        props.surfaceTranslations,
        props.targetedContributions,
    ]);
    // Environment snapshots update independently of the Resource store. Keep
    // the adapter/store lifetime bound to the controller identity and push the
    // latest public context into the existing adapter rather than reopening a
    // watch on every locale/theme change.
    const surfaceRef = React.useRef(surface);
    surfaceRef.current = surface;
    const modelIdentity = readRecord(props.staticModel.identity);
    const occurrenceId = readOptionalString(modelIdentity?.occurrenceId);
    const adapterKey = occurrenceId
        ? `${props.controller.surfaceContext.surfaceId}:${occurrenceId}`
        : null;
    const hostApiAdapter = React.useMemo(() => {
        if (!adapterKey) return null;
        return createCanonicalPluginReactNativeHostApiAdapter({
            surface: surfaceRef.current,
            requestSurface: props.controller.surfaceContext,
            handleRequest: props.controller.hostApi.handleRequest,
            installedMethods: props.controller.installedMethods,
            getInstalledMethods: () => props.controller.hostApi.installedMethods,
            getAdmissionMethods: () => props.controller.hostApi.admissionMethods,
            isCurrent: props.controller.isCurrent,
        });
        // The current context is pushed below; only controller identity is a
        // Resource-store lifetime boundary.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [adapterKey, props.controller]);
    const committedSurfaceSource = React.useRef({ adapter: hostApiAdapter, source: surface });
    React.useLayoutEffect(() => {
        if (committedSurfaceSource.current.adapter === hostApiAdapter
            && committedSurfaceSource.current.source !== surface) {
            hostApiAdapter?.pushSurfaceContext(surface);
        }
        committedSurfaceSource.current = { adapter: hostApiAdapter, source: surface };
    }, [hostApiAdapter, surface]);
    const readPublishedSurface = React.useCallback(
        () => hostApiAdapter?.getSurfaceContext() ?? surface,
        [hostApiAdapter, surface],
    );
    const subscribePublishedSurface = React.useCallback((listener: () => void) => (
        hostApiAdapter?.subscribeSurfaceContext(listener) ?? (() => {})
    ), [hostApiAdapter]);
    const publishedSurface = React.useSyncExternalStore(
        subscribePublishedSurface, readPublishedSurface, readPublishedSurface,
    );
    const presentationEnvironment = React.useMemo(
        () => projectHappierUiEnvironment(publishedSurface),
        [publishedSurface],
    );
    React.useEffect(() => {
        if (!hostApiAdapter) return;
        return props.controller.subscribeResourceInvalidations((event) => {
            hostApiAdapter.publishResourceSubscriptionEvent(event);
        });
    }, [hostApiAdapter, props.controller]);
    useUiSurfaceOwnerLifetime(hostApiAdapter);
    // The document adapter keeps its adopted document for the same Account and
    // occurrence. A replaced controller (new facts, reconnect) is therefore not
    // a new scope: currentness follows the latest controller through this
    // forwarder, while a retired controller with no successor still reads as
    // not current.
    const controllerRef = React.useRef(props.controller);
    controllerRef.current = props.controller;
    const latestControllerLifetime = React.useMemo(() => Object.freeze({
        isCurrent: (): boolean => controllerRef.current.isCurrent(),
    }), []);
    const documentMountScope = React.useMemo(() => occurrenceId
        ? createPluginUiPrivateResourceMountScope({
            pluginId: props.pluginId,
            accountLifetime: props.accountLifetime,
            mountLifetime: latestControllerLifetime,
            occurrenceId,
        })
        : null,
    [latestControllerLifetime, occurrenceId, props.accountLifetime, props.pluginId]);
    if (!hostApiAdapter || !documentMountScope) {
        return (
            <DeclarativePluginSurface
                environment={presentationEnvironment}
                pluginId={props.pluginId}
                model={props.staticModel}
                captureIsCurrent={props.controller.isCurrent}
                machineId={props.machineId}
                serverId={props.serverId}
                daemonSettingsTarget={props.daemonSettingsTarget}
                perActiveServerIdentityId={props.perActiveServerIdentityId}
                isDaemonSettingsTargetCurrent={props.isDaemonSettingsTargetCurrent}
                settingsScopesEnabled={props.settingsScopesEnabled}
                interactionEnabled={props.interactionEnabled}
                focusEligible={props.focusEligible}
                daemonInteractionEnabled={props.daemonInteractionEnabled}
                dispatchAction={props.controller.dispatchAction}
                resolveContributedAction={props.resolveContributedAction}
                actionAvailable={props.controller.installedMethods.includes('executeAction')}
                actionsReadOnly={props.controller.actionsReadOnly}
                {...(props.composerRef === undefined ? {} : { composerRef: props.composerRef })}
                applyComposer={props.controller.applyComposer}
                composerApplyAvailable={props.controller.installedMethods.includes('applyComposer')}
                pluginUiProjection={props.pluginUiProjection}
                policyContext={props.policyContext}
                openSurface={props.controller.openSurface}
                openSurfaceAvailable={props.controller.installedMethods.includes('openSurface')}
                accountLifetime={props.accountLifetime}
                dataClient={props.dataClient}
                renderTargetedSurface={props.renderTargetedSurface}
                reportUnsupportedNestedTargetedSurface={props.reportUnsupportedNestedTargetedSurface}
                {...(props.renderWidgetArea ? { renderWidgetArea: props.renderWidgetArea } : {})}
                embeddedPresentation={props.embeddedPresentation}
                contrast={environment.contrast}
            />
        );
    }
    const readsActive = props.controller.isCurrent()
        && props.interactionEnabled
        && props.daemonInteractionEnabled
        && presented;
    return (
        <PluginHostApiProviderWithPrivateResourceBinding
            hostApi={hostApiAdapter.api}
            accountLifetime={documentMountScope.accountLifetime}
            resourceStoreGeneration={documentMountScope.occurrenceId}
            resourceStore={props.controller.resourceStore}
            mountedPluginId={documentMountScope.pluginId}
            surfaceActivity={{ active: readsActive }}
            {...(props.composerRef === undefined ? {} : { composerRef: props.composerRef })}
        >
            <DeclarativePluginSurfaceDocumentContent
                presentationEnvironment={presentationEnvironment}
                {...props}
                documentMountScope={documentMountScope}
                readsActive={readsActive}
                contrast={environment.contrast}
            />
        </PluginHostApiProviderWithPrivateResourceBinding>
    );
}

function readPluginSurfaceDisplay(
    descriptor: PluginSurfaceHostDescriptor,
): Readonly<{
    titleKey?: string;
    descriptionKey?: string;
    labelKey?: string;
    developerFallback?: string;
}> | null {
    const display = readRecord(descriptor.display);
    if (!display) {
        return null;
    }
    return {
        ...(readOptionalString(display.titleKey) ? { titleKey: readOptionalString(display.titleKey) } : {}),
        ...(readOptionalString(display.descriptionKey) ? { descriptionKey: readOptionalString(display.descriptionKey) } : {}),
        ...(readOptionalString(display.labelKey) ? { labelKey: readOptionalString(display.labelKey) } : {}),
        ...(readOptionalString(display.developerFallback)
            ? { developerFallback: readOptionalString(display.developerFallback) }
            : {}),
    };
}


function MountedPluginWidgetArea(props: Readonly<{
    input: PluginUiWidgetAreaPresentation;
    render: React.RefObject<DeclarativeWidgetAreaRender | undefined>;
}>): React.ReactNode {
    // The mounted area observes the canonical readiness context. Its latest
    // binding can change without replacing the page's presentation host.
    usePluginHostReadiness();
    return props.render.current?.({ ...props.input,
        testID: props.input.testID ?? `widget-area.${props.input.area}` }) ?? null;
}

const LazyPluginPassiveDocumentFrame = React.lazy(() => import('./PluginPassiveDocumentFrame')
    .then(({ PluginPassiveDocumentFrame }) => ({ default: PluginPassiveDocumentFrame })));

function renderPluginPassiveDocument(input: PassiveDocumentProps): React.ReactNode {
    return <React.Suspense fallback={null}><LazyPluginPassiveDocumentFrame {...input} /></React.Suspense>;
}

function PluginReactNativeSurfaceHost(props: Readonly<{
    openableSqliteTarget?: BoundPluginSurfaceController['openableSqliteTarget'];
    openableContentViewer?: boolean;
    renderWidgetArea?: DeclarativeWidgetAreaRender;
    entityDragBinding?: PluginEntityDragDropBinding | null;
    readLiveStreamViewing: BoundPluginSurfaceController['readLiveStreamViewing'];
    machineId: string | null;
    liveStreamServerId: string | null;
    surfaceId: string;
    mountInstanceKey?: PluginUiInstanceKeyV1;
    /** Existing host-owned mount/catalog identity for local error recovery. */
    boundaryResetKey?: string;
    snapshotTitle: string;
    /**
     * An embedded mount (a Session pane, a Composer control's dialog or popover,
     * an ephemeral picker) sits inside an owner frame that already names it; its
     * failure card says what happened rather than repeating a second,
     * plugin-level name under that title. Only a whole-page surface names itself.
     */
    framedByOwner?: boolean;
    /** An embedded `content` mount is sized by what it draws; `fill` and destinations take the owner's space. */
    embeddedPresentation?: 'content' | 'fill';
    /** Host-private request envelope; never published to the RN module. */
    requestSurface: PluginUiSurfaceContextV1;
    decision: PluginReactNativeCompatibilityDecision;
    loadPolicy?: PluginReactNativeLoaderPolicyInput;
    cacheKey?: string;
    load?: (signal: AbortSignal) => Promise<PluginReactNativeSurfaceModule>;
    loaderPending: boolean;
    unavailableAction?: SurfaceStateAction;
    codeSupplier: string;
    onCodeFromOtherComputer?: () => void;
    onInstall?: () => void;
    hostApi: PluginSurfaceHostApiV1;
    runPress?: (event: unknown, invoke: () => unknown) => unknown;
    actionControls?: import('./pluginSurfaceActionControls').PluginSurfaceActionControls;
    resourceStore?: PluginUiResourceStore;
    readMachineResourceRecovery: NonNullable<PluginUiPresentationHost['readMachineResourceRecovery']>;
    /** Targeted caller fallback for a contributor render crash. */
    targetedFallback?: React.ReactNode;
    /** Compact Composer controls expose cause copy inside their single pressable. */
    statePresentation?: 'control';
    /** The targeted physical mount's incumbent bounded crash diagnostic. */
    onTargetedSurfaceRenderFailure?: (surfaceId: string, error: Error) => void;
    /**
     * The canonical controller-owned mount lifetime. The renderer owns its
     * RenderContext signal, but must retire it when the physical host retires
     * even if a private A→B presentation callback keeps this React tree alive.
     */
    mountLifetime: BoundPluginSurfaceMountLifetime;
    interactionEnabled: boolean;
    /** Outer physical mount's one layout/route presentation eligibility fact. */
    focusEligible: boolean;
    loadedRuntimeIdentity?: Readonly<{
        pluginId: string;
        occurrenceId: string;
        artifactDigest: PluginUiArtifactDigestV1;
        machineId?: string | null;
        serverId?: string | null;
    }>;
    /** One host-created client for the canonical mounted Account lifetime. */
    dataClient?: PluginUiDataClient | null;
    /**
     * EU-4b: the mount's live resource invalidation sink. Each event is
     * republished into the canonical adapter's ONE subscription registry, so
     * the author's `watchResource` listener observes it.
     */
    subscribeResourceInvalidations?: (
        listener: (event: PluginUiResourceSubscriptionEventV1) => void,
    ) => () => void;
    launchInput?: PluginUiLaunchInputV1;
    launch?: RenderContext['launch'];
    subPath?: PluginUiSubPathV1;
    canonicalRenderIdentity: Readonly<{
        pluginId: string;
        pluginVersion: string;
        viewId: string;
        mount: SurfaceContext['mount'];
        occurrenceId?: string;
        sharedScopeIdentity: ReturnType<typeof derivePluginUiEphemeralSharedScopeIdentity>;
        /** Immutable admitted presentation bytes, independent of executable occurrence. */
        artifactDigest: PluginUiArtifactDigestV1;
        platform: string;
        sessionId?: string | null;
        target: PluginSurfaceTarget;
        accountEncryptionMode: SurfaceContext['accountEncryptionMode'];
        translations: Readonly<Record<string, string>>;
        /** Exact daemon-admitted target snapshot for the sole Host API mount. */
        targetedContributions: SurfaceContext['targetedContributions'];
        pendingApproval: SurfaceContext['pendingApproval'];
        machineConnectionPending: boolean;
        machineExecutionReady: boolean;
        requesterExecutionReady: boolean;
        /** Manifest/projection-owned brand; never supplied by the artifact. */
        brand?: PluginUiPresentationBrand;
        /**
         * A closed exact-target resolver for host-owned installed-package brand
         * presentation. This stays in private entry bindings, never RenderContext.
         */
        brandTargetPresentation?: Readonly<{
            fallbackBrandDisplayName: string;
            resolveBrandTarget(pluginId: string): PluginUiPrivateBrandTarget | undefined;
            machineId: string | null | undefined;
            serverId: string | null | undefined;
            isCurrent: () => boolean;
        }>;
        /** Host-only currentness source; the public RenderContext never carries it. */
        accountLifetime: ActiveServerAccountScopeLifetime | null;
        accountExecutionOrigin?: PluginUiAccountExecutableOrigin | null;
        /** Exact producer/materialization origin for ephemeral shared-scope slots. */
        executionOrigin?: PluginMachineExecutionOriginV1 | null;
    }>;
    /** Composer-only private carrier; never part of the public RenderContext. */
    composerRef?: ComposerRefV1;
    /** Exact Composer bridge into this adapter's existing subscription registry. */
    setComposerSubscriptionPublisher?: (
        publisher: PluginSurfaceComposerSubscriptionPublisher | undefined,
    ) => void;
    /** Parent-only bridge into the same generalized physical mount owner. */
    renderTargetedSurface?: (input: PluginUiPrivateTargetedSurfacePresentation) => React.ReactNode;
    /** Targeted children cannot become another active targeted-surface parent. */
    targetedSurfaceUnavailableReason?: 'unsupported_nested_targeted_surface';
}>): React.ReactElement {
    const canonicalIdentity = props.canonicalRenderIdentity;
    const hostActivelyViewed = useHostActivelyViewed();
    // One context owner (§3.2): the environment facts, the exact target and the
    // plugin's translation bundle all come from `pluginSurfaceContext.ts`, the
    // same module the hosted-web mount consumes.
    const environment = usePluginSurfaceEnvironment(canonicalIdentity.platform);
    const preferredAgent = usePluginSurfacePreferredAgent(canonicalIdentity.accountLifetime);
    const rendererMount = useUiSurfaceRendererMount({
        lifetime: props.mountLifetime,
        interactionEnabled: props.interactionEnabled,
        focusEligible: props.focusEligible,
    });
    const presented = useLayoutPresentationActive();
    const activeUi = rendererMount.isCurrent() && props.interactionEnabled && presented;
    const activeUiRef = React.useRef(false);
    React.useLayoutEffect(() => {
        activeUiRef.current = activeUi;
    }, [activeUi]);
    const surfaceSource = React.useMemo(() => createPluginSurfaceContext({
        mountId: rendererMount.identity?.instanceId,
        mount: canonicalIdentity.mount,
        target: canonicalIdentity.target,
        accountEncryptionMode: canonicalIdentity.accountEncryptionMode,
        accountLifetime: canonicalIdentity.accountLifetime,
        preferredAgent,
        environment,
        translations: canonicalIdentity.translations,
        targetedContributions: canonicalIdentity.targetedContributions,
        pendingApproval: canonicalIdentity.pendingApproval,
        machineConnectionPending: canonicalIdentity.machineConnectionPending,
        machineExecutionReady: canonicalIdentity.machineExecutionReady,
        requesterExecutionReady: canonicalIdentity.requesterExecutionReady,
    }), [
        rendererMount.identity?.instanceId,
        canonicalIdentity.mount,
        canonicalIdentity.target,
        canonicalIdentity.accountEncryptionMode,
        canonicalIdentity.accountLifetime,
        canonicalIdentity.translations,
        canonicalIdentity.targetedContributions,
        canonicalIdentity.pendingApproval,
        canonicalIdentity.machineConnectionPending,
        canonicalIdentity.machineExecutionReady,
        canonicalIdentity.requesterExecutionReady,
        preferredAgent,
        environment,
    ]);
    const canonicalRenderIdentity = React.useMemo(() => {
        return Object.freeze({
            pluginId: canonicalIdentity.pluginId,
            pluginVersion: canonicalIdentity.pluginVersion,
            viewId: canonicalIdentity.viewId,
            mount: canonicalIdentity.mount,
            occurrenceId: canonicalIdentity.occurrenceId,
            platform: canonicalIdentity.platform,
            sessionId: canonicalIdentity.sessionId,
            target: canonicalIdentity.target,
            accountEncryptionMode: canonicalIdentity.accountEncryptionMode,
            brand: canonicalIdentity.brand,
            targetedContributions: canonicalIdentity.targetedContributions,
            executionOrigin: canonicalIdentity.executionOrigin,
            surface: surfaceSource,
        });
    }, [
        canonicalIdentity.occurrenceId,
        canonicalIdentity.mount,
        canonicalIdentity.platform,
        canonicalIdentity.pluginId,
        canonicalIdentity.pluginVersion,
        canonicalIdentity.sessionId,
        canonicalIdentity.target,
        canonicalIdentity.targetedContributions,
        canonicalIdentity.pendingApproval,
        canonicalIdentity.machineConnectionPending,
        canonicalIdentity.machineExecutionReady,
        canonicalIdentity.requesterExecutionReady,
        canonicalIdentity.translations,
        canonicalIdentity.viewId,
        canonicalIdentity.brand,
        canonicalIdentity.accountEncryptionMode,
        canonicalIdentity.executionOrigin,
        surfaceSource,
    ]);

    // UI-D03: the adapter's lifetime is the MOUNT's, not the surface snapshot's.
    // Environment facts (locale, theme, contrast, text scale, motion, screen
    // reader, safe areas) change often; rebuilding the adapter for each of them
    // would retire every `watchContext` subscription the plugin holds, which is
    // exactly why the previous adapter could only ever emit one snapshot. The
    // adapter is therefore keyed on the surface IDENTITY and receives context
    // changes through its push producer below.
    const canonicalSurfaceRef = React.useRef(canonicalRenderIdentity.surface);
    canonicalSurfaceRef.current = canonicalRenderIdentity.surface;
    const canonicalAdapterKey = [
            canonicalRenderIdentity.pluginId,
            canonicalRenderIdentity.pluginVersion,
            canonicalRenderIdentity.viewId,
            canonicalIdentity.artifactDigest,
            JSON.stringify(canonicalRenderIdentity.mount),
            canonicalRenderIdentity.occurrenceId,
            canonicalRenderIdentity.platform,
            canonicalRenderIdentity.sessionId ?? '',
            getPluginSurfaceTargetAuthorityKey(canonicalRenderIdentity.target),
            // Target snapshot admission updates context in place. The actual
            // controller/mountLifetime below owns caller authority retirement.
            props.mountInstanceKey ?? '',
    ].join('\u001f');
    const canonicalAccountLifetime = canonicalIdentity.accountLifetime;
    const canonicalHostApiAdapter = React.useMemo(() => {
        const surface = canonicalSurfaceRef.current;
        return createCanonicalPluginReactNativeHostApiAdapter({
            surface,
            requestSurface: props.requestSurface,
            handleRequest: bindMountedPluginUiActivity(props.hostApi.handleRequest,
                () => activeUiRef.current && rendererMount.isCurrent()),
            installedMethods: props.hostApi.installedMethods,
            getInstalledMethods: () => props.hostApi.installedMethods,
            getAdmissionMethods: () => props.hostApi.admissionMethods,
            isCurrent: props.mountLifetime.isCurrent,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the surface is read
        // through a ref on purpose; see the push producer below.
    }, [canonicalAdapterKey, canonicalAccountLifetime, props.hostApi, props.mountLifetime, props.requestSurface, rendererMount.isCurrent]);
    // The context producer (UI-D03). Every established `watchContext` subscriber
    // observes the new facts; an identical snapshot is not republished, so the
    // mount push at establishment time is not a spurious event.
    const committedSurfaceSource = React.useRef({
        adapter: canonicalHostApiAdapter,
        source: surfaceSource,
    });
    React.useLayoutEffect(() => {
        // Initial acquisition belongs to the constructor, not a second push.
        if (committedSurfaceSource.current.adapter !== canonicalHostApiAdapter
            || committedSurfaceSource.current.source === surfaceSource) {
            committedSurfaceSource.current = { adapter: canonicalHostApiAdapter, source: surfaceSource };
            return;
        }
        canonicalHostApiAdapter.pushSurfaceContext(canonicalRenderIdentity.surface);
        committedSurfaceSource.current = { adapter: canonicalHostApiAdapter, source: surfaceSource };
    }, [canonicalHostApiAdapter, canonicalRenderIdentity.surface, surfaceSource]);
    const publishedSurface = React.useSyncExternalStore(
        canonicalHostApiAdapter.subscribeSurfaceContext,
        canonicalHostApiAdapter.getSurfaceContext,
        canonicalHostApiAdapter.getSurfaceContext,
    );
    // EU-4b: the mount's one invalidation sink reaches the adapter's existing
    // subscription registry. No second registry, and nothing else publishes.
    const subscribeResourceInvalidations = props.subscribeResourceInvalidations;
    React.useEffect(() => {
        if (!subscribeResourceInvalidations) return;
        return subscribeResourceInvalidations((event) => {
            canonicalHostApiAdapter.publishResourceSubscriptionEvent(event);
        });
    }, [canonicalHostApiAdapter, subscribeResourceInvalidations]);
    const setComposerSubscriptionPublisher = props.setComposerSubscriptionPublisher;
    const composerSubscriptionPublisher = setComposerSubscriptionPublisher !== undefined
        && props.hostApi.installedMethods.includes('watchComposer')
        ? canonicalHostApiAdapter.publishComposerSubscriptionEvent
        : undefined;
    // Composer document observation stays owned by the scope adapter. Any
    // exact mount that factually installed `watchComposer` may lend this
    // adapter's one publisher, while `composerRef` remains private to actual
    // Composer-bound mounts.
    React.useLayoutEffect(() => {
        if (!setComposerSubscriptionPublisher) return;
        setComposerSubscriptionPublisher(composerSubscriptionPublisher);
        return () => setComposerSubscriptionPublisher(undefined);
    }, [composerSubscriptionPublisher, setComposerSubscriptionPublisher]);
    // The bound controller already owns every semantic mount replacement and
    // retirement fact. Response-local context objects may refresh while it
    // remains current, so they must never create a second author lifetime.
    const { signal, isFocusEligible } = rendererMount;
    const canonicalPrivateResourceMountScope = React.useMemo(
        () => createPluginUiPrivateResourceMountScope({
            pluginId: canonicalIdentity.pluginId,
            accountLifetime: canonicalAccountLifetime,
            mountLifetime: props.mountLifetime,
            occurrenceId: canonicalIdentity.occurrenceId,
        }),
        [
            canonicalAccountLifetime,
            canonicalIdentity.occurrenceId,
            canonicalIdentity.pluginId,
            props.mountInstanceKey,
            props.mountLifetime,
        ],
    );
    // Availability responses recreate this private wrapper even when its target
    // facts are unchanged. The mounted host keeps the latest controller
    // currentness predicate through this ref, while its identity remains owned
    // by the meaningful brand target facts below.
    const brandTargetPresentation = canonicalIdentity.brandTargetPresentation;
    const brandTargetPresentationCurrentRef = React.useRef(brandTargetPresentation?.isCurrent);
    brandTargetPresentationCurrentRef.current = brandTargetPresentation?.isCurrent;
    const isBrandTargetPresentationCurrent = React.useCallback(() => (
        brandTargetPresentationCurrentRef.current?.() === true
    ), []);
    // The exact child projection can change while its parent's public context
    // stays equal. Publish the resolver to the presentation consumer so the
    // mounted child receives the new projection without retiring the parent.
    const renderTargetedSurface = props.renderTargetedSurface;
    const renderWidgetAreaRef = React.useRef(props.renderWidgetArea);
    renderWidgetAreaRef.current = props.renderWidgetArea;
    const hasRenderWidgetArea = props.renderWidgetArea !== undefined;
    const renderWidgetArea = React.useCallback((input: PluginUiWidgetAreaPresentation): React.ReactNode => (
        <MountedPluginWidgetArea input={input} render={renderWidgetAreaRef} />
    ), []);
    const canonicalTargetAuthorityKey = getPluginSurfaceTargetAuthorityKey(canonicalRenderIdentity.target);
    const { theme: hostTheme } = useUnistyles();
    const hostTypography = readPluginUiHostTypography(hostTheme);
    const resolveMaterialColor = useGlassMaterialColorResolver(useContainingGlassSurfaceGroup());
    const projectedHostPalette = usePluginUiHostPalette(hostTheme);
    const hostPaletteRef = React.useRef(projectedHostPalette);
    if (stableJsonStringify(projectedHostPalette) !== stableJsonStringify(hostPaletteRef.current)) {
        hostPaletteRef.current = projectedHostPalette;
    }
    const hostPalette = hostPaletteRef.current;
    // The page chrome a plugin page header and its sections place themselves by, exactly as a core
    // `PageHeader` reads it: whether the navigation already shows the title, its back control and
    // the content column.
    const chromeShowsTitle = useNavigationTitleChromeShowsTitle();
    // A phone's top-level collection page draws its name as its large title (`PluginPageContent`).
    const largeTitle = useNavigationLeavesLargeTitle();
    const chromePublisher = useNavigationTitleChromePublisher();
    const setDetailTitle = chromePublisher?.setDetailTitle;
    // Only the mount that is the page may name its tab: a plugin's own app page in a workspace tab, or its details tab.
    // An Environment, Machine, rail, widget or file viewer stands in a page that has its own name. The Database page of
    // an Environment replaces that page (the Environment never embeds it), so it names the tab as an app page does.
    const destinationContainer = canonicalIdentity.mount.kind === 'destination' ? canonicalIdentity.mount.container : null;
    const isAppPage = destinationContainer === 'appPage' && canonicalIdentity.target.kind === 'app';
    const isEnvironmentDatabasePage = destinationContainer === 'appPage' && canonicalIdentity.target.kind === 'deploymentEnvironment'
        && canonicalIdentity.pluginId === DATABASE_PLUGIN_ID_V1;
    const setPageTitle = isAppPage || isEnvironmentDatabasePage ? chromePublisher?.setPageTitle : undefined;
    const namesDetailsTab = destinationContainer === 'detailsTab';
    const titlePublishers = React.useMemo(() => {
        if (setDetailTitle === undefined) return { publishPageTitle: undefined, publishPageName: setPageTitle };
        // A details tab has one title: the page's name while it states one, else the open detail's.
        let pageName: string | undefined;
        let detailTitle: string | undefined;
        const publish = () => setDetailTitle(pageName ?? detailTitle);
        return {
            publishPageTitle: (title: string | undefined) => { detailTitle = title; publish(); },
            publishPageName: namesDetailsTab ? (name: string | undefined) => { pageName = name; publish(); } : undefined,
        };
    }, [namesDetailsTab, setDetailTitle, setPageTitle]);
    const { publishBack, publishTitle } = usePluginPageBar();
    const BackControl = useNavigationBackControl();
    const columnMaxWidthPx = useLayoutMaxWidth();
    // The header's own Back answers a page-internal step before it leaves the page, so a pushed detail draws none of its own.
    const navigationShowsBack = useNavigationChromeShowsBack();
    const pageBackStep = usePluginPageBackStep();
    const navigationBackSpendsStep = navigationShowsBack && pageBackStep.armed;
    const readWorkbenchBackLocation = isAppPage && canonicalIdentity.pluginId === DATABASE_PLUGIN_ID_V1
        ? pageBackStep.readBackLocation : undefined;
    const hostPageChrome = React.useMemo(() => ({
        showsTitle: chromeShowsTitle,
        showsBack: navigationShowsBack,
        ...(titlePublishers.publishPageTitle === undefined ? {} : { publishPageTitle: titlePublishers.publishPageTitle }),
        ...(titlePublishers.publishPageName === undefined ? {} : { publishPageName: titlePublishers.publishPageName }),
        renderBack: BackControl ? (style: StyleProp<ViewStyle>) => <BackControl style={style} /> : null,
        columnMaxWidthPx,
        renderNavigationActions: renderPluginNavigationActions,
        renderListScope: renderPluginListScope,
        navigationBackSpendsStep,
        ...(publishBack === undefined ? {} : { publishBack }),
        ...(publishTitle === undefined ? {} : { publishTitle }),
        // The large title's line keeps the page's search behind the magnifier every main screen draws.
        ...(largeTitle ? { largeTitle, renderSearchToggle: renderPluginSearchToggle } : {}),
    }), [BackControl, chromeShowsTitle, columnMaxWidthPx, largeTitle, navigationBackSpendsStep, navigationShowsBack, publishBack, publishTitle, titlePublishers]);
    // The page's app details pane, when this mount sits in a page that has one: a plugin `DetailsPane` (and a
    // `Collection` opening its items) renders there.
    const detailsPaneBinding = useDetailsPaneSlotBinding();
    // The pane header of the tab this mount fills: a plugin's `PaneHeaderContent` lands there, beside the
    // tab's title, exactly where built-in tabs put their "+" and live line. Inside a widget frame (nearer than
    // any pane around it) it lands in the frame's header instead, where a built-in widget lends its meta.
    const widgetHeaderBinding = useWidgetFrameHeaderBinding();
    const tabHeaderBinding = usePaneHeaderSlotBinding();
    const paneHeaderBinding = widgetHeaderBinding ?? tabHeaderBinding;
    // The container the mount sits in (a session sidebar tab is a `pane`, a phone surface `phone`), so
    // a plugin's unsized states size themselves like the host's own states around them; a line column
    // (an Info section, a companion column) makes them one quiet line, as it does the host's own cards.
    const hostStateSize = useSurfaceStateCardSize();
    // A widget card never owns its page's primary: its plugin states offer their way forward quiet, like the host's.
    const hostQuietStateActions = useSurfaceStateQuietActions();
    const { readMachineResourceRecovery } = props;
    const presentsActionFailureRecovery = destinationContainer === 'appPage' || destinationContainer === 'settingsPage';
    const destinationRowRenderer = usePluginDestinationRowRenderer();
    const findRegistrationHost = useFindSurfaceRegistrationHost();
    const mediaStage = usePluginUiMediaStage();
    const renderDestinationRow = React.useCallback((input: PluginDestinationRowInput) => destinationRowRenderer('href' in input ? input : {
        ...input,
        destination: qualifyPluginContributionReferenceV1(input.destination, canonicalRenderIdentity.pluginId),
    }), [canonicalRenderIdentity.pluginId, destinationRowRenderer]);
    const supporterRingsEnabled = useSupporterRingsForHome(canonicalAccountLifetime?.scope.serverId);
    const canonicalPrivatePresentationHost = React.useMemo(
        () => createMountedPluginUiPresentationHost(
            canonicalRenderIdentity.brand,
            {
                pluginId: canonicalRenderIdentity.pluginId,
                supporterRingsEnabled,
                openableSqliteTarget: props.openableSqliteTarget,
                readWorkbenchBackLocation,
                automations: {
                    accountLifetime: canonicalAccountLifetime,
                    target: canonicalRenderIdentity.target,
                    ...(props.machineId ? { context: { externalActionTarget: { kind: 'machine' as const, machineId: props.machineId } } } : {}),
                    isCurrent: props.mountLifetime.isCurrent,
                },
                ...(canonicalAccountLifetime ? { markdownWorkspace: {
                    target: canonicalRenderIdentity.target,
                    serverId: canonicalAccountLifetime.scope.serverId,
                } } : {}),
                direction: environment.direction,
                mediaStage,
                ...(props.openableContentViewer ? { renderPassiveDocument: renderPluginPassiveDocument } : {}),
                runPress: props.runPress,
                actionControls: props.actionControls,
                renderLiveStream: (input) => <PluginLiveStreamViewer {...input} hostApi={props.hostApi}
                    surface={props.requestSurface} mountLifetime={props.mountLifetime} readViewing={props.readLiveStreamViewing}
                    machineId={props.machineId} serverId={props.liveStreamServerId} />,
                ...(brandTargetPresentation
                    ? {
                        resolveBrandTarget: brandTargetPresentation.resolveBrandTarget,
                        fallbackBrandDisplayName: brandTargetPresentation.fallbackBrandDisplayName,
                        brandPresentationInput: {
                            machineId: brandTargetPresentation.machineId,
                            serverId: brandTargetPresentation.serverId,
                            signal,
                            accountLifetime: canonicalAccountLifetime,
                            isCurrent: isBrandTargetPresentationCurrent,
                        },
                    }
                    : {}),
                ...(renderTargetedSurface ? { renderTargetedSurface } : {}),
                ...(props.targetedSurfaceUnavailableReason === undefined
                    ? {}
                    : { targetedSurfaceUnavailableReason: props.targetedSurfaceUnavailableReason }),
                // Same-realm RN/RNW mounts only: hosted-web and declarative adapters never receive it.
                renderSessionPart: (input) => renderPluginSessionPart(input, {
                    accountLifetime: canonicalAccountLifetime,
                    presented,
                    focusEligible: props.focusEligible,
                }),
                // The page's declared areas, named for this plugin ("Add to PRs & Issues").
                ...(hasRenderWidgetArea ? { renderWidgetArea } : {}),
                renderDestinationRow,
                ...(props.entityDragBinding ? {
                    renderDragSource: input => <PluginEntityDragSourceView binding={props.entityDragBinding!} {...input} />,
                    renderDropTarget: input => <PluginEntityDropTargetView binding={props.entityDragBinding!} {...input} />,
                } : {}),
                isFocusEligible,
                ...(findRegistrationHost ? { find: findRegistrationHost } : {}),
                palette: hostPalette,
                typography: hostTypography,
                resolveMaterialColor,
                pageChrome: hostPageChrome,
                ...(hostStateSize === undefined ? {} : { stateSize: hostStateSize }),
                ...(hostQuietStateActions ? { stateActions: 'quiet' as const } : {}),
                readMachineResourceRecovery,
                ...(presentsActionFailureRecovery ? {
                    renderActionFailureRecovery: failure => {
                        const remediation = failure.remediation;
                        if (remediation?.kind !== 'openSettings' || remediation.path !== MACHINES_ADD_ROUTE) return undefined;
                        const recovery = readMachineResourceRecovery();
                        return recovery ? <SurfaceStateCard kind="unavailable" size="line" title={recovery.description}
                            testID="plugin-surface-machine-required" action={recovery.action} /> : undefined;
                    },
                } : {}),
                ...(detailsPaneBinding === null ? {} : { detailsPane: detailsPaneBinding }),
                ...(paneHeaderBinding === null ? {} : { paneHeader: paneHeaderBinding }),
            },
        ),
        [
            renderDestinationRow,
            hasRenderWidgetArea,
            renderWidgetArea,
            findRegistrationHost,
            mediaStage,
            props.openableContentViewer,
            props.entityDragBinding,
            hostStateSize,
            hostQuietStateActions,
            presentsActionFailureRecovery,
            readMachineResourceRecovery,
            detailsPaneBinding,
            paneHeaderBinding,
            hostPalette,
            hostTypography,
            resolveMaterialColor,
            hostPageChrome,
            signal,
            canonicalAccountLifetime,
            presented,
            props.mountLifetime.isCurrent,
            props.focusEligible,
            canonicalRenderIdentity.brand,
            canonicalRenderIdentity.pluginId,
            props.openableSqliteTarget,
            readWorkbenchBackLocation,
            canonicalRenderIdentity.target,
            supporterRingsEnabled,
            brandTargetPresentation?.fallbackBrandDisplayName,
            brandTargetPresentation?.machineId,
            brandTargetPresentation?.resolveBrandTarget,
            brandTargetPresentation?.serverId,
            canonicalTargetAuthorityKey,
            environment.direction,
            isFocusEligible,
            isBrandTargetPresentationCurrent,
            renderTargetedSurface,
            props.targetedSurfaceUnavailableReason,
            props.hostApi, props.requestSurface, props.mountLifetime, props.readLiveStreamViewing,
            props.machineId, props.liveStreamServerId, props.runPress, props.actionControls,
        ],
    );
    const canonicalPrivateDataClient = props.dataClient ?? undefined;
    const canonicalEphemeralSharedScope = usePluginUiEphemeralSharedScopeBinding({
        ...canonicalIdentity.sharedScopeIdentity,
        mountLifetime: props.mountLifetime,
    });
    const canonicalPrivateHostBindings = React.useMemo(() => Object.freeze({
        presentationActive: hostActivelyViewed && isFocusEligible(),
        accountLifetime: canonicalPrivateResourceMountScope.accountLifetime,
        resourceStoreGeneration: canonicalPrivateResourceMountScope.occurrenceId,
        ...(props.resourceStore ? { resourceStore: props.resourceStore } : {}),
        ...(canonicalPrivatePresentationHost === undefined
            ? {}
            : { presentationHost: canonicalPrivatePresentationHost }),
        ...(canonicalPrivateDataClient === undefined
            ? {}
            : { dataClient: canonicalPrivateDataClient }),
        ...(props.composerRef === undefined
            ? {}
            : { composerRef: props.composerRef }),
        ephemeralSharedScope: canonicalEphemeralSharedScope,
    }), [
        hostActivelyViewed,
        isFocusEligible,
        props.focusEligible,
        props.interactionEnabled,
        canonicalPrivateDataClient,
        canonicalPrivatePresentationHost,
        canonicalPrivateResourceMountScope,
        props.resourceStore,
        props.composerRef,
        canonicalEphemeralSharedScope,
    ]);
    const widgetPresentation = useWidgetPresentation();
    const canonicalRenderContext = React.useMemo<RenderContext>(() => {
        const identity = canonicalRenderIdentity;
        const context = {
            plugin: Object.freeze({ id: identity.pluginId, version: identity.pluginVersion }),
            surface: publishedSurface,
            hostApi: canonicalHostApiAdapter.api,
            signal,
            activity: Object.freeze({
                active: activeUi,
            }),
            // EU-5a: absent launch input stays absent. Spreading a `{ launchInput:
            // undefined }` key would make "opened without input" indistinguishable
            // from "opened with an explicit undefined" for an author reading the key.
            ...(props.launchInput === undefined ? {} : { launchInput: props.launchInput }),
            ...(props.launch === undefined ? {} : { launch: props.launch }),
            ...(widgetPresentation === undefined ? {} : { widgetPresentation }),
            // EU-5b: the page's own location. Absent on every placement that is
            // not a page, and `''` at a page root — the two are different facts.
            ...(props.subPath === undefined ? {} : { subPath: props.subPath }),
        } satisfies RenderContext;
        return Object.freeze(context);
    }, [
        signal,
        canonicalHostApiAdapter,
        canonicalRenderIdentity,
        publishedSurface,
        activeUi,
        props.launchInput,
        props.launch,
        widgetPresentation,
        props.subPath,
    ]);

    useUiSurfaceOwnerLifetime(canonicalHostApiAdapter);

    const surface = (
        <PluginReactNativeSurface
            surfaceId={props.surfaceId}
            mountInstanceKey={props.mountInstanceKey}
            {...(props.boundaryResetKey === undefined ? {} : { boundaryResetKey: props.boundaryResetKey })}
            snapshotTitle={props.snapshotTitle}
            decision={props.decision}
            {...(props.loadPolicy ? { loadPolicy: props.loadPolicy } : {})}
            {...(props.cacheKey ? { cacheKey: props.cacheKey } : {})}
            load={props.load}
            loaderPending={props.loaderPending}
            recoveryAction={props.unavailableAction}
            codeSupplier={props.codeSupplier}
            onCodeFromOtherComputer={props.onCodeFromOtherComputer}
            onInstall={props.onInstall}
            subjectName={props.framedByOwner ? undefined : canonicalIdentity.brand?.displayName}
            renderContext={canonicalRenderContext}
            {...(props.targetedFallback === undefined ? {} : { targetedFallback: props.targetedFallback })}
            {...(props.statePresentation === undefined ? {} : { statePresentation: props.statePresentation })}
            {...(props.onTargetedSurfaceRenderFailure ? { onCrash: props.onTargetedSurfaceRenderFailure } : {})}
            privateHostBindings={canonicalPrivateHostBindings}
            interactionEnabled={props.interactionEnabled}
                focusEligible={props.focusEligible}
                loadedRuntimeIdentity={props.loadedRuntimeIdentity}
                embeddedPresentation={props.embeddedPresentation}
        />
    );
    // Nested surfaces are not the page. Keep their title mask mounted as phone title chrome changes.
    return <NavigationLargeTitleProvider largeTitle={false}>{surface}</NavigationLargeTitleProvider>;
}

function readReactNativeRuntimeState(
    entry: Readonly<Record<string, unknown>> | null,
    platform: 'web' | 'ios' | 'android',
): Readonly<{
    decision: PluginReactNativeCompatibilityDecision;
    loadPolicy?: PluginReactNativeLoaderPolicyInput;
    cacheKey?: string;
    cacheIdentity?: PluginReactNativeBundleCacheIdentity;
}> | null {
    const runtime = readRecord(entry?.runtime);
    const decision = readRecord(runtime?.decision);
    if (!runtime || !decision) {
        return null;
    }

    const state = decision.state;
    const reason = decision.reason;
    if (
        (state !== 'load' && state !== 'fallback' && state !== 'disabled' && state !== 'blocked')
        || typeof reason !== 'string'
    ) {
        return null;
    }

    const normalizedDecision = Object.freeze({
        state,
        reason: reason as PluginReactNativeCompatibilityDecision['reason'],
        diagnostics: Object.freeze(readStringArray(decision.diagnostics)),
        ...(readFallbackRef(decision.fallback) ? { fallback: readFallbackRef(decision.fallback) } : {}),
    });
    // A durable crash tombstone never carries executable identity into the
    // renderer, including when an older producer still includes those fields.
    if (state === 'disabled') {
        return Object.freeze({ decision: normalizedDecision });
    }

    const loadPolicy = readRecord(runtime.loadPolicy);
    const source = loadPolicy?.source;
    const cacheKey = runtime.cacheKey;
    const graph = readPluginUiGeneratedArtifactGraph(entry);
    const pluginId = readOptionalString(entry?.pluginId);
    const contributionId = readOptionalString(entry?.contributionId);
    const cacheIdentity = graph?.tier === 'reactNative' && pluginId && contributionId
        ? readPluginUiReactNativeBundleCacheIdentity(runtime.cacheIdentity, {
            pluginId,
            contributionId,
            artifactId: graph.artifactId,
            platform,
        })
        : null;
    return Object.freeze({
        decision: normalizedDecision,
        ...(source === 'installedArtifact'
            ? {
                loadPolicy: Object.freeze({ source }) as PluginReactNativeLoaderPolicyInput,
            }
            : {}),
        ...(typeof cacheKey === 'string' && cacheKey.trim().length > 0 ? { cacheKey } : {}),
        ...(cacheIdentity ? { cacheIdentity } : {}),
    });
}

function readBrowserViewTarget(value: unknown): BrowserViewTargetV1 | null {
    const result = BrowserViewTargetV1Schema.safeParse(value);
    return result.success ? result.data : null;
}

function readSurfaceBrowserTarget(params: Readonly<{
    resourceBrowserTarget?: unknown;
    descriptor: PluginSurfaceHostDescriptor;
}>): BrowserViewTargetV1 | null {
    return readBrowserViewTarget(params.resourceBrowserTarget)
        ?? readBrowserViewTarget(params.descriptor.browserTarget);
}

/**
 * Legacy daemon static-asset previews register a local-service preview under
 * the canonical `plugin-static:<pluginId>:<contributionId>:<sessionId>:<machineId>`
 * id. Only that historical Session-scoped producer may synthesize this target.
 * Generated V2 packaged artifacts use their Artifact lease/cache identity and
 * must never turn a stale `runtimeMode` field into a competing loopback source.
 */
function resolveHostedWebStaticAssetBrowserTarget(params: Readonly<{
    contribution: Readonly<Record<string, unknown>> | null;
    sessionId: string | null | undefined;
    machineId: string | null | undefined;
}>): BrowserViewTargetV1 | null {
    if (params.contribution?.generatedV2 === true) {
        return null;
    }
    const runtimeMode = readRecord(params.contribution?.runtimeMode);
    if (runtimeMode?.kind !== 'installedStaticAssets') {
        return null;
    }
    const pluginId = readOptionalString(params.contribution?.pluginId);
    const contributionId = readOptionalString(params.contribution?.contributionId);
    const sessionId = readOptionalString(params.sessionId);
    const machineId = readOptionalString(params.machineId);
    if (!pluginId || !contributionId || !sessionId || !machineId) {
        return null;
    }
    return {
        kind: 'localServicePreview',
        targetId: buildPluginHostedWebStaticAssetPreviewId({
            pluginId,
            contributionId,
            sessionId,
            machineId,
        }),
        sessionId,
        machineId,
    };
}

/**
 * Resolve the `{ targetKind, resourceScope }` from the already-admitted binding.
 * The UI host never reconstructs this from a legacy placement id or its duplicate
 * descriptor fields: Registry/CLI admission owns the binding and the bound host
 * consumes its exact target for every renderer.
 */
function resolveSurfaceResourceScope(binding: PluginUiSurfaceBindingV1 | null) {
    return resolveResourceScope(binding?.target ?? null);
}

function readRendererBindingId(renderer: Readonly<Record<string, unknown>>): string | null {
    return readOptionalString(renderer.contributionId) ?? null;
}

function resolveHostedWebProjectionMount(params: Readonly<{
    pluginId: string;
    contributionId: unknown;
    entriesById: Readonly<Record<string, unknown>>;
}>): Readonly<{
    contributionId: string;
    contribution: Readonly<Record<string, unknown>> | null;
}> | null {
    const contributionId = resolvePluginUiProjectionContributionId({
        family: 'hostedWeb',
        pluginId: params.pluginId,
        contributionId: params.contributionId,
        entriesById: params.entriesById,
    });
    if (!contributionId) {
        return null;
    }
    return Object.freeze({
        contributionId,
        contribution: readRecord(params.entriesById[contributionId]),
    });
}

const isDisabledPluginSurfaceCurrent = () => false;

const INLINE_LOADING_MARKER_STYLE = { width: 0, height: 0 } as const;

/** A loading state that reserves nothing: only the hidden marker QA and tests key on. */
function PluginSurfaceLoadingMarker(props: Readonly<{ reason: string }>): React.ReactElement {
    return <View testID={`plugin-surface-unavailable-diagnostic-${props.reason}`} accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants" style={INLINE_LOADING_MARKER_STYLE} />;
}

function renderPluginSurfaceUnavailable(
    reasonCode: string,
    action?: SurfaceStateAction,
    state: Extract<PluginSurfacePresentationState, 'loading' | 'unavailable'> = 'unavailable',
    onRetry?: () => void,
    subjectName?: string,
    diagnosticDetail?: string,
    reason?: string,
): React.ReactElement {
    return (
        <PluginSurfaceFallback
            testID="plugin-surface-unavailable"
            state={state}
            reasonCode={reasonCode}
            reason={reason}
            subjectName={subjectName}
            diagnosticDetail={diagnosticDetail}
            action={action}
            onRetry={onRetry}
            accessibilitySemantics="status"
        />
    );
}

/**
 * A targeted child whose inventory is still on its way: the same loading reserve its own host draws next, in the
 * placement's size, so the slot holds still from first paint until the child lands (delta check 38).
 */
function renderTargetedChildPending(): React.ReactElement {
    return renderPluginSurfaceUnavailable('targeted_child_inventory_pending', undefined, 'loading');
}

/**
 * Retain presentation only; the bound controller still admits every operation. A notice is a function of whether
 * a retained surface is on screen: a revalidating page keeps its content and draws no second, page-shaped
 * placeholder above it.
 */
function PluginSurfacePresentation(props: Readonly<{
    lifetime: BoundPluginSurfaceMountLifetime;
    children?: React.ReactElement;
    notice?: (retained: boolean) => React.ReactNode;
}>): React.ReactElement {
    const committed = React.useRef<Readonly<{
        lifetime: BoundPluginSurfaceMountLifetime;
        content: React.ReactElement;
    }> | null>(null);
    React.useLayoutEffect(() => {
        if (props.children && props.lifetime.isCurrent()) {
            committed.current = { lifetime: props.lifetime, content: props.children };
        } else if (committed.current?.lifetime !== props.lifetime || !props.lifetime.isCurrent()) {
            committed.current = null;
        }
    });
    // Account, target and occurrence retirement must still remove private state.
    const retained = committed.current?.lifetime === props.lifetime && props.lifetime.isCurrent()
        ? committed.current.content : null;
    const content = props.children ?? retained;
    return <>{props.notice?.(content !== null)}<React.Fragment key="surface">{content}</React.Fragment></>;
}

/**
 * B is supplied only by the response-local A→B adapter. Its target is the
 * already-resolved physical parent target; it is presentation context only,
 * never a destination binding or a source of B Actions/Resources.
 */
export type PluginSurfaceTargetedMountProps = Readonly<{
    request: TargetedPluginSurfaceMountRequest;
    physicalTarget: PluginSurfaceTarget;
    /** The existing A controller lifetime that B must compose, never replace. */
    parentLifetime: BoundPluginSurfaceMountLifetime;
    /** Exact response-local projection map; never a broad app projection lookup. */
    pluginProjectionById?: Readonly<Record<string, PluginProjectionEntry>> | null;
    /** Exact response-local V2 package/translation facts for B presentation. */
    pluginProjectionV2?: PluginProjectionV2 | null;
    /** Already composed and normalized by this target's acquisition publication. */
    pluginUiProjection: PluginUiProjectionModel | null;
    actionInputSelectionFactsKey: PluginActionInputSelectionSnapshot;
    /** Only the admitted runtime catalog lends Composer attachment authority. */
    runtimeComposerAttachmentsById?: PluginUiProjectionModel['composerAttachmentsById'];
    /** Borrowed currentness for the parent's optional scoped Machine transport. */
    isExecutionOriginCurrent?: BoundPluginSurfaceBinding['isExecutionOriginCurrent'];
}>;

/**
 * The one live Composer arm of the generalized physical surface host. The
 * caller has already paired a host-stamped mount with the daemon's exact
 * current catalog row; this host consumes those facts without selecting a
 * renderer, inventing a destination, or retaining a Composer registry.
 */
export type PluginSurfaceComposerMountProps = Readonly<{
    mount: PluginSurfaceComposerMountBinding;
    /** Existing exact mount/catalog identity; changing it retires this renderer. */
    boundaryResetKey?: string;
    /** The real physical target for generic Resource/context semantics. */
    physicalTarget: PluginSurfaceTarget;
    /** The incumbent Composer scope lifetime; this host only observes it. */
    parentLifetime: BoundPluginSurfaceMountLifetime;
    /** Exact response-local action projection for the admitted generation. */
    pluginProjectionById?: Readonly<Record<string, PluginProjectionEntry>> | null;
    /** Exact current V2 projection for translations/package presentation. */
    pluginProjectionV2?: PluginProjectionV2 | null;
    pluginUiProjection: PluginUiProjectionModel;
    actionInputSelectionFactsKey: PluginActionInputSelectionSnapshot;
    /** Canonical Composer badge shown if the selected renderer cannot mount. */
    fallback?: React.ReactNode;
    /** Optional semantic Composer handlers supplied by the scope owner. */
    binding?: BoundPluginSurfaceBinding;
    /**
     * The current physical renderer lends its established publication sink to
     * the exact Composer document owner when this mount factually installs
     * `watchComposer`.
     */
    setComposerSubscriptionPublisher?: (
        publisher: PluginSurfaceComposerSubscriptionPublisher | undefined,
    ) => void;
}>;

/** One non-destination embedded mount whose placement owns an ephemeral result. */
export type PluginSurfaceEphemeralMountProps = Readonly<{
    mount: PluginSurfaceEphemeralMountBinding;
    boundaryResetKey?: string;
    physicalTarget: PluginSurfaceTarget;
    parentLifetime: BoundPluginSurfaceMountLifetime;
    pluginProjectionById?: Readonly<Record<string, PluginProjectionEntry>> | null;
    pluginProjectionV2?: PluginProjectionV2 | null;
    pluginUiProjection: PluginUiProjectionModel;
    actionInputSelectionFactsKey: PluginActionInputSelectionSnapshot;
    fallback?: React.ReactNode;
    binding?: BoundPluginSurfaceBinding;
}>;

type PluginSurfaceHostDestinationInput = Readonly<{
    descriptor: PluginSurfaceHostDescriptor;
    renderer: Readonly<Record<string, unknown>>;
    targetedMount?: never;
    composerMount?: never;
    ephemeralMount?: never;
}>;

type PluginSurfaceHostTargetedInput = Readonly<{
    descriptor?: never;
    renderer?: never;
    targetedMount: PluginSurfaceTargetedMountProps;
    composerMount?: never;
    ephemeralMount?: never;
}>;

type PluginSurfaceHostComposerInput = Readonly<{
    descriptor?: never;
    renderer?: never;
    targetedMount?: never;
    composerMount: PluginSurfaceComposerMountProps;
    ephemeralMount?: never;
}>;

type PluginSurfaceHostEphemeralInput = Readonly<{
    descriptor?: never;
    renderer?: never;
    targetedMount?: never;
    composerMount?: never;
    ephemeralMount: PluginSurfaceEphemeralMountProps;
}>;

/** Who supplies a contribution's code, as far as a mounted surface can tell one supplier from the next. */
function readPluginCodeSupplier(contribution: unknown): string {
    return readPluginUiContributionOrigin(contribution)?.machineId ?? '';
}

/**
 * The same page in the next web renderer its plugin declares, for a page whose native code belongs to another
 * person's computer. The web pane keeps its own artifact and frame admission.
 */
function resolveNextWebRendererMount(props: PluginSurfaceHostProps): PluginSurfaceHostDestinationInput | null {
    if (!props.descriptor || props.renderer.kind !== 'reactNative') return null;
    const { binding, pluginId } = props.descriptor;
    const chain = binding.rendererChain;
    const next = chain.slice(chain.findIndex(member => member.localId === binding.renderer.localId) + 1).find(member => {
        const entry = resolveHostedWebProjectionMount({ pluginId, contributionId: member.localId,
            entriesById: props.pluginUiProjection?.hostedWebById ?? {} })?.contribution;
        const decision = readRecord(readRecord(entry?.runtime)?.decision);
        return decision?.state === 'render' || decision?.state === 'load' || decision?.reason === 'hosted_web_frame_adapter_unknown';
    });
    if (!next) return null;
    const nextBinding = binding.kind === 'destination'
        ? selectPluginUiDestinationBindingRendererV1(binding, [next.localId])
        : selectPluginUiInlineSurfaceBindingRendererV1(binding, [next.localId]);
    if (!nextBinding) return null;
    const renderer = { kind: 'hostedWeb', contributionId: next.localId };
    return { descriptor: { ...props.descriptor, binding: nextBinding, renderer } as PluginSurfaceHostDescriptor, renderer };
}

/**
 * The one physical plugin-surface mount owner. Beneath an embedded Session presentation it mounts
 * nothing (`PluginSurfaceNestingBoundary`), whichever region asked for the surface.
 */
export function PluginSurfaceHost(props: PluginSurfaceHostProps): React.ReactElement | null {
    const nested = useIsBeneathPluginSurfaceNestingBoundary();
    const enclosingSize = useSurfaceStateCardSize();
    const insideWidgetFrame = useIsWidgetFrameBody();
    const composerRole = props.composerMount?.mount.mount.role;
    const compactComposerSlot = composerRole === 'region'
        || composerRole === 'controlCompact'
        || composerRole === 'attachmentDisplay';
    const inlineContent = props.inlineMount?.presentation === 'content' && !insideWidgetFrame;
    const unsizedEmbeddedContent = enclosingSize === undefined
        && props.targetedMount?.request.mount.mount.presentation === 'content';
    const size = inlineContent || compactComposerSlot || unsizedEmbeddedContent ? 'line' : enclosingSize;
    const supplier = props.descriptor ? `${props.descriptor.id}\u0000${readPluginCodeSupplier(props.descriptor)}` : null;
    // Holds only while this supplier is mounted: once the person installs the plugin, the page opens natively again.
    const [refusedSupplier, setRefusedSupplier] = React.useState<string | null>(null);
    const refused = refusedSupplier !== null && refusedSupplier === supplier;
    const webMount = React.useMemo(() => refused ? resolveNextWebRendererMount(props) : null,
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [refused, props.descriptor, props.renderer, props.pluginUiProjection?.hostedWebById]);
    if (nested) return null;
    return <SurfaceStateSizeProvider size={size}>{webMount
        ? <PluginSurfaceHostMount key="web" {...props} targetedMount={undefined} composerMount={undefined}
            ephemeralMount={undefined} {...webMount} />
        : <PluginSurfaceHostMount key="native" {...props}
            onCodeFromOtherComputer={() => setRefusedSupplier(supplier)} />}</SurfaceStateSizeProvider>;
}

type PluginSurfaceHostProps = React.ComponentProps<typeof PluginSurfaceHostMount>;

function PluginSurfaceHostMount(props: Readonly<(
    PluginSurfaceHostDestinationInput | PluginSurfaceHostTargetedInput | PluginSurfaceHostComposerInput | PluginSurfaceHostEphemeralInput
) & {
    resourceBrowserTarget?: unknown;
    contextualExecutionTarget?: PluginExecutionOriginContextualTarget | null;
    machineId?: string | null;
    serverId?: string | null;
    /** Explicit Settings-route daemon target; `null` intentionally disables origin fallback. */
    daemonSettingsTarget?: ScopedPluginSettingsDaemonTarget | null;
    /** Portable selected-server identity for Account perActiveServer bindings. */
    perActiveServerIdentityId?: string | null;
    isDaemonSettingsTargetCurrent?: (target: ScopedPluginSettingsDaemonTarget) => boolean;
    /** Settings-only availability is independent of this mount's action bridge. */
    settingsScopesEnabled?: Readonly<{ account: boolean; daemon: boolean }>;
    sessionId?: string | null;
    agentId?: string | null;
    /** §3.2: the exact identities this placement owns for its declared target. */
    projectId?: string | null;
    projectContext?: ProjectWidgetAreaContextV1 | null;
    deploymentEnvironment?: PluginSurfaceTargetFacts['deploymentEnvironment'];
    pluginUiProjection?: PluginUiProjectionModel | null;
    localServicePreviewState?: LocalServicePreviewState | null;
    platform?: LocalServicePreviewPlatform;
    /** Runtime-only host observation; never an authored destination field. */
    formFactor?: PluginUiDestinationRuntimeFormFactorV1;
    channel?: PluginUiChannelV1;
    nowMs?: () => number;
    /**
     * §3.1: the extras THIS placement owns — its destination selector and any
     * host-ActionSpec front door it must scope itself. Everything else the mount
     * needs is derived by the bound controller from the facts above; a placement
     * never hands the host a pre-composed API.
     */
    binding?: BoundPluginSurfaceBinding;
    /** EU-5a: the launch input the opener passed for THIS selected placement. */
    launchInput?: PluginUiLaunchInputV1;
    /** The route owner's existing staged open, projected without its private authority. */
    launch?: PluginPageLaunchOpen;
    joinedArtifact?: HostedJoinedArtifact;
    /** Persisted widget egress choice, intersected with the installed renderer ceiling. */
    guestNetworkOverride?: UiSurfaceNetworkRequestV1;
    /** Resolver-stamped ephemeral instance identity; absent for legacy singleton mounts. */
    mountInstanceKey?: PluginUiInstanceKeyV1;
    /** Validated current framed-renderer height; the outer placement owns sizing. */
    onIntrinsicHeightChange?: (height: number) => void;
    /** Route-owned recovery for generic destination unavailability; targeted mounts keep their caller fallback. */
    unavailableAction?: SurfaceStateAction;
    webRecoveryAction?: SurfaceStateAction;
    /**
     * EU-5b: the plugin-local location for a full-page (`app.page`) mount — the
     * remainder of the host-generated route after the page root. Absent at every
     * placement that has no location under it.
     */
    subPath?: PluginUiSubPathV1;
    projectionInteractionEnabled?: boolean;
    /** The containing host's actual current document admission. */
    isHostCurrent?: () => boolean;
    policyContext?: PluginUiPolicyEvaluationContext;
    reactNativeLoaderBackend?: PluginReactNativeLoaderBackend;
    /** Exact host-owned inline placement; admission remains in the Surface Registry. */
    inlineMount?: Readonly<{
        role: PluginUiInlineSurfaceRoleV1;
        presentation: 'content' | 'fill';
    }>;
    /** Content supplied by the opened Review owner, never a new permission decision. */
    reviewContext?: PluginUiReviewContextV1;
    /** This page's native code belongs to another person's computer; the outer host looks for a web renderer. */
    onCodeFromOtherComputer?: () => void;
}>): React.ReactElement | null {
    const router = useRouter();
    const targetedMount = 'targetedMount' in props ? props.targetedMount : undefined;
    const composerMount = 'composerMount' in props ? props.composerMount : undefined;
    const ephemeralMount = 'ephemeralMount' in props ? props.ephemeralMount : undefined;
    const targetedRequest = targetedMount?.request;
    const targetedBinding = targetedRequest?.mount ?? null;
    const composerBinding = composerMount?.mount ?? null;
    const ephemeralBinding = ephemeralMount?.mount ?? null;
    // Resolve an ordinary inline placement before deciding composition depth.
    // Unlike daemon-selected targeted/Composer/ephemeral mounts, an inline
    // placement still owns its descriptor and renderer; it is nevertheless an
    // embedded parent and must not receive a B→C targeted bridge.
    const projectedMountBinding = React.useMemo(
        () => props.descriptor
            ? readPluginSurfaceMountBinding({ descriptor: props.descriptor, renderer: props.renderer! })
            : null,
        [props.descriptor, props.renderer],
    );
    const inlineMountBindingCandidate = props.inlineMount && projectedMountBinding?.kind === 'inline'
        ? projectedMountBinding
        : null;
    const hasEmbeddedRendererMount = targetedBinding !== null || composerBinding !== null || ephemeralBinding !== null;
    // This is the single composition-depth fact: all physical embedded mounts,
    // including valid Agent/session-info inline mounts, are one level deep.
    const hasEmbeddedMount = hasEmbeddedRendererMount || inlineMountBindingCandidate !== null;
    const descriptor = hasEmbeddedRendererMount ? null : props.descriptor;
    const renderer = targetedBinding
        ? targetedBinding.renderer as Readonly<Record<string, unknown>>
        : composerBinding
            ? composerBinding.renderer as Readonly<Record<string, unknown>>
            : ephemeralBinding
                ? ephemeralBinding.renderer as Readonly<Record<string, unknown>>
            : inlineMountBindingCandidate?.renderer ?? props.renderer!;
    // Embedded children keep the daemon's exact contributor selection rather
    // than looking it up in a broad projection. Availability resolves bundled
    // renderer bytes against the app inventory at the shared mount admission.
    const selectedEmbeddedRenderer = targetedBinding?.mount.selectedRenderer
        ?? composerBinding?.catalogEntry.selectedRenderer
        ?? ephemeralBinding?.surface.selectedRenderer
        ?? null;
    const mountedRendererArtifact = selectedEmbeddedRenderer?.artifactProjection
        ? selectedEmbeddedRenderer.artifactProjection as Readonly<Record<string, unknown>>
        : null;
    const mountedPluginId = targetedBinding?.mount.contributor.pluginId
        ?? composerBinding?.mount.contribution.pluginId
        ?? ephemeralBinding?.surface.contribution.pluginId
        ?? descriptor!.pluginId;
    const mountedContributionId = targetedBinding?.mount.contributor.contributionId
        ?? composerBinding?.mount.contribution.localId
        ?? ephemeralBinding?.surface.contribution.localId
        ?? descriptor!.id;
    const mountedSurfaceId = targetedBinding
        ? `targeted:${targetedRequest!.instanceKey}`
        : composerBinding
            ? `composer:${composerBinding.mount.instanceKey}`
            : ephemeralBinding
                ? `ephemeral:${ephemeralBinding.surface.contribution.pluginId}:${ephemeralBinding.surface.contribution.localId}`
            : descriptor!.id;
    const mountedInstanceKey = targetedBinding
        ? targetedRequest!.instanceKey
        : composerBinding
            ? composerBinding.mount.instanceKey
            : ephemeralBinding
                ? `ephemeral:${ephemeralBinding.surface.contribution.pluginId}:${ephemeralBinding.surface.contribution.localId}`
            : props.mountInstanceKey;
    const accountExecutionOrigin = React.useMemo(() => targetedBinding?.mount.accountExecutionOrigin
        ?? (!hasEmbeddedRendererMount ? readPluginUiAccountExecutableOrigin(descriptor) : null),
    [hasEmbeddedRendererMount, descriptor, targetedBinding]);
    const layoutPresented = useLayoutPresentationActive();
    // A cold bundled placement carries the declarative renderer's identity and
    // omits its model. Acquire it only when the surface is presented.
    const needsAccountExecutionDeclaration = !hasEmbeddedRendererMount && accountExecutionOrigin !== null
        && (renderer.kind === 'reactNative' || renderer.kind === 'hostedWeb'
            || (renderer.kind === 'declarative' && renderer.model === undefined));
    const addressed = React.useContext(ScopedPluginUiOriginPublicationContext);
    const availabilityReader = usePluginAccountAvailabilityReader(addressed?.accountLifetime.scope, mountedPluginId, { exact: true, observeOnly: !layoutPresented });
    const [declarationLoad, setDeclarationLoad] = React.useState<Readonly<{
        reader: PluginAccountAvailabilityReader;
        pluginId: string;
        failure: 'plugin_ui_artifact_invalid' | 'artifact_source_unavailable' | null;
    }> | null>(null);
    const [declarationRetry, retryDeclaration] = React.useReducer((revision: number) => revision + 1, 0);
    const declarationAdmission = availabilityReader?.readCurrentAccountExecution(mountedPluginId);
    const declarationPending = declarationAdmission?.kind === 'unavailable'
        && declarationAdmission.code === 'plugin_ui_declaration_pending';
    const shouldLoadAccountDeclaration = layoutPresented && needsAccountExecutionDeclaration && declarationPending;
    React.useEffect(() => {
        if (!availabilityReader || !shouldLoadAccountDeclaration) return;
        let active = true;
        const settle = (failure: NonNullable<typeof declarationLoad>['failure']) => {
            if (active) setDeclarationLoad({ reader: availabilityReader, pluginId: mountedPluginId, failure });
        };
        void availabilityReader.ensureCurrentAccountExecution(mountedPluginId).then(() => settle(null), (error: unknown) => {
            const { outcomeCode } = readPluginSurfaceTransferFailureCodes(error);
            settle(outcomeCode === 'plugin_ui_declaration_invalid' ? 'plugin_ui_artifact_invalid' : 'artifact_source_unavailable');
        });
        return () => { active = false; };
    }, [availabilityReader, declarationRetry, mountedPluginId, shouldLoadAccountDeclaration]);
    // Registry projections are immutable for the lifetime of one render input.
    // Parse that exact input once rather than cloning its normalized binding on
    // every unrelated host render. Object identity is only the React cache key:
    // a replacement descriptor or renderer is always revalidated, while
    // generation/currentness remains owned by the bound controller below.
    const mountBinding = targetedBinding
        ?? composerBinding
        ?? ephemeralBinding
        ?? projectedMountBinding;
    const selectedSurfaceBinding = mountBinding?.kind === 'destination'
        ? mountBinding.destinationBinding
        : mountBinding?.kind === 'inline'
            ? mountBinding.inlineBinding
            : null;
    const selectedInlineBinding = selectedSurfaceBinding?.kind === 'inline'
        ? selectedSurfaceBinding
        : null;
    // Resolve the admitted subject before execution selection so a cold
    // Project checkout can demand its first Machine projection.
    const surfaceScope = React.useMemo(
        () => targetedBinding
            ? Object.freeze({ declared: false as const, reason: 'surface_target_undeclared' as const })
            : composerBinding
                ? resolveResourceScope({ kind: 'session' })
                : ephemeralBinding
                    ? resolveResourceScope({ kind: 'app' })
            : resolveSurfaceResourceScope(selectedSurfaceBinding),
        [composerBinding, ephemeralBinding, selectedSurfaceBinding, targetedBinding],
    );
    const addressedSessionId = targetedMount?.physicalTarget.kind === 'session' ? targetedMount.physicalTarget.sessionId
        : composerMount?.physicalTarget.kind === 'session' ? composerMount.physicalTarget.sessionId
            : surfaceScope.declared && surfaceScope.targetKind === 'session' ? props.sessionId ?? null : null;
    const addressedProjectRef = useProjectAccountWorkspaceRef(surfaceScope.declared && (surfaceScope.targetKind === 'project' || surfaceScope.targetKind === 'services')
        && props.projectContext === undefined ? props.projectId ?? null : null, props.serverId ?? undefined);
    const readProjectContext = useProjectContext({ serverId: props.serverId ?? addressedProjectRef?.serverId ?? '',
        sessionId: addressedSessionId,
        projectRef: addressedSessionId ? undefined : addressedProjectRef, activeCheckout: addressedSessionId ? undefined : addressedProjectRef });
    const suppliedProjectContext = props.projectContext === undefined ? readProjectContext : props.projectContext;
    const projectContext = suppliedProjectContext && (suppliedProjectContext.scope.authority?.isCurrent() ?? true)
        && (!props.serverId || areServerProfileIdentifiersEquivalent(suppliedProjectContext.scope.serverId, props.serverId)) ? suppliedProjectContext : null;
    // F7 — an app-scope projection is a UNION across every eligible online
    // machine, so the CONTRIBUTION carries the machine that produced it. Every
    // effect this mount performs — action dispatch, resource reads, artifact
    // fetches, crash reports, declarative settings — binds to that origin, its
    // generation and its executable authority, so a placement can never be
    // executed against a machine that merely had a newer heartbeat.
    //
    // A single-machine (session/checkout companion/browser/services) projection
    // stamps no origin, and there the mount's own facts remain authoritative.
    // Composition depth does not select execution: ordinary app inline widgets
    // consume the same Account union and Administration owner as app pages.
    // Daemon-selected embedded mounts already carry their exact contextual origin.
    // Account custody belongs to the admitted executable, not its page's
    // subject. A portable Project page has the same Account owner as an app page.
    const accountUnionMount = !hasEmbeddedRendererMount && (accountExecutionOrigin !== null
        || ((selectedSurfaceBinding?.targetKind === 'app' || selectedSurfaceBinding?.targetKind === 'deploymentEnvironment')
            && Array.isArray(descriptor?.hostSupplies)));
    // An app union may first present a Machine declaration, then publish this
    // same destination under Account custody. Loading ending elsewhere cannot
    // admit reads from that interim requester. Availability publishes bundled
    // declarations atomically with its first scoped observation.
    const requesterAccountAdmission = accountUnionMount
        ? declarationAdmission : undefined;
    const accountAcquisitionRefusal = availabilityReader?.readUiProjectionInputs()?.unavailableReasonCode;
    const requesterAccountProjection = accountUnionMount ? availabilityReader?.readAccountUiProjection() : null;
    const requesterAccountEntry = descriptor?.contributionKind === 'settingsPage'
        ? requesterAccountProjection?.settingsPagesById[descriptor.id]
        : descriptor ? requesterAccountProjection?.surfacePlacementsById[descriptor.pagePlacementId ?? descriptor.id] : undefined;
    // Renderer byte selection cannot admit a retained Machine requester while
    // Availability already owns this exact destination under Account custody.
    const expectedRequesterOrigin = React.useMemo(() => readPluginUiAccountExecutableOrigin(requesterAccountEntry),
        [requesterAccountEntry]);
    const requesterAccountObservationLoaded = requesterAccountAdmission !== undefined
        && (requesterAccountAdmission.kind === 'available'
            || (declarationPending && !needsAccountExecutionDeclaration && requesterAccountProjection !== null)
            || (requesterAccountAdmission.code !== 'plugin_ui_declaration_pending'
                && requesterAccountAdmission.code !== 'account_availability_not_loaded'
                && requesterAccountAdmission.code !== 'account_availability_scope_mismatch'));
    const requesterProjectionOriginAdmitted = !accountUnionMount || (requesterAccountObservationLoaded
        && (expectedRequesterOrigin
            ? accountExecutionOrigin !== null
                && accountExecutionOrigin.accountId === expectedRequesterOrigin.accountId
                && areServerProfileIdentifiersEquivalent(accountExecutionOrigin.serverId, expectedRequesterOrigin.serverId)
                && accountExecutionOrigin.custodyId === expectedRequesterOrigin.custodyId
                && pluginSourceCustodyV1Equal(accountExecutionOrigin.sourceCustody, expectedRequesterOrigin.sourceCustody)
            // A loaded absence settles a genuine Machine requester, not a
            // retained Account declaration whose custody was withdrawn.
            : accountExecutionOrigin === null));
    const machineDemand = React.useMemo(() => accountUnionMount && descriptor != null ? readPluginSurfaceMachineDemand({
        pluginId: mountedPluginId, surface: descriptor, projection: props.pluginUiProjection,
        contextualTarget: props.contextualExecutionTarget,
    }) : 'none', [accountUnionMount, descriptor, mountedPluginId, props.contextualExecutionTarget, props.pluginUiProjection]);
    const needsMachineExecution = machineDemand !== 'none';
    const insideWidgetFrame = useIsWidgetFrameBody();
    const widgetPresentation = useWidgetPresentation();
    const widgetGlance = insideWidgetFrame || widgetPresentation !== undefined;
    // Inside a page column that already pads its edge (a Details tab's body), the chip band keeps only the rest.
    const executionOriginBandInsetPx = Math.max(0, HEADER_BAND_HORIZONTAL_PADDING_PX - React.useContext(HappierColumnEdgeContext));
    // A widget is a glance: it offers the plugin-wide Run-on choice only when it reads its own data on a
    // Machine (Channels' conversations). One bound only by its plugin's daemon Actions or contributed sources
    // (My tasks: Account tasks) keeps the automatic choice and leaves choosing to the plugin's page, so an
    // Account-backed glance never says "No machine can run it".
    // An app page draws its Machine chip in its own route controls, an inline placement's host owns its Machine
    // scope, and Details beside its own plugin's side column leaves the chip there; every other placement draws it here.
    const pageOwnsMachineChip = pluginSurfacePageOwnsMachineChip(props.descriptor,
        React.useContext(PluginCompanionOpenedFromContext) !== null, props.inlineMount?.role,
        React.useContext(PluginSideColumnPluginContext));
    const showsExecutionOriginSelector = needsMachineExecution && props.descriptor?.contributionKind === 'surfacePlacement'
        && !pageOwnsMachineChip
        && (!widgetGlance || machineDemand === 'data');
    const widgetOwnsMachineConnection = insideWidgetFrame && (machineDemand !== 'data' || showsExecutionOriginSelector);
    // An input picker opened from an Action form runs on its plugin's Run-on Machine too: when that Machine
    // cannot answer, it offers the same Machine choice as the plugin's pages.
    const ephemeralMachineChoice = ephemeralBinding !== null;
    const pluginExecution = usePluginSurfaceExecutionOrigin({
        pluginId: mountedPluginId, projection: props.pluginUiProjection, entry: descriptor,
        enabled: needsMachineExecution || ephemeralMachineChoice,
        includeMachineCandidates: showsExecutionOriginSelector || ephemeralMachineChoice,
        contextualTarget: props.contextualExecutionTarget,
        surfaceTarget: surfaceScope.declared && (surfaceScope.targetKind === 'project' || surfaceScope.targetKind === 'services')
            ? projectContext?.target : undefined,
    });
    const openFocusedMachinePicker = usePluginMachineExecutionOriginPickerOpener(mountedPluginId);
    const openMachinePicker = pluginExecution.canChooseMachine ? openFocusedMachinePicker : null;
    const pagePicker = usePluginMachineExecutionOriginPagePicker(ephemeralMachineChoice ? mountedPluginId : undefined);
    // Unverified or offline, the recovery is the same: retry, or choose another Machine (lab: nothing is a dead end).
    const selectionOffline = isPluginSurfaceSelectionOffline(pluginExecution.selection);
    // A host-only renderer still has a real mounted caller. Retain only the
    // producer already stamped on this declaration, never elect a Machine for
    // presentation or turn generic executeAction into a daemon requirement.
    const presentationSupply = React.useMemo(() => {
        if (!accountUnionMount || needsMachineExecution || !descriptor) return null;
        const producer = readPluginUiContributionOrigin(descriptor);
        const producerOrigin = producer?.executionOrigin;
        if (!producerOrigin || !descriptor.occurrenceId) return null;
        return readPluginUiContributionSupplies(descriptor).find(supply => supply.executionOrigin
            && supply.occurrenceId === descriptor.occurrenceId
            && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, producerOrigin)) ?? null;
    }, [accountUnionMount, descriptor, needsMachineExecution]);
    // Producer snapshots are immutable; preserve their derived origin between
    // unrelated parent and Availability-only updates.
    const origin = React.useMemo(() => accountUnionMount
        ? needsMachineExecution ? pluginExecution.selectedSupply : presentationSupply
        : descriptor ? readPluginUiContributionOrigin(descriptor) : null,
    [accountUnionMount, descriptor, needsMachineExecution, pluginExecution.selectedSupply, presentationSupply]);
    // The same producer-stamped origin backs both unioned and direct machine
    // projections. A mounted action never reconstructs this ref from UI facts.
    const executionOrigin = React.useMemo(() => targetedBinding?.mount.executionOrigin
        ?? composerBinding?.catalogEntry.executionOrigin
        ?? ephemeralBinding?.surface.executionOrigin
        ?? origin?.executionOrigin
        ?? (!accountUnionMount && descriptor ? readPluginUiProjectionEntryExecutionOrigin(descriptor) : undefined),
    [accountUnionMount, composerBinding, descriptor, ephemeralBinding, origin, targetedBinding]);
    const machineId = (executionOrigin ? getPluginMachineExecutionOriginRef(executionOrigin).machineId : null)
        ?? origin?.machineId
        ?? (needsMachineExecution ? pluginExecution.selection.storedTarget?.machineId : null)
        ?? (accountUnionMount ? null : props.machineId);
    // Administration's refusal, with the one Machine that refused when it is only one.
    const executionSelectionState = needsMachineExecution ? pluginExecution.selection.state : null;
    const refusingMachineIds = React.useMemo(() => executionSelectionState?.kind === 'unavailable'
        ? [...new Set(executionSelectionState.candidates.map(candidate => (
            getPluginMachineExecutionOriginRef(getPluginExecutionOriginCandidateOrigin(candidate)).machineId)))]
        : [], [executionSelectionState]);
    const machineDisplayIds = React.useMemo(() => [
        ...(typeof machineId === 'string' && machineId.trim() ? [machineId] : []),
        ...refusingMachineIds,
    ], [machineId, refusingMachineIds]);
    const machineDisplayNamesById = useMachineDisplayNamesById(machineDisplayIds);
    const machineDisplayName = typeof machineId === 'string'
        ? machineDisplayNamesById[machineId] ?? null
        : null;
    const serverId = hasEmbeddedRendererMount ? props.serverId : origin ? origin.serverId
        : accountUnionMount ? accountExecutionOrigin?.serverId ?? pluginExecution.selection.storedTarget?.serverIdentityId ?? null : props.serverId;
    const { availability: homeMachineAvailability, outage: homeMachineOutage } = useHomeMachineReachability({
        serverId, machineId: machineId ?? (refusingMachineIds.length === 1 ? refusingMachineIds[0] : null),
        enabled: needsMachineExecution,
    });
    const serverIdentityId = origin?.serverIdentityId ?? (serverId ? resolvePortableServerIdentityForRoutingId(serverId) : null);
    const refusingMachineShared = useServerScopedMachine(serverId, refusingMachineIds.length === 1 ? refusingMachineIds[0] : null,
        machine => machine?.isShared === true);
    const installationTarget = executionOrigin ? getPluginMachineExecutionRouting(executionOrigin)
        : (needsMachineExecution ? pluginExecution.selection.storedTarget ?? pluginExecution.selection.projectionTarget : null)
            ?? (machineId && serverIdentityId ? { machineId, serverIdentityId } : null);
    // Account-hosted bytes can present a surface whose work is bound to a Machine.
    const pluginDisabled = availabilityReader?.readCurrentAccountEnablement(mountedPluginId) === false
        || ((needsMachineExecution || (accountExecutionOrigin === null && installationTarget !== null))
            && availabilityReader?.readCurrentMachineEnablement(mountedPluginId, installationTarget) === false);
    // The daemon byte route: the machine this mount reads from. It is
    // transport only; the lease verifies whatever bytes it returns.
    const exactArtifactSource = typeof machineId === 'string' && typeof serverId === 'string'
        ? Object.freeze({ machineId, serverId })
        : null;
    const mountedComposerMediaExecutionTarget = React.useMemo<SessionExecutionTargetV1 | undefined>(() => (
        typeof serverId === 'string' && typeof machineId === 'string'
            ? Object.freeze({ serverId, machineId })
            : undefined
    ), [machineId, serverId]);
    const mountedPluginUiProjection = (
        targetedBinding
            ? targetedMount?.pluginUiProjection ?? null
            : composerBinding
                ? composerMount?.pluginUiProjection ?? null
                : ephemeralBinding
                    ? ephemeralMount?.pluginUiProjection ?? null
                : props.pluginUiProjection ?? null
    );
    const installedPackagesById = mountedPluginUiProjection?.installedPackagesById;
    const projectionInteractionEnabled = selectedEmbeddedRenderer
        ? props.projectionInteractionEnabled !== false
            && selectedEmbeddedRenderer.availability.state === 'available'
        : origin
            ? origin.phase === 'current' && origin.interactionEnabled === true
            // Machine-free Account reads need no execution-origin selection.
            // A machine-backed mount with no admitted origin still fails closed.
            : accountUnionMount && needsMachineExecution ? false : props.projectionInteractionEnabled;
    // The target declaration and Machine presence use the same mounted Account
    // lifetime so the first request sees the same readiness as its declaration.
    const routedAccountBindings = useServerCredentialAccountScopeBindings(!addressed && serverId ? [serverId] : []);
    const activeAccountLifetime = useActiveServerAccountScopeLifetime(!addressed && !serverId);
    const accountLifetime: ActiveServerAccountScopeLifetime | null = addressed ? addressed.accountLifetime : serverId
        ? routedAccountBindings.values().next().value ?? null
        : activeAccountLifetime;
    // Machines that are all off come back by themselves: Retry, never another Machine to add.
    const everyMachineOff = homeMachineAvailability.kind === 'unreachable';
    const missingMachine = useMissingMachineRecovery({
        serverId: accountLifetime?.scope.serverId ?? null,
        missing: needsMachineExecution && homeMachineAvailability.kind === 'empty',
    });
    const machineRecovery = React.useMemo(() => (needsMachineExecution || ephemeralMachineChoice)
        && (pluginExecution.unverified || selectionOffline) ? {
        retry: { label: t('common.retry'), onPress: () => { void pluginExecution.retry().catch(() => {}); } },
        // With every computer off, or no other one, there is nothing to choose.
        ...(openMachinePicker && !everyMachineOff ? { chooseMachine: {
            label: t('settingsPlugins.targetSelection.chooseAnother'), onPress: openMachinePicker,
        } } : {}),
        ...(selectionOffline && homeMachineOutage ? { machineSentence: homeMachineOutage.title ?? homeMachineOutage.sentence } : {}),
    } : null, [ephemeralMachineChoice, everyMachineOff, homeMachineOutage, needsMachineExecution, openMachinePicker, pluginExecution.retry, pluginExecution.unverified, selectionOffline]);
    const daemonInteraction = usePluginSurfaceDaemonInteraction({
        machineId,
        serverId,
        accountLifetime,
    });
    const daemonSettingsInteraction = usePluginSurfaceDaemonInteraction({
        machineId: props.daemonSettingsTarget?.machineId ?? machineId,
    });
    const reactNativeFeatureEnabled = useFeatureEnabled('plugins.ui.reactNativeBundles', {
        scopeKind: 'spawn', serverId: serverId ?? accountLifetime?.scope.serverId ?? '',
    });
    const mountedTargetPluginId = hasEmbeddedRendererMount
        ? null
        : selectedSurfaceBinding?.kind === 'destination'
            ? selectedSurfaceBinding.destination.pluginId
            : selectedSurfaceBinding?.surface.pluginId;
    const mountedTarget = React.useMemo(() => readMountedTarget({
        pluginId: mountedTargetPluginId,
        occurrenceId: accountExecutionOrigin?.custodyId ?? (accountUnionMount
            ? needsMachineExecution ? pluginExecution.selectedSupply?.occurrenceId : presentationSupply?.occurrenceId
            : readOptionalString(descriptor?.occurrenceId)),
    }), [accountExecutionOrigin?.custodyId, accountUnionMount, descriptor?.occurrenceId, mountedTargetPluginId, needsMachineExecution, pluginExecution.selectedSupply?.occurrenceId, presentationSupply?.occurrenceId]);
    // Every current public SurfaceContext carries this target-scoped snapshot;
    // an admitted empty point list is valid, but an absent snapshot is not
    // silently rewritten into a legacy context.
    const mountedTargetSnapshotRequired = mountedTarget !== null;
    // App declarations/Artifacts admit rendering. The optional daemon point
    // inventory admits its capabilities, never the Account page around them.
    const renderRequiresTargetSnapshot = mountedTargetSnapshotRequired && !accountUnionMount;
    // The catalog row says whether the target declares contribution points. A
    // plugin without points has an empty snapshot by definition, so its mount
    // makes no second request.
    const mountedTargetRow = mountedTarget
        ? mountedPluginUiProjection?.installedPackagesById?.[mountedTarget.pluginId]
        : undefined;
    // The Account catalog may retain another installation's package row. Its
    // presentation cannot stamp the selected Machine's mounted caller custody.
    const mountedTargetSourceCustody = accountExecutionOrigin?.sourceCustody ?? (accountUnionMount
        ? (needsMachineExecution ? pluginExecution.selectedSupply : presentationSupply)?.sourceCustody
        : executionOrigin && 'sourceRef' in executionOrigin
            ? executionOrigin.sourceRef.sourceCustody
            : mountedTargetRow?.sourceCustody);
    const mountedTargetDeclaresPoints = mountedTargetRow?.declaresContributionPoints !== false
        || !mountedTargetSourceCustody;
    // Bumping the refresh key re-asks the daemon for this target. It backs the
    // Retry on a transiently failed read and is never advanced on its own.
    const [mountedTargetRefreshKey, setMountedTargetRefreshKey] = React.useState(0);
    const retryMountedTargetProjection = React.useCallback(() => {
        setMountedTargetRefreshKey((current) => current + 1);
    }, []);
    const pointlessTargetedContributions = React.useMemo((): PluginUiTargetedContributionsV1 | null => {
        if (!mountedTarget || mountedTargetDeclaresPoints || !mountedTargetSourceCustody) return null;
        const snapshot: PluginUiTargetedContributionsV1 = {
            target: Object.freeze({
                pluginId: mountedTarget.pluginId,
                occurrenceId: mountedTarget.occurrenceId,
                sourceCustody: mountedTargetSourceCustody,
            }),
            points: [],
        };
        Object.freeze(snapshot.points);
        return Object.freeze(snapshot);
    }, [mountedTarget, mountedTargetDeclaresPoints, mountedTargetSourceCustody]);
    const mountedMachineSupply = needsMachineExecution ? pluginExecution.selectedSupply : presentationSupply;
    const mountedTargetRead = useMountedTargetedContributions({
        accountLifetime,
        accountExecutionOrigin: accountExecutionOrigin ?? undefined,
        machineTarget: accountExecutionOrigin && mountedMachineSupply?.occurrenceId && mountedMachineSupply.sourceCustody
            ? { pluginId: mountedPluginId, occurrenceId: mountedMachineSupply.occurrenceId, sourceCustody: mountedMachineSupply.sourceCustody }
            : null,
        machineId,
        serverId,
        pluginId: mountedTarget?.pluginId ?? mountedPluginId,
        mountedOccurrenceId: mountedTarget?.occurrenceId,
        enabled: mountedTargetSnapshotRequired && (accountExecutionOrigin === null || layoutPresented),
        machineReachable: daemonInteraction.daemonReachable,
        disabledByAvailability: pluginDisabled,
        emptyTargetedContributions: pointlessTargetedContributions,
        pluginUiProjection: mountedPluginUiProjection,
        refreshKey: mountedTargetRefreshKey,
    });
    // The read answers with the daemon's current occurrence. A different tag
    // means the plugin reloaded: the shell projection follows and the mount
    // is rebuilt for the new occurrence instead of failing.
    const currentMountedTargetRead = hasExactMountedTargetedContributions(
        mountedTargetRead.targetedContributions,
        mountedTarget,
    )
        ? mountedTargetRead
        : null;
    const mountedTargetedContributions = pointlessTargetedContributions
        ?? currentMountedTargetRead?.targetedContributions
        ?? null;
    // Embedded catalogs pin the Machine caller and renderer, not Account
    // callees. Join those callees through the same canonical publication as
    // ordinary mounted targets; a daemon occurrence is not Account custody.
    const embeddedAccountAvailability = React.useMemo(() => hasEmbeddedRendererMount && accountLifetime
        ? readPluginAccountAvailability(accountLifetime.scope) : null, [accountLifetime, hasEmbeddedRendererMount]);
    const subscribeEmbeddedAccount = React.useCallback((listener: () => void) => {
        const notify = () => queueMicrotask(listener);
        const unsubscribe = embeddedAccountAvailability?.subscribe(notify);
        const retirement = embeddedAccountAvailability ? accountLifetime?.onRetire(notify) : null;
        return () => { unsubscribe?.(); retirement?.dispose(); };
    }, [accountLifetime, embeddedAccountAvailability]);
    const readEmbeddedAccount = React.useCallback(() => accountLifetime?.isCurrent()
        ? embeddedAccountAvailability?.readAccountUiProjection() ?? null : null,
    [accountLifetime, embeddedAccountAvailability]);
    const embeddedAccountProjection = React.useSyncExternalStore(subscribeEmbeddedAccount, readEmbeddedAccount, readEmbeddedAccount);
    const embeddedInstalledPublication = React.useMemo(() => createInstalledPluginUiProjectionPublication(), [accountLifetime]);
    // Machine Action and SurfaceContext text still belong to this exact source,
    // independently of another replica's aggregate presentation declarations.
    const mountedPresentationUiProjection = React.useMemo(() => currentMountedTargetRead
        ? currentMountedTargetRead.pluginUiProjection
        : hasEmbeddedRendererMount
            ? embeddedInstalledPublication.publish(embeddedAccountProjection ? [embeddedAccountProjection] : [], mountedPluginUiProjection)
        : mountedPluginUiProjection,
    [currentMountedTargetRead, embeddedAccountProjection, embeddedInstalledPublication, hasEmbeddedRendererMount, mountedPluginUiProjection]);
    // One target publication pairs its points and prepared children with the
    // exact selected Action facts; whole-Machine discovery is not a prerequisite.
    const mountedMachineInputs = mountedTargetedContributions !== null
        ? currentMountedTargetRead?.projectionInputs ?? null
        : null;
    const mountedTargetReady = mountedTargetedContributions !== null
        && currentMountedTargetRead?.phase === 'ready';
    // Publish each positive loading prerequisite used by the controller's
    // existing Machine gate. Account reads and surface activity remain
    // independent of these Machine facts.
    const machinePrerequisitesPending = isPluginSurfaceMachineConnectionPending({
        needsMachineExecution, executionLoading: pluginExecution.loading,
        targetReadRequired: mountedTargetSnapshotRequired, targetReadReady: mountedTargetReady,
        targetReadLoading: mountedTargetRead.phase === 'loading', machineId,
    });
    // A failed target read is classified once per render; the daemon presentation, the targeted child and this
    // mount's own target fallback all consume this one result (round-11 P3 #3).
    const mountedTargetFallback = mountedTargetRead.phase === 'failed'
        ? resolveMountedTargetProjectionFallback(mountedTargetRead) : null;
    const mountedTargetRetryable = isRetryableMountedTargetFailure(mountedTargetRead);
    const daemonConnectionFailure = mountedTargetFallback?.state === 'unavailable'
        ? { code: mountedTargetRead.failure?.reason === 'timeout' ? 'timeout' as const : 'unavailable' as const,
            reasonCode: mountedTargetFallback.reasonCode }
        : undefined;
    // A fresh process whose machine has no reachable daemon can still mount the
    // destination it last confirmed, because the retained presentation slice it
    // booted from carries the target admission that accompanied it. This is the
    // same last-confirmed custody the projection itself was restored from —
    // read-only by construction, since `daemonReachable` being false is exactly
    // what withholds every daemon-owned method from this mount. The moment a
    // daemon answers, the live snapshot above supersedes it.
    const retainedOfflineTargetedContributions = React.useMemo(() => (
        !hasEmbeddedRendererMount
        && mountedTarget
        && !daemonInteraction.daemonReachable
        && machineId
        && accountLifetime?.isCurrent() === true
            ? readPluginUiProjectionTargetedAdmissionSnapshot({
                scope: accountLifetime.scope,
                targetKey: pluginUiProjectionAdmissionTargetKey({ serverId, machineId }),
                machineId,
                target: mountedTarget,
            })
            : null
    ), [
        accountLifetime,
        daemonInteraction.daemonReachable,
        hasEmbeddedRendererMount,
        machineId,
        mountedTarget,
        serverId,
    ]);
    const targetedContributions = targetedBinding
        ? targetedBinding.mount.contributorTargetedContributions
        : composerBinding
            ? composerBinding.catalogEntry.contributorTargetedContributions
            : ephemeralBinding
                ? ephemeralBinding.surface.contributorTargetedContributions
            : mountedTargetedContributions
                ?? retainedOfflineTargetedContributions
                ?? null;
    const preparedTargetedSurfaceMounts = !hasEmbeddedMount
        ? pointlessTargetedContributions
            ? EMPTY_PREPARED_TARGETED_SURFACE_MOUNTS
            : hasExactMountedTargetedSurfaceMounts(
                currentMountedTargetRead?.preparedTargetedSurfaceMounts ?? undefined,
                mountedTarget,
            )
                ? currentMountedTargetRead?.preparedTargetedSurfaceMounts ?? undefined
                : undefined
        : undefined;
    // Dynamic declarative Resources are normalized in UI, but their target
    // inventory is still the exact same target-scoped daemon response that
    // supplied the parent context. Do not issue a second lookup or invent a
    // renderer/input-schema inventory from broad projections.
    const declarativeTargetedSurfaceInventory = React.useMemo(
        () => preparedTargetedSurfaceMounts !== undefined
            ? projectDeclarativeTargetedSurfaceInventory(preparedTargetedSurfaceMounts)
            : undefined,
        [preparedTargetedSurfaceMounts],
    );
    // A unioned contribution's origin is the exact producer authority. Unlike
    // a host-level projection action decision, a false origin fact says that
    // this contribution is no longer current at its owning daemon, so even a
    // Settings read must not target it.
    const originInteractionCurrent = selectedEmbeddedRenderer
        ? selectedEmbeddedRenderer.availability.state === 'available'
        : origin ? origin.phase === 'current' && origin.interactionEnabled === true : true;
    // §3.2 exact target: Registry/CLI owns the declared target through the
    // selected binding; this host supplies only the current destination facts.
    // Both React Native and hosted-web mounts consume this one resolution.
    const declaredBrowserTarget = descriptor
        ? readSurfaceBrowserTarget({
            resourceBrowserTarget: props.resourceBrowserTarget,
            descriptor,
        })
        : null;
    const declaredBrowserTargetUrl = declaredBrowserTarget?.kind === 'externalUrl'
        ? declaredBrowserTarget.url
        : null;
    const surfaceTargetKind = surfaceScope.declared ? surfaceScope.targetKind : null;
    const enclosingDestinationNavigation = usePluginSurfaceDestinationNavigationBinding();
    // Addressed record facts are independent of the selected plugin execution origin.
    // Subscribe only to the installation scalar; presence/daemon changes do not republish context.
    const addressedCheckout = projectContext?.target?.checkout;
    const addressedInstallationId = useServerScopedMachine(addressedCheckout?.serverId ?? props.serverId,
        surfaceTargetKind === 'machine' ? props.machineId
            : surfaceTargetKind === 'services' || surfaceTargetKind === 'project' || surfaceTargetKind === 'session'
                ? addressedCheckout?.machineId ?? props.machineId : null,
        React.useCallback((machine: Machine | null) => machine && !machine.revokedAt && !machine.replacedByMachineId
            ? machine.installationId ?? null : null, []));
    const sessionTarget = usePluginSessionSurfaceTarget({
        sessionId: addressedSessionId, serverId, agentId: props.agentId, authority: accountLifetime,
        project: projectContext?.target, installationId: addressedInstallationId,
    });
    const readAddressedHomeId = React.useCallback(() => surfaceTargetKind === 'machine' && props.serverId
        ? getServerProfileById(props.serverId)?.serverIdentityId ?? null : null, [surfaceTargetKind, props.serverId]);
    const addressedHomeId = React.useSyncExternalStore(React.useCallback((listener: () => void) => surfaceTargetKind === 'machine'
        ? subscribeServerProfiles(listener) : () => {}, [surfaceTargetKind]), readAddressedHomeId, readAddressedHomeId);
    const surfaceTargetResolution = React.useMemo(() => resolvePluginSurfaceTarget({
        targetKind: surfaceTargetKind,
        serverId: props.serverId,
        machineId: props.machineId,
        homeId: addressedHomeId,
        installationId: addressedInstallationId,
        sessionId: props.sessionId,
        agentId: props.agentId,
        session: sessionTarget,
        project: projectContext?.target,
        deploymentEnvironment: props.deploymentEnvironment,
        browserTarget: declaredBrowserTarget,
    }), [
        declaredBrowserTarget?.kind,
        declaredBrowserTarget?.targetId,
        declaredBrowserTargetUrl,
        addressedHomeId,
        addressedInstallationId,
        props.agentId,
        sessionTarget,
        projectContext?.target,
        props.deploymentEnvironment,
        props.serverId,
        props.machineId,
        props.sessionId,
        surfaceTargetKind,
    ]);
    const resolvedSurfaceTarget: PluginSurfaceTargetResolution = targetedMount
        ? Object.freeze({ resolved: true as const, target: targetedMount.physicalTarget.kind === 'session' && sessionTarget ? sessionTarget : targetedMount.physicalTarget })
        : composerMount
            ? Object.freeze({ resolved: true as const, target: composerMount.physicalTarget.kind === 'session' && sessionTarget ? sessionTarget : composerMount.physicalTarget })
            : ephemeralMount
                ? Object.freeze({ resolved: true as const, target: ephemeralMount.physicalTarget })
        : surfaceTargetResolution;
    // Both rendering and Resources consume one frozen launch snapshot. A File
    // selection names its mounted checkout through the host's resolved target.
    const rawLaunchInput = props.launch === undefined ? props.launchInput : props.launch.input;
    const stagedWorkspaceFile = props.binding?.openableWorkspaceFile;
    const stagedWorkspaceFileTarget = stagedWorkspaceFile && resolvedSurfaceTarget.resolved ? resolvedSurfaceTarget.target : undefined;
    const stagedWorkspaceFileAccount = stagedWorkspaceFile ? accountLifetime?.scope : undefined;
    const ordinaryLaunchInput = React.useMemo(() => {
        if (stagedWorkspaceFile) {
            return readMountedWorkspaceFileViewerLaunch({
                target: stagedWorkspaceFileTarget,
                account: stagedWorkspaceFileAccount,
                file: stagedWorkspaceFile,
            });
        }
        return rawLaunchInput === undefined ? undefined
            : cloneStrictPluginJsonValue(rawLaunchInput, 'surface.launchInput') as PluginUiLaunchInputV1;
    }, [rawLaunchInput, stagedWorkspaceFile, stagedWorkspaceFileAccount, stagedWorkspaceFileTarget]);
    const ordinaryLaunch = React.useMemo<RenderContext['launch']>(() => props.launch === undefined ? undefined
        : Object.freeze({ kind: 'explicit', ...(ordinaryLaunchInput === undefined ? {} : { input: ordinaryLaunchInput }) }),
    [ordinaryLaunchInput, props.launch]);
    const surfacePlatform = props.platform ?? 'web';
    const surfaceEnvironment = usePluginSurfaceEnvironment(surfacePlatform);
    const reviewContext = props.reviewContext ?? surfaceEnvironment.openedFrom?.review;
    const ownsAppPageResourceKey = !hasEmbeddedRendererMount && mountedInstanceKey === undefined
        && projectedMountBinding?.kind === 'destination' && projectedMountBinding.destinationBinding.container === 'appPage';
    // Singleton navigation does not imply a single live App page across clients.
    const appPageResourceKey = React.useMemo(() => ownsAppPageResourceKey ? randomUUID() : undefined, [ownsAppPageResourceKey]);
    const ordinaryResourceContext = React.useMemo(() => {
        if (!resolvedSurfaceTarget.resolved) return undefined;
        const target = resolvedSurfaceTarget.target;
        const binding = projectedMountBinding?.kind === 'destination' ? projectedMountBinding.destinationBinding : null;
        if (!hasEmbeddedRendererMount && (binding?.container === 'rightSidebarTab' || binding?.container === 'appPage')) {
            const context = resolvePluginSidebarResourceContext({ binding, sessionId: props.sessionId ?? undefined, target,
                mountInstanceKey: mountedInstanceKey ?? appPageResourceKey, launchInput: ordinaryLaunchInput });
            return context ? Object.freeze({ ...context,
                ...(reviewContext ? { review: reviewContext } : {}) }) : undefined;
        }
        return Object.freeze({ kind: 'surface' as const, mountInstanceKey: mountedInstanceKey ?? mountedSurfaceId,
            launchInput: ordinaryLaunchInput ?? null, target,
            ...(reviewContext ? { review: reviewContext } : {}) });
    }, [appPageResourceKey, hasEmbeddedRendererMount, mountedInstanceKey, mountedSurfaceId, ordinaryLaunchInput,
        projectedMountBinding, resolvedSurfaceTarget, reviewContext, props.sessionId]);
    const surfaceTargetAuthorityKey = resolvedSurfaceTarget.resolved
        ? getPluginSurfaceTargetAuthorityKey(resolvedSurfaceTarget.target)
        : null;
    const surfaceLocale = getPreferredLanguage();
    const surfaceContributorPluginIds = React.useMemo(() => targetedContributions?.points.flatMap((point) => (
        point.protocols.flatMap((protocol) => (
            protocol.contributions.map((contribution) => contribution.contributor.pluginId)
        ))
    )), [targetedContributions]);
    const loadedSurfaceTranslations = usePluginUiTranslationBundle({
            projection: mountedPresentationUiProjection,
            pluginId: mountedPluginId,
            locale: surfaceLocale,
            contributorPluginIds: surfaceContributorPluginIds,
    });
    const surfaceTranslations = React.useMemo(() => Object.freeze({
        ...loadedSurfaceTranslations,
        // Framework-owned chrome is projected after author strings so a plugin
        // cannot replace a fixed host action by declaring the same key.
        ...resolvePluginUiFrameworkTranslations(),
    }), [loadedSurfaceTranslations, surfaceLocale]);
    const declarativePresentationEnvironment = React.useMemo(
        () => projectHappierUiEnvironment({
            ...surfaceEnvironment,
            translations: surfaceTranslations,
        }),
        [surfaceEnvironment, surfaceTranslations],
    );
    // Read the surrounding route/tab eligibility exactly once at the generalized
    // physical mount, then lend the fact to every renderer interaction boundary.
    const presentationFocusEligible = usePluginSurfaceFocusEligibility();
    const inheritedCurrentUiContextFocusEligible = useCurrentUiContextMountEligibility();
    // A targeted B is a physical presentation child of its parent A. It may
    // inherit ordinary focus, but that inherited root fact must not make it a
    // second semantic-current publisher alongside the selected page mount.
    const currentUiContextFocusEligible = inheritedCurrentUiContextFocusEligible && targetedBinding === null;
    const currentUiContextMountLifecycleActive = useCurrentUiContextMountLifecycleActive();
    const currentUiContextMountPublisher = useCurrentUiContextMountPublisher();
    const currentUiContextReader = useOptionalCurrentUiContextReader();
    const surfaceChannel = props.channel ?? 'internal';
    const observedDeviceType = useDeviceType();
    // Runtime form-factor admission is reactive at this one physical mount: an
    // explicit host prop wins, otherwise the existing device-type hook re-admits
    // the binding when the physical form factor changes (rotation, split view,
    // window move). Adapters never subscribe; they consume the resolved fact.
    const runtimeFormFactor = props.formFactor ?? resolvePluginUiRuntimeFormFactor({
        deviceType: observedDeviceType,
    });
    // The Registry-normalized binding is the sole platform admission fact. A
    // conservative producer subset must not be widened back to the slot's
    // current default by this mount.
    const surfacePlatformSupported = selectedEmbeddedRenderer
        ? selectedEmbeddedRenderer.availability.state === 'available'
        : selectedSurfaceBinding
        ? isPluginUiSurfaceBindingAdmittedAtRuntimeV1({
            binding: selectedSurfaceBinding,
            platform: surfacePlatform,
            formFactor: runtimeFormFactor,
            hostPurpose: readPluginSurfaceFileViewerHostPurpose(props.binding),
        })
        : false;
    // Resource admission is a fact of the exact selected surface member. Do not
    // let a renderer contribution or a sibling replica grant it. All ordinary
    // destinations and inline mounts consume their own selected producer fact.
    const resourceCapability = targetedBinding
        ? targetedBinding.mount.resourceCapability
        : composerBinding
            ? composerBinding.catalogEntry.resourceCapability
            : ephemeralBinding
                ? ephemeralBinding.surface.resourceCapability
        : selectedSurfaceBinding
        ? accountExecutionOrigin
            ? pluginExecution.selectedSupply?.resourceCapability
            : readSelectedPluginUiResourceCapability(descriptor)
        : undefined;
    const pluginRetired = pluginDisabled || mountedTargetRead.recoveringOccurrence === true;
    const accountLocalInteractionEnabled = !pluginRetired && accountLifetime?.isCurrent() === true;
    // The Availability projection rematerializes an equivalent bound reader on
    // every AccountChange. A reader remains live for its bound Account scope,
    // so that update must not replace this mount's client (and reset its
    // Data-owned pager); a retirement/new Account lifetime does recreate it.
    const availabilityReaderRef = React.useRef(availabilityReader);
    availabilityReaderRef.current = availabilityReader;
    const hasAvailabilityReader = availabilityReader !== null;
    // Client construction alone is not a renderer admission fact: every active
    // Account exposes the bound reader. Availability remains the one owner of
    // whether this exact current release admits Account Data; it leaks neither
    // Collection/declaration details nor mutation authority.
    const currentAccountDataCapability = availabilityReader?.readCurrentAccountDataCapability({
        pluginId: mountedPluginId,
    });
    const accountDataRendererEligible = currentAccountDataCapability?.kind === 'available';
    const supplyMachineIds = React.useMemo(() => machineId || !descriptor ? undefined
        : readPluginUiContributionSupplies(descriptor).map(supply => supply.machineId), [descriptor, machineId]);
    // Account data belongs to the person's own installation. A page that another person's computer
    // wrote gets no client; the Machine row says whose computer it is.
    const pageCodeForeign = useServerScopedMachine(accountLifetime?.scope.serverId, machineId, () => isMountedPluginPageForeign({
        ...(accountExecutionOrigin ? { accountExecutionOrigin } : {}), machineId, supplyMachineIds, pluginId: mountedPluginId, accountLifetime,
        ...(renderer.kind === 'reactNative' || renderer.kind === 'hostedWeb' ? { rendererKind: renderer.kind } as const : {}),
    }));
    // One client belongs to this mounted plugin, its captured Account
    // lifetime and its current Account Data admission. It is only a thin
    // adapter over the Data owner: no UI cache, query planner, cursor, watcher,
    // or competing Account epoch lives here. An admission transition (a cold
    // start that mounted before Availability loaded, or a first claim) hands
    // the surface a new client, because that identity change is the one signal
    // a consumer that read on mount has to read again; an operation refused
    // before admission would otherwise stay refused until a manual retry.
    const mountedPluginUiDataClient = React.useMemo(
        () => {
            const reader = availabilityReaderRef.current;
            return accountLifetime && reader && !pageCodeForeign
                ? createPluginUiDataClient({
                    pluginId: mountedPluginId,
                    accountLifetime,
                    readAvailability: () => availabilityReaderRef.current ?? reader,
                })
                : null;
        },
        [accountLifetime, mountedPluginId, hasAvailabilityReader, accountDataRendererEligible, pageCodeForeign],
    );
    // The hosted frame gets the same mounted, Account-lifetime-bound Data
    // client as the declarative and React Native consumers. Its framed
    // lifecycle owns request/cancel/currentness; Data remains the only owner
    // of queries, cursors, snapshots, and Account retirement.
    const hostedArtifactBinary = React.useMemo(() => accountLifetime && renderer.kind === 'hostedWeb'
        ? createHostedWebArtifactBinary({
            accountLifetime,
            pluginId: mountedPluginId,
            joinedArtifact: props.joinedArtifact,
        }) : undefined, [accountLifetime, mountedPluginId, mountedSurfaceId, props.joinedArtifact, props.mountInstanceKey, renderer.kind]);
    const createMountedHostedWebAccountDataBridge = React.useMemo(
        () => mountedPluginUiDataClient
            ? ({ publish }: Readonly<{ publish: Parameters<typeof createHostedWebAccountDataBridge>[0]['publish'] }>) => (
                createHostedWebAccountDataBridge({
                    dataClient: mountedPluginUiDataClient,
                    artifactBinary: hostedArtifactBinary?.mount(),
                    publish,
                })
            )
            : undefined,
        [mountedPluginUiDataClient, hostedArtifactBinary],
    );
    // A renderer whose current release admits Account Data remains usable
    // through a daemon outage: Collection reads/CAS and Account KV keep their
    // own scoped currentness and transport authority. Client construction is
    // not itself admission; the current release must carry an exact Collection
    // contract or required storage.account declaration. The controller
    // separately owns the factual daemon-backed Action/Resource method set.
    const localControllerInteractionEnabled = accountLocalInteractionEnabled
        && (accountUnionMount || (projectionInteractionEnabled !== false && originInteractionCurrent));
    const rendererInteractionEnabled = localControllerInteractionEnabled
        && (
            accountUnionMount || accountDataRendererEligible
            || (daemonInteraction.hasAddressedMachine
                ? daemonInteraction.daemonReachable
                : daemonInteraction.endpointOnline)
        );
    const daemonOwnedInteractionEnabled = localControllerInteractionEnabled
        && projectionInteractionEnabled !== false && originInteractionCurrent
        && daemonInteraction.daemonReachable;
    // Projection admission controls controller-owned Actions/Resources, but a
    // declared daemon settings target remains readable while its transport is
    // reachable. Keep that factual transport gate separate so Settings does
    // not accidentally inherit an unrelated presentation/action decision.
    const daemonSettingsInteractionEnabled = accountLocalInteractionEnabled
        && originInteractionCurrent
        && daemonSettingsInteraction.daemonReachable;
    // Account data/settings own their own currentness through this same
    // lifetime, while daemon settings/actions must also observe daemon
    // reachability. Do the intersection here at the one mounted host rather
    // than letting individual declarative consumers invent local offline rules.
    const declarativeSettingsScopesEnabled = React.useMemo(() => Object.freeze({
        account: accountLocalInteractionEnabled && (props.settingsScopesEnabled?.account ?? true),
        daemon: daemonSettingsInteractionEnabled && (props.settingsScopesEnabled?.daemon ?? true),
    }), [
        accountLocalInteractionEnabled,
        daemonSettingsInteractionEnabled,
        props.settingsScopesEnabled?.account,
        props.settingsScopesEnabled?.daemon,
    ]);
    // §3.1: ONE bound controller owns this mount's host-API semantics. Every
    // placement reaches it through the facts above — no placement composes
    // handlers, and none is left with a handler-less API it cannot serve.
    const composerResourceContext = composerMount?.physicalTarget.kind === 'session'
        ? Object.freeze({ kind: 'session' as const, sessionId: composerMount.physicalTarget.sessionId })
        : undefined;
    const composerSessionId = composerMount?.physicalTarget.kind === 'session'
        ? composerMount.physicalTarget.sessionId
        : props.sessionId;
    const baseControllerFacts: BoundPluginSurfaceFacts = targetedBinding
        ? createTargetedPluginSurfaceBoundFacts({
            request: targetedRequest!,
            machineId,
            serverId,
            sessionId: props.sessionId,
            targetAuthorityKey: surfaceTargetAuthorityKey,
            platform: surfacePlatform,
            channel: surfaceChannel,
            pluginProjectionById: targetedMount?.pluginProjectionById ?? null,
            pluginUiProjection: mountedPresentationUiProjection,
            accountLifetime,
            parentLifetime: targetedMount?.parentLifetime ?? null,
            interactionEnabled: localControllerInteractionEnabled && surfacePlatformSupported,
            daemonInteractionEnabled: daemonOwnedInteractionEnabled
                && surfacePlatformSupported,
        })
        : composerBinding
            ? Object.freeze({
                pluginId: composerBinding.mount.contribution.pluginId,
                contributionId: composerBinding.mount.contribution.localId,
                surfaceId: mountedSurfaceId,
                sessionId: composerSessionId,
                targetAuthorityKey: surfaceTargetAuthorityKey,
                placement: 'composerSurface' as const,
                platform: surfacePlatform,
                channel: surfaceChannel,
                resourceScope: surfaceScope.declared ? surfaceScope.resourceScope : [],
                machineId,
                serverId,
                occurrenceId: composerBinding.mount.occurrenceId,
                executionOrigin,
                resourceCapability,
                ...(composerResourceContext === undefined ? {} : { resourceContext: composerResourceContext }),
                pluginProjectionById: composerMount?.pluginProjectionById ?? null,
                pluginUiProjection: mountedPresentationUiProjection,
                targetedContributions: composerBinding.catalogEntry.contributorTargetedContributions,
                accountLifetime,
                parentLifetime: composerMount?.parentLifetime ?? null,
                mountInstanceKey: composerBinding.mount.instanceKey,
                interactionEnabled: localControllerInteractionEnabled && surfacePlatformSupported,
                daemonInteractionEnabled: daemonOwnedInteractionEnabled
                    && surfacePlatformSupported,
            })
        : ephemeralBinding
            ? Object.freeze({
                pluginId: ephemeralBinding.surface.contribution.pluginId,
                contributionId: ephemeralBinding.surface.contribution.localId,
                surfaceId: mountedSurfaceId,
                sessionId: props.sessionId,
                targetAuthorityKey: surfaceTargetAuthorityKey,
                placement: 'ephemeralSurface' as const,
                platform: surfacePlatform,
                channel: surfaceChannel,
                resourceScope: surfaceScope.declared ? surfaceScope.resourceScope : [],
                machineId,
                serverId,
                occurrenceId: ephemeralBinding.surface.occurrenceId,
                executionOrigin,
                resourceCapability,
                pluginProjectionById: ephemeralMount?.pluginProjectionById ?? null,
                pluginUiProjection: mountedPresentationUiProjection,
                targetedContributions: ephemeralBinding.surface.contributorTargetedContributions,
                accountLifetime,
                parentLifetime: ephemeralMount?.parentLifetime ?? null,
                mountInstanceKey: mountedInstanceKey,
                interactionEnabled: localControllerInteractionEnabled && surfacePlatformSupported,
                daemonInteractionEnabled: daemonOwnedInteractionEnabled
                    && surfacePlatformSupported,
            })
        : Object.freeze({
            pluginId: mountedPluginId,
            contributionId: selectedSurfaceBinding?.kind === 'destination'
                ? selectedSurfaceBinding.destination.localId
                : selectedSurfaceBinding?.surface.localId ?? mountedContributionId,
            surfaceId: mountedSurfaceId,
            sessionId: props.sessionId,
            targetAuthorityKey: surfaceTargetAuthorityKey,
            placement: selectedSurfaceBinding?.surfaceContextPlacement ?? 'unknown',
            platform: surfacePlatform,
            channel: surfaceChannel,
            resourceScope: surfaceScope.declared ? surfaceScope.resourceScope : [],
            machineId,
            machineDisplayName,
            ...(needsMachineExecution ? { homeMachineAvailability, homeMachineOutage } : {}),
            pluginDisplayName: resolveInstalledPluginText(mountedPluginId, 'displayName', installedPackagesById?.[mountedPluginId]?.displayName) ?? null,
            serverId,
            occurrenceId: accountExecutionOrigin?.custodyId ?? mountedTarget?.occurrenceId ?? null,
            daemonOccurrenceId: accountUnionMount
                ? (needsMachineExecution ? pluginExecution.selectedSupply : presentationSupply)?.occurrenceId
                : undefined,
            ...(accountExecutionOrigin ? { accountExecutionOrigin } : {}),
            ...(supplyMachineIds ? { supplyMachineIds } : {}),
            executionOrigin,
            resourceCapability,
            ...(ordinaryResourceContext ? { resourceContext: ordinaryResourceContext } : {}),
            pluginProjectionById: mountedMachineInputs?.pluginProjectionById ?? null,
            pluginUiProjection: mountedPresentationUiProjection,
            targetedContributions,
            accountLifetime,
            mountInstanceKey: mountedInstanceKey,
            isHostCurrent: props.isHostCurrent,
            interactionEnabled: localControllerInteractionEnabled && surfacePlatformSupported,
            daemonInteractionEnabled: daemonOwnedInteractionEnabled
                && surfacePlatformSupported,
        });
    // Resolve Actions from the same scoped publication as the controller: exact
    // Machine sources plus independently admitted Account callees. A different
    // plugin's app-wide Run-on selection cannot replace this mount's source.
    const mountedProjectedActions = baseControllerFacts.pluginUiProjection?.actionsById;
    const resolveContributedAction = React.useMemo(
        () => createPluginUiProjectedActionResolver(mountedProjectedActions),
        [mountedProjectedActions],
    );
    const publishedActionSelection = targetedMount?.actionInputSelectionFactsKey
        ?? composerMount?.actionInputSelectionFactsKey
        ?? ephemeralMount?.actionInputSelectionFactsKey
        ?? currentMountedTargetRead?.actionInputSelectionFactsKey;
    const matchingSelectionTarget = baseControllerFacts.targetedContributions?.target.pluginId === baseControllerFacts.pluginId;
    const hasSelectionProjection = baseControllerFacts.pluginProjectionById !== undefined && baseControllerFacts.pluginProjectionById !== null;
    if (!publishedActionSelection && hasSelectionProjection && matchingSelectionTarget
        && baseControllerFacts.targetedContributions!.points.length > 0) {
        throw new Error('Mounted Action selection facts were not published by their source');
    }
    const actionInputSelectionFactsKey = publishedActionSelection ?? readPluginActionInputSelectionPresenceSnapshot({
        hasPluginProjection: hasSelectionProjection, hasTargetedContributions: matchingSelectionTarget,
    });
    const appShellPluginUiProjection = useAppShellPluginUiProjectionSubscription();
    // The controller matches current Account scopes. The routed credential
    // lifetime here is intentionally distinct from AppShell's active lifetime.
    const readClientExecutableAdmission = React.useCallback(() => {
        const value = appShellPluginUiProjection.getSnapshot();
        return {
            projection: value.pluginUiProjection,
            mountedActionProjections: value.mountedActionProjections,
            platform: resolvePluginUiClientExecutablePlatform(),
            activation: value.clientExecutableActivation,
            accountLifetime: value.accountLifetime,
        };
    }, [appShellPluginUiProjection]);
    const subscribeClientExecutableAdmission = appShellPluginUiProjection.subscribe;
    const contextualTargetRefusal = needsMachineExecution ? pluginExecution.selection.contextualTargetRefusal : undefined;
    // A points-free mount follows the selected supplier's Resource section.
    // Its separate mounted-Action reply does not answer Resource coverage.
    const pointsFreeResourceOccurrence = pointlessTargetedContributions
        ? mountedMachineSupply?.occurrenceId ?? (!accountUnionMount ? mountedTarget?.occurrenceId : undefined)
        : undefined;
    const pointsFreeResourceProjection = accountUnionMount ? pluginExecution.machineProjection : mountedPluginUiProjection;
    const pointsFreeResourceDeclarations = React.useMemo(() => pointsFreeResourceOccurrence
        ? readCompletePluginUiResourceDeclarations(pointsFreeResourceProjection, baseControllerFacts.pluginId, pointsFreeResourceOccurrence)
        : undefined, [baseControllerFacts.pluginId, pointsFreeResourceOccurrence, pointsFreeResourceProjection]);
    const controllerFacts = Object.freeze({
        ...baseControllerFacts,
        isHostCurrent: pluginRetired ? isDisabledPluginSurfaceCurrent : baseControllerFacts.isHostCurrent,
        daemonReachable: daemonInteraction.daemonReachable,
        surfaceTarget: resolvedSurfaceTarget.resolved ? resolvedSurfaceTarget.target : undefined,
        resourceContext: baseControllerFacts.resourceContext?.kind === 'global' ? baseControllerFacts.resourceContext
            : baseControllerFacts.resourceContext ? { ...baseControllerFacts.resourceContext,
                ...(resolvedSurfaceTarget.resolved ? { target: resolvedSurfaceTarget.target } : {}) } : ordinaryResourceContext,
        resourceDeclarations: targetedMount?.request.mount.mount.resourceDeclarations
            ?? currentMountedTargetRead?.resourceDeclarationsByPluginId?.[baseControllerFacts.pluginId]
            ?? pointsFreeResourceDeclarations,
        actionInputSelectionFactsKey,
        // Only this mount's own target read knows which Machine answer was unreadable.
        machineDeclarationReadFailure: targetedContributions !== null && targetedContributions === mountedTargetedContributions
            ? currentMountedTargetRead?.machineDeclarationReadFailure ?? null : null,
        targetSourceCustody: baseControllerFacts.targetedContributions?.target.sourceCustody ?? mountedTargetSourceCustody,
        machinePresentationOrigin: needsMachineExecution ? pluginExecution.machinePresentationOrigin : null,
        ...(renderer.kind === 'reactNative' || renderer.kind === 'hostedWeb' ? { rendererKind: renderer.kind } as const : {}),
        executionOriginSelectionKind: needsMachineExecution ? pluginExecution.selection.state.kind : undefined,
        ...(executionSelectionState?.kind === 'unavailable' && executionSelectionState.candidates.length > 0
            ? { executionOriginRefusal: Object.freeze({
                reasons: executionSelectionState.reasons,
                ...(refusingMachineIds.length === 1 ? { machineDisplayName: machineDisplayNamesById[refusingMachineIds[0]!] ?? null,
                    machineShared: refusingMachineShared } : {}),
            }) }
            : {}),
        isDaemonConnectionPending: () => machinePrerequisitesPending && !homeMachineOutage,
        readClientExecutableAdmission,
        subscribeClientExecutableAdmission,
        daemonConnectionFailure: contextualTargetRefusal
            ? { code: contextualTargetRefusal.code, reasonCode: contextualTargetRefusal.code, layer: 'executionSelection',
                phase: 'admission', retryable: contextualTargetRefusal.retryable } satisfies NonNullable<BoundPluginSurfaceFacts['daemonConnectionFailure']>
            : !needsMachineExecution || pluginExecution.selection.state.kind === 'selected'
                ? daemonConnectionFailure && { ...daemonConnectionFailure, layer: 'target', phase: 'admission',
                    retryable: mountedTargetRetryable } satisfies NonNullable<BoundPluginSurfaceFacts['daemonConnectionFailure']> : undefined,
        resolveContributedAction,
        ...(currentUiContextReader
            ? { readCurrentUiContext: currentUiContextReader.readCurrentUiContext }
            : {}),
    });
    // Generic and targeted mounts carry no private current Composer ref, but an
    // exact current mount can still address any live Composer ref through the
    // canonical document registry. The target-scoped projection is the only
    // attachment authority source here: the broad app union deliberately does
    // not become a second Composer catalog.
    const projectedMountedComposerAttachmentsById = targetedBinding
        ? targetedMount?.runtimeComposerAttachmentsById ?? EMPTY_PLUGIN_UI_PROJECTION.composerAttachmentsById
        : ephemeralBinding
            ? ephemeralMount?.pluginUiProjection.composerAttachmentsById ?? EMPTY_PLUGIN_UI_PROJECTION.composerAttachmentsById
        : (mountedTargetedContributions !== null ? currentMountedTargetRead?.composerAttachmentsById : undefined)
            ?? EMPTY_PLUGIN_UI_PROJECTION.composerAttachmentsById;
    const mountedComposerAttachmentsById = Object.keys(projectedMountedComposerAttachmentsById).length > 0
        ? projectedMountedComposerAttachmentsById
        : EMPTY_PLUGIN_UI_PROJECTION.composerAttachmentsById;
    // The admitted mounted target already owns generic Composer identity.
    // Delivering an empty Machine projection adds no attachment authority and
    // must not replace its handlers or cancel unrelated Account reads.
    const mountedComposerOwnerPluginId = targetedBinding
        ? targetedBinding.mount.contributor.pluginId
        : !composerBinding && mountedTarget
            ? mountedPluginId
            : null;
    const mountedComposerOwnerContributionId = targetedBinding
        ? targetedBinding.mount.contributor.contributionId
        : !composerBinding && mountedTarget
            ? selectedSurfaceBinding?.kind === 'destination'
                ? selectedSurfaceBinding.destination.localId
                : selectedSurfaceBinding?.surface.localId ?? mountedContributionId
            : null;
    const mountedComposerOwnerOccurrenceId = targetedBinding
        ? targetedBinding.mount.contributor.occurrenceId
        : !composerBinding && mountedTarget
            ? mountedTarget.occurrenceId
            : null;
    const mountedComposerOwnerInstanceKey = targetedBinding
        ? targetedRequest?.instanceKey ?? null
        : !composerBinding && mountedTarget
            ? mountedInstanceKey ?? mountedSurfaceId
            : null;
    const mountedComposerOwner = React.useMemo<ComposerPresentationHostOwner | null>(() => {
        if (
            !mountedComposerOwnerPluginId
            || !mountedComposerOwnerContributionId
            || !mountedComposerOwnerOccurrenceId
            || !mountedComposerOwnerInstanceKey
        ) return null;
        return Object.freeze({
            identity: Object.freeze({
                pluginId: mountedComposerOwnerPluginId,
                localId: mountedComposerOwnerContributionId,
            }),
            occurrenceId: mountedComposerOwnerOccurrenceId,
            surfaceInstanceKey: mountedComposerOwnerInstanceKey,
        });
    }, [
        mountedComposerOwnerContributionId,
        mountedComposerOwnerOccurrenceId,
        mountedComposerOwnerInstanceKey,
        mountedComposerOwnerPluginId,
    ]);
    // Referentially stable on purpose: this resolver is part of the mounted
    // Composer applier, which is part of the mount's identity. A semantically
    // equivalent projection must not retire the mount, and the label is
    // resolved at admission time anyway, so read the current projection then.
    const localizeMountedPluginText = usePluginLocalizedTextResolver({ projection: mountedPluginUiProjection });
    const mountedPluginUiProjectionRef = React.useRef(mountedPluginUiProjection);
    mountedPluginUiProjectionRef.current = mountedPluginUiProjection;
    const localizeMountedPluginTextRef = React.useRef(localizeMountedPluginText);
    localizeMountedPluginTextRef.current = localizeMountedPluginText;
    const entityDragRuntime = useEntityDragDropRuntime();
    const entityDragMountKey = React.useId();
    const entityDragBindingRef = React.useRef<PluginEntityDragDropBinding | null>(null);
    const entityDragHostControllerRef = React.useRef<BoundPluginSurfaceController | null>(null);
    const entityDragEligibleRef = React.useRef(false);
    entityDragEligibleRef.current = accountLocalInteractionEnabled && presentationFocusEligible;
    const mountedComposerAttachmentLocalize = React.useCallback<PluginLocalizedTextResolver>(
        (pluginId, value) => localizeMountedPluginTextRef.current(pluginId, value),
        [],
    );
    const mountedComposerAttachmentsRef = React.useRef(mountedComposerAttachmentsById);
    mountedComposerAttachmentsRef.current = mountedComposerAttachmentsById;
    const mountedComposerTransactionApplier = React.useMemo(() => (
        mountedComposerOwner
            ? createComposerPresentationTransactionApplier({
                get composerAttachmentsById() { return mountedComposerAttachmentsRef.current; },
                localize: mountedComposerAttachmentLocalize,
            })
            : null
    ), [
        mountedComposerAttachmentLocalize,
        mountedComposerOwner,
    ]);
    const mountedComposerSubscriptionPublisherRef = React.useRef<PluginSurfaceComposerSubscriptionPublisher | null>(null);
    const publishMountedComposerSnapshot = React.useCallback((event: Readonly<{
        subscriptionId: string;
        snapshot: ComposerSnapshotV1;
    }>): void => {
        const publisher = mountedComposerSubscriptionPublisherRef.current;
        if (!publisher || publisher(event) !== true) {
            throw new Error('composer_subscription_publisher_unavailable');
        }
    }, []);
    const mountedComposerPublisherCapable = props.binding?.openableContent === undefined
        && mountedComposerOwner !== null
        && (renderer.kind === 'reactNative' || renderer.kind === 'hostedWeb' || renderer.kind === 'hostedHtml');
    const createMountedComposerHostApiHandlers = React.useCallback((input: Readonly<{
        isCurrent: () => boolean;
    }>) => {
        if (!mountedComposerOwner || !mountedComposerTransactionApplier) {
            throw new Error('mounted_composer_handler_owner_unavailable');
        }
        const handlers = createComposerPresentationHostHandlers({
            scope: accountLifetime?.scope,
            owner: mountedComposerOwner,
            transactionApplier: mountedComposerTransactionApplier,
            ...(mountedComposerMediaExecutionTarget
                ? { executionTarget: mountedComposerMediaExecutionTarget }
                : {}),
            isCurrent: input.isCurrent,
            ...(mountedComposerPublisherCapable ? { publishComposerSnapshot: publishMountedComposerSnapshot } : {}),
        });
        return Object.freeze({
            handlers,
            dispose: handlers.dispose,
        });
    }, [
        accountLifetime,
        mountedComposerMediaExecutionTarget,
        mountedComposerOwner,
        mountedComposerPublisherCapable,
        mountedComposerTransactionApplier,
        publishMountedComposerSnapshot,
    ]);
    const setMountedComposerSubscriptionPublisher = React.useCallback((publisher: PluginSurfaceComposerSubscriptionPublisher | undefined): void => {
        mountedComposerSubscriptionPublisherRef.current = publisher ?? null;
    }, []);
    React.useEffect(() => () => {
        mountedComposerSubscriptionPublisherRef.current = null;
    }, []);
    const mountedComposerBinding = React.useMemo<BoundPluginSurfaceBinding | undefined>(() => {
        if (!mountedComposerOwner || !mountedComposerTransactionApplier) return undefined;
        const placementBinding = targetedBinding ? undefined : props.binding;
        return Object.freeze({
            ...(placementBinding ?? {}),
            // The placement (e.g. a Details tab) and this Composer both own handlers on the one physical mount.
            createMountedHostApiHandlers: composeMountedHostApiHandlerFactories(
                placementBinding?.createMountedHostApiHandlers,
                createMountedComposerHostApiHandlers,
            ),
        });
    }, [createMountedComposerHostApiHandlers, mountedComposerOwner, mountedComposerTransactionApplier, props.binding, targetedBinding]);
    const controllerBinding = composerBinding
        ? composerMount?.binding
        : ephemeralBinding
            ? ephemeralMount?.binding
        : mountedComposerBinding
            ?? (targetedBinding ? undefined : props.binding);
    // Same-realm Host API dispatch reaches the presenter synchronously. Retain no press across awaits.
    const pressTriggerAnchor = React.useRef<PopoverAnchor | undefined>(undefined);
    const runPress = React.useCallback((event: unknown, invoke: () => unknown): unknown => {
        const previous = pressTriggerAnchor.current;
        pressTriggerAnchor.current = resolvePressTriggerAnchor(event);
        try { return invoke(); }
        finally { pressTriggerAnchor.current = previous; }
    }, []);
    const readActionInputAnchor = React.useCallback(() => pressTriggerAnchor.current, []);
    const openConnectedAccounts = React.useCallback(async (request: PluginUiOpenConnectedAccountsRequestV1) => {
        return openPluginConnectedAccountSheet({ request, scope: accountLifetime?.scope ?? null,
            machineId, serverId });
    }, [accountLifetime, machineId, serverId]);
    const insideSheet = ephemeralBinding !== null;
    const controllerBindingWithConnectedAccounts = React.useMemo<BoundPluginSurfaceBinding>(() => Object.freeze({
        ...(controllerBinding ?? {}),
        openConnectedAccounts,
        // A page's form hangs from the control that opened it; one opened inside a sheet is the next sheet, as wide as it.
        ...(insideSheet ? {} : { readActionInputAnchor }),
        ...(targetedMount?.isExecutionOriginCurrent
            ? { isExecutionOriginCurrent: targetedMount.isExecutionOriginCurrent }
            : needsMachineExecution ? { isExecutionOriginCurrent: pluginExecution.isExecutionOriginCurrent } : {}),
    }), [controllerBinding, insideSheet, needsMachineExecution, openConnectedAccounts, readActionInputAnchor, pluginExecution.isExecutionOriginCurrent, targetedMount?.isExecutionOriginCurrent]);
    const baseCreateMountedHostApiHandlers = controllerBindingWithConnectedAccounts.createMountedHostApiHandlers;
    const onCurrentEntityLabel = controllerBindingWithConnectedAccounts.onCurrentEntityLabel;
    const unsavedChanges = usePluginSurfaceUnsavedChanges({
        scopeKey: JSON.stringify([mountedSurfaceId, surfaceTargetAuthorityKey, props.mountInstanceKey ?? null]),
        accountLifetime,
        focused: presentationFocusEligible,
    });
    const configurationTarget = resolvedSurfaceTarget.resolved && resolvedSurfaceTarget.target.kind === 'machine'
        ? resolvedSurfaceTarget.target : null;
    const hostsDesignExpressions = mountedPluginId === DESIGN_PLUGIN_ID && renderer.kind === 'hostedWeb'
        && props.binding?.openableContent === undefined;
    const { context: expressionMedia, mediaSourcesRevision } = useExpressionMediaSourceContext(hostsDesignExpressions, accountLifetime);
    const postedGifMediaRevision = React.useMemo(() => hostsDesignExpressions
        ? { context: expressionMedia, mediaSourcesRevision }
        : undefined, [expressionMedia, hostsDesignExpressions, mediaSourcesRevision]);
    const expressionMediaRef = React.useRef(expressionMedia);
    expressionMediaRef.current = expressionMedia;
    const createMountedHostApiHandlers = React.useCallback<BoundPluginSurfaceMountedHostApiHandlersFactory>((input) => {
        const mountedBundle = baseCreateMountedHostApiHandlers?.(input);
        const hostedExpressions = hostsDesignExpressions && accountLifetime ? createHostedExpressionHandlers({
            accountLifetime, isCurrent: input.isCurrent, readMediaContext: () => expressionMediaRef.current,
        }) : null;
        const openManagedMachineConfiguration = accountLifetime && configurationTarget
            ? createPluginSurfaceManagedMachineConfigurationHandler({ target: configurationTarget,
                accountLifetime, isCurrent: input.isCurrent, navigate: route => router.push(route as never) }) : null;
        // Navigation only, for any mount with an active Account: the page reads the Environment with the viewer's access.
        const openDeployment = accountLifetime ? createPluginSurfaceOpenDeploymentHandler({
            accountLifetime, isCurrent: input.isCurrent, navigate: route => router.push(route) }) : null;
        const entityBinding = accountLifetime ? createPluginEntityDragDropBinding({
            runtime: entityDragRuntime, pluginId: mountedPluginId, mountKey: entityDragMountKey,
            scope: accountLifetime.scope, isCurrent: () => input.isCurrent() && accountLifetime.isCurrent(),
            isInteractionEnabled: () => entityDragEligibleRef.current,
            subscribeRegistrations: listener => getInstalledPluginUiClientExecutableComposition().subscribe(listener),
            isSourceDeclared: localId => Boolean(mountedPluginUiProjectionRef.current?.dragSourcesById[`${mountedPluginId}/${localId}`]),
            isTargetDeclared: localId => Boolean(mountedPluginUiProjectionRef.current?.dropTargetsById[`${mountedPluginId}/${localId}`]),
            readSource: localId => {
                const source = mountedPluginUiProjectionRef.current?.dragSourcesById[`${mountedPluginId}/${localId}`];
                if (!source) return null;
                const resolved = resolvePluginUiClientDragSourceRegistration({ source, platform: resolvePluginUiClientExecutablePlatform() });
                return resolved ? { descriptor: source.definition, describe: resolved.runtime.describe,
                    fallbackDescription: { title: mountedComposerAttachmentLocalize(mountedPluginId, source.definition.title),
                        ...(source.definition.preview?.subtitle === undefined ? {} : { subtitle: mountedComposerAttachmentLocalize(mountedPluginId, source.definition.preview.subtitle) }) },
                    isCurrent: resolved.registration.lifecycle.isCurrent } : null;
            },
            readTarget: localId => {
                const target = mountedPluginUiProjectionRef.current?.dropTargetsById[`${mountedPluginId}/${localId}`];
                if (!target) return null;
                const resolved = resolvePluginUiClientDropTargetRegistration({ target, platform: resolvePluginUiClientExecutablePlatform() });
                return resolved ? { descriptor: target.definition, resolve: resolved.runtime.resolve, settle: resolved.runtime.settle,
                    isCurrent: resolved.registration.lifecycle.isCurrent } : null;
            },
            executeAction: async (action, actionInput, settle) => {
                const mounted = entityDragHostControllerRef.current;
                if (!mounted || !input.isCurrent()) return { status: 'refused', reason: { code: 'plugin-drag-mount-retired', message: 'plugin-drag-mount-retired' } };
                return executeMountedPluginEntityDropAction(mounted, action, actionInput, settle);
            },
        }) : null;
        entityDragBindingRef.current = entityBinding;
        const hostedEntity = entityBinding ? createHostedEntityDragDropHandlers({ binding: entityBinding,
            isCurrent: input.isCurrent, readSessionItem: () => controllerFacts.sessionId && accountLifetime?.isCurrent()
                ? { kind: 'session', scope: accountLifetime.scope, address: { serverId: accountLifetime.scope.serverId, sessionId: controllerFacts.sessionId } } : null }) : null;
        // Factory construction happens during render. Creating this small
        // closure is inert; the bound controller activates it only after the
        // exact physical surface commits.
        // A controller can exist briefly while its exact generated renderer is
        // still unavailable. Allocate a provider publication only when the
        // physically mounted renderer first publishes, so that transient
        // controller replacement neither creates nor retires a second mount
        // authority before any public context exists.
        let mountPublication: CurrentUiContextMountPublication | null = null;
        const getMountPublication = (): CurrentUiContextMountPublication | null => {
            if (mountPublication === null && currentUiContextMountPublisher) {
                mountPublication = currentUiContextMountPublisher.createMount();
            }
            return mountPublication;
        };
        let activated = false;
        let eligible = false;
        let hasRetainedEnrichment = false;
        let retainedEnrichment: CurrentUiContextMountedEnrichment | null = null;
        const canPublish = (): boolean => input.isCurrent() && activated && eligible;
        const suspendCurrentUiContext = (): void => mountPublication?.clear();
        const currentUiContext = currentUiContextMountPublisher
            ? Object.freeze({
                publish: (enrichment: CurrentUiContextMountedEnrichment | null): boolean => {
                    if (!input.isCurrent()) return false;
                    // Routed plugin surfaces must never fall back to the active shell Home scope.
                    if (enrichment && !enrichment.recordScope && !accountLifetime && serverId) {
                        hasRetainedEnrichment = false;
                        retainedEnrichment = null;
                        suspendCurrentUiContext();
                        return false;
                    }
                    const scopedEnrichment = enrichment && !enrichment.recordScope && accountLifetime
                        ? { ...enrichment, recordScope: accountLifetime.scope }
                        : enrichment;
                    retainedEnrichment = scopedEnrichment;
                    hasRetainedEnrichment = scopedEnrichment !== null;
                    // The page's name for what it shows does not wait for focus: a background tab keeps its own.
                    onCurrentEntityLabel?.(scopedEnrichment?.entity?.label ?? null);
                    // A child may publish from its own committed layout effect
                    // before this host's layout effect has delivered focus.
                    // Retain only the exact mount's latest bounded data and
                    // expose it once that incumbent presentation fact arrives.
                    return !canPublish() || getMountPublication()?.publish(scopedEnrichment) === true;
                },
                clear: (): void => {
                    hasRetainedEnrichment = false;
                    retainedEnrichment = null;
                    onCurrentEntityLabel?.(null);
                    suspendCurrentUiContext();
                },
                restore: (): boolean => {
                    if (!canPublish() || !hasRetainedEnrichment) return false;
                    return getMountPublication()?.publish(retainedEnrichment) === true;
                },
                dispose: (): void => {
                    hasRetainedEnrichment = false;
                    retainedEnrichment = null;
                    mountPublication?.dispose();
                    mountPublication = null;
                },
            })
            : undefined;
        const activate = mountedBundle?.activate || currentUiContext
            ? (): void => {
                if (activated) return;
                mountedBundle?.activate?.();
                activated = true;
                currentUiContext?.restore();
            }
            : undefined;
        const setCurrentUiContextEligibility = mountedBundle?.setCurrentUiContextEligibility || currentUiContext || entityBinding
            ? (nextEligible: boolean): void => {
                mountedBundle?.setCurrentUiContextEligibility?.(nextEligible);
                eligible = nextEligible;
                entityBinding?.refresh();
                if (!activated) return;
                if (eligible) {
                    currentUiContext?.restore();
                } else {
                    suspendCurrentUiContext();
                }
            }
            : undefined;
        return Object.freeze({
            handlers: { ...(!controllerBindingWithConnectedAccounts.mountedHostApiHandlers?.setUnsavedChanges
                ? { setUnsavedChanges: unsavedChanges.createHandler(input.isCurrent) } : {}), ...mountedBundle?.handlers, ...hostedEntity?.handlers, ...hostedExpressions?.handlers,
                ...(openManagedMachineConfiguration ? { openManagedMachineConfiguration } : {}),
                ...(openDeployment ? { openDeployment } : {}) },
            ...(currentUiContext ? { currentUiContext } : {}),
            ...(activate ? { activate } : {}),
            ...(setCurrentUiContextEligibility ? { setCurrentUiContextEligibility } : {}),
            dispose: () => {
                unsavedChanges.clear();
                hostedEntity?.dispose();
                hostedExpressions?.dispose();
                entityBinding?.dispose();
                mountedBundle?.dispose?.();
                if (entityDragBindingRef.current === entityBinding) entityDragBindingRef.current = null;
            },
        });
    }, [accountLifetime, baseCreateMountedHostApiHandlers, controllerBindingWithConnectedAccounts.mountedHostApiHandlers?.setUnsavedChanges, controllerFacts.sessionId, currentUiContextMountPublisher, entityDragMountKey, entityDragRuntime, hostsDesignExpressions, mountedPluginId, onCurrentEntityLabel,
        configurationTarget?.serverId, configurationTarget?.machineId, configurationTarget?.homeId, configurationTarget?.installationId, router, serverId, unsavedChanges]);
    const { approval: pluginActionApproval, pendingApproval, execute: defaultPluginActionExecute } = usePluginSurfaceActionApproval({
        accountLifetime,
        scopeKey: JSON.stringify([accountLifetime?.scope ?? null, mountedSurfaceId, surfaceTargetAuthorityKey, props.mountInstanceKey ?? null]),
        serverId,
        hasCustomExecutor: Boolean(controllerBindingWithConnectedAccounts.executeHostAction),
        scopeActionOwner: controllerBindingWithConnectedAccounts.scopeActionOwner,
        hostedArtifactBinary,
    });
    const mountedOpenSurface = usePaneRegionPluginSurfaceOpener(controllerBindingWithConnectedAccounts.openSurface ?? enclosingDestinationNavigation?.openSurface);
    const effectiveControllerBinding = React.useMemo<BoundPluginSurfaceBinding | undefined>(() => {
        if (!baseCreateMountedHostApiHandlers && !currentUiContextMountPublisher && !accountLifetime && !enclosingDestinationNavigation && !mountedOpenSurface) {
            return controllerBindingWithConnectedAccounts;
        }
        return Object.freeze({
            ...controllerBindingWithConnectedAccounts,
            ...(surfaceTargetKind && controllerBindingWithConnectedAccounts.openSurface ? {
                resourceNavigation: {
                    targetKind: surfaceTargetKind,
                    get projection() {
                        return enclosingDestinationNavigation?.targetKind === surfaceTargetKind
                            ? enclosingDestinationNavigation.projection
                            : undefined;
                    },
                    openSurface: mountedOpenSurface!,
                },
            } : {}),
            // General destinations use the enclosing scope's existing handoff,
            // including services panels inside a Project or Session.
            ...(mountedOpenSurface ? {
                openSurface: mountedOpenSurface,
            } : {}),
            // Resource intents still need the matching pane's catalog AND resolver.
            ...(enclosingDestinationNavigation?.targetKind === surfaceTargetKind ? {
                resourceNavigation: controllerBindingWithConnectedAccounts.resourceNavigation ?? enclosingDestinationNavigation,
            } : {}),
            ...(!controllerBindingWithConnectedAccounts?.executeHostAction && defaultPluginActionExecute ? {
                executeHostAction: defaultPluginActionExecute,
            } : {}),
            createMountedHostApiHandlers,
            onApprovalPending: pluginActionApproval.requestApproval,
        });
    }, [
        baseCreateMountedHostApiHandlers,
        controllerBindingWithConnectedAccounts,
        createMountedHostApiHandlers,
        currentUiContextMountPublisher,
        accountLifetime,
        defaultPluginActionExecute,
        pluginActionApproval.requestApproval,
        surfaceTargetKind,
        enclosingDestinationNavigation,
        mountedOpenSurface,
    ]);
    const controller = useBoundPluginSurfaceController({
        facts: controllerFacts,
        ...(effectiveControllerBinding ? { binding: effectiveControllerBinding } : {}),
    });
    const describeUnreachableMachine = controller.describeUnreachableMachine;
    const sourceCause = needsMachineExecution
        ? resolvePluginSurfaceSourceCause(pluginExecution.selection.state, pluginExecution.selection.loading) : null;
    const readMachineResourceRecovery = React.useCallback(() => {
        const notice = describeUnreachableMachine?.();
        if (!notice) return undefined;
        if (notice.addMachine) return { description: missingMachine.sentence ?? notice.sentence, action: missingMachine.action };
        const action = !everyMachineOff && openMachinePicker && sourceCause === 'required'
            ? { label: t('settingsPlugins.targetSelection.chooseMachine'), onPress: openMachinePicker }
            : machineRecovery?.retry;
        return { description: notice.sentence, action };
    }, [describeUnreachableMachine, everyMachineOff, machineRecovery, missingMachine, openMachinePicker, sourceCause]);
    const prepareMountedRenderScope = React.useCallback((): HostedMountedRenderScope | undefined => {
        if (!machineId || !accountLifetime?.isCurrent()) return;
        // The incumbent reverse RPC socket belongs to the applied Home. A
        // routed surface on another Home cannot advertise a receive method on it.
        const socketLifetime = captureActiveServerAccountScopeLifetime();
        if (!socketLifetime || !areServerAccountScopesEqual(socketLifetime.scope, accountLifetime.scope)) return;
        const isCurrent = () => accountLifetime.isCurrent() && socketLifetime.isCurrent() && controller.isCurrent();
        return {
            machineId,
            serverId: accountLifetime.scope.serverId,
            accountId: accountLifetime.scope.accountId,
            onRetire(cancel) {
                const account = accountLifetime.onRetire(cancel);
                const socket = socketLifetime === accountLifetime ? undefined : socketLifetime.onRetire(cancel);
                return { dispose() { account.dispose(); socket?.dispose(); } };
            },
            watchArtifactAccess(artifactId, listener) {
                let disposed = false;
                let stop: (() => void) | undefined;
                void import('@/sync/domains/session/humanPresence/sessionHumanPresenceRuntime').then(({ watchArtifactHumanPresence }) => {
                    if (disposed || !isCurrent()) return;
                    stop = watchArtifactHumanPresence({ kind: 'artifact', artifactId }, accountLifetime,
                        snapshot => listener(snapshot?.state === 'active'));
                });
                return () => {
                    disposed = true;
                    stop?.();
                };
            },
            register(method, handle) {
                let disposed = false;
                let unregister: (() => void) | undefined;
                void import('@/sync/api/session/apiSocket').then(({ apiSocket }) => {
                    if (disposed || !isCurrent()) return;
                    unregister = apiSocket.registerMachineScopedRpcHandler(
                        machineId, method, (raw, context) => handle(raw, context?.signal),
                        { settleInFlight: true },
                    );
                });
                return () => {
                    disposed = true;
                    unregister?.();
                };
            },
        };
    }, [accountLifetime, controller, machineId]);
    // Dispatch and public readmission consume one controller-owned admission
    // fact, including fresh execution-origin validation, not only its retained
    // presentation inputs. Unrelated loading cannot hold an admitted target.
    const machineExecutionReady = controller.canInteractWithDaemon();
    const machineConnectionPending = !machineExecutionReady && machinePrerequisitesPending && !homeMachineOutage;
    const requesterExecutionReady = controller.isRequesterAdmitted() && requesterProjectionOriginAdmitted;
    const [accountHosting, setAccountHosting] = React.useState<Readonly<{
        owner: BoundPluginSurfaceController;
        completion: Promise<PluginAccountHostedArtifactPublicationResult>;
    }> | null>(null);
    const reportAccountHosting = React.useCallback((completion: Promise<PluginAccountHostedArtifactPublicationResult>) => {
        if (controller.isCurrent()) setAccountHosting({ owner: controller, completion });
    }, [controller]);
    entityDragHostControllerRef.current = controller;
    const entityDragBinding = entityDragBindingRef.current;
    const { theme: entityDragTheme } = useUnistyles();
    const entityDragTypography = readPluginUiHostTypography(entityDragTheme);
    const entityDragPresentationHost = React.useMemo(() => createMountedPluginUiPresentationHost(undefined, {
        typography: entityDragTypography,
        ...(entityDragBinding ? {
        renderDragSource: dragInput => <PluginEntityDragSourceView binding={entityDragBinding} {...dragInput} />,
        renderDropTarget: dropInput => <PluginEntityDropTargetView binding={entityDragBinding} {...dropInput} />,
        } : {}),
    }), [entityDragBinding, entityDragTypography]);
    React.useLayoutEffect(() => {
        // Presentation focus remains available to every renderer, while the
        // existing layout owner separately names the one semantic-current
        // surface. Ambiguous pane roots deliberately publish no enrichment.
        // Native inactive transitions are provider-owned retirement, including
        // an accompanying focus loss. Foreground applies the latest focus fact
        // once through this controller's existing retained publication path.
        if (!currentUiContextMountLifecycleActive) return;
        controller.setCurrentUiContextEligibility?.(currentUiContextFocusEligible);
        return () => {
            // Withdraw the previous foreground before the next mount's layout
            // publication. Native background retirement stays with its owner.
            if (readCurrentUiContextMountLifecycleActive()) controller.setCurrentUiContextEligibility?.(false);
        };
    }, [controller, currentUiContextFocusEligible, currentUiContextMountLifecycleActive]);
    React.useLayoutEffect(() => () => {
        // Controller replacement and physical unmount remain their existing
        // publication-owner retirement paths, independent of app visibility.
        controller.setCurrentUiContextEligibility?.(false);
    }, [controller]);
    React.useLayoutEffect(() => () => {
        // A page can publish its next selection before its own navigation
        // returns through the router. That echo retains the current record;
        // foreign navigation still retires the prior record before publication.
        if (props.binding?.isCurrentUiContextLocationOwned?.() !== true) {
            controller.clearCurrentUiContext();
        }
    }, [controller, props.binding, props.subPath]);
    const physicalComposerSubscriptionPublisherSetter = composerBinding
        ? composerMount?.setComposerSubscriptionPublisher
        : mountedComposerPublisherCapable
            ? setMountedComposerSubscriptionPublisher
            : undefined;
    const reportUnsupportedNestedTargetedSurface = React.useCallback((): void => {
        if (!controller.installedMethods.includes('diagnostic')) return;
        void Promise.resolve(controller.hostApi.handleRequest({
            version: 1,
            requestId: `nested-targeted-surface:${mountedSurfaceId}`,
            surface: controller.surfaceContext,
            method: 'diagnostic',
            payload: {
                code: 'unsupported_nested_targeted_surface',
                severity: 'warning',
            },
        })).catch(() => undefined);
    }, [controller, mountedSurfaceId]);
    const reportTargetedSurfaceRenderFailure = React.useCallback((): void => {
        if (!targetedBinding || !controller.installedMethods.includes('diagnostic')) return;
        const contributor = targetedBinding.mount.contributor;
        void Promise.resolve(controller.hostApi.handleRequest({
            version: 1,
            requestId: `targeted-surface-render-failure:${mountedSurfaceId}`,
            surface: controller.surfaceContext,
            method: 'diagnostic',
            payload: {
                code: 'targeted_surface_render_failure',
                severity: 'error',
                // Keep the host-owned diagnostic bounded and attribution-only:
                // renderer errors can contain author-controlled or sensitive text.
                details: {
                    contributor: {
                        pluginId: contributor.pluginId,
                        contributionId: contributor.contributionId,
                        occurrenceId: contributor.occurrenceId,
                    },
                    targetedSurfaceId: mountedSurfaceId,
                },
            },
        })).catch(() => undefined);
    }, [controller, mountedSurfaceId, targetedBinding]);
    const targetedSurfaceLaunchInputResetKey = targetedRequest?.input === undefined
        ? 'absent'
        : `present:${stableJsonStringify(targetedRequest.input)}`;
    const targetedSurfaceBoundaryResetKey = targetedBinding
        ? JSON.stringify([
            targetedBinding.mount.target.pluginId,
            targetedBinding.mount.target.occurrenceId,
            targetedBinding.mount.contributor.pluginId,
            targetedBinding.mount.contributor.contributionId,
            targetedBinding.mount.contributor.occurrenceId,
            targetedBinding.mount.role,
            targetedBinding.mount.presentation,
            targetedBinding.mount.selectedRenderer.identity.pluginId,
            targetedBinding.mount.selectedRenderer.identity.localId,
            targetedBinding.mount.selectedRenderer.renderer.kind,
            targetedSurfaceLaunchInputResetKey,
        ])
        : undefined;
    const composerBoundaryResetKey = composerMount?.boundaryResetKey;
    const ephemeralBoundaryResetKey = ephemeralMount?.boundaryResetKey;
    // The three mount inputs are a discriminated union, so the fallback owner
    // is the ACTIVE arm rather than the first non-nullish value. An author's
    // explicit `null` means "render no fallback"; a value-level `??` merge
    // turned that into `undefined` and every downstream presence check then
    // rendered the generic unavailable presentation the author suppressed.
    const embeddedFallback = targetedRequest
        ? targetedRequest.fallback
        : composerMount
            ? composerMount.fallback
            : ephemeralMount?.fallback;
    const renderWithTargetedSurfaceBoundary = (child: React.ReactElement): React.ReactElement => {
        if (renderer.kind === 'declarative' && entityDragPresentationHost) {
            child = <PluginUiHostPresentationScope environment={declarativePresentationEnvironment} presentationHost={entityDragPresentationHost}>{child}</PluginUiHostPresentationScope>;
        }
        if (!targetedBinding && !composerBinding && !ephemeralBinding) return child;
        // The physical B mount owns this boundary so its bound controller can
        // publish through the incumbent currentness-aware diagnostic handler.
        // A's artifact boundary and durable RN crash state remain outside it.
        return (
            <PluginUiBoundary
                surfaceId={mountedSurfaceId}
                resetKey={targetedSurfaceBoundaryResetKey ?? composerBoundaryResetKey ?? ephemeralBoundaryResetKey}
                mountInstanceKey={mountedInstanceKey}
                {...(composerBinding?.mount.role === 'controlCompact'
                    ? { fallback: <PluginSurfaceFallback testID="plugin-surface-unavailable"
                        reasonCode="render_error" statePresentation="control" /> }
                    : embeddedFallback !== undefined
                    ? { fallback: embeddedFallback }
                    : {})}
                {...(targetedBinding ? { onCrash: reportTargetedSurfaceRenderFailure } : {})}
            >
                {targetedBinding ? (
                    <TargetedPluginSurfaceReadyDiagnostic
                        mount={targetedBinding.mount}
                        mountLifetime={controller}
                    >
                        {child}
                    </TargetedPluginSurfaceReadyDiagnostic>
                ) : child}
            </PluginUiBoundary>
        );
    };
    // Account mode belongs to the captured Account, independently of the
    // controller's source execution admission and daemon reachability.
    const accountEncryptionModeReadiness = usePluginSurfaceAccountEncryptionMode({
        accountLifetime,
    });
    const accountEncryptionMode = accountEncryptionModeReadiness.status === 'ready'
        ? accountEncryptionModeReadiness.mode
        : null;
    const stateSize = useSurfaceStateCardSize();
    const composerRole = composerBinding?.mount.role;
    const compactSurface = stateSize === 'line' && !insideWidgetFrame;
    const accountModeHomeEndpoint = useScopedHomeEndpointStatus(
        !compactSurface && accountEncryptionMode === null ? accountLifetime?.scope.serverId ?? serverId : null,
    );
    const accountModeReadRetrying = accountEncryptionModeReadiness.status === 'unavailable'
        && accountEncryptionModeReadiness.retrying === true;
    // A failed Account attempt and a failed Machine census can coexist on a reachable Home.
    // Only the endpoint's own outage verdict settles a pending read into a Home card.
    const accountModePending = accountModeHomeEndpoint === 'connecting'
        || (accountModeHomeEndpoint !== 'offline'
            && (accountModeReadRetrying || accountEncryptionModeReadiness.status === 'loading'));
    // The generated surface receives a closed exact-target resolver through
    // private bindings. Keep that composition stable across equivalent parent
    // renders: the map is its only package-data authority, while the bound
    // controller remains its only currentness authority.
    const installedPackageBrandTargetIdentity = React.useMemo(
        () => readInstalledPackageBrandTargetIdentity(installedPackagesById),
        [installedPackagesById],
    );
    const resolveBrandTarget = React.useMemo(
        () => createInstalledPackageBrandTargetResolver(installedPackagesById),
        // The semantic key contains every package fact the private resolver
        // passes to presentation. Retaining an equivalent snapshot prevents a
        // no-op Availability refresh from rebuilding the artifact bindings.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [installedPackageBrandTargetIdentity],
    );
    const mountedBrandPluginId = hasEmbeddedMount
        ? mountedPluginId
        : selectedSurfaceBinding?.kind === 'destination'
            ? selectedSurfaceBinding.destination.pluginId
            : selectedSurfaceBinding?.surface.pluginId;
    const mountedBrandTarget = mountedBrandPluginId && resolveBrandTarget
        ? resolveBrandTarget(mountedBrandPluginId)
        : undefined;
    const projectedBrand = React.useMemo(
        () => mountedBrandTarget
            ? Object.freeze({
                displayName: mountedBrandTarget.displayName,
                ...(mountedBrandTarget.installedPackage.brand?.state === 'available'
                    ? {
                        resource: mountedBrandTarget.installedPackage.brand.resource,
                        monochrome: mountedBrandTarget.installedPackage.brand.monochrome,
                    }
                    : {}),
            })
            : undefined,
        [mountedBrandTarget],
    );
    // Native and declarative area controls share this host-only area facade.
    const renderDeclarativeWidgetArea = React.useMemo<DeclarativeWidgetAreaRender | undefined>(() => (controller.widgetArea
        ? createDeclarativeWidgetAreaRender({ dispatch: controller.widgetArea, surfaceName: projectedBrand?.displayName ?? mountedPluginId,
            machineConnectionPending, machineExecutionReady })
        : undefined), [controller.widgetArea, mountedPluginId, projectedBrand?.displayName, machineConnectionPending, machineExecutionReady]);
    const brandTargetPresentation = React.useMemo(
        () => resolveBrandTarget
            ? Object.freeze({
                fallbackBrandDisplayName: t('common.unavailable'),
                resolveBrandTarget,
                machineId,
                serverId,
                isCurrent: controller.isCurrent,
            })
            : undefined,
        [controller.isCurrent, machineId, resolveBrandTarget, serverId, surfaceLocale],
    );
    const policyContext = React.useMemo(() => createPluginUiPolicyEvaluationContext(
        surfaceScope.declared && surfaceScope.targetKind === 'project' ? projectContext?.policyContext : undefined,
        props.policyContext,
        {
            platform: surfacePlatform,
            channel: surfaceChannel,
        },
    ), [props.policyContext, projectContext?.policyContext, surfaceScope, surfaceChannel, surfacePlatform]);
    const renderMountedTargetedSurface = React.useCallback((request: TargetedPluginSurfaceMountRequest): React.ReactNode => {
        if (!resolvedSurfaceTarget.resolved) return null;
        return (
            <PluginSurfaceHost
                key={request.instanceKey}
                targetedMount={{
                    request,
                    physicalTarget: resolvedSurfaceTarget.target,
                    parentLifetime: controller,
                    pluginProjectionById: currentMountedTargetRead?.projectionInputs?.pluginProjectionById,
                    pluginProjectionV2: currentMountedTargetRead?.projectionInputs?.pluginProjectionV2,
                    pluginUiProjection: currentMountedTargetRead?.pluginUiProjection ?? null,
                    actionInputSelectionFactsKey: request.mount.mount.actionInputSelectionFactsKey!,
                    runtimeComposerAttachmentsById: request.mount.mount.accountExecutionOrigin
                        ? currentMountedTargetRead?.composerAttachmentsById
                        : currentMountedTargetRead?.projectionInputs?.pluginUiProjection.composerAttachmentsById,
                    ...(needsMachineExecution && request.mount.mount.accountExecutionOrigin
                        ? { isExecutionOriginCurrent: pluginExecution.isExecutionOriginCurrent } : {}),
                }}
                machineId={machineId}
                serverId={serverId}
                sessionId={props.sessionId}
                localServicePreviewState={props.localServicePreviewState}
                platform={surfacePlatform}
                formFactor={runtimeFormFactor}
                channel={surfaceChannel}
                nowMs={props.nowMs}
                projectionInteractionEnabled={localControllerInteractionEnabled}
                policyContext={policyContext}
                reactNativeLoaderBackend={props.reactNativeLoaderBackend}
            />
        );
    }, [
        controller,
        currentMountedTargetRead,
        localControllerInteractionEnabled,
        machineExecutionReady,
        machineId,
        mountedMachineInputs,
        needsMachineExecution,
        pluginExecution.isExecutionOriginCurrent,
        policyContext,
        props.localServicePreviewState,
        props.nowMs,
        props.reactNativeLoaderBackend,
        props.sessionId,
        resolvedSurfaceTarget,
        runtimeFormFactor,
        serverId,
        surfaceChannel,
        surfacePlatform,
    ]);
    // V1 has one embedded level. The child gets its own contributor snapshot
    // but no target inventory/bridge, so it cannot recursively mount a B→C
    // surface through this adapter. While the parent's inventory is still being
    // read, the child waits on the host's loading state, never on the caller's
    // unavailable fallback (delta check 37).
    // The one decision for both adapters below; it carries the inventory it mounts with (round-10 P3 #3).
    const targetedInventory = React.useMemo(() => preparedTargetedSurfaceMounts !== undefined && mountedTarget !== null
        && targetedContributions !== null
        ? { mounts: preparedTargetedSurfaceMounts, target: targetedContributions.target } : null,
    [mountedTarget, preparedTargetedSurfaceMounts, targetedContributions]);
    // It reads the host's own lifecycle facts, never a second interpretation of them (delta check 38): the mount target
    // is still resolving while its execution supply loads, and the read has failed only when the host's read
    // classifier says unavailable (an aborted or cold-stale read is still loading).
    const targetedChildTarget = mountedTarget !== null ? 'present' as const
        : mountedTargetPluginId && needsMachineExecution && pluginExecution.loading ? 'resolving' as const : 'none' as const;
    const targetedChildReadFailed = mountedTargetFallback?.state === 'unavailable';
    const targetedChildPresentation = React.useMemo(() => resolveTargetedChildPresentation({
        embedded: hasEmbeddedMount,
        target: targetedChildTarget,
        inventory: targetedInventory,
        readFailed: targetedChildReadFailed,
    }), [hasEmbeddedMount, targetedChildReadFailed, targetedChildTarget, targetedInventory]);
    const renderTargetedSurface = React.useCallback((
        node: Readonly<Record<string, unknown>>,
        fallback: React.ReactNode,
    ): React.ReactNode => {
        if (targetedChildPresentation.kind === 'pending') return renderTargetedChildPending();
        // The declarative renderer draws its own fallback for a child this host does not present.
        if (targetedChildPresentation.kind === 'fallback') return null;
        return (
            <TargetedPluginSurfaceHost
                node={node}
                fallback={fallback}
                mounts={targetedChildPresentation.inventory.mounts}
                target={targetedChildPresentation.inventory.target}
                renderMountedSurface={renderMountedTargetedSurface}
            />
        );
    }, [renderMountedTargetedSurface, targetedChildPresentation]);
    const renderReactTargetedSurface = React.useCallback((
        presentation: PluginUiPrivateTargetedSurfacePresentation,
    ): React.ReactNode => {
        if (targetedChildPresentation.kind === 'fallback') return presentation.fallback ?? null;
        // The child's states take the size of the placement it is mounted into (delta check 38), from the pending
        // reserve through its own host's loading, so a one-line slot never draws a page-shaped placeholder.
        const child = targetedChildPresentation.kind === 'pending' ? renderTargetedChildPending() : (
            <TargetedPluginSurfaceHost
                presentation={presentation}
                mounts={targetedChildPresentation.inventory.mounts}
                target={targetedChildPresentation.inventory.target}
                renderMountedSurface={renderMountedTargetedSurface}
            />
        );
        return presentation.size === undefined ? child
            : <SurfaceStateSizeProvider size={presentation.size}>{child}</SurfaceStateSizeProvider>;
    }, [renderMountedTargetedSurface, targetedChildPresentation]);
    const inlineSlot = props.inlineMount
        ? resolvePluginUiInlineSurfaceSlotV1(
            props.inlineMount.role,
            props.inlineMount.presentation,
            selectedInlineBinding?.targetKind,
        )
        : null;
    const inlineMountBinding = mountBinding?.kind === 'inline' ? mountBinding : null;
    const inlinePresentation = inlineSlot?.presentation;
    // Public mount context projects the admitted binding, not each host render.
    const surfaceMount = React.useMemo(() => {
        const mount = mountBinding?.kind === 'inline'
        ? inlinePresentation ? createPluginSurfaceInlineMountContext(mountBinding, inlinePresentation) : null
        : mountBinding?.kind === 'targetedSurface'
            ? createPluginSurfaceTargetedMountContext(mountBinding)
            : mountBinding?.kind === 'composer'
                ? createPluginSurfaceComposerMountContext(mountBinding)
                : mountBinding?.kind === 'ephemeral'
                    ? createPluginSurfaceEphemeralMountContext()
                    : mountBinding?.kind === 'destination'
                        ? createPluginSurfaceDestinationMountContext(mountBinding, props.mountInstanceKey)
                        : null;
        return mount && reviewContext ? Object.freeze({ ...mount, review: reviewContext }) : mount;
    }, [inlinePresentation, mountBinding, props.mountInstanceKey, reviewContext]);
    const renderGate: PluginSurfaceRenderGateDecision = selectedEmbeddedRenderer
        ? selectedEmbeddedRenderer.availability.state === 'available'
            ? { canRender: true as const }
            : { canRender: false as const, reason: selectedEmbeddedRenderer.availability.reason }
        : resolvePluginSurfaceState(descriptor!, policyContext).renderGate;
    const renderUnavailable = (
        reason: string,
        state: Extract<PluginSurfacePresentationState, 'loading' | 'unavailable'> = 'unavailable',
        onRetry?: () => void,
        diagnosticDetail?: string,
    ): React.ReactElement => {
        const offlineReason = reason === 'renderer_unavailable' && renderer.kind === 'hostedWeb'
            && selectedSurfaceBinding?.kind === 'destination' && selectedSurfaceBinding.container === 'appPage'
            && selectionOffline ? t('pluginSurfaces.state.offline.titleNothingLoaded') : undefined;
        return state !== 'loading' && composerRole === 'controlCompact'
            ? <PluginSurfaceFallback testID="plugin-surface-unavailable" reasonCode={reason}
                diagnosticDetail={diagnosticDetail} statePresentation="control" />
            : state !== 'loading' && embeddedFallback !== undefined
                ? <>{embeddedFallback}</>
            // A Composer region or control is inline, not a page: while it loads it reserves nothing
            // (a page-shaped skeleton would sit in the thread), keeping only the hidden QA marker.
            : state === 'loading' && composerMount
                ? <PluginSurfaceLoadingMarker reason={reason} />
                : renderPluginSurfaceUnavailable(reason, props.unavailableAction, state, onRetry,
                    projectedBrand?.displayName, diagnosticDetail, offlineReason);
    };
    const renderTechnicalAdmissionRefusal = (admission: Extract<PluginUiRendererTechnicalAdmission<unknown>,
        { kind: 'unavailable' }> | null): React.ReactElement => {
        if (admission?.code === 'required_host_methods_unavailable') {
            // A retained declaration can reopen while Administration resolves
            // its exact Machine caller. The bound controller registers the
            // control when that caller is available on either mount.
            if (accountUnionMount && !accountExecutionOrigin && machineConnectionPending && !pluginExecution.selectedSupply
                && admission.missingHostMethods.length === 1 && admission.missingHostMethods[0] === 'actionControl') {
                return renderUnavailable('plugin_execution_origin_pending', 'loading');
            }
            return renderUnavailable(admission.code, 'unavailable', undefined, admission.missingHostMethods.join(', '));
        }
        return renderUnavailable('artifact_technical_admission_unavailable');
    };
    const renderAccountEncryptionModeReadiness = (): React.ReactElement => (
        accountModePending
            ? !insideWidgetFrame && (accountModeReadRetrying || accountModeHomeEndpoint === 'connecting')
                ? <PluginSurfaceLoadingMarker reason="account_encryption_mode_pending" />
                : renderUnavailable('account_encryption_mode_pending', 'loading')
            // The Home did not answer the Account-mode read: Retry runs that read again now.
            : renderUnavailable('account_encryption_mode_unavailable', 'unavailable',
                accountEncryptionModeReadiness.status === 'unavailable' ? accountEncryptionModeReadiness.retry : undefined)
    );
    // Only a failed daemon answer can change on a re-ask; unsupported/idle/
    // invalid target answers keep no Retry because asking again cannot help.
    const renderMountedTargetProjectionFallback = (): React.ReactElement => {
        // The failed read's classification above; only a read in another phase is classified here.
        const fallback = mountedTargetFallback ?? resolveMountedTargetProjectionFallback(mountedTargetRead);
        return renderUnavailable(
            fallback.reasonCode,
            fallback.state,
            mountedTargetRetryable ? retryMountedTargetProjection : undefined,
        );
    };
    if (pluginDisabled) {
        return renderPluginSurfaceUnavailable('plugin_disabled', props.unavailableAction,
            'unavailable', undefined, projectedBrand?.displayName);
    }
    if (mountedTargetRead.recoveringOccurrence) return renderMountedTargetProjectionFallback();
    if (!renderGate.canRender) {
        if (renderGate.state === 'loading') {
            const { reason, state } = renderGate;
            return <PluginSurfacePresentation lifetime={controller}
                notice={(retained) => retained ? <PluginSurfaceLoadingMarker reason={reason} /> : renderUnavailable(reason, state)} />;
        }
        return renderUnavailable(renderGate.reason, renderGate.state);
    }
    if (shouldLoadAccountDeclaration) {
        return declarationLoad?.failure && declarationLoad.reader === availabilityReader && declarationLoad.pluginId === mountedPluginId
            ? renderUnavailable(declarationLoad.failure, 'unavailable', retryDeclaration)
            : renderUnavailable('plugin_ui_declaration_pending', 'loading');
    }
    // A retained Machine declaration still names the page while the Account
    // acquisition is unavailable. Present that owner's refusal before the
    // narrower host-method set can disguise it as a structural incompatibility.
    if (accountUnionMount && requesterAccountAdmission?.kind === 'unavailable'
        && requesterAccountAdmission.code === accountAcquisitionRefusal) {
        return renderUnavailable(requesterAccountAdmission.code);
    }
    if (!mountBinding) {
        return renderUnavailable(props.inlineMount
            ? 'inline_surface_binding_unavailable'
            : 'destination_binding_unavailable');
    }
    if (!surfacePlatformSupported) {
        return renderUnavailable('destination_platform_unavailable');
    }
    const boundSurface = selectedSurfaceBinding;
    // §3.2 r0.9 — target exactness fails CLOSED. A declared session/project/
    // project/browser placement whose principal identity this mount cannot
    // supply is the host failing to BIND the target; it is not an app surface.
    // Nothing is admitted: no host API, no mount, no context. The plugin sees the
    // canonical unavailable diagnostic instead of a target it would have to trust.
    if (!resolvedSurfaceTarget.resolved) {
        return renderUnavailable(resolvedSurfaceTarget.reason);
    }
    // A resolved Account mode is required before building a new renderer
    // context. Revalidation keeps only the incumbent presentation within its
    // controller lifetime; it does not replace current Account/Action admission.
    if (!accountEncryptionMode && (compactSurface || accountLocalInteractionEnabled)) {
        // The shell owns the Home notice. A compact surface leaves its slot empty.
        if (compactSurface) return null;
        // An offline Home is an outage, not a refusal: the open page and its form stay until it returns.
        return accountModePending || accountEncryptionModeReadiness.status === 'loading' || accountModeReadRetrying
            || accountModeHomeEndpoint === 'offline'
            ? <PluginSurfacePresentation lifetime={controller}
                notice={(retained) => retained
                    ? <PluginSurfaceLoadingMarker reason={accountEncryptionModeReadiness.status === 'loading'
                        ? 'account_encryption_mode_pending' : 'account_encryption_mode_unavailable'} />
                    : renderAccountEncryptionModeReadiness()} />
            : renderAccountEncryptionModeReadiness();
    }
    const surfaceTarget = resolvedSurfaceTarget.target;
    const resolvedHostApi = controller.hostApi;
    const structuralTransportHostMethods = resolveNegotiatedPluginSurfaceHostApiMethods({
        installedMethods: controller.admissionMethods,
        canPushToSurface: true,
    });
    if (inlineMountBinding && (
        !props.inlineMount
        || !inlineSlot
        || !selectedInlineBinding
        || selectedInlineBinding.role !== inlineSlot.role
        || selectedInlineBinding.targetKind !== inlineSlot.targetKind
        || selectedInlineBinding.surfaceContextPlacement !== inlineSlot.surfaceContextPlacement
    )) {
        return renderUnavailable('inline_surface_binding_unavailable');
    }
    if (props.inlineMount && !inlineMountBinding) {
        return renderUnavailable('inline_surface_binding_unavailable');
    }
    if (!surfaceMount) {
        return renderUnavailable('inline_surface_binding_unavailable');
    }
    // The generalized physical mount consumes B's exact facts. The embedded
    // arm deliberately has neither a destination nor A's launch identity.
    const mountLaunchInput = targetedBinding
        ? targetedRequest!.input
        : composerBinding
            ? composerBinding.mount.input
            : ephemeralBinding
                ? props.launchInput ?? null
            : ordinaryLaunchInput;
    const mountSubPath = hasEmbeddedRendererMount ? undefined : props.subPath;
    const mountLaunch = hasEmbeddedRendererMount ? undefined : ordinaryLaunch;
    const mountInstanceKey = targetedBinding
        ? targetedRequest!.instanceKey
        : composerBinding
            ? composerBinding.mount.instanceKey
            : ephemeralBinding
                ? mountedInstanceKey
            : props.mountInstanceKey;
    const renderDeclarative = (): React.ReactNode => {
        if (renderer.kind !== 'declarative') return null;
        const admittedModel = admitDeclarativeStaticModel({
            model: renderer.model,
            expectedPluginId: mountedPluginId,
        });
        if (!admittedModel) {
            return renderUnavailable('declarative_model_unavailable');
        }
        const model = admittedModel.model;
        const renderStaticModel = () => (
            <DeclarativePluginSurface
                environment={declarativePresentationEnvironment}
                pluginId={mountedPluginId}
                model={model}
                machineId={machineId}
                serverId={serverId}
                daemonSettingsTarget={hasEmbeddedRendererMount ? undefined : props.daemonSettingsTarget}
                perActiveServerIdentityId={hasEmbeddedRendererMount ? undefined : props.perActiveServerIdentityId}
                isDaemonSettingsTargetCurrent={hasEmbeddedRendererMount ? undefined : props.isDaemonSettingsTargetCurrent}
                settingsScopesEnabled={declarativeSettingsScopesEnabled}
                interactionEnabled={accountLocalInteractionEnabled}
                focusEligible={presentationFocusEligible}
                daemonInteractionEnabled={daemonOwnedInteractionEnabled}
                dispatchAction={controller.dispatchAction}
                resolveContributedAction={resolveContributedAction}
                actionAvailable={controller.installedMethods.includes('executeAction')}
                actionsReadOnly={controller.actionsReadOnly}
                {...(composerBinding ? { composerRef: composerBinding.mount.composer } : {})}
                applyComposer={controller.applyComposer}
                composerApplyAvailable={controller.installedMethods.includes('applyComposer')}
                pluginUiProjection={mountedPluginUiProjection}
                policyContext={hasEmbeddedRendererMount ? undefined : policyContext}
                openSurface={controller.openSurface}
                // UI-D02: availability is the FACTUAL installed set, exactly as
                // the document-source arms above already read it. An embedded
                // mount whose container supplied no destination binding installs
                // no handler and is therefore already unavailable here; adding
                // `hasEmbeddedMount` on top refused a Composer surface whose
                // scope DID bind the canonical navigation owner, so an enabled
                // control resolved after doing nothing.
                openSurfaceAvailable={controller.installedMethods.includes('openSurface')}
                accountLifetime={accountLifetime}
                dataClient={mountedPluginUiDataClient}
                renderTargetedSurface={hasEmbeddedMount ? undefined : renderTargetedSurface}
                {...(renderDeclarativeWidgetArea ? { renderWidgetArea: renderDeclarativeWidgetArea } : {})}
                // Nesting is structurally unsupported for EVERY embedded mount,
                // not only the targeted arm: an embedded Composer surface has no
                // B->C bridge either, and it was committing the same fallback
                // silently. A destination mount is excluded because it CAN mount
                // a targeted child, so its fallback means "this child is
                // unavailable", not "nesting is unsupported here".
                reportUnsupportedNestedTargetedSurface={hasEmbeddedMount
                    ? reportUnsupportedNestedTargetedSurface
                    : undefined}
                embeddedPresentation={surfaceMount.kind === 'embedded' ? surfaceMount.presentation : undefined}
                contrast={surfaceEnvironment.contrast}
            />
        );
        const documentSource = readRecord(renderer.documentSource);
        if (
            documentSource?.kind === 'resource'
            && readOptionalString(documentSource.resourceId)
            && targetedContributions !== null
        ) {
            // A missing Account lifetime preserves the incumbent inert static
            // snapshot. It never builds the document Host API/context; active
            // Accounts are withheld by the mode gate above instead.
            if (!accountEncryptionMode) return renderWithTargetedSurfaceBoundary(renderStaticModel());
            return renderWithTargetedSurfaceBoundary(
                <DeclarativePluginSurfaceWithDocumentSource
                    pluginId={mountedPluginId}
                    unavailableAction={props.unavailableAction}
                    staticModel={model}
                    documentSource={documentSource}
                    surfaceMount={surfaceMount}
                    surfaceTarget={surfaceTarget}
                    accountEncryptionMode={accountEncryptionMode}
                    environment={surfaceEnvironment}
                    surfaceTranslations={surfaceTranslations}
                    targetedContributions={targetedContributions}
                    preparedTargetedSurfaces={hasEmbeddedMount ? undefined : declarativeTargetedSurfaceInventory}
                    accountLifetime={accountLifetime}
                    dataClient={mountedPluginUiDataClient}
                    machineId={machineId}
                    serverId={serverId}
                    daemonSettingsTarget={hasEmbeddedRendererMount ? undefined : props.daemonSettingsTarget}
                    perActiveServerIdentityId={hasEmbeddedRendererMount ? undefined : props.perActiveServerIdentityId}
                    isDaemonSettingsTargetCurrent={hasEmbeddedRendererMount ? undefined : props.isDaemonSettingsTargetCurrent}
                    settingsScopesEnabled={declarativeSettingsScopesEnabled}
                    interactionEnabled={accountLocalInteractionEnabled}
                    focusEligible={presentationFocusEligible}
                    daemonInteractionEnabled={daemonOwnedInteractionEnabled}
                    controller={controller}
                    resolveContributedAction={resolveContributedAction}
                    pluginUiProjection={mountedPluginUiProjection}
                    policyContext={hasEmbeddedRendererMount ? undefined : policyContext}
                    renderTargetedSurface={hasEmbeddedMount ? undefined : renderTargetedSurface}
                    reportUnsupportedNestedTargetedSurface={hasEmbeddedMount
                        ? reportUnsupportedNestedTargetedSurface
                        : undefined}
                    {...(renderDeclarativeWidgetArea ? { renderWidgetArea: renderDeclarativeWidgetArea } : {})}
                    embeddedPresentation={surfaceMount.kind === 'embedded' ? surfaceMount.presentation : undefined}
                    {...(composerBinding ? { composerRef: composerBinding.mount.composer } : {})}
                />
            );
        }
        return renderWithTargetedSurfaceBoundary(renderStaticModel());
    };

    const resolveRendererArtifact = (
        projectedContribution: Readonly<Record<string, unknown>> | null,
        rendererKind: 'hostedWeb' | 'reactNative',
    ) => {
        const contribution = resolveBundledPluginUiRendererArtifact(projectedContribution,
            accountLifetime ? readCurrentPluginUiRendererProjection(accountLifetime.scope) : null);
        const selectsMachineRenderer = (selectedSurfaceBinding?.targetKind === 'deploymentEnvironment' && accountExecutionOrigin === null)
            || (contribution?.artifactSelectionOwner === 'daemonProjection'
                && props.contextualExecutionTarget?.installationId !== undefined);
        if (!selectsMachineRenderer || !descriptor || !needsMachineExecution || (selectedSurfaceBinding?.kind !== 'destination' || selectedSurfaceBinding.container !== 'appPage')) {
            return { contribution, exactSelectionMissing: false };
        }
        const exactContribution = resolveQualifiedPluginPageArtifact({
            projection: pluginExecution.machineProjection,
            pagePlacementId: descriptor.id,
            pluginId: descriptor.pluginId,
            occurrenceId: pluginExecution.selectedSupply?.occurrenceId ?? null,
            executionOrigin,
            rendererKind,
        });
        // Another person's computer does not replace the version the App or this Account already has.
        if (contribution && accountLifetime && machineId
            && readCurrentPluginUiRendererProjection(accountLifetime.scope).accountProjection?.installedPackagesById[descriptor.pluginId]
            && isUiAccountActionForeignMachine(accountLifetime.scope, machineId)) {
            return { contribution, exactSelectionMissing: false };
        }
        return { contribution: exactContribution, exactSelectionMissing: exactContribution === null };
    };
    const renderMissingPageArtifact = () => machineConnectionPending || pluginExecution.loading
        ? renderUnavailable('plugin_ui_declaration_pending', 'loading')
        : renderUnavailable('artifact_not_current');

    const renderHostedWebPane = (
        contributionId: string,
        projectedContribution: Readonly<Record<string, unknown>> | null,
        inlineDocument?: PluginHostedHtmlSourceV1,
        inlineDocumentNetworkOrigins?: readonly string[],
        inlineDocumentNetwork?: 'none' | 'open',
    ) => {
        const { contribution, exactSelectionMissing } = resolveRendererArtifact(projectedContribution, 'hostedWeb');
        if (exactSelectionMissing) return renderMissingPageArtifact();
        if (!accountEncryptionMode) {
            return renderAccountEncryptionModeReadiness();
        }
        const explicitBrowserTarget = hasEmbeddedRendererMount
            ? null
            : readSurfaceBrowserTarget({
                resourceBrowserTarget: props.resourceBrowserTarget,
                descriptor: descriptor!,
            });
        // Generated V2 hosted web has an Artifact-owned byte source, not an
        // author/mount supplied URL or Session preview. Legacy projections keep
        // their established explicit-target/preview behavior below.
        const browserTarget = inlineDocument || contribution?.generatedV2 === true
            ? null
            : explicitBrowserTarget ?? resolveHostedWebStaticAssetBrowserTarget({
                contribution,
                sessionId: props.sessionId,
                machineId,
            });
        const preview = props.localServicePreviewState && browserTarget?.kind === 'localServicePreview'
            ? selectLocalServicePreviewByBrowserTarget(props.localServicePreviewState, browserTarget)
            : null;

        // UI-D02: the bridge still publishes the mount's factual served set,
        // while renderer eligibility comes from the shared structural admission
        // owner below. A transient daemon outage therefore stays a typed runtime
        // unavailability instead of de-admitting only hosted web.
        const requiredHostMethods = readRequiredPluginSurfaceHostMethods(
            inlineDocument ? renderer.requiredHostMethods : contribution?.requiredHostMethods,
        );
        const hostedWebInteractionEnabled = controller.interactive && rendererInteractionEnabled;
        const canonicalHostedSource = inlineDocument !== undefined || contribution?.generatedV2 === true;
        const hostedWebTechnicalAdmission = canonicalHostedSource
            ? resolvePluginUiRendererTechnicalAdmission<PluginHostedHtmlSourceV1 | PluginUiHostedWebArtifactTechnicalAdmission>({
                requiredHostMethods,
                structuralHostMethods: structuralTransportHostMethods,
                resolveSourceAdmission: () => inlineDocument ?? resolvePluginUiHostedWebArtifactTechnicalAdmission({
                    contribution,
                    pluginId: mountedPluginId,
                    channel: surfaceChannel,
                }),
            })
            : null;
        // Hosted SDK clients negotiate the sole Host API version. A generated mount
        // therefore cannot lend the bridge a context until the exact daemon
        // target snapshot has arrived; an old cached target never qualifies.
        if (canonicalHostedSource && renderRequiresTargetSnapshot && !targetedContributions) {
            return renderMountedTargetProjectionFallback();
        }
        const canonicalHostApi = canonicalHostedSource
            && hostedWebTechnicalAdmission?.kind === 'available'
            && (!renderRequiresTargetSnapshot || targetedContributions !== null)
            ? {
                authorPlugin: {
                    id: mountedPluginId,
                    version: readOptionalString(contribution?.pluginVersion ?? descriptor?.pluginVersion)
                        ?? readOptionalString(installedPackagesById?.[mountedPluginId]?.version)
                        ?? '0.0.0',
                },
                mount: surfaceMount,
                // The hosted guest NEGOTIATES ONCE and freezes the advertised
                // set for the life of the mount, so this must be the STRUCTURAL
                // set (`admissionMethods`), not the live-narrowed one. A mount
                // that first handshakes while the daemon is unreachable would
                // otherwise never regain `readResource`/`watchResource`. Live
                // narrowing still applies per request: the one host-API owner
                // answers a structurally installed but currently unreachable
                // method with the retryable `unavailable` envelope. Same
                // separation the React Native adapter already makes.
                methods: resolvedHostApi.admissionMethods,
                pendingApproval,
                machineConnectionPending,
                machineExecutionReady,
                requesterExecutionReady,
                // §3.2/§3.3: the hosted-web binding carries the SAME exact
                // target, semantic theme and translation bundle the React Native
                // mount receives, resolved by the one context owner.
                target: surfaceTarget,
                accountEncryptionMode,
                translations: surfaceTranslations,
                ...(postedGifMediaRevision ? { postedGifMediaRevision } : {}),
                ...(targetedContributions ? { targetedContributions } : {}),
            }
            : undefined;
        if (canonicalHostedSource && hostedWebTechnicalAdmission?.kind !== 'available') {
            return renderTechnicalAdmissionRefusal(hostedWebTechnicalAdmission);
        }

        const hostedArtifactAdmission = hostedWebTechnicalAdmission?.kind === 'available'
            && 'artifactGraph' in hostedWebTechnicalAdmission.sourceAdmission
            ? hostedWebTechnicalAdmission.sourceAdmission
            : null;

        const paneProps: React.ComponentProps<typeof PluginHostedWebPane> = {
            contributionId,
            unavailableAction: props.unavailableAction,
            ...(hostedArtifactAdmission && props.webRecoveryAction ? { webRecoveryAction: props.webRecoveryAction } : {}),
            surfaceContext: controller.surfaceContext,
            ...(inlineDocument
                ? {
                    inlineDocument,
                    inlineDocumentNetworkOrigins,
                    inlineDocumentNetwork,
                    projectedContribution: null,
                    pluginUiProjection: mountedPluginUiProjection,
                }
                : {
                    // Render the contribution selected for this admission.
                    // A newer broad projection must not retarget incumbent
                    // bytes before the renderer-selection owner commits it.
                    projectedContribution: contribution as PluginUiHostedWebProjection | null,
                    pluginUiProjection: mountedPluginUiProjection,
                }),
            endpointUrl: preview?.accessUrl ?? null,
            expiresAt: preview?.expiresAt ?? null,
            platform: props.platform,
            nowMs: props.nowMs,
            hostApi: resolvedHostApi,
            canonicalHostApi,
            ...(embeddedFallback === undefined ? {} : { targetedFallback: embeddedFallback }),
            ...(physicalComposerSubscriptionPublisherSetter
                ? { setComposerSubscriptionPublisher: physicalComposerSubscriptionPublisherSetter }
                : {}),
            interactionEnabled: hostedWebInteractionEnabled,
            focusEligible: presentationFocusEligible,
            mountInstanceKey,
            ...(props.onIntrinsicHeightChange
                ? { onIntrinsicHeightChange: props.onIntrinsicHeightChange }
                : {}),
            isCurrent: controller.isCurrent,
            mountLifetime: controller,
            accountLifetime,
            prepareMountedRenderScope,
            subscribeResourceInvalidations: controller.subscribeResourceInvalidations,
            policyContext,
            ...(createMountedHostedWebAccountDataBridge === undefined
                ? {}
                : { createAccountDataBridge: createMountedHostedWebAccountDataBridge }),
            ...(mountLaunchInput === undefined ? {} : { launchInput: mountLaunchInput }),
            ...(mountLaunch === undefined ? {} : { launch: mountLaunch }),
            ...(mountSubPath === undefined ? {} : { subPath: mountSubPath }),
            ...(composerBinding ? { composerRef: composerBinding.mount.composer } : {}),
        };
        if (contribution?.generatedV2 === true) {
            return (
                <PluginHostedWebArtifactAdoptionPane
                    paneProps={paneProps}
                    accountEncryptionMode={accountEncryptionMode}
                    platform={surfacePlatform}
                    reader={availabilityReader}
                    accountLifetime={accountLifetime}
                    exactArtifactSource={exactArtifactSource}
                    executionOrigin={executionOrigin ?? null}
                    artifactSources={readPluginUiArtifactDaemonSources(contribution)}
                    onAccountHosting={reportAccountHosting}
                    admission={hostedArtifactAdmission}
                    isCurrent={controller.isCurrent}
                />
            );
        }

        return (
            <PluginHostedWebPane
                {...paneProps}
            />
        );
    };

    const renderHostedHtml = (): React.ReactNode => {
        if (renderer.kind !== 'hostedHtml') return null;
        const source = PluginHostedHtmlSourceV1Schema.safeParse(renderer.source);
        if (!source.success) return renderUnavailable('hosted_html_source_invalid');
        // Installed plugins retain their full public ABI. This canonical
        // normalization supplies CSP egress only; the caller-authored Session
        // capability ceiling is deliberately not applied on this path.
        const capabilities = resolvePluginUiHostedHtmlCapabilityRequestV1(renderer);
        if (!capabilities) return renderUnavailable('hosted_html_source_invalid');
        const override = props.guestNetworkOverride === undefined ? null : UiSurfaceNetworkRequestV1Schema.safeParse(props.guestNetworkOverride);
        if (override && !override.success) return renderUnavailable('hosted_html_source_invalid');
        const requestedNetwork = override?.success ? normalizeUiSurfaceCapabilityRequestV1(override.data) : capabilities;
        if (!requestedNetwork) return renderUnavailable('hosted_html_source_invalid');
        const network = intersectUiSurfaceNetworkPoliciesV1(requestedNetwork, capabilities);
        return renderWithTargetedSurfaceBoundary(renderHostedWebPane(
            mountedContributionId,
            null,
            source.data,
            network.networkOrigins,
            network.network === 'origins' ? undefined : network.network,
        ));
    };

    const renderHostedWeb = (): React.ReactNode => {
        if (renderer.kind !== 'hostedWeb') return null;
        if (hasEmbeddedRendererMount) {
            if (!mountedRendererArtifact) {
                return renderUnavailable(composerBinding
                    ? 'composer_renderer_artifact_unavailable'
                    : 'targeted_renderer_artifact_unavailable');
            }
            const embeddedPane = renderHostedWebPane(
                selectedEmbeddedRenderer!.identity.localId,
                mountedRendererArtifact,
            );
            return targetedBinding
                ? renderWithTargetedSurfaceBoundary(embeddedPane)
                : embeddedPane;
        }
        const hostedWebMount = resolveHostedWebProjectionMount({
            pluginId: descriptor!.pluginId,
            contributionId: renderer.contributionId,
            entriesById: props.pluginUiProjection?.hostedWebById ?? {},
        });
        return renderHostedWebPane(
            hostedWebMount?.contributionId ?? '',
            hostedWebMount?.contribution ?? null,
        );
    };

    // The Store lists published plugins; one that lives in a folder on that computer is not among them.
    const installSource = installedPackagesById?.[mountedPluginId]?.source?.kind;
    const openInstall = installSource === 'marketplace' || installSource === 'package'
        ? () => router.push(buildPluginsHomeRoute('app', { view: 'search',
            query: projectedBrand?.displayName ?? installedPackagesById?.[mountedPluginId]?.displayName ?? mountedPluginId }))
        : undefined;

    const renderReactNative = (): React.ReactNode => {
        if (renderer.kind !== 'reactNative') return null;
        if (!reactNativeFeatureEnabled) return renderUnavailable('feature_gate_disabled');
        if (!accountEncryptionMode) {
            return renderAccountEncryptionModeReadiness();
        }
        if (hasEmbeddedRendererMount && !mountedRendererArtifact) {
            return renderUnavailable(composerBinding
                ? 'composer_renderer_artifact_unavailable'
                : ephemeralBinding
                    ? 'ephemeral_renderer_artifact_unavailable'
                    : 'targeted_renderer_artifact_unavailable');
        }
        const contributionId = selectedEmbeddedRenderer
            ? selectedEmbeddedRenderer.identity.localId
            : resolvePluginUiProjectionContributionId({
                family: 'reactNativeBundle',
                pluginId: descriptor!.pluginId,
                contributionId: renderer.contributionId,
                entriesById: props.pluginUiProjection?.reactNativeBundlesById ?? {},
            });
        const projectedContribution = selectedEmbeddedRenderer
            ? mountedRendererArtifact
            : contributionId
                ? props.pluginUiProjection?.reactNativeBundlesById[contributionId] ?? null
                : null;
        const { contribution, exactSelectionMissing } = resolveRendererArtifact(projectedContribution, 'reactNative');
        if (exactSelectionMissing) return renderMissingPageArtifact();
        const runtime = readReactNativeRuntimeState(
            contribution ?? null,
            props.platform === 'ios' || props.platform === 'android' ? props.platform : 'web',
        );
        const cacheIdentity = runtime?.cacheIdentity ?? null;
        const resolvedRnContributionId = contribution?.contributionId
            ? String(contribution.contributionId)
            : contributionId ?? '';
        const artifactGraph = readPluginUiGeneratedArtifactGraph(contribution);
        const daemonProjectionSelection = readPluginUiDaemonProjectionSelection(contribution);
        const generatedV2 = contribution?.generatedV2 === true;
        // Daemon-offline continuity may retain a same-Account visual snapshot,
        // but Account retirement is a disclosure boundary. Do not hand the RN
        // renderer an inert state that would preserve Account-A component/data
        // state while no current Account lifetime exists.
        if (generatedV2 && !accountLocalInteractionEnabled) {
            return renderUnavailable('account_scope_unavailable');
        }
        const moduleReference = generatedV2
            ? readPluginUiGeneratedReactNativeModuleReference(artifactGraph)
            : undefined;
        const reactNativeRequiredHostMethods = readRequiredPluginSurfaceHostMethods(
            renderer.requiredHostMethods ?? contribution?.requiredHostMethods,
        );
        const reactNativeTechnicalAdmission = generatedV2
            ? resolvePluginUiRendererTechnicalAdmission({
                requiredHostMethods: reactNativeRequiredHostMethods,
                structuralHostMethods: structuralTransportHostMethods,
                resolveSourceAdmission: () => isPluginUiReactNativeArtifactTechnicallyAdmitted({
                    artifactGraph,
                    cacheIdentity,
                    moduleReference,
                })
                    ? true
                    : null,
            })
            : null;
        const generatedArtifactAdmissionSatisfied = !generatedV2
            || reactNativeTechnicalAdmission?.kind === 'available';
        // The same CommonJS evaluator is the only executable Artifact backend
        // on web, iOS, and Android. Tests may inject the same backend contract.
        const effectiveReactNativeLoaderBackend =
            props.reactNativeLoaderBackend ?? resolveDefaultReactNativeLoaderBackend();
        // A daemon-projected artifact must wait for its occurrence selection.
        // A usable Machine can precede publication of that renderer selection.
        const daemonProjectionPending = contribution?.artifactSelectionOwner === 'daemonProjection'
            && !daemonProjectionSelection
            && (machinePrerequisitesPending || pluginExecution.loading);
        const load = !daemonProjectionPending
            && runtime?.decision.state === 'load'
            && runtime.loadPolicy?.source === 'installedArtifact'
            && cacheIdentity
            && generatedArtifactAdmissionSatisfied
            && artifactGraph
            && availabilityReader
            && accountLifetime
            ? createPluginUiReactNativeInstalledArtifactLoad({
                identity: cacheIdentity,
                executionOrigin,
                daemons: readPluginUiArtifactDaemonSources(contribution),
                onAccountHosting: reportAccountHosting,
                artifactGraph,
                reader: availabilityReader,
                accountLifetime,
                ...(exactArtifactSource
                    ? {
                        daemon: exactArtifactSource,
                    }
                    : {}),
                ...(daemonProjectionSelection
                    ? {
                        daemonProjectionSelection: {
                            ...daemonProjectionSelection,
                            // An embedded renderer carries no host stamp: its version is that of the Machine it was read from.
                            ...(!daemonProjectionSelection.transport && hasEmbeddedRendererMount && props.machineId && serverId
                                ? { transport: { machineId: props.machineId, serverId } } : {}),
                            isCurrent: controller.isCurrent,
                        },
                    }
                    : {}),
                moduleReference,
                backend: effectiveReactNativeLoaderBackend,
                isCurrent: controller.isCurrent,
            })
            : undefined;
        // §3.1: the RN transport's surface context is the CONTROLLER's — the same
        // one the API answering its requests was built from. The mount previously
        // stamped the renderer's bundle contribution here while the host API
        // stamped the declaring contribution, so an envelope and its answer named
        // two different contributions.
        const requestSurface = contributionId ? controller.surfaceContext : undefined;
        const reactNativeInteractionEnabled = controller.interactive
            && rendererInteractionEnabled
            && generatedArtifactAdmissionSatisfied;
        if (!generatedV2 || !artifactGraph || !requestSurface) {
            return renderUnavailable('canonical_render_context_unavailable');
        }
        if (renderRequiresTargetSnapshot && !targetedContributions) {
            return renderMountedTargetProjectionFallback();
        }
        if (reactNativeTechnicalAdmission?.kind !== 'available') {
            return renderTechnicalAdmissionRefusal(reactNativeTechnicalAdmission);
        }
        const renderOccurrenceId = readOptionalString(baseControllerFacts.occurrenceId);
        const pluginVersion = readOptionalString(contribution?.pluginVersion) ?? '0.0.0';
        const canonicalRenderIdentity = {
            pluginId: mountedPluginId,
            pluginVersion,
            viewId: mountedContributionId,
            mount: surfaceMount,
            occurrenceId: renderOccurrenceId,
            sharedScopeIdentity: derivePluginUiEphemeralSharedScopeIdentity({
                accountLifetime, pluginId: mountedPluginId, occurrenceId: renderOccurrenceId,
                accountExecutionOrigin, artifactDigest: artifactGraph.digest, executionOrigin,
            }, {
                admission: accountUnionMount || !executionOrigin ? declarationAdmission : undefined,
                pluginVersion,
            }, cacheIdentity ? {
                artifactId: cacheIdentity.artifactId,
                contributionId: cacheIdentity.contributionId,
                platform: cacheIdentity.platform,
                tier: 'reactNative',
            } : undefined),
            artifactDigest: artifactGraph.digest,
            accountExecutionOrigin,
            platform: props.platform ?? resolvedHostApi.platform,
            sessionId: props.sessionId,
            target: surfaceTarget,
            accountEncryptionMode,
            translations: surfaceTranslations,
            targetedContributions: targetedContributions ?? undefined,
            pendingApproval,
            machineConnectionPending,
            machineExecutionReady,
            requesterExecutionReady,
            executionOrigin,
            ...(projectedBrand ? { brand: projectedBrand } : {}),
            ...(brandTargetPresentation
                ? {
                    brandTargetPresentation,
                }
                : {}),
            accountLifetime,
        };
        const descriptorDisplayRecord = readRecord(
            hasEmbeddedRendererMount ? contribution?.display : descriptor!.display,
        );
        const descriptorDisplay = hasEmbeddedRendererMount ? null : readPluginSurfaceDisplay(descriptor!);
        const snapshotTitle = hasEmbeddedRendererMount
            ? readOptionalString(descriptorDisplayRecord?.label)
                ?? readOptionalString(descriptorDisplayRecord?.title)
                ?? mountedSurfaceId
            : resolvePluginDisplayString({
                developerFallback: descriptorDisplay?.developerFallback,
                keys: [descriptorDisplay?.labelKey, descriptorDisplay?.titleKey],
                resolveKey: (key) => loadedSurfaceTranslations[key] ?? null,
            })
                ?? readOptionalString(descriptorDisplayRecord?.label)
                ?? readOptionalString(descriptorDisplayRecord?.title)
                ?? descriptor!.id;
        return renderWithTargetedSurfaceBoundary(
            <PluginReactNativeSurfaceHost
                openableSqliteTarget={controller.openableSqliteTarget}
                openableContentViewer={effectiveControllerBinding?.openableContent !== undefined && controller.openableSqliteTarget === undefined}
                {...(renderDeclarativeWidgetArea ? { renderWidgetArea: renderDeclarativeWidgetArea } : {})}
                entityDragBinding={entityDragBinding}
                readLiveStreamViewing={controller.readLiveStreamViewing}
                machineId={machineId ?? null}
                liveStreamServerId={serverId ?? null}
                surfaceId={mountedSurfaceId}
                mountInstanceKey={mountInstanceKey}
                {...((composerBoundaryResetKey ?? ephemeralBoundaryResetKey) === undefined
                    ? {}
                    : { boundaryResetKey: composerBoundaryResetKey ?? ephemeralBoundaryResetKey })}
                snapshotTitle={snapshotTitle}
                framedByOwner={hasEmbeddedRendererMount}
                requestSurface={requestSurface}
                decision={runtime?.decision ?? {
                    state: 'fallback',
                    reason: contributionId ? 'feature_disabled' : 'unknown',
                    diagnostics: contributionId ? ['react_native_loader_unavailable'] : ['react_native_contribution_unavailable'],
                    fallback: readFallbackRef(hasEmbeddedRendererMount ? contribution?.fallback : descriptor!.fallback),
                }}
                {...(runtime?.loadPolicy ? { loadPolicy: runtime.loadPolicy } : {})}
                {...(runtime?.cacheKey ? { cacheKey: runtime.cacheKey } : {})}
                load={load}
                loaderPending={!load && (daemonProjectionPending || machinePrerequisitesPending)}
                unavailableAction={props.unavailableAction}
                codeSupplier={readPluginCodeSupplier(contribution)}
                onCodeFromOtherComputer={props.onCodeFromOtherComputer}
                onInstall={openInstall}
                hostApi={resolvedHostApi}
                runPress={runPress}
                actionControls={controller.actionControls}
                readMachineResourceRecovery={readMachineResourceRecovery}
                {...(targetedBinding || composerBinding || ephemeralBinding ? {
                    ...(embeddedFallback !== undefined && composerRole !== 'controlCompact'
                        ? { targetedFallback: embeddedFallback }
                        : {}),
                    ...(composerRole === 'controlCompact'
                        ? { statePresentation: 'control' as const }
                        : {}),
                    ...(targetedBinding ? {
                    onTargetedSurfaceRenderFailure: reportTargetedSurfaceRenderFailure,
                    } : {}),
                } : {})}
                mountLifetime={controller}
                resourceStore={controller.resourceStore}
                interactionEnabled={reactNativeInteractionEnabled}
                focusEligible={presentationFocusEligible}
                embeddedPresentation={surfaceMount.kind === 'embedded' ? surfaceMount.presentation : undefined}
                {...(cacheIdentity && renderOccurrenceId ? {
                    loadedRuntimeIdentity: {
                        pluginId: cacheIdentity.pluginId,
                        occurrenceId: renderOccurrenceId,
                        artifactDigest: cacheIdentity.artifactDigest,
                        machineId: exactArtifactSource?.machineId ?? machineId ?? null,
                        serverId: exactArtifactSource?.serverId ?? serverId ?? null,
                    },
                } : {})}
                dataClient={mountedPluginUiDataClient}
                subscribeResourceInvalidations={controller.subscribeResourceInvalidations}
                canonicalRenderIdentity={canonicalRenderIdentity}
                launchInput={mountLaunchInput}
                launch={mountLaunch}
                subPath={mountSubPath}
                {...(composerBinding ? { composerRef: composerBinding.mount.composer } : {})}
                {...(physicalComposerSubscriptionPublisherSetter
                    ? { setComposerSubscriptionPublisher: physicalComposerSubscriptionPublisherSetter }
                    : {})}
                // Only an outer physical mount receives the private bridge.
                // Embedded B renders deliberately get no B→C path.
                renderTargetedSurface={hasEmbeddedMount ? undefined : renderReactTargetedSurface}
                // The reason tracks the SAME fact that withheld the bridge above:
                // every embedded mount — targeted B and Composer alike — is already
                // one level deep. Keying it to `targetedBinding` left a Composer-
                // embedded RN mount with no bridge AND no reason, so its author's
                // `<TargetedSurface>` vanished with no diagnostic at all.
                targetedSurfaceUnavailableReason={hasEmbeddedMount ? 'unsupported_nested_targeted_surface' : undefined}
            />
        );
    };

    // The daemon registry remains the renderer-admission owner. This adapter
    // only narrows its deliberately opaque projection carrier before handing
    // the already-admitted arm to the shared physical renderer dispatcher.
    if (!isUiSurfaceRendererKind(renderer.kind)) return null;
    const rendererHost = (
        <UiSurfaceRendererHost
            kind={renderer.kind}
            renderers={{
                declarative: renderDeclarative,
                hostedHtml: renderHostedHtml,
                hostedWeb: renderHostedWeb,
                reactNative: renderReactNative,
            }}
        />
    );
    return (
        <PluginSurfacePresentation lifetime={controller}>
        <InputTypePickerHostProvider enabled={renderer.kind === 'reactNative'}
            machineId={machineId ?? undefined} serverId={serverId} sessionId={props.sessionId}
            pluginUiProjection={mountedPresentationUiProjection} pluginUiMachineId={machineId ?? null}
            accountLifetime={accountLifetime ?? undefined} isCurrent={controller.isCurrent}
            contextKey={surfaceTargetAuthorityKey ?? undefined}>
            {pluginExecution.canChooseMachine && (showsExecutionOriginSelector || (ephemeralMachineChoice && machineRecovery)) ? (
                <WidgetFrameHeaderAction>{inHeader => {
                    const chip = <PluginMachineExecutionOriginSelectorView selection={pluginExecution.selection}
                        // A picker's chip answers its host's "Choose another Machine"; placements keep their own picker.
                        {...(ephemeralMachineChoice ? { pluginId: mountedPluginId, pagePicker } : {})}
                        presentation="chip" compact={inHeader} groupTitle={t('settingsPlugins.executionOriginTitle')}
                        testIDPrefix="plugin-surface-execution" />;
                    return inHeader ? chip : (
                        <View style={[surfaceHostStyles.executionOriginBand, { paddingHorizontal: executionOriginBandInsetPx },
                            widgetGlance ? surfaceHostStyles.executionOriginBandInWidget : null]}>
                            {chip}
                        </View>
                    );
                }}</WidgetFrameHeaderAction>
            ) : null}
        {/* A framed widget’s Machine-dependent data has its own recovery chip. Account bodies keep reading while
            optional Machine Actions connect. A page with a Machine chip owns the connection status in its header. */}
        {machineConnectionPending && !widgetOwnsMachineConnection && !pageOwnsMachineChip ? <PluginSurfaceConnectingLine /> : null}
        <PluginSurfaceSourceCauseContext.Provider value={sourceCause}>
        <PluginSurfaceMachineRecoveryContext.Provider value={machineRecovery ?? null}>
            {/* Always mounted: an upload starting after first paint must not remount the surface. */}
            <PluginArtifactHostingStatusProvider isCurrent={controller.isCurrent}
                completion={accountHosting?.owner === controller ? accountHosting.completion : null}>
                {rendererHost}
            </PluginArtifactHostingStatusProvider>
        </PluginSurfaceMachineRecoveryContext.Provider>
        </PluginSurfaceSourceCauseContext.Provider>
        {controller.actionControls ? <MountedPluginActionControls controls={controller.actionControls} /> : null}
        {pluginActionApproval.approvalPending && pluginActionApproval.approvalId ? (
            <ActionApprovalPendingNotice testID="plugin-surface-approval-pending"
                message={t('approvals.status.open')} summary={pluginActionApproval.approvalSummary}
                onOpenApproval={pluginActionApproval.openApproval} />
        ) : null}
        </InputTypePickerHostProvider>
        </PluginSurfacePresentation>
    );
}

export function PluginSurfacePlacementHost(props: Readonly<{
    placement: PluginUiPhysicalSurfacePlacementProjection;
    resourceBrowserTarget?: unknown;
    contextualExecutionTarget?: PluginExecutionOriginContextualTarget | null;
    machineId?: string | null;
    serverId?: string | null;
    sessionId?: string | null;
    agentId?: string | null;
    projectId?: string | null;
    projectContext?: ProjectWidgetAreaContextV1 | null;
    deploymentEnvironment?: PluginSurfaceTargetFacts['deploymentEnvironment'];
    pluginUiProjection?: PluginUiProjectionModel | null;
    localServicePreviewState?: LocalServicePreviewState | null;
    platform?: LocalServicePreviewPlatform;
    formFactor?: PluginUiDestinationRuntimeFormFactorV1;
    channel?: PluginUiChannelV1;
    nowMs?: () => number;
    binding?: BoundPluginSurfaceBinding;
    /** EU-5a: the launch input the opener passed for THIS selected placement. */
    launchInput?: PluginUiLaunchInputV1;
    joinedArtifact?: HostedJoinedArtifact;
    launch?: PluginPageLaunchOpen;
    guestNetworkOverride?: UiSurfaceNetworkRequestV1;
    /** Resolver-stamped ephemeral instance identity; absent for legacy singleton mounts. */
    mountInstanceKey?: PluginUiInstanceKeyV1;
    /** Validated current framed-renderer height; the outer placement owns sizing. */
    onIntrinsicHeightChange?: (height: number) => void;
    /** Recovery owned by the enclosing destination route. */
    unavailableAction?: SurfaceStateAction;
    webRecoveryAction?: SurfaceStateAction;
    /** EU-5b: the plugin-local location, for a full-page (`app.page`) mount. */
    subPath?: PluginUiSubPathV1;
    projectionInteractionEnabled?: boolean;
    isHostCurrent?: () => boolean;
    policyContext?: PluginUiPolicyEvaluationContext;
    reactNativeLoaderBackend?: PluginReactNativeLoaderBackend;
    inlineMount?: Readonly<{
        role: PluginUiInlineSurfaceRoleV1;
        presentation: 'content' | 'fill';
    }>;
    reviewContext?: PluginUiReviewContextV1;
}>): React.ReactElement | null {
    return (
        <PluginSurfaceHost
            descriptor={props.placement}
            renderer={props.placement.renderer}
            resourceBrowserTarget={props.resourceBrowserTarget}
            contextualExecutionTarget={props.contextualExecutionTarget}
            machineId={props.machineId}
            serverId={props.serverId}
            sessionId={props.sessionId}
            agentId={props.agentId}
            projectId={props.projectId}
            projectContext={props.projectContext}
            deploymentEnvironment={props.deploymentEnvironment}
            pluginUiProjection={props.pluginUiProjection}
            localServicePreviewState={props.localServicePreviewState}
            platform={props.platform}
            formFactor={props.formFactor}
            channel={props.channel}
            nowMs={props.nowMs}
            binding={props.binding}
            launchInput={props.launchInput}
            joinedArtifact={props.joinedArtifact}
            launch={props.launch}
            guestNetworkOverride={props.guestNetworkOverride}
            mountInstanceKey={props.mountInstanceKey}
            {...(props.onIntrinsicHeightChange
                ? { onIntrinsicHeightChange: props.onIntrinsicHeightChange }
                : {})}
            unavailableAction={props.unavailableAction}
            {...(props.webRecoveryAction ? { webRecoveryAction: props.webRecoveryAction } : {})}
            subPath={props.subPath}
            projectionInteractionEnabled={props.projectionInteractionEnabled}
            isHostCurrent={props.isHostCurrent}
            policyContext={props.policyContext}
            reactNativeLoaderBackend={props.reactNativeLoaderBackend}
            inlineMount={props.inlineMount}
            reviewContext={props.reviewContext}
        />
    );
}

export type PluginInlineSurfaceHostProps = Omit<
    React.ComponentProps<typeof PluginSurfacePlacementHost>,
    'inlineMount' | 'placement'
> & Readonly<{
    placement: PluginUiInlineSurfacePlacementProjection;
    // The admitted role/presentation pairs are Registry-derived in Protocol.
    // This host does not keep a second hand-maintained union of them.
    inlineMount: PluginUiInlineSurfaceMountV1;
}>;

/** Thin physical adapter over the one Surface Registry and PluginSurfaceHost. */
export function PluginInlineSurfaceHost(
    props: PluginInlineSurfaceHostProps,
): React.ReactElement | null {
    return <PluginSurfacePlacementHost {...props} />;
}

/**
 * Thin Settings-route adapter over the one bound surface host. Settings pages
 * have the same Registry-normalized destination binding as every other plugin
 * destination; this component deliberately adds no renderer or host-API path.
 */
export function PluginSettingsPageHost(props: Readonly<{
    page: PluginUiSettingsPageProjection;
    machineId?: string | null;
    serverId?: string | null;
    /** Explicit Settings-route daemon target; `null` intentionally disables origin fallback. */
    daemonSettingsTarget?: ScopedPluginSettingsDaemonTarget | null;
    /** Portable selected-server identity for Account perActiveServer bindings. */
    perActiveServerIdentityId?: string | null;
    isDaemonSettingsTargetCurrent?: (target: ScopedPluginSettingsDaemonTarget) => boolean;
    /** Settings-only availability is independent of this mount's action bridge. */
    settingsScopesEnabled?: Readonly<{ account: boolean; daemon: boolean }>;
    pluginUiProjection?: PluginUiProjectionModel | null;
    /** The page's plugin-local location; `''` at the page root. */
    subPath?: PluginUiSubPathV1;
    platform?: LocalServicePreviewPlatform;
    channel?: PluginUiChannelV1;
    nowMs?: () => number;
    /** Settings-route navigation is supplied by the one qualified host resolver. */
    binding?: BoundPluginSurfaceBinding;
    /** Recovery owned by the enclosing Settings route. */
    unavailableAction?: SurfaceStateAction;
    projectionInteractionEnabled?: boolean;
    policyContext?: PluginUiPolicyEvaluationContext;
    reactNativeLoaderBackend?: PluginReactNativeLoaderBackend;
}>): React.ReactElement | null {
    return (
        <PluginSurfaceHost
            descriptor={props.page}
            renderer={props.page.renderer}
            machineId={props.machineId}
            serverId={props.serverId}
            daemonSettingsTarget={props.daemonSettingsTarget}
            perActiveServerIdentityId={props.perActiveServerIdentityId}
            isDaemonSettingsTargetCurrent={props.isDaemonSettingsTargetCurrent}
            settingsScopesEnabled={props.settingsScopesEnabled}
            pluginUiProjection={props.pluginUiProjection}
            subPath={props.subPath}
            platform={props.platform}
            channel={props.channel}
            nowMs={props.nowMs}
            binding={props.binding}
            unavailableAction={props.unavailableAction}
            projectionInteractionEnabled={props.projectionInteractionEnabled}
            policyContext={props.policyContext}
            reactNativeLoaderBackend={props.reactNativeLoaderBackend}
        />
    );
}
