import * as React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { useWindowWidth } from '@/utils/platform/useWindowWidth';

import {
    buildNewSessionDraftRowPresentation,
    resolveNewSessionDraftAgentId,
    resolveNewSessionDraftMachineId,
    type NewSessionDraftAvailabilitySummary,
} from '@/components/sessions/drafts/newSessionDraftPresentation';
import { SessionAgentCatalogIdentityIcon } from '@/components/sessions/presentation/SessionAgentCatalogIdentityIcon';
import { summarizeComposerAttachmentDraftAvailability } from '@/components/sessions/composer/composerScopeAdapters';
import { useAppShellPluginUiProjection } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { ActivitySpinner, iconMatchedSpinnerSize } from '@/components/ui/feedback/ActivitySpinner';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { WorkStatusRowMark } from '@/components/work/status/WorkStatusRowMark';
import { resolveWorkStatusTone } from '@/components/work/status/resolveWorkStatusTone';
import { isNewSessionDraftDeletionBlocked, resolveRunnerDraftActivation } from '@/components/sessions/drafts/newSessionDraftDeletion';
import {
    isNewSessionDraftShownInCreatedSession,
    readCreatedLaunchAttemptIds,
    resolveNewSessionDraftLaunchState,
    type NewSessionDraftLaunchState,
} from '@/components/sessions/new/modules/newSessionDraftLaunchCustody';
export { isNewSessionDraftDeletionBlocked } from '@/components/sessions/drafts/newSessionDraftDeletion';
import { subscribeSpawnAttemptCustody } from '@/sync/domains/session/spawn/custodyPersistence';
import { readAllActionOperations, useAllActionOperations } from '@/sync/domains/actionOperations/useActionOperations';
import {
    useActiveServerAccountScope,
    useMachineListStatusByServerId,
} from '@/sync/domains/state/storage';
import {
    ensureSessionDraftRepositoryHydratedWithScopedRuntime,
    isNewSessionDraftListed,
    listNewSessionDraftProjections,
    subscribeSessionDraftList,
    type NewSessionDraftProjection,
} from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { t } from '@/text';
import { usePreferredLanguage } from '@/text/usePreferredLanguage';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { restoreFocusToBestTarget, type FocusReturnTarget, useFocusReturnFallbackRef } from '@/keyboard/focusReturn';
import { useMachinePresenceMembership } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import type { SessionRowDensity } from '@/components/sessions/shell/row/resolveSessionRowPresentation';
import {
    resolveSessionListRowIdentityMetrics,
    resolveSessionListRowStatusTextMetrics,
} from '@/components/sessions/shell/resolveSessionListDensityViewState';
import { useIsTablet } from '@/utils/platform/responsive';
import { useTemporaryComputerLaunchObservation, type TemporaryComputerLaunchStatus } from '@/components/sessions/new/hooks/useTemporaryComputerLaunch';
import { matchesManagedCreationRequest, readManagedHomeCreationProgress, usesManagedHomeCreationRow } from '@/components/settings/machines/managed/managedMachineCreation';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { createRunnerActivationClient, type RunnerActivationClient } from '@/sync/api/ephemeralRunner/runnerActivationClient';
import { createServerFetchAtEndpoint } from '@/sync/http/client';
import { createServerRequestForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import {
    areServerProfileIdentifiersEquivalent,
    getServerProfileById,
    listServerProfiles,
    resolveServerProfileScopeId,
    resolveServerProfileScopeIdForIdentifier,
} from '@/sync/domains/server/serverProfiles';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import {
    useServerCredentialAccountScopeBindings,
    type ServerCredentialAccountScopeBinding,
} from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { homeDisplayName } from '@/components/settings/home/governance/homeGovernanceLabels';
import { serverAccountScopeKeySuffix, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import type { SessionListViewContext } from './search/sessionListViewFilters';
import { resolveSessionListGroupRowGeometry, SESSION_LIST_GROUP_ROW_PROPS, SessionListGroup, SessionListGroupMoreRow, useSessionListGroupRowTextScale } from './SessionListGroup';
import { runWithSessionDraftRepositoryScopedRuntime } from '@/sync/ops/sessionDrafts/runWithSessionDraftRepositoryScopedRuntime';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { deleteNewSessionDraft } from '@/components/sessions/drafts/deleteNewSessionDraft';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
export { buildNewSessionDraftContinueRoute } from '@/components/sessions/drafts/newSessionDraftNavigation';

export { buildNewSessionDraftRowPresentation } from '@/components/sessions/drafts/newSessionDraftPresentation';

const EMPTY_DRAFTS: readonly NewSessionDraftProjection[] = Object.freeze([]);
type FocusableDraftTarget = React.ComponentRef<typeof Pressable>;

export function resolveNewSessionDraftSectionTitle(input: Readonly<{
    serverId: string | null;
    homeName: string | null;
    viewContext: SessionListViewContext;
}>): string {
    if (
        !input.serverId
        || input.viewContext.kind !== 'team'
        || input.viewContext.team.serverId === input.serverId
    ) return t('sessionDrafts.sectionTitle');
    const home = input.homeName?.trim() || input.serverId;
    return t('sessionDrafts.sectionTitleForHome', { home });
}

export function resolveNewSessionDraftWaitingSectionTitle(input: Readonly<{
    serverId: string;
    homeName: string | null;
}>): string {
    const home = input.homeName?.trim() || input.serverId;
    return t('sessionDrafts.waitingSectionTitleForHome', { home });
}


function runnerDraftStatusKey(status: TemporaryComputerLaunchStatus): Parameters<typeof t>[0] | null {
    if (status === 'idle') return null;
    return `newSession.temporaryComputer.status.${status}` as Parameters<typeof t>[0];
}


/**
 * A Machine is unavailable once the inventory is current and the Presence owner has settled it as not
 * selectable. A Machine whose presence is not answered yet is unknown, never unavailable.
 */
export function resolveNewSessionDraftMachineUnavailable(input: Readonly<{
    machineId: unknown;
    inventoryCurrent: boolean;
    selectableMachineIds: ReadonlySet<string>;
    unknownMachineIds: ReadonlySet<string>;
}>): boolean {
    const machineId = typeof input.machineId === 'string' ? input.machineId.trim() : '';
    return input.inventoryCurrent
        && machineId.length > 0
        && !input.selectableMachineIds.has(machineId)
        && !input.unknownMachineIds.has(machineId);
}

const stylesheet = StyleSheet.create((theme) => ({
    // The row's trailing group: the status mark (only while one is due) beside the one draft action.
    trailing: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s4 },
    actionSlot: { width: 24, alignItems: 'flex-end' },
    // Web shows the delete on row hover or keyboard focus only; it stays in the tab order.
    actionSlotHidden: { opacity: 0 },
    actionSlotShown: { opacity: 1 },
    deleteButton: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
    deleteIcon: {
        // RN Web gives a custom component child a 17px inline box. Move the 14px glyph itself,
        // leaving the button's geometry and native centering untouched.
        transform: Platform.select({ web: [{ translateY: 1.5 }], default: [] }),
    },
    deleteButtonDisabled: { opacity: 0.4 },
}));

const NewSessionDraftRow = React.memo(function NewSessionDraftRow(props: Readonly<{
    draft: NewSessionDraftProjection;
    machineUnavailable: boolean;
    pluginUnavailable: boolean;
    attachmentNeedsAttention: boolean;
    launchState: NewSessionDraftLaunchState | null;
    onContinue: (draftId: string, scope?: ServerAccountScope) => void;
    onDelete: (draftId: string, scope?: ServerAccountScope) => Promise<boolean>;
    registerRowTarget: (draftId: string, target: FocusableDraftTarget | null) => void;
    deleteDisabled: boolean;
    density: SessionRowDensity;
    serverId: string | null;
    runnerActivationClient: RunnerActivationClient | null;
    rowScope?: ServerAccountScope;
}>) {
    // Memoized rows still follow the canonical ready UI locale.
    usePreferredLanguage();
    const { theme } = useUnistyles();
    const isTablet = useIsTablet();
    const windowWidth = useWindowWidth();
    const isWeb = Platform.OS === 'web';
    const [rowHovered, setRowHovered] = React.useState(false);
    const [deleteHovered, setDeleteHovered] = React.useState(false);
    const [deletePressed, setDeletePressed] = React.useState(false);
    const [deleteFocused, setDeleteFocused] = React.useState(false);
    // The one draft action stays on the row, but quiet: secondary ink at rest, danger only while
    // the pointer or a press is on it (the confirmation carries the weight). Touch always shows it;
    // web shows it on row hover or keyboard focus.
    const deleteShown = !isWeb || rowHovered || deleteHovered || deleteFocused;
    const deleteGlyphColor = !props.deleteDisabled && (deleteHovered || deletePressed)
        ? theme.colors.state.danger.foreground
        : theme.colors.text.secondary;
    // Schema parsing returns a fresh public-reference object. Preserve it for
    // the draft revision so the observer effect does not refetch on each state
    // projection and create a render/request loop.
    const runnerActivation = React.useMemo(
        () => resolveRunnerDraftActivation(props.draft),
        [props.draft],
    );
    const runnerLaunch = useTemporaryComputerLaunchObservation({
        client: runnerActivation.isTemporaryComputer ? props.runnerActivationClient : null,
        // The wake that keeps this row truthful is published by the exact Home
        // that owns the activation — the same Home the transport above targets.
        serverId: props.serverId,
        draftId: props.draft.draftId,
        existingPublicRef: runnerActivation.publicRef,
    });
    const draftId = props.draft.draftId;
    const pressableRef = React.useCallback((target: FocusableDraftTarget | null) => {
        props.registerRowTarget(draftId, target);
    }, [draftId, props.registerRowTarget]);
    // One owner decides what this row's single status line says, across the launch, the
    // Temporary-computer activation and the draft's own sync state.
    const presentation = buildNewSessionDraftRowPresentation(props.draft, {
        machineUnavailable: props.machineUnavailable,
        pluginUnavailable: props.pluginUnavailable,
        attachmentNeedsAttention: props.attachmentNeedsAttention,
        launchState: props.launchState,
        activationStatusKey: runnerDraftStatusKey(runnerLaunch.status),
    });
    const status = presentation.statusKey ? t(presentation.statusKey) : null;
    const minimal = props.density === 'minimal';
    const textScale = useSessionListGroupRowTextScale();
    const { itemDensity, densityViewState, readableNativePhoneMinimal, titleTextMetrics } = resolveSessionListGroupRowGeometry(
        props.density, { isTablet, windowWidth, ...textScale },
    );
    const identityMetrics = resolveSessionListRowIdentityMetrics({
        density: props.density,
        readableNativePhoneMinimal,
        ...textScale,
    });
    const agentId = resolveNewSessionDraftAgentId(props.draft);
    const machineId = resolveNewSessionDraftMachineId(props.draft);
    const baseSubtitleTextMetrics = resolveSessionListRowStatusTextMetrics(props.density);
    const dangerStatus = presentation.statusTone === 'danger';
    const subtitleTextMetrics = React.useMemo(
        () => (dangerStatus
            ? { ...baseSubtitleTextMetrics, color: theme.colors.state.danger.foreground }
            : baseSubtitleTextMetrics),
        [baseSubtitleTextMetrics, dangerStatus, theme.colors.state.danger.foreground],
    );
    // A launch that could not start (or a draft that could not sync) is an attention state, not a detail: it gets the
    // Session rows' own failed mark at every density, beside the status line a detailed row also draws.
    const failureStatus = React.useMemo(
        () => dangerStatus && status ? resolveWorkStatusTone({ kind: 'health_notice', facts: { word: status } }) : null,
        [dangerStatus, status],
    );
    const accessibleSummary = [
        presentation.title, status, t('sessionDrafts.continueEditing'),
    ].filter(Boolean).join(', ');
    return (
        <Item
            testID={`session-draft-row:new-session:${draftId}`}
            onHoverIn={isWeb ? () => setRowHovered(true) : undefined}
            onHoverOut={isWeb ? () => setRowHovered(false) : undefined}
            title={presentation.title}
            subtitle={!minimal ? (status || undefined) : undefined}
            subtitleTestID={!minimal && status ? `session-draft-status:new-session:${draftId}` : undefined}
            titleLines={minimal ? 1 : 2}
            subtitleLines={1}
            density={itemDensity}
            pressableStyle={SESSION_LIST_GROUP_ROW_PROPS.pressableStyle}
            style={[SESSION_LIST_GROUP_ROW_PROPS.style, {
                height: densityViewState.rowHeight,
                minHeight: densityViewState.rowHeight,
                paddingVertical: 0,
            }]}
            titleStyle={titleTextMetrics}
            subtitleStyle={subtitleTextMetrics}
            leftElement={minimal ? (
                <SessionAgentCatalogIdentityIcon
                    agentId={agentId}
                    machineId={machineId}
                    serverId={props.serverId}
                    size={identityMetrics.agentLogoSize}
                    color={theme.colors.text.primary}
                    testID={`session-draft-agent-logo:new-session:${draftId}`}
                />
            ) : undefined}
            iconBoxSize={minimal ? identityMetrics.slotSize : undefined}
            onPress={() => props.rowScope
                ? props.onContinue(draftId, props.rowScope)
                : props.onContinue(draftId)}
            accessibilityRole="button"
            accessibilityLabel={accessibleSummary}
            rightElement={(
                <View style={stylesheet.trailing}>
                {failureStatus ? (
                    <WorkStatusRowMark status={failureStatus} testIDSuffix={`draft-${draftId}`} />
                ) : null}
                <View
                    testID={`session-draft-action-slot:new-session:${draftId}`}
                    style={[
                        stylesheet.actionSlot,
                        deleteShown || props.launchState === 'launching'
                            ? stylesheet.actionSlotShown
                            : stylesheet.actionSlotHidden,
                    ]}
                >
                    {props.launchState === 'launching' ? (
                        // A launch the Action-operation owner still holds cannot be deleted, so the
                        // row shows what it is doing in the control's place — including the minimal
                        // row, which has no status line.
                        <View style={stylesheet.deleteButton}>
                            <ActivitySpinner
                                testID={`session-draft-launching:new-session:${draftId}`}
                                size={iconMatchedSpinnerSize(ICON_SIZE.xs)}
                                color={theme.colors.text.secondary}
                                accessibilityLabel={t('sessionDrafts.status.starting')}
                            />
                        </View>
                    ) : (
                    <HappierPressable
                        testID={`session-draft-delete:new-session:${draftId}`}
                        style={[
                            stylesheet.deleteButton,
                            props.deleteDisabled ? stylesheet.deleteButtonDisabled : null,
                        ]}
                        disabled={props.deleteDisabled}
                        // Stacked rows share their edges: the 24 drawn control is the target, it reaches into neither row.
                        hitReach={0}
                        accessibilityRole="button"
                        accessibilityLabel={t('sessionDrafts.delete.action')}
                        onHoverChange={setDeleteHovered}
                        onPressIn={() => setDeletePressed(true)}
                        onPressOut={() => setDeletePressed(false)}
                        onFocusChange={setDeleteFocused}
                        onPress={(event) => {
                            (event as { stopPropagation?: () => void } | undefined)?.stopPropagation?.();
                            fireAndForget(
                                props.rowScope
                                    ? props.onDelete(draftId, props.rowScope)
                                    : props.onDelete(draftId),
                                { tag: 'NewSessionDraftRow.delete' },
                            );
                        }}
                    >
                        <Icon
                            name="trash"
                            size={ICON_SIZE.xs}
                            color={deleteGlyphColor}
                            style={stylesheet.deleteIcon}
                        />
                    </HappierPressable>
                    )}
                </View>
                </View>
            )}
            rightElementOutsidePressable
            pressableRef={pressableRef}
        />
    );
});

/** How many drafts a long drafts group lists before its "Show all" row. */
const DRAFTS_GROUP_PREVIEW_COUNT = 3;

export const NewSessionDraftsSectionView = React.memo(function NewSessionDraftsSectionView(props: Readonly<{
    drafts: readonly NewSessionDraftProjection[];
    availabilityByDraftId?: Readonly<Record<string, NewSessionDraftAvailabilitySummary>>;
    onContinue: (draftId: string, scope?: ServerAccountScope) => void;
    onDelete: (draftId: string, scope?: ServerAccountScope) => Promise<boolean>;
    deleteDisabledDraftIds?: ReadonlySet<string>;
    launchStateByDraftId?: ReadonlyMap<string, NewSessionDraftLaunchState>;
    density?: SessionRowDensity;
    serverId?: string | null;
    sectionTitle?: string;
    sectionTestID?: string;
    runnerActivationClient?: RunnerActivationClient | null;
    rowScope?: ServerAccountScope | null;
}>) {
    const rowTargetsRef = React.useRef(new Map<string, FocusableDraftTarget>());
    const listFocusFallbackRef = useFocusReturnFallbackRef<FocusReturnTarget>();
    const [pendingFocusRestore, setPendingFocusRestore] = React.useState<Readonly<{
        deletedDraftId: string;
        candidateDraftIds: readonly string[];
    }> | null>(null);
    const registerRowTarget = React.useCallback((draftId: string, target: FocusableDraftTarget | null) => {
        if (target) rowTargetsRef.current.set(draftId, target);
        else rowTargetsRef.current.delete(draftId);
    }, []);
    // Deletion reads the committed list at invocation time. Editing another
    // draft must not replace every row's delete handler.
    const deletionPropsRef = React.useRef(props);
    React.useLayoutEffect(() => {
        deletionPropsRef.current = props;
    }, [props]);
    const handleDelete = React.useCallback(async (draftId: string, rowScope?: ServerAccountScope) => {
        const current = deletionPropsRef.current;
        const deletedIndex = current.drafts.findIndex((draft) => draft.draftId === draftId);
        const candidateDraftIds = current.drafts
            .map((draft, index) => ({ draftId: draft.draftId, distance: Math.abs(index - deletedIndex), index }))
            .filter((candidate) => candidate.draftId !== draftId)
            .sort((left, right) => left.distance - right.distance || right.index - left.index)
            .map((candidate) => candidate.draftId);
        const deleted = rowScope
            ? await current.onDelete(draftId, rowScope)
            : await current.onDelete(draftId);
        if (deleted) setPendingFocusRestore({ deletedDraftId: draftId, candidateDraftIds });
        return deleted;
    }, []);
    React.useEffect(() => {
        if (!pendingFocusRestore) return;
        if (props.drafts.some((draft) => draft.draftId === pendingFocusRestore.deletedDraftId)) return;
        const survivingDraftIds = new Set(props.drafts.map((draft) => draft.draftId));
        const nextDraftId = pendingFocusRestore.candidateDraftIds.find((draftId) => survivingDraftIds.has(draftId));
        const target = nextDraftId ? rowTargetsRef.current.get(nextDraftId) : null;
        restoreFocusToBestTarget(
            { current: target ?? null },
            listFocusFallbackRef,
        );
        setPendingFocusRestore(null);
    }, [listFocusFallbackRef, pendingFocusRestore, props.drafts]);
    const [showAll, setShowAll] = React.useState(false);
    if (props.drafts.length === 0) return null;
    const sectionTitle = props.sectionTitle ?? t('sessionDrafts.sectionTitle');
    // A long drafts group lists its newest few under the true count, then one row reveals the rest
    // in place: the group never pushes the sessions below it off the screen (lab xrail P1).
    const visibleDrafts = showAll || props.drafts.length <= DRAFTS_GROUP_PREVIEW_COUNT
        ? props.drafts
        : props.drafts.slice(0, DRAFTS_GROUP_PREVIEW_COUNT);
    const hiddenCount = props.drafts.length - visibleDrafts.length;
    return (
        // The drafts group reads like a project group: a sentence-case label, a quiet count, one sheet.
        <SessionListGroup
            testID={props.sectionTestID ?? 'session-drafts-section'}
            headerTestID="session-drafts-header"
            countTestID="session-drafts-header-count"
            title={sectionTitle}
            count={props.drafts.length}
            selectableItemCountOverride={props.drafts.length}
        >
                {visibleDrafts.map((draft) => (
                    <NewSessionDraftRow
                        key={draft.draftId}
                        draft={draft}
                        machineUnavailable={props.availabilityByDraftId?.[draft.draftId]?.machineUnavailable === true}
                        pluginUnavailable={props.availabilityByDraftId?.[draft.draftId]?.pluginUnavailable === true}
                        attachmentNeedsAttention={props.availabilityByDraftId?.[draft.draftId]?.attachmentNeedsAttention === true}
                        onContinue={props.onContinue}
                        onDelete={handleDelete}
                        registerRowTarget={registerRowTarget}
                        deleteDisabled={props.deleteDisabledDraftIds?.has(draft.draftId) === true}
                        launchState={props.launchStateByDraftId?.get(draft.draftId) ?? null}
                        density={props.density ?? 'default'}
                        serverId={props.serverId ?? null}
                        runnerActivationClient={props.runnerActivationClient ?? null}
                        rowScope={props.rowScope ?? undefined}
                    />
                ))}
                {hiddenCount > 0 ? (
                    <SessionListGroupMoreRow
                        testID="session-drafts-show-all"
                        title={t('sessionDrafts.showAll', { count: props.drafts.length })}
                        density={props.density ?? 'default'}
                        onPress={() => setShowAll(true)}
                    />
                ) : null}
        </SessionListGroup>
    );
});

export function useNewSessionDraftProjections(scope: ServerAccountScope | null): readonly NewSessionDraftProjection[] {
    const subscribe = React.useCallback((listener: () => void) => (
        scope ? subscribeSessionDraftList(scope, listener) : () => undefined
    ), [scope]);
    const getSnapshot = React.useCallback(() => (scope ? listNewSessionDraftProjections(scope) : EMPTY_DRAFTS), [scope]);
    return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const ServerScopedNewSessionDraftsSection = React.memo(function ServerScopedNewSessionDraftsSection(props: Readonly<{
    scope: ServerAccountScope;
    density?: SessionRowDensity;
    viewContext?: SessionListViewContext;
    temporaryComputerOnly?: boolean;
    inactiveScopeBinding?: ServerCredentialAccountScopeBinding;
}>) {
    const action = useMountedActionExecution(props.scope);
    const machineMembership = useMachinePresenceMembership(props.scope.serverId);
    const machineListStatusByServerId = useMachineListStatusByServerId();
    const allDrafts = useNewSessionDraftProjections(props.scope);
    const actionOperations = useAllActionOperations();
    const readCreatedLaunches = React.useCallback(() => readCreatedLaunchAttemptIds(props.scope), [props.scope]);
    const createdLaunchAttemptIds = React.useSyncExternalStore(subscribeSpawnAttemptCustody, readCreatedLaunches, readCreatedLaunches);
    const listedDrafts = React.useMemo(() => (
        props.temporaryComputerOnly
            // An inactive Home contributes recovery rows only after a package
            // activation exists. A merely selected Temporary-computer target is
            // still that Home's ordinary authoring draft.
            ? allDrafts.filter((draft) => resolveRunnerDraftActivation(draft).publicRef !== null)
            // A draft with only resolved configuration (Machine, folder, ...) is
            // not something the user wrote; the draft owner decides which are.
            : allDrafts.filter(isNewSessionDraftListed)
    ), [allDrafts, props.temporaryComputerOnly]);
    const shownInSession = React.useMemo(() => createdLaunchAttemptIds && !props.temporaryComputerOnly
        ? listedDrafts.filter(draft => isNewSessionDraftShownInCreatedSession({
            draft, accountId: props.scope.accountId, createdLaunchAttemptIds, operations: actionOperations,
        })).map(draft => draft.draftId).join('\n') : '',
    [actionOperations, createdLaunchAttemptIds, listedDrafts, props.scope.accountId, props.temporaryComputerOnly]);
    const drafts = React.useMemo(() => shownInSession
        ? listedDrafts.filter(draft => !shownInSession.split('\n').includes(draft.draftId)) : listedDrafts,
    [listedDrafts, shownInSession]);
    const pluginInputs = useAppShellPluginUiProjection(value => drafts.length === 0 ? null : {
        phase: value.phase,
        attachments: value.pluginUiProjection?.composerAttachmentsById,
    });
    const installedIds = useAppShellPluginUiProjection(value => drafts.length === 0 ? []
        : Object.keys(value.pluginUiProjection?.installedPackagesById ?? {}).sort());
    const serverProfilesGeneration = useServerProfilesGeneration();
    const deleteDisabledDraftIds = React.useMemo(() => new Set(drafts.flatMap((draft) => (
            isNewSessionDraftDeletionBlocked({
                draft,
                accountId: props.scope.accountId,
                operations: actionOperations,
            }) ? [draft.draftId] : []
    ))), [actionOperations, drafts, props.scope.accountId]);
    const managedStarts = React.useMemo(() => drafts.flatMap(draft => {
        const local = draft.localSupplement.newSessionLocalState;
        const acquisition = local?.managedMachineAcquisition;
        if (!usesManagedHomeCreationRow(acquisition)) return [];
        const target = local?.targetServerId ?? props.scope.serverId;
        const serverId = resolveServerProfileScopeIdForIdentifier(target) || target;
        return [{ draftId: draft.draftId, acquisition, serverId }];
    }), [drafts, props.scope.serverId]);
    const managedInventory = useManagedMachineInventory(managedStarts.map(({ serverId }) => serverId));
    const managedLaunchState = React.useMemo(() => {
        const result = new Map<string, NewSessionDraftLaunchState>();
        const key = (serverId: string, id: string) => JSON.stringify([serverId, id]);
        const ids = new Map(managedStarts.flatMap(start => start.acquisition.managedId
            ? [[key(start.serverId, start.acquisition.managedId), start] as const] : []));
        const requests = new Map(managedStarts.map(start => [key(start.serverId, start.acquisition.requestId), start]));
        for (const [serverId, entry] of Object.entries(managedInventory.entries)) {
            if (areServerProfileIdentifiersEquivalent(serverId, props.scope.serverId) && entry.accountId !== props.scope.accountId) continue;
            for (const machine of entry.machines) {
                const start = ids.get(key(serverId, machine.id))
                    ?? (machine.creationRequestId ? requests.get(key(serverId, machine.creationRequestId)) : undefined);
                if (!start || !matchesManagedCreationRequest(machine, start.acquisition)) continue;
                const progress = readManagedHomeCreationProgress(machine);
                if (progress?.kind === 'enrollment_pending') result.set(start.draftId, 'launching');
                else if (progress?.kind === 'failed') result.set(start.draftId, 'failed');
            }
        }
        return result;
    }, [managedStarts, managedInventory.entries, props.scope.accountId, props.scope.serverId]);
    const launchStateByDraftId = React.useMemo(() => new Map(drafts.flatMap((draft) => {
        const managedState = managedLaunchState.get(draft.draftId);
        const launchState = managedState === 'launching' ? managedState : resolveNewSessionDraftLaunchState({
            accountId: props.scope.accountId,
            launchUserAttemptId: draft.localSupplement.launchUserAttemptId,
            operations: actionOperations,
        }) ?? managedState;
        return launchState ? [[draft.draftId, launchState] as const] : [];
    })), [actionOperations, drafts, managedLaunchState, props.scope.accountId]);
    const selectableMachineIds = React.useMemo(() => new Set(machineMembership.selectableMachineIds), [machineMembership.selectableMachineIds]);
    const unknownMachineIds = React.useMemo(() => new Set(machineMembership.unknownMachineIds), [machineMembership.unknownMachineIds]);
    const availabilityByDraftId = React.useMemo(() => {
        const attachments = pluginInputs?.phase === 'current' ? pluginInputs.attachments : undefined;
        const installedPluginIds = new Set(installedIds);
        return Object.fromEntries(drafts.map((draft) => {
            const machineId = resolveNewSessionDraftMachineId(draft);
            const attachmentSummary = attachments && draft.readView
                ? summarizeComposerAttachmentDraftAvailability({
                    values: draft.readView.composer.attachments.value,
                    catalog: { entriesById: attachments },
                    installedPluginIds,
                })
                : { pluginUnavailable: false, attachmentNeedsAttention: false };
            return [draft.draftId, {
                machineUnavailable: resolveNewSessionDraftMachineUnavailable({
                    machineId,
                    inventoryCurrent: machineListStatusByServerId[props.scope.serverId] === 'idle',
                    selectableMachineIds,
                    unknownMachineIds,
                }),
                ...attachmentSummary,
            } satisfies NewSessionDraftAvailabilitySummary];
        }));
    }, [
        drafts,
        machineListStatusByServerId,
        selectableMachineIds,
        unknownMachineIds,
        pluginInputs,
        installedIds,
        props.scope.serverId,
    ]);
    const handleContinue = React.useCallback((draftId: string, scope?: ServerAccountScope) => {
        if (!scope || scope.serverId !== props.scope.serverId || scope.accountId !== props.scope.accountId) return;
        fireAndForget(action.execute('session.draft.open', { draftId }), { tag: 'NewSessionDraftsSection.open' });
    }, [action.execute, props.scope]);
    const homeProfile = React.useMemo(
        () => getServerProfileById(props.scope.serverId),
        [props.scope.serverId, serverProfilesGeneration],
    );
    const activeRequest = React.useMemo(() => homeProfile ? createServerFetchAtEndpoint({
        endpointUrl: homeProfile.serverUrl,
        serverId: props.scope.serverId,
    }) : null, [homeProfile, props.scope.serverId]);
    const mountedRef = React.useRef(true);
    React.useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);
    React.useEffect(() => {
        if (!props.inactiveScopeBinding || !activeRequest) return;
        let active = true;
        fireAndForget(runWithSessionDraftRepositoryScopedRuntime({
            binding: props.inactiveScopeBinding,
            activeRequest,
            operation: ({ scope, runtime, isCurrent }) => ensureSessionDraftRepositoryHydratedWithScopedRuntime({
                scope,
                runtime,
                addressKind: 'newSession',
                isCurrent: () => active
                    && mountedRef.current
                    && isCurrent(),
            }),
        }), { tag: 'NewSessionDraftsSection.hydrateInactiveScope' });
        return () => {
            active = false;
        };
    }, [activeRequest, props.inactiveScopeBinding]);
    const sectionTitle = resolveNewSessionDraftSectionTitle({
        serverId: props.scope.serverId,
        homeName: homeDisplayName(props.scope.serverId),
        viewContext: props.viewContext ?? { kind: 'global' },
    });
    const displayedSectionTitle = props.temporaryComputerOnly
        ? resolveNewSessionDraftWaitingSectionTitle({
            serverId: props.scope.serverId,
            homeName: homeDisplayName(props.scope.serverId),
        })
        : sectionTitle;
    const runnerActivationClient = React.useMemo(() => {
        if (!activeRequest) return null;
        return createRunnerActivationClient(createServerRequestForServerAccountScope({
            scope: props.scope,
            activeRequest,
        }));
    }, [activeRequest, props.scope]);
    const handleDelete = React.useCallback(async (draftId: string, scope?: ServerAccountScope) => {
        // The Action owner rechecks launch custody after its configurable review,
        // then the canonical tombstone closes any pending Runner activation.
        return deleteNewSessionDraft({
            execute: scope?.serverId === props.scope.serverId && scope.accountId === props.scope.accountId
                ? action.execute : null,
            draftId,
        });
    }, [action.execute, props.scope]);

    return (
        <NewSessionDraftsSectionView
            drafts={drafts}
            availabilityByDraftId={availabilityByDraftId}
            onContinue={handleContinue}
            onDelete={handleDelete}
            deleteDisabledDraftIds={deleteDisabledDraftIds}
            launchStateByDraftId={launchStateByDraftId}
            density={props.density}
            serverId={props.scope.serverId}
            sectionTitle={displayedSectionTitle}
            sectionTestID={props.temporaryComputerOnly
                ? `session-drafts-waiting-section:${props.scope.serverId}:${props.scope.accountId}`
                : undefined}
            runnerActivationClient={runnerActivationClient}
            rowScope={props.scope}
        />
    );
});

// Waiting drafts stay outside the Session corpus. The focused Home keeps its
// ordinary Drafts section, while authenticated inactive Homes project only
// Temporary-computer drafts from their existing qualified repositories. This
// preserves cross-Home recovery without creating a second draft corpus or
// allowing the active Home to supply another row's Account scope.
export const NewSessionDraftsSection = React.memo(function NewSessionDraftsSection(props: Readonly<{
    density?: SessionRowDensity;
    viewContext?: SessionListViewContext;
}>) {
    const activeScope = useActiveServerAccountScope();
    const serverProfilesGeneration = useServerProfilesGeneration();
    const serverIds = React.useMemo(
        () => [...new Set(listServerProfiles().map(resolveServerProfileScopeId))].sort(),
        [serverProfilesGeneration],
    );
    const credentialBindings = useServerCredentialAccountScopeBindings(serverIds);
    const inactiveBindings = React.useMemo(() => {
        if (!activeScope) return [];
        return [...credentialBindings.values()].flatMap((binding) => (
            binding.isCurrent()
            && !areServerProfileIdentifiersEquivalent(binding.scope.serverId, activeScope.serverId)
                ? [binding]
                : []
        ));
    }, [activeScope, credentialBindings]);
    if (!activeScope) return null;
    return (
        <>
            <ServerScopedNewSessionDraftsSection
                key={serverAccountScopeKeySuffix(activeScope)}
                scope={activeScope}
                density={props.density}
                viewContext={props.viewContext}
            />
            {inactiveBindings.map((binding) => (
                <ServerScopedNewSessionDraftsSection
                    key={serverAccountScopeKeySuffix(binding.scope)}
                    scope={binding.scope}
                    density={props.density}
                    viewContext={props.viewContext}
                    temporaryComputerOnly
                    inactiveScopeBinding={binding}
                />
            ))}
        </>
    );
});
