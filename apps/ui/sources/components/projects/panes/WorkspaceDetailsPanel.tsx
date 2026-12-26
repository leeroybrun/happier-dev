import { useProjectSurfaceActions } from '@/components/projects/detail/useProjectSurfaceActions';
import { useProjectSurfaceController } from '@/components/projects/detail/useProjectSurfaceController';
import * as React from 'react';
import { Pressable } from 'react-native';
import { IconButton } from '@/components/ui/buttons/IconButton';
import { DETAILS_TAB_STRIP_METRICS } from '@/components/appShell/panes/details/header/detailsTabHeaderMetrics';
import { useOptionalAppPaneScopeLayout } from '@/components/appShell/panes/hooks/useAppPaneScopeLayout';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useUnistyles } from 'react-native-unistyles';

import { t } from '@/text';
import { useChromeSafeAreaInsets } from '@/components/ui/layout/useChromeSafeAreaInsets';
import { ProjectSharedFoldersInfoList } from './ProjectSharedFoldersInfoList';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Item } from '@/components/ui/lists/Item';
import { DetailsSplitWorkspace } from '@/components/appShell/panes/details/workspace/DetailsSplitWorkspace';
import { PluginDetailsPaneOverlay } from '@/components/appShell/panes/details/surfaces/PluginDetailsPaneOverlay';
import {
    BrowserSurfaceOpenButton,
    createBrowserLaunchpadDetailsTab,
    readBrowserViewDetailsResource,
    readBrowserViewLaunchpadResource,
    type BrowserSurfaceProductModels,
} from '@/components/browser/surfaces';
import { normalizePluginDetailsDestinationResource } from '@/components/appShell/panes/details/surfaces/pluginDetailsDestination';
import { resolveBrowserSurfacePlatform } from '@/components/browser/surfaces/useBrowserSurfaceHostProps';
import { useOpenBrowserTargetInWorkspace } from '@/components/browser/surfaces/useOpenBrowserTargetInWorkspace';
import {
    DetailsSurfaceHost,
    createDetailsSurfacePaneCallbacks,
    type DetailsSurfaceScopeV1,
} from '@/components/appShell/panes/details/surfaces';
import { useAppPaneScope } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { resolvePluginUiRuntimeFormFactor } from '@/components/appShell/panes/layout/resolveMultiPaneDeviceType';
import { useDeviceType } from '@/utils/platform/responsive';
import { useWorkspaceRefs, useWorkspaceReviewCommentsDrafts } from '@/sync/domains/state/storage';
import type { LocalServiceLauncherState } from '@/sync/domains/local/services/launch';
import type { PluginBrowserProjectionModel } from '@/sync/domains/plugins/browser/targets';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { resolveProjectCheckoutWorkspaceRef, resolveWorkspaceRefByAddress } from '@/sync/domains/workspaces/workspaceRefs';
import { projectWorkspaceRefV1, workspaceAddressFromRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { isManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { useWorkspaceDetailsMachineName } from './useWorkspaceDetailsMachineName';
import { deferOnWeb } from '@/utils/platform/deferOnWeb';
import { buildWorkspaceCacheKey } from '@/sync/domains/workspaces/workspaceScope';
import type { DetailsTabState } from '@/components/appShell/panes/details/workspace/detailsWorkspaceTypes';
import { resolveWorkspaceRefDisplayName } from '@/components/projects/resolveWorkspaceRefDisplayName';
import type { PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import type { LocalServicePreviewPlatform } from '@/sync/domains/local/services/preview/url';
import { resolveLocalServicePreviewPlatform } from '@/sync/domains/local/services/preview/platform';
import { useScopedPluginUiProjection } from '@/components/plugins/projection/useScopedPluginUiProjection';
import { createWorkspaceDetailsSurfaceRenderers } from './details/surfaces/workspaceDetailsSurfaceRegistry';
import { Icon } from '@/components/ui/icons/Icon';
import { useProjectNewSessionAction } from '@/components/projects/useProjectNewSessionAction';
import { WorkspaceSyncRelationshipList } from '@/components/workspaces/sync/WorkspaceSyncRelationshipList';
import { openWorkspaceSyncAddMachine } from '@/components/workspaces/sync/openWorkspaceSyncAddMachine';
import { createWorkspaceSyncConflictDetailsTab } from '@/components/workspaces/sync/workspaceSyncConflictDetailsTab';
import { createWorkspaceSyncRelationshipDetailsTab } from '@/components/workspaces/sync/workspaceSyncRelationshipDetailsTab';
import { buildActiveDetailsRouteParams, parseSessionPaneUrlState } from '@/components/sessions/panes/url/sessionPaneUrlState';
import { buildProjectRouteHref } from '@/components/projects/detail/projectRouteState';
import { EmptyEditorPage } from '@/components/workspaces/files/EmptyEditorPage';
import { useWorkspaceFileWriteTabPresentation } from '@/components/workspaces/files/useWorkspaceFileWriteTabPresentation';
import { useProjectContext } from '@/components/projects/useProjectContext';

const WORKSPACE_DETAILS_PROJECTION_SECTIONS = Object.freeze(['familiesById.pluginUi'] as const);
const WORKSPACE_DETAILS_PLUGIN_PROJECTION_SECTIONS = Object.freeze([
    'familiesById.pluginUi',
    'actionsById',
    'resourcesById',
] as const);
const WORKSPACE_DETAILS_BROWSER_PROJECTION_SECTIONS = Object.freeze([
    'familiesById.pluginUi',
    'familiesById.pluginBrowser',
    'actionsById',
    'resourcesById',
] as const);

export type WorkspaceDetailsPanelHeaderActionRenderParams = Readonly<{
    iconButtonStyle: Readonly<Record<string, unknown>>;
    iconColor: string;
}>;

export type WorkspaceDetailsPanelProps = Readonly<{
    workspaceRef: WorkspaceRefV1;
    scopeId: string;
    /** A destination window presents one retained tab using this same scoped renderer. */
    destinationTab?: DetailsTabState | null;
    activeRootPath?: string;
    activeWorktreeId?: string | null;
    displayPathOverride?: string;
    showTerminalHeaderAction?: boolean;
    sessionIdForAugmentation?: string | null;
    /**
     * Optional override for the close action. Used by fullscreen/mobile routes that render the same
     * surface as the desktop details pane but need to navigate back in the router stack.
     */
    onRequestClose?: () => void;
    registerBrowserOpener?: boolean;
    browserProductModels?: BrowserSurfaceProductModels | null;
    pluginUiProjection?: PluginUiProjectionModel | null;
    pluginBrowserProjection?: PluginBrowserProjectionModel | null;
    localServiceLauncherState?: LocalServiceLauncherState | null;
    platform?: LocalServicePreviewPlatform;
    nowMs?: () => number;
    renderHeaderActionsPrefix?: (params: WorkspaceDetailsPanelHeaderActionRenderParams) => React.ReactNode;
}>;

export const WorkspaceDetailsPanel = React.memo((props: WorkspaceDetailsPanelProps) => {
    const { theme } = useUnistyles();
    const router = useRouter();
    const insets = useChromeSafeAreaInsets();
    const pane = useAppPaneScope(props.scopeId);
    const deviceType = useDeviceType();
    const requestClose = props.onRequestClose ?? pane.closeDetails;
    const effectiveRootPath = props.activeRootPath ?? props.workspaceRef.rootPath;
    const workspaceRefs = useWorkspaceRefs();
    const selectedWorkspaceRef = React.useMemo(() => {
        if (effectiveRootPath === props.workspaceRef.rootPath) return props.workspaceRef;
        return resolveProjectCheckoutWorkspaceRef(Array.isArray(workspaceRefs) ? workspaceRefs : [], props.workspaceRef, effectiveRootPath);
    }, [effectiveRootPath, props.workspaceRef, workspaceRefs]);
    const projectContext = useProjectContext({ serverId: props.workspaceRef.serverId, projectRef: props.workspaceRef, activeCheckout: selectedWorkspaceRef });
    const filesController = useProjectSurfaceController({ scopeId: props.scopeId, workspaceRef: props.workspaceRef, activeRootPath: effectiveRootPath, activeWorktreeId: props.activeWorktreeId });
    const navigateFiles = React.useCallback(() => {
        if (deviceType === 'phone') filesController.navigateToSurface('browse');
    }, [deviceType, filesController]);
    const navigateChanges = React.useCallback(() => {
        if (deviceType === 'phone') filesController.navigateToSurface('git');
    }, [deviceType, filesController]);
    const { revealInFilesTree, openChanges, openFileInDetails, openFileInDetailsPinned, openReviewAllChanges } = useProjectSurfaceActions({
        scopeId: props.scopeId, workspaceRef: props.workspaceRef, activeRootPath: effectiveRootPath,
        onRevealInFilesTreeNavigate: navigateFiles, onOpenChangesNavigate: navigateChanges,
    });
    const displayPath = props.displayPathOverride ?? props.workspaceRef.rootPath;
    const machineName = useWorkspaceDetailsMachineName(props.workspaceRef);
    // The Project Details adapter owns the exact current scope facts for its
    // generic details surfaces. An optional explicit projection remains a
    // test/embedding override, while interaction/currentness comes from the
    // canonical scoped projection owner rather than a guessed `true` bit.
    const detailsTabs = props.destinationTab !== undefined
        ? (props.destinationTab ? [props.destinationTab] : [])
        : (pane.scopeState?.details.tabs ?? []);
    const hasBrowserDetailsTab = detailsTabs.some(
        (tab) => readBrowserViewDetailsResource(tab.resource) !== null || readBrowserViewLaunchpadResource(tab.resource) !== null,
    );
    const hasPluginDetailsSurface = pane.scopeState?.details.overlay != null
        || detailsTabs.some((tab) => normalizePluginDetailsDestinationResource(tab.resource) !== null);
    const detailsProjectionSections = hasBrowserDetailsTab
        ? WORKSPACE_DETAILS_BROWSER_PROJECTION_SECTIONS
        : hasPluginDetailsSurface
            ? WORKSPACE_DETAILS_PLUGIN_PROJECTION_SECTIONS
            : WORKSPACE_DETAILS_PROJECTION_SECTIONS;
    const scopedPluginProjection = useScopedPluginUiProjection({
        machineId: props.workspaceRef.machineId,
        serverId: props.workspaceRef.serverId,
        sections: detailsProjectionSections,
    });
    const pluginUiProjection = props.pluginUiProjection !== undefined
        ? props.pluginUiProjection
        : scopedPluginProjection.pluginUiProjection;
    const pluginBrowserProjection = props.pluginBrowserProjection !== undefined
        ? props.pluginBrowserProjection
        : scopedPluginProjection.pluginBrowserProjection;
    const pluginInteractionEnabled = scopedPluginProjection.phase === 'current'
        && scopedPluginProjection.interactionEnabled === true;

    const workspaceScope = filesController.workspaceScope;

    const workspaceCacheKey = React.useMemo(() => buildWorkspaceCacheKey(workspaceScope), [workspaceScope]);
    const resolveTabPresentation = useWorkspaceFileWriteTabPresentation(workspaceScope);
    const workspaceReviewCommentDrafts = useWorkspaceReviewCommentsDrafts(workspaceScope);
    const hasWorkspaceReviewCommentDrafts = workspaceReviewCommentDrafts.length > 0;

    // Resolve through the canonical preview-platform owner so the desktop host resolves to `desktop`
    // (finding #13 / Phase 5.5) instead of collapsing to `web`, and so this panel cannot drift from
    // the session-details panel's resolution.
    const pluginSurfacePlatform = resolveLocalServicePreviewPlatform(props.platform);
    const pluginSurfaceFormFactor = React.useMemo(
        () => resolvePluginUiRuntimeFormFactor({ deviceType }),
        [deviceType],
    );

    const displayName = React.useMemo(() => resolveWorkspaceRefDisplayName(props.workspaceRef), [props.workspaceRef]);

    const iconButtonStyle = React.useMemo(() => ({
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center' as const,
        justifyContent: 'center' as const,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        backgroundColor: theme.colors.surface.base,
    }), [theme.colors.border.default, theme.colors.surface.base]);

    const openFileTab = React.useCallback((path: string, intent: 'default' | 'pinned' = 'default') => {
        if (intent === 'pinned') openFileInDetailsPinned(path);
        else openFileInDetails(path);
    }, [openFileInDetails, openFileInDetailsPinned]);

    const openBrowserLaunchpadTab = React.useCallback(() => {
        pane.openDetailsTab(createBrowserLaunchpadDetailsTab(), { intent: 'pinned' });
    }, [pane.openDetailsTab]);
    const workspaceSyncSelectedRefId = React.useCallback((summary: Parameters<typeof createWorkspaceSyncRelationshipDetailsTab>[0]) => {
        const selected = selectedWorkspaceRef ?? props.workspaceRef;
        const endpoints = [summary.alpha, summary.beta].flatMap(({ workspaceRef }) => workspaceRef ? [workspaceRef] : []);
        const resolved = resolveWorkspaceRefByAddress(endpoints, workspaceAddressFromRefV2(selected));
        return resolved.kind === 'resolved' ? resolved.ref.id : selected.id;
    }, [props.workspaceRef, selectedWorkspaceRef]);
    const openWorkspaceSyncConflicts = React.useCallback((summary: Parameters<typeof createWorkspaceSyncConflictDetailsTab>[0]) => {
        pane.openDetailsTab(createWorkspaceSyncConflictDetailsTab(summary, workspaceSyncSelectedRefId(summary)), { intent: 'pinned' });
    }, [pane.openDetailsTab, workspaceSyncSelectedRefId]);
    const openWorkspaceSyncDetails = React.useCallback((summary: Parameters<typeof createWorkspaceSyncRelationshipDetailsTab>[0]) => {
        pane.openDetailsTab(createWorkspaceSyncRelationshipDetailsTab(summary, workspaceSyncSelectedRefId(summary)), { intent: 'pinned' });
    }, [pane.openDetailsTab, workspaceSyncSelectedRefId]);
    const openWorkspaceSyncAddMachineForProject = React.useCallback(() => {
        if (isManagedWorkspaceRefV2(props.workspaceRef)) return;
        openWorkspaceSyncAddMachine(selectedWorkspaceRef && !isManagedWorkspaceRefV2(selectedWorkspaceRef) ? selectedWorkspaceRef : {
            serverId: props.workspaceRef.serverId,
            machineId: props.workspaceRef.machineId,
            rootPath: effectiveRootPath,
        }, openWorkspaceSyncDetails);
    }, [effectiveRootPath, openWorkspaceSyncDetails, props.workspaceRef, selectedWorkspaceRef]);

    const emptyEditorScope = workspaceScope;
    // The editor column with nothing open (lab EM1). The Project's own facts and where it is available open from the
    // Project's menu as the workspace-info tab, so the column invites opening a file instead of repeating them.
    const renderEmptyState = React.useCallback(() => (
        <EmptyEditorPage
            scope={emptyEditorScope}
            title={t('panes.emptyEditor.projectTitle')}
            reason={t('panes.emptyEditor.projectReason')}
            changedTitle={t('panes.emptyEditor.changedInProject')}
            onOpenFile={openFileInDetailsPinned}
            onReview={openReviewAllChanges}
        />
    ), [emptyEditorScope, openFileInDetailsPinned, openReviewAllChanges]);

    const renderWorkspaceInfo = React.useCallback(() => (
        <ProjectSharedFoldersInfoList serverId={props.workspaceRef.serverId}
            projectKey={projectWorkspaceRefV1(props.workspaceRef).projectKey}>
            <ItemGroup title={t('projects.detail.groupTitle')}>
                <Item title={t('projects.detail.fields.name')} detail={displayName} mode="info" />
                <Item title={t('projects.detail.fields.machine')} detail={machineName} mode="info" />
                <Item title={t('projects.detail.fields.path')} detail={displayPath} mode="info" copy={displayPath} />
            </ItemGroup>
            <WorkspaceSyncRelationshipList
                title={t('workspaceSync.availableOn')}
                serverId={props.workspaceRef.serverId}
                workspaceRefId={selectedWorkspaceRef?.id ?? null}
                // Sync links folders on computers; a folder on a server is reached where it is.
                onAddMachine={isManagedWorkspaceRefV2(props.workspaceRef) ? undefined : openWorkspaceSyncAddMachineForProject}
                onOpenDetails={openWorkspaceSyncDetails}
                onOpenConflicts={openWorkspaceSyncConflicts}
            />
        </ProjectSharedFoldersInfoList>
    ), [displayName, displayPath, machineName, openWorkspaceSyncAddMachineForProject, openWorkspaceSyncConflicts, openWorkspaceSyncDetails, props.workspaceRef, selectedWorkspaceRef]);

    const detailsSurfaceScope = React.useMemo<DetailsSurfaceScopeV1>(() => ({
        kind: 'project',
        workspaceRefId: props.workspaceRef.id,
        serverId: props.workspaceRef.serverId,
        machineId: workspaceScope.machineId,
        rootPath: props.workspaceRef.rootPath,
        activeRootPath: effectiveRootPath,
    }), [
        effectiveRootPath,
        props.workspaceRef.id,
        props.workspaceRef.rootPath,
        props.workspaceRef.serverId,
        workspaceScope.machineId,
    ]);

    const detailsSurfaceCallbacks = React.useMemo(() => createDetailsSurfacePaneCallbacks({
        openTab: pane.openDetailsTab,
        openOverlay: pane.openDetailsOverlay,
        closeTab: pane.closeDetailsTab,
        pinTab: pane.pinDetailsTab,
        unpinTab: pane.unpinDetailsTab,
        replaceTab: pane.replaceDetailsTab,
    }), [
        pane.closeDetailsTab,
        pane.openDetailsOverlay,
        pane.openDetailsTab,
        pane.pinDetailsTab,
        pane.replaceDetailsTab,
        pane.unpinDetailsTab,
    ]);

    const openBrowserViewTarget = useOpenBrowserTargetInWorkspace({
        scopeId: props.scopeId, scope: 'workspaceDetails', accountLifetime: scopedPluginProjection.accountLifetime,
        openDetailsTab: pane.openDetailsTab, platform: resolveBrowserSurfacePlatform(props.platform),
        browserProfile: props.browserProductModels?.browserProfile?.profile,
        localServiceAddressScope: { machineId: workspaceScope.machineId,
            scope: 'workspace', workspaceRoot: effectiveRootPath },
    }, { register: props.registerBrowserOpener });
    const detailsSurfaceRenderers = React.useMemo(() => createWorkspaceDetailsSurfaceRenderers({
        projectContext,
        localServiceLauncherState: props.localServiceLauncherState,
        localServicePreviewServerId: props.workspaceRef.serverId,
        onOpenTarget: openBrowserViewTarget,
        onRevealInFilesTree: revealInFilesTree,
        onOpenChanges: openChanges,
        scopeId: props.scopeId,
        workspaceRefId: props.workspaceRef.id,
        workspaceCacheKey,
        workspaceScope,
        serverId: props.workspaceRef.serverId,
        machineId: workspaceScope.machineId,
        rootPath: props.workspaceRef.rootPath,
        activeRootPath: effectiveRootPath,
        presentation: deviceType === 'phone' ? 'screen' : 'panel',
        terminalWorkspace: filesController.checkoutWorkspace,
        sessionIdForAugmentation: props.sessionIdForAugmentation ?? null,
        pinDetailsTab: pane.pinDetailsTab,
        openDetailsTab: pane.openDetailsTab,
        openFileTab,
        renderWorkspaceInfo,
        pluginUiProjection,
        pluginUiProjectionPhase: scopedPluginProjection.phase,
        pluginAccountLifetime: scopedPluginProjection.accountLifetime,
        pluginUiInteractionEnabled: pluginInteractionEnabled,
        pluginBrowserProjection,
        pluginBrowserActionSessionId: props.sessionIdForAugmentation ?? null,
        platform: pluginSurfacePlatform,
        formFactor: pluginSurfaceFormFactor,
        productModels: props.browserProductModels ?? undefined,
        nowMs: props.nowMs,
    }), [
        revealInFilesTree,
        projectContext,
        openBrowserViewTarget,
        openChanges,
        deviceType,
        filesController.checkoutWorkspace,
        effectiveRootPath,
        openFileTab,
        pane.openDetailsTab,
        pane.pinDetailsTab,
        props.browserProductModels,
        props.localServiceLauncherState,
        props.nowMs,
        pluginInteractionEnabled,
        scopedPluginProjection.phase,
        scopedPluginProjection.accountLifetime,
        pluginUiProjection,
        pluginBrowserProjection,
        props.scopeId,
        props.sessionIdForAugmentation,
        props.workspaceRef.id,
        props.workspaceRef.rootPath,
        props.workspaceRef.serverId,
        pluginSurfaceFormFactor,
        pluginSurfacePlatform,
        renderWorkspaceInfo,
        workspaceCacheKey,
        workspaceScope,
    ]);

    const renderTabContent = React.useCallback((tab: DetailsTabState) => {
        return (
            <DetailsSurfaceHost paneScopeId={props.scopeId}
                tab={tab}
                scope={detailsSurfaceScope}
                region="details"
                renderers={detailsSurfaceRenderers}
                callbacks={detailsSurfaceCallbacks}
            />
        );
    }, [
        detailsSurfaceCallbacks,
        detailsSurfaceRenderers,
        detailsSurfaceScope,
        props.scopeId,
    ]);

    const renderOverlay = React.useCallback((overlay: NonNullable<typeof pane.scopeState>['details']['overlay']) => {
        if (!overlay) return null;
        return (
            <PluginDetailsPaneOverlay
                targetKind="project"
                projection={pluginUiProjection}
                overlay={overlay}
                callbacks={detailsSurfaceCallbacks}
                mount={{
                    projectId: projectContext.target?.checkout?.id,
                    projectContext,
                    policyContext: projectContext.policyContext,
                    machineId: props.workspaceRef.machineId,
                    serverId: props.workspaceRef.serverId,
                    platform: pluginSurfacePlatform,
                    formFactor: pluginSurfaceFormFactor,
                    projectionPhase: scopedPluginProjection.phase,
                    projectionInteractionEnabled: pluginInteractionEnabled,
                }}
            />
        );
    }, [
        pluginSurfacePlatform,
        projectContext,
        pluginSurfaceFormFactor,
        scopedPluginProjection.phase,
        detailsSurfaceCallbacks,
        pluginInteractionEnabled,
        pluginUiProjection,
        props.workspaceRef.id,
        props.workspaceRef.machineId,
        props.workspaceRef.serverId,
    ]);

    const newSession = useProjectNewSessionAction({ workspaceRef: props.workspaceRef,
        activeRootPath: effectiveRootPath, scopeId: props.scopeId });
    // Launchers for another tab ride on the strip; a single tab's own header keeps only the pane's
    // controls (the Session pane's rule, lab session-D / files FB1: the drawer closes from its header).
    const renderStripActions = React.useCallback(() => {
        return (
            <>
                {props.renderHeaderActionsPrefix ? props.renderHeaderActionsPrefix({ iconButtonStyle, iconColor: theme.colors.text.secondary }) : null}
                {/* A phone's Project bar carries the browser and Terminal (its File page has no strip). */}
                {deviceType !== 'phone' ? (
                    <BrowserSurfaceOpenButton
                        onPress={openBrowserLaunchpadTab}
                        size={34}
                        testID="workspace-details-open-browser"
                    />
                ) : null}
                {hasWorkspaceReviewCommentDrafts ? (
                    <Pressable
                        onPress={newSession.open}
                        testID="workspace-details-open-review-comments-session"
                        style={iconButtonStyle}
                        accessibilityRole="button"
                        accessibilityLabel={t('newSession.title')}
                    >
                        <Icon name="chat-dots" size={16} color={theme.colors.text.secondary} />
                    </Pressable>
                ) : null}
                {props.showTerminalHeaderAction !== false && deviceType !== 'phone' ? (
                    <Pressable
                        onPress={() => {
                            pane.openBottom({ tabId: 'terminal' });
                        }}
                        testID="workspace-details-open-terminal"
                        style={iconButtonStyle}
                        accessibilityRole="button"
                        accessibilityLabel={t('settings.terminal')}
                    >
                        <Icon name="terminal" size={16} color={theme.colors.text.secondary} />
                    </Pressable>
                ) : null}
            </>
        );
    }, [
        iconButtonStyle,
        hasWorkspaceReviewCommentDrafts,
        openBrowserLaunchpadTab,
        pane.openBottom,
        props.onRequestClose,
        props.renderHeaderActionsPrefix,
        props.workspaceRef.machineId,
        props.workspaceRef.serverId,
        requestClose,
        router,
        theme.colors.text.secondary,
        deviceType,
        effectiveRootPath,
        newSession.open,
    ]);

    // The pane's own control: the docked column or drawer closes here (Editor first keeps its editor column).
    const editorArrangement = useOptionalAppPaneScopeLayout()?.arrangement === 'editor';
    const renderHeaderActions = React.useCallback(() => {
        if (deviceType === 'phone') return null;
        if (props.onRequestClose) return (
            <Pressable
                onPress={requestClose}
                style={iconButtonStyle}
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
            >
                <Icon name="caret-right" size={16} color={theme.colors.text.secondary} />
            </Pressable>
        );
        if (editorArrangement) return null;
        return (
            <IconButton
                variant="plain"
                size={DETAILS_TAB_STRIP_METRICS.actionSizePx}
                onPress={requestClose}
                testID="workspace-details-close"
                accessibilityLabel={t('common.close')}
                icon={<Icon name="x" size={DETAILS_TAB_STRIP_METRICS.actionGlyphPx} color={theme.colors.text.secondary} />}
            />
        );
    }, [deviceType, editorArrangement, iconButtonStyle, props.onRequestClose, requestClose, theme.colors.text.secondary]);

    const resolveTabHref = React.useCallback((tab: DetailsTabState) => {
        const details = parseSessionPaneUrlState(buildActiveDetailsRouteParams([tab], tab.key, undefined, props.scopeId))?.details;
        if (details?.kind !== 'file' && details?.kind !== 'commit' && details?.kind !== 'terminal') return null;
        return buildProjectRouteHref({
            workspaceRefId: props.workspaceRef.id,
            serverId: props.workspaceRef.serverId,
            segment: details.kind === 'file' ? 'code' : details.kind === 'commit' ? 'changes' : 'overview',
            ...(details.kind === 'terminal' ? { surface: 'tabs' as const } : {}),
            activeRootPath: effectiveRootPath, defaultRootPath: props.workspaceRef.rootPath,
            activeWorktreeId: props.activeWorktreeId,
            sourceSurface: details.kind === 'file' ? 'browse' : details.kind === 'commit' ? 'git' : 'terminal', initialResource: details,
        });
    }, [effectiveRootPath, props.activeWorktreeId, props.scopeId, props.workspaceRef.id, props.workspaceRef.serverId, props.workspaceRef.rootPath]);

    if (props.destinationTab !== undefined) return props.destinationTab ? renderTabContent(props.destinationTab) : renderEmptyState();

    return (
        <DetailsSplitWorkspace
            pane={pane}
            paddingTop={insets.top}
            headerPaddingTop={0}
            testIds={{
                root: 'workspace-details-panel-root',
                tab: (safeTabKey) => `workspace-details-tab-${safeTabKey}`,
                tabClose: (safeTabKey) => `workspace-details-tab-close-${safeTabKey}`,
            }}
            resolveTabHref={resolveTabHref}
            resolveTabPresentation={resolveTabPresentation}
            renderTabContent={renderTabContent}
            renderOverlay={renderOverlay}
            renderStripActions={renderStripActions}
            renderHeaderActions={renderHeaderActions}
            renderEmptyState={renderEmptyState}
        />
    );
});
