import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import type { ProviderWireProtocol } from '@happier-dev/protocol/providers/capabilities/v1';
import { mergeOptionPickerProbes } from '@/components/sessions/pickers/mergeOptionPickerProbes';
import type { TeamCredentialResourceStatusByKey } from '@/sync/domains/teams/teamCredentialResourceStatus';
import * as React from 'react';
import { isSessionModelRefSourceBound, readSessionModelRefProviderConnectionId, type PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { qualifiedPurposeKey, type QualifiedConnectedAccountPurposeBindingV1 } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import type { SurfaceAddress } from '@happier-dev/plugin-ui';
import type { ThemeSelectionSurfaceBinding } from '@happier-dev/plugin-ui/presentation';

import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SELECTION_LIST_CARD_CONTENT_INSET_PX } from '@/components/ui/selectionList/_constants';
import { PROVIDER_DECLARATION_CONTEXT_SECTIONS, providerDeclarationContext, readAccountAgentCatalogConnectedServices, type ProviderDeclarationContext } from '@/providers/catalog/accountProviderDeclarations';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { providerCatalogPermitsUnlistedModelIdV1 } from '@happier-dev/protocol/providers/catalog/merge';
import { isFavoriteModelRefSelectable, type FavoriteModelRef } from '@happier-dev/protocol/providers/modelFavoritesV1';
import { isNativeAutomaticModelSelectionInputV1 } from '@happier-dev/protocol/providers/selection/v1';
import { createProviderErrorV1, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type {
    DaemonProviderCombinedModelProjectionV1,
    DaemonProviderCurrentSelectionRecoveryV1,
    DaemonProviderModelProjectionRefreshFailureV1,
} from '@happier-dev/protocol/rpc';
import type {
    TeamCredentialProviderModelSelectionV1,
    TeamCredentialResourceCatalogEntryV1,
} from '@happier-dev/protocol/teams';

import { TeamCredentialRecipientQuotaRows } from '@/components/settings/teams/credentials/TeamCredentialRecipientQuotaRows';
import { useServerCredentialAccountScopeResolution } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { ProviderErrorItems } from '@/components/settings/providers/ProviderErrorItems';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import type { ProviderPendingApproval } from '@/providers/actions/useProviderActionClient';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { useProviderModelProjection, useProviderPickerMachineIsShared } from '@/providers/hooks/useProviderModelProjection';
import { useProviderConnections } from '@/providers/hooks/useProviderConnections';
import { useProviderConnectionUsageForSource } from '@/providers/hooks/useProviderConnectionUsageForSource';
import { providerConnectionSourceLabel } from '@/providers/session/resolveSessionRoutePresentation';
import { buildSessionRouteSourceRows, isProviderConnectionIncompatibleWithAgent } from '@/providers/session/buildSessionRouteSourceRows';
import {
    OptionPickerOverlay,
    type OptionPickerFavoriteOptions,
    type OptionPickerProbeState,
    type OptionPickerSelectedBand,
} from '@/components/sessions/pickers/OptionPickerOverlay';
import type {
    SessionConfigOptionControl,
    SessionConfigOptionValueId,
} from '@/sync/domains/sessionControl/configOptionsControl';
import { computeAcpConfigOptionControlsForProvider } from '@/sync/domains/sessionControl/configOptionsControl';
import type { SelectionListHeightBehavior } from '@/components/ui/selectionList';
import { t } from '@/text';
import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';
import { foldUnavailableRows } from '@/components/sessions/pickers/foldUnavailableRows';
import type { ProviderModelSelectionPurpose } from '@/providers/models/presentProviderModelRow';
import {
    buildSessionModelPickerSections,
    findSessionModelProjectionRow,
    resolveSessionModelSourceDescriptor,
    isSessionModelGatewaySlotSection,
    oneEndpointPerConnectedAccountModel,
    sessionModelConnectionTitle,
    sessionModelGroupsOfSameAccount,
    type ConnectedAccountTitle,
    withSessionModelSourceSuffixes,
    type SessionModelPickerOption,
    type SessionModelPickerSection,
    type SessionModelGatewaySlot,
    type SessionModelProjectionGroup,
    type SessionNativeModelOption,
} from './buildSessionModelPickerSections';
import { useGatewaySlotTitle } from './useGatewaySlotTitle';
import { openAddProviderForPicker, useAddProviderTargetForPicker } from './openAddProviderForPicker';
import { useObservedAgentNeedsSignIn } from '@/agents/machineAgents/useObservedAgentNeedsSignIn';
import { useKeepShownModelPickerRows, useNativeModelsWhileCatalogAnswers } from './keepShownModelPickerRows';
import { SessionModelSourceUsage } from './SessionModelSourceUsage';
import { selectSessionModelPickerSourceGroups, upstreamKey } from './selectSessionModelPickerSourceGroups';
import { SessionModelFavoriteEffortNote, SessionModelRunsThrough, type SessionModelPickerSource } from './SessionModelRunsThrough';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { PROVIDER_REASONING_EFFORT_OPTION_ID, formatReasoningEffortTierLabel } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import { assignFavoriteModelSlots, favoriteModelPickerKey, favoriteModelRefFromPickerValue } from './favoriteModelEntries';
import { retainedTeamModelUnavailableReason } from './buildTeamCredentialModelPickerSections';
import { AgentInputChipPickerCloseContext } from '@/components/sessions/agentInput/components/AgentInputChipPickerTypes';
import type { SelectionListKeyboardHint, SelectionListQuickActionShortcut } from '@/components/ui/selectionList';
import { resolveModModifier } from '@/keyboard/bindings';
import { resolveKeyboardPlatform } from '@/keyboard/runtime';
import { useInlineLevelFocusReturn } from '@/keyboard/focusReturn';
import { providerConnectionDetailRoute } from '@/components/settings/providers/collection/providerCollectionModel';
import {
    SessionModelHiddenSources,
    type SessionModelBrowseScope,
    type SessionModelHiddenSource,
    type SessionModelBrowseOrigin,
} from './SessionModelSourceScope';
import { SelectionListBackChip } from '@/components/ui/selectionList/SelectionListBackChip';
import {
    SessionModelApplyTimingContext,
    SessionModelNativeSourceLabelContext,
    SessionModelSourceBrowseHandoffContext,
} from './SessionModelSourceBrowseHandoff';
import {
    isTeamCredentialProviderModelPickerValue,
    sessionModelPickerValueFromRef,
    sessionModelSelectionKey,
    type SessionModelPickerOptionValue,
    type SessionModelPickerValue,
} from './sessionModelSelectionKey';
import {
    ReportedModelSummary,
    reportedModelSummary,
    type ReportedModelStatus,
} from './reportedModelPresentation';

const EMPTY_CONNECTED_SERVICES: ConnectedServiceBindingsV2 = { v: 2, bindingsByServiceId: {} };

const MODEL_PICKER_THEME_SURFACE = {
    root: { surface: 'model-picker', part: 'root', state: 'default' },
    row: { surface: 'model-picker', part: 'row', state: 'default' },
    sectionTitle: { surface: 'model-picker', part: 'provider', state: 'default' },
} as const satisfies ThemeSelectionSurfaceBinding;
const MODEL_PICKER_EFFORT_SURFACE = { surface: 'model-picker', part: 'effort', state: 'default' } as const satisfies SurfaceAddress;

export type SessionModelPickerFavoriteEntry = Readonly<{
    ref: FavoriteModelRef;
    label?: string;
    description?: string;
    accessibilityLabel?: string;
    reasoningEffort?: string;
    /** The source the Favorite was saved from ("Provider — Connection"), kept when that source is gone. */
    sourceLabel?: string | null;
}>;

export function buildSessionModelPickerNotes(input: Readonly<{
    notes: readonly string[];
    groups: readonly Pick<SessionModelProjectionGroup, 'connectionId' | 'suppressedConnectedServiceIds'>[];
    selected: SessionModelPickerValue;
    suppressionNote: string;
}>): readonly string[] {
    const selectedConnectionId = input.selected ? readSessionModelRefProviderConnectionId(input.selected) : null;
    const suppressesConnectedServices = selectedConnectionId !== null && input.groups.some(
        (group) => group.connectionId === selectedConnectionId && group.suppressedConnectedServiceIds.length > 0,
    );
    return suppressesConnectedServices
        ? [...input.notes, input.suppressionNote]
        : input.notes;
}

const EMPTY_NATIVE_MODELS: readonly SessionNativeModelOption[] = [];
const EMPTY_HIDDEN_SOURCES: readonly SessionModelHiddenSource[] = [];
const EMPTY_PROJECTION_GROUPS: readonly SessionModelProjectionGroup[] = [];

/** `groups` is the response's only model-row representation; saved groups lead it. */
function splitCombinedProjectionGroups(
    groups: readonly SessionModelProjectionGroup[],
    combinedProjection: DaemonProviderCombinedModelProjectionV1 | undefined,
) {
    const savedGroupCount = combinedProjection?.savedConnections.status === 'success'
        ? combinedProjection.savedConnections.groupCount
        : 0;
    return {
        savedGroups: groups.slice(0, savedGroupCount),
        managedGroups: groups.slice(savedGroupCount),
    };
}

export type SessionModelPickerProps = Readonly<{
    /** Preferences retain compatibility and visibility, without execution readiness or consent. */
    purpose?: ProviderModelSelectionPurpose;
    agentTargetKey: string;
    declarationContext?: ProviderDeclarationContext;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    /** The host applies the Provider-purpose binding with its model selection. */
    includeProviderConnectedAccounts?: boolean;
    /** A runner may support a narrower transport set than the Agent itself. */
    providerProtocols?: readonly ProviderWireProtocol[];
    nativeModels: readonly SessionNativeModelOption[];
    providerGroups: readonly SessionModelProjectionGroup[];
    teamCredentialResources?: readonly TeamCredentialResourceCatalogEntryV1[];
    teamCredentialUsePrimaryTeamId?: string | null;
    forWorkflowStep?: boolean;
    teamCredentialDisplayNames?: Readonly<Record<string, string | null>>;
    teamNameById?: Readonly<Record<string, string>>;
    homeNameByTeamId?: Readonly<Record<string, string>>;
    teamCredentialResourceStatusByKey?: TeamCredentialResourceStatusByKey;
    teamCredentialCatalogCondition?: Parameters<typeof retainedTeamModelUnavailableReason>[1]['teamCredentialCatalogCondition'];
    selectedTeamCredentialModel?: TeamCredentialProviderModelSelectionV1 | null;
    providerProjectionAuthoritative: boolean;
    /** The active source projection is still acquiring its first answer for this read. */
    providerProjectionResolving?: boolean;
    projectionError?: ProviderErrorV1 | null;
    /** Other typed failures from one combined read; each remains visible with the shared retry. */
    projectionErrors?: readonly ProviderErrorV1[];
    projectionFailures?: readonly DaemonProviderModelProjectionRefreshFailureV1[];
    retryProjection?: (() => Promise<void> | void) | null;
    /** The model-list request waiting for its approval: the picker keeps the way to it in place. */
    projectionApproval?: ProviderPendingApproval | null;
    /** One host-owned picker read can carry independent saved and managed-source results. */
    combinedProjection?: DaemonProviderCombinedModelProjectionV1;
    /** Prevents this presentation consumer from starting a second source-only read. */
    combinedProjectionRequested?: boolean;
    currentSelectionRecovery?: DaemonProviderCurrentSelectionRecoveryV1 | null;
    hiddenNativeModelKeys?: ReadonlySet<string>;
    /** Default `true`; `false` drops the automatic option (a model-restricted embed). */
    allowAutomatic?: boolean;
    clearOption?: Parameters<typeof buildSessionModelPickerSections>[0]['clearOption'];
    selected: SessionModelPickerOptionValue;
    /** Where the selected model came from when it is an inherited default ("Team default"); shown on that row only. */
    selectedAttribution?: string | null;
    reportedModel?: Readonly<{
        ref: NonNullable<SessionModelPickerOptionValue>;
        label?: string;
        status: ReportedModelStatus;
    }> | null;
    /**
     * The pane writes to several Sessions that run different models: no card reads as chosen (Mixed means nothing
     * is chosen) and the running line names the mix ("Running: Mixed · Applies from your next message").
     */
    mixedSelection?: Readonly<{ label: string; applyTiming?: string }>;
    canEnterCustomNativeValue?: boolean;
    /** `false` removes custom entry for both native and Provider models in a restricted presentation. */
    canEnterCustomValue?: boolean;
    notes?: readonly string[];
    probe?: OptionPickerProbeState;
    headerAccessory?: React.ReactNode;
    favoriteEntries?: readonly SessionModelPickerFavoriteEntry[];
    favoriteKeys?: ReadonlySet<string>;
    favoriteReasoningEffortByKey?: ReadonlyMap<string, string | undefined>;
    onToggleFavorite?: (ref: FavoriteModelRef, reasoningEffort?: string, modelLabel?: string) => void;
    onSelectFavoriteModel?: (ref: PersonalSessionModelRef, reasoningEffort?: string, binding?: QualifiedConnectedAccountPurposeBindingV1) => boolean | Promise<boolean>;
    onUpdateFavoriteModelReasoningEffort?: (ref: PersonalSessionModelRef, reasoningEffort: string) => void;
    selectedOptionControls?: ReadonlyArray<SessionConfigOptionControl>;
    /** Draft/session intent, applied to the selected source's own descriptors. */
    modelOptionOverrides?: Readonly<Record<string, string>>;
    onSelectOptionControlValue?: (configId: string, valueId: SessionConfigOptionValueId) => void;
    fillAvailableSpace?: boolean;
    showTitle?: boolean;
    maxHeight?: number;
    heightBehavior?: SelectionListHeightBehavior;
    autoFocusInputOnWeb?: boolean;
    onRequestClose?: () => void;
    favoriteActionVisibility?: 'selected-or-favorite' | 'all';
    /** Forwarded verbatim; the hosting surface decides, this adapter never does. */
    multiColumn?: boolean;
    /**
     * A host that applies a pick asynchronously (a running Session) resolves whether the model was
     * accepted; a card's option value is written only after that, so a refused model drops it.
     */
    onSelect: (ref: SessionModelPickerValue, connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1) => void;
    onSelectTeamCredentialModel?: (selection: TeamCredentialProviderModelSelectionV1) => boolean | void | Promise<boolean | void>;
    onRecoverTeamCredentialResource?: (resource: TeamCredentialResourceCatalogEntryV1) => void;
    /** Heading and "via" name for the Agent's own models: its signed-in account or pool. */
    nativeSourceLabel?: string | null;
    /** Sources switched off for the picker that still offer this Agent models (the projection's `hiddenSources`). */
    hiddenSources?: readonly SessionModelHiddenSource[];
    /**
     * Where to project one source while it is browsed in place. Hosts that omit it offer no browsing.
     * Browsing is local to this picker: it never writes the selection; only picking a model does.
     */
    sourceBrowse?: Readonly<{ machineId: string | null; serverId: string | null; observeSavedCatalogs?: true }>;
}>;

/**
 * The engine popover's model pane (D13: Agent rail + model cards, the selected card with its own
 * options). It also owns the one piece of local navigation Design A adds: browsing a single source
 * that is hidden from the main list. The scope is forgotten when the pane closes.
 */
type SessionModelPickerRenderProps = Omit<SessionModelPickerProps, 'declarationContext' | 'selected'> & Readonly<{
    declarationContext: ProviderDeclarationContext;
    selected: SessionModelPickerValue;
    /** The words being searched, kept while the person moves between the list and one source. */
    searchRef?: React.MutableRefObject<string>;
}>;

export function SessionModelPicker(input: SessionModelPickerProps) {
    const machineId = input.sourceBrowse?.machineId;
    const declarations = useDaemonMergedProjectionInputs({ machineId,
        sections: PROVIDER_DECLARATION_CONTEXT_SECTIONS, serverId: input.sourceBrowse?.serverId,
        enabled: input.declarationContext === undefined && Boolean(machineId) });
    const declarationProjection = declarations.phase === 'ready' ? declarations.inputs?.pluginProjectionV2 : null;
    const declarationContext = React.useMemo(
        () => input.declarationContext ?? providerDeclarationContext(machineId, declarationProjection),
        [input.declarationContext, machineId, declarationProjection],
    );
    const selectedTeam = isTeamCredentialProviderModelPickerValue(input.selected) ? input.selected : null;
    const favoriteReasoningEffortByKey = React.useMemo(
        () => input.favoriteReasoningEffortByKey ?? (input.favoriteEntries
            ? new Map(input.favoriteEntries.map(entry => [favoriteModelPickerKey(sessionModelPickerValueFromRef(entry.ref)), entry.reasoningEffort]))
            : undefined),
        [input.favoriteEntries, input.favoriteReasoningEffortByKey],
    );
    const favoriteKeys = React.useMemo(
        () => input.favoriteKeys ?? (favoriteReasoningEffortByKey ? new Set(favoriteReasoningEffortByKey.keys()) : undefined),
        [favoriteReasoningEffortByKey, input.favoriteKeys],
    );
    const props: SessionModelPickerRenderProps = { ...input,
        declarationContext,
        favoriteReasoningEffortByKey,
        favoriteKeys,
        selected: isTeamCredentialProviderModelPickerValue(input.selected) ? null : input.selected,
        selectedTeamCredentialModel: selectedTeam ?? input.selectedTeamCredentialModel,
    };
    return (props.connectedServices || props.includeProviderConnectedAccounts) && props.sourceBrowse
        ? <SessionAccountModelPicker picker={props} connectedServices={props.connectedServices ?? EMPTY_CONNECTED_SERVICES} sourceBrowse={props.sourceBrowse} />
        : <SessionModelPickerContent {...props} />;
}

/** Selected Account catalogs use the shared Provider projection and picker presentation. */
function SessionAccountModelPicker({ picker, connectedServices, sourceBrowse }: Readonly<{
    picker: SessionModelPickerRenderProps;
    connectedServices: ConnectedServiceBindingsV2;
    sourceBrowse: NonNullable<SessionModelPickerProps['sourceBrowse']>;
}>) {
    const accountSources = React.useMemo(
        () => picker.includeProviderConnectedAccounts ? connectedServices
            : readAccountAgentCatalogConnectedServices(picker.agentTargetKey, picker.declarationContext, connectedServices),
        [picker.includeProviderConnectedAccounts, picker.agentTargetKey, picker.declarationContext, connectedServices],
    );
    const combinedGroups = React.useMemo(
        () => splitCombinedProjectionGroups(picker.providerGroups, picker.combinedProjection),
        [picker.combinedProjection, picker.providerGroups],
    );
    if (!accountSources) return <SessionModelPickerContent {...picker} />;
    if (picker.combinedProjectionRequested) {
        const managedSources = picker.combinedProjection?.managedSources;
        return <SessionAccountModelPickerContent picker={picker}
            accountGroups={managedSources?.status === 'success' ? combinedGroups.managedGroups : EMPTY_PROJECTION_GROUPS}
            accountStatus={managedSources?.status ?? (picker.projectionError ? 'error' : 'pending')}
            accountError={managedSources?.status === 'error' ? managedSources.error : null} />;
    }
    return <SessionAccountModelPickerSourceRead picker={picker} accountSources={accountSources} sourceBrowse={sourceBrowse} />;
}

/** Legacy direct callers still own only the managed-source half of the picker query. */
function SessionAccountModelPickerSourceRead({ picker, accountSources, sourceBrowse }: Readonly<{
    picker: SessionModelPickerRenderProps;
    accountSources: ConnectedServiceBindingsV2;
    sourceBrowse: NonNullable<SessionModelPickerProps['sourceBrowse']>;
}>) {
    const projection = useProviderModelProjection({ enabled: accountSources !== null,
        machineId: sourceBrowse.machineId, serverId: sourceBrowse.serverId,
        agentTargetKey: picker.agentTargetKey, ...(accountSources ? { connectedServices: accountSources } : {}),
        ...(picker.selected && !('source' in picker.selected) ? { currentSelection: picker.selected } : {}) });
    if (projection.status === 'disabled') return <SessionModelPickerContent {...picker} />;
    return <SessionAccountModelPickerContent picker={picker}
        accountGroups={projection.data?.groups ?? EMPTY_PROJECTION_GROUPS}
        accountStatus={projection.status}
        accountError={projection.error}
        accountFailures={projection.data?.refreshFailures}
        accountRefresh={projection.refresh}
        accountLoading={projection.loading}
        accountApproval={projection.pendingApproval} />;
}

function SessionAccountModelPickerContent({ picker, accountGroups, accountStatus, accountError,
    accountFailures, accountRefresh, accountLoading = false, accountApproval = null }: Readonly<{
    picker: SessionModelPickerRenderProps;
    accountGroups: readonly SessionModelProjectionGroup[];
    accountStatus: ReturnType<typeof useProviderModelProjection>['status'];
    accountError: ProviderErrorV1 | null;
    accountFailures?: readonly DaemonProviderModelProjectionRefreshFailureV1[];
    accountRefresh?: () => Promise<void>;
    accountLoading?: boolean;
    accountApproval?: ProviderPendingApproval | null;
}>) {
    const savedGroups = React.useMemo(() => picker.combinedProjectionRequested
        ? splitCombinedProjectionGroups(picker.providerGroups, picker.combinedProjection).savedGroups
        : picker.providerGroups, [picker.combinedProjection, picker.combinedProjectionRequested, picker.providerGroups]);
    const providerGroups = React.useMemo(() => {
        const admittedGroups = picker.includeProviderConnectedAccounts ? accountGroups
            : accountGroups.filter(group => !group.rows.some(row => 'source' in row.ref));
        return admittedGroups.length === 0 ? savedGroups : [...savedGroups, ...admittedGroups];
    }, [accountGroups, picker.includeProviderConnectedAccounts, savedGroups]);
    const projectionFailures = React.useMemo(() => {
        if (!accountFailures?.length) return picker.projectionFailures;
        if (!picker.projectionFailures?.length) return accountFailures;
        return [...picker.projectionFailures, ...accountFailures];
    }, [accountFailures, picker.projectionFailures]);
    const probe = React.useMemo(() => accountRefresh ? mergeOptionPickerProbes([picker.probe, {
        phase: accountLoading ? 'loading' : 'idle', onRefresh: () => { void accountRefresh(); },
    }]) : picker.probe, [accountLoading, accountRefresh, picker.probe]);
    const savedConnectionsError = picker.combinedProjectionRequested
        && picker.combinedProjection?.savedConnections.status === 'error'
        ? picker.combinedProjection.savedConnections.error
        : null;
    const projectionErrors = React.useMemo(() => [
        ...(picker.projectionErrors ?? []),
        ...(accountError ? [accountError] : []),
        ...(savedConnectionsError ? [savedConnectionsError] : []),
    ], [accountError, picker.projectionErrors, savedConnectionsError]);
    return <SessionModelPickerContent {...picker}
        providerGroups={providerGroups}
        providerProjectionAuthoritative={picker.combinedProjectionRequested
            ? picker.providerProjectionAuthoritative
            : picker.providerProjectionAuthoritative && accountStatus === 'success'}
        providerProjectionResolving={picker.providerProjectionResolving || accountStatus === 'pending'}
        projectionErrors={projectionErrors}
        projectionFailures={projectionFailures}
        retryProjection={accountError && accountRefresh ? accountRefresh : picker.retryProjection}
        projectionApproval={accountApproval ?? picker.projectionApproval}
        probe={probe} />;
}

function SessionModelPickerContent(input: SessionModelPickerRenderProps) {
    const searchRef = React.useRef('');
    const props: SessionModelPickerRenderProps = { ...input, searchRef };
    // "Runs through" can ask the pane to open on one source; the request names the Agent it was made for.
    const handoff = React.useContext(SessionModelSourceBrowseHandoffContext);
    const addTarget = useAddProviderTargetForPicker(props.sourceBrowse?.serverId, props.sourceBrowse?.machineId);
    const requested = handoff?.request?.agentTargetKey === props.agentTargetKey
        && (props.sourceBrowse || handoff.request.scope.connectionId === null) ? handoff.request : null;
    const takenRequest = React.useRef(requested);
    const [browseScope, setBrowseScope] = React.useState<SessionModelBrowseScope | null>(requested?.scope ?? null);
    const originConnectionId = React.useRef<string | null>(null);
    const openScope = useEventCallback(() => {
        takenRequest.current = requested;
        originConnectionId.current = null;
        searchRef.current = '';
        setBrowseScope(requested?.scope ?? null);
        if (requested) handoff?.taken();
    });
    const shownAgent = React.useRef<string | null>(null);
    const requestKey = requested?.key ?? null;
    React.useEffect(() => {
        // Taking a request clears it; that alone never leaves the scope it opened.
        if (requestKey === null && shownAgent.current === props.agentTargetKey) return;
        shownAgent.current = props.agentTargetKey;
        openScope();
    }, [openScope, requestKey, props.agentTargetKey]);
    const focusOriginId = originConnectionId.current;
    const { attachOrigin, attachEntry } = useInlineLevelFocusReturn(browseScope !== null && focusOriginId !== null);
    const openHiddenSource = React.useCallback((next: SessionModelBrowseScope) => {
        originConnectionId.current = next.connectionId;
        setBrowseScope(next);
    }, []);
    const exitBrowse = React.useCallback(() => setBrowseScope(null), []);
    // The composer reopens its pane on the new source if the dialog closed it; other hosts keep the pane mounted.
    const addProvider = useEventCallback(() => addTarget && openAddProviderForPicker({ target: addTarget,
        onAdded: scope => handoff ? handoff.browse(props.agentTargetKey, scope) : setBrowseScope(scope) }));
    const scope = React.useMemo(() => browseScope ? { scope: browseScope, onExit: exitBrowse, attachEntry } : undefined,
        [browseScope, exitBrowse, attachEntry]);
    const browsingNative = browseScope?.connectionId === null;
    const nativeFavorites = React.useMemo(() => browsingNative
        ? props.favoriteEntries?.filter(entry => !isSessionModelRefSourceBound(entry.ref))
        : undefined, [browsingNative, props.favoriteEntries]);
    const onSelectNative = useEventCallback((ref: SessionModelPickerValue) => {
        if (browseScope && browseScope === takenRequest.current?.scope) takenRequest.current.onSelect?.();
        return props.onSelect(ref);
    });
    if (browseScope) {
        if (browseScope.connectionId === null) {
            return <SessionModelPickerPane
                {...props}
                providerGroups={EMPTY_PROJECTION_GROUPS}
                projectionError={null}
                projectionErrors={undefined}
                projectionFailures={undefined}
                currentSelectionRecovery={null}
                teamCredentialResources={undefined}
                selectedTeamCredentialModel={undefined}
                favoriteEntries={nativeFavorites}
                scope={scope}
                onSelect={onSelectNative}
            />;
        }
        if (browseScope.connectedAccount) {
            return <SessionModelPickerPane
                {...props}
                nativeModels={EMPTY_NATIVE_MODELS}
                providerGroups={sessionModelGroupsOfSameAccount(props.providerGroups, browseScope.connectionId)}
                allowAutomatic={false}
                canEnterCustomValue={false}
                teamCredentialResources={undefined}
                selectedTeamCredentialModel={undefined}
                favoriteEntries={undefined}
                scope={scope}
            />;
        }
        if (props.sourceBrowse) return <SessionModelSourceBrowse key={browseScope.connectionId} picker={props} sourceBrowse={props.sourceBrowse}
            scope={browseScope} onExit={exitBrowse} attachEntry={attachEntry} />;
    }
    // Provider discovery is a separate catalog from the authored native probe. Its failures
    // describe the selected Provider (or an empty picker), never the selected native catalog.
    // Browsing a source above retains that source's own projection and recovery.
    const nativeCatalogSelected = !(props.selected && isSessionModelRefSourceBound(props.selected))
        && !props.selectedTeamCredentialModel
        && (Boolean(props.selected) || props.nativeModels.some((model) => model.value !== 'default'));
    const nativeCatalogReady = nativeCatalogSelected && !props.probe?.failed
        && props.nativeModels.some((model) => model.value !== 'default');
    return <SessionModelPickerPane {...props}
        projectionError={nativeCatalogSelected && (props.projectionError?.connectionId || nativeCatalogReady)
            ? null : props.projectionError}
        projectionFailures={nativeCatalogSelected ? undefined : props.projectionFailures}
        onBrowseSource={props.sourceBrowse ? openHiddenSource : undefined}
        onAddProvider={addTarget ? addProvider : undefined}
        focusOrigin={focusOriginId === null ? undefined : { connectionId: focusOriginId, attachOrigin }} />;
}

/**
 * Read the connection view for an empty source or one just added from the picker. A newly added source can take
 * over the current model when it serves the same upstream model.
 */
function useBrowsedSource(input: Readonly<{
    scope: SessionModelBrowseScope & Readonly<{ connectionId: string }>;
    picker: SessionModelPickerRenderProps;
    sourceBrowse: NonNullable<SessionModelPickerProps['sourceBrowse']>;
    sharedMachine: boolean;
    /** The source's answered models; absent while pending or refused. */
    groups: readonly SessionModelProjectionGroup[] | undefined;
    onExit: () => void;
}>): Readonly<{ label: string | null; refusal: ProviderErrorV1 | null }> {
    const { groups, picker } = input;
    const added = input.scope.added === true;
    const { connectionId } = input.scope;
    const readConnection = added || (groups !== undefined && !groups.some(group => group.rows.length > 0));
    const connections = useProviderConnections({ enabled: readConnection, serverId: input.sourceBrowse.serverId,
        machineId: input.sharedMachine ? null : input.sourceBrowse.machineId, connectionId });
    const view = connections.data?.connections.find(candidate => candidate.connectionId === connectionId);
    const incompatible = view !== undefined && isProviderConnectionIncompatibleWithAgent(view, picker.agentTargetKey);
    const refusal = React.useMemo(() => incompatible
        ? createProviderErrorV1('provider_incompatible_with_agent', { connectionId }) : null, [connectionId, incompatible]);
    const sameModel = (answered: readonly SessionModelProjectionGroup[]): SessionModelPickerValue => {
        const { selected } = picker;
        if (!selected || picker.selectedTeamCredentialModel) return null;
        const chosen = resolveSessionModelSourceDescriptor({ selected, providerGroups: picker.providerGroups })?.upstreamRef
            ?? (isSessionModelRefSourceBound(selected) ? undefined
                : picker.nativeModels.find(model => model.value === selected.modelId)?.upstreamRef);
        if (!chosen) return null;
        const option = buildSessionModelPickerSections({ purpose: picker.purpose, agentTargetKey: picker.agentTargetKey,
            declarationContext: picker.declarationContext, nativeModels: EMPTY_NATIVE_MODELS, providerGroups: answered,
            hiddenNativeModelKeys: new Set(), providerProtocols: picker.providerProtocols, providerProjectionAuthoritative: true,
        }).flatMap(section => section.options).find(candidate => candidate.availability === 'available'
            && candidate.upstreamRef && upstreamKey(candidate.upstreamRef) === upstreamKey(chosen));
        return option && !isTeamCredentialProviderModelPickerValue(option.value) ? option.value : null;
    };
    const goOn = useEventCallback((answered: readonly SessionModelProjectionGroup[]) => {
        const ref = sameModel(answered);
        if (!ref) return;
        picker.onSelect(ref);
        input.onExit();
    });
    const settled = React.useRef(false);
    React.useEffect(() => {
        // Only the source's first models go on with the choice; afterwards the person chooses.
        if (!added || settled.current || !groups?.some(group => group.rows.length > 0)) return;
        settled.current = true;
        goOn(groups);
    }, [added, goOn, groups]);
    return { refusal, label: added && view ? providerConnectionSourceLabel({ providerName: view.providerName, connectionName: view.displayName,
        connectionRole: view.role, connectionDisplayNameMode: view.displayNameMode }) : null };
}

/** One source, in the same pane: its models, the scope bar, nothing committed until a card is picked. */
function SessionModelSourceBrowse(props: Readonly<{
    picker: SessionModelPickerRenderProps;
    sourceBrowse: NonNullable<SessionModelPickerProps['sourceBrowse']>;
    scope: SessionModelBrowseScope & Readonly<{ connectionId: string }>;
    onExit: () => void;
    attachEntry: ReturnType<typeof useInlineLevelFocusReturn>['attachEntry'];
}>) {
    const { picker } = props;
    const observedGroup = picker.hiddenSources?.find(source => source.connectionId === props.scope.connectionId)?.browsableGroup;
    const [refreshRequested, setRefreshRequested] = React.useState(false);
    const sharedMachine = useProviderPickerMachineIsShared(props.sourceBrowse.serverId, props.sourceBrowse.machineId);
    const sourceUsage = useProviderConnectionUsageForSource({ ...props.sourceBrowse,
        connectionId: props.scope.connectionId, declarationContext: picker.declarationContext, active: !sharedMachine });
    const projection = useProviderModelProjection({
        enabled: true,
        ...(observedGroup ? { readOnOpen: false as const } : {}),
        machineId: props.sourceBrowse.machineId,
        serverId: props.sourceBrowse.serverId,
        agentTargetKey: picker.agentTargetKey,
        sourceConnectionId: props.scope.connectionId,
        ...(props.sourceBrowse.observeSavedCatalogs ? { observeSavedCatalogs: true as const } : {}),
        ...(picker.selected ? { currentSelection: picker.selected } : {}),
    });
    const usingPickerResult = observedGroup !== undefined && (!refreshRequested || projection.status === 'pending');
    const groups = usingPickerResult ? [observedGroup] : projection.data?.groups ?? EMPTY_PROJECTION_GROUPS;
    const status = usingPickerResult ? 'success' : projection.status;
    const sourceLoading = !usingPickerResult || refreshRequested ? projection.loading : false;
    const gatewaySlotTitle = useGatewaySlotTitle(groups, props.sourceBrowse.serverId);
    const sourceGroup = groups.find(group => group.connectionId === props.scope.connectionId);
    const sourceAuthorization = sourceGroup?.authorization;
    // Another person's Machine that takes no sign-in isn't asked: these are the saved models, and a model it would have listed can be typed.
    const notAsked = sharedMachine && sourceAuthorization?.authorized === true && sourceGroup?.modelLoadAction === 'machine_required';
    const notes = React.useMemo(() => [...(notAsked ? [t('agentInput.model.sourceNotChecked')] : []), t('agentInput.model.nativeSubagentNote')], [notAsked]);
    const sourceAuthorizationError = sourceAuthorization?.authorized === false ? sourceAuthorization.error : null;
    // A cold picker is saving a preference. Launch will check the new computer's authorization.
    const projectionError = (usingPickerResult ? null : projection.error) ?? (props.sourceBrowse.observeSavedCatalogs
        && sourceAuthorizationError?.code === 'provider_machine_unavailable' ? null : sourceAuthorizationError);
    const source = useBrowsedSource({ scope: props.scope, picker, sourceBrowse: props.sourceBrowse, sharedMachine,
        groups: status === 'success' && !projectionError ? groups : undefined, onExit: props.onExit });
    const scope = React.useMemo(() => ({ scope: source.label ? { ...props.scope, label: source.label } : props.scope,
        onExit: props.onExit, attachEntry: props.attachEntry }), [source.label, props.onExit, props.scope, props.attachEntry]);
    const favoriteEntries = React.useMemo(() => picker.favoriteEntries
        ?.filter(entry => readSessionModelRefProviderConnectionId(entry.ref) === props.scope.connectionId),
    [picker.favoriteEntries, props.scope.connectionId]);
    // One refresh for the whole source: its models and its balance.
    const refresh = React.useCallback(async () => {
        if (observedGroup) setRefreshRequested(true);
        await projection.refresh();
    }, [observedGroup, projection.refresh]);
    const probe = React.useMemo<OptionPickerProbeState>(() => sourceLoading || sourceUsage.refreshing
        ? { phase: 'loading' }
        : { phase: 'idle', onRefresh: () => { void refresh(); void sourceUsage.refresh?.(); } },
    [sourceLoading, refresh, sourceUsage.refreshing, sourceUsage.refresh]);
    return (
        <SessionModelPickerPane
            agentTargetKey={picker.agentTargetKey}
            declarationContext={picker.declarationContext}
            sourceBrowse={picker.sourceBrowse}
            nativeModels={EMPTY_NATIVE_MODELS}
            providerGroups={source.refusal ? EMPTY_PROJECTION_GROUPS : groups}
            providerProtocols={picker.providerProtocols}
            providerProjectionAuthoritative={status === 'success'}
            providerProjectionResolving={status === 'pending'}
            projectionError={projectionError ?? source.refusal}
            projectionFailures={usingPickerResult
                ? picker.projectionFailures?.filter(failure => failure.connectionId === props.scope.connectionId)
                : projection.refreshFailures}
            retryProjection={refresh}
            projectionApproval={projection.pendingApproval}
            allowAutomatic={false}
            canEnterCustomValue={notAsked}
            selected={picker.selected}
            reportedModel={picker.reportedModel}
            favoriteEntries={favoriteEntries}
            favoriteKeys={picker.favoriteKeys}
            favoriteReasoningEffortByKey={picker.favoriteReasoningEffortByKey}
            onToggleFavorite={picker.onToggleFavorite}
            onSelectFavoriteModel={picker.onSelectFavoriteModel}
            onUpdateFavoriteModelReasoningEffort={picker.onUpdateFavoriteModelReasoningEffort}
            favoriteActionVisibility={picker.favoriteActionVisibility}
            notes={notes}
            probe={probe}
            purpose={picker.purpose}
            fillAvailableSpace={picker.fillAvailableSpace}
            showTitle={picker.showTitle}
            maxHeight={picker.maxHeight}
            heightBehavior={picker.heightBehavior}
            autoFocusInputOnWeb={picker.autoFocusInputOnWeb}
            onRequestClose={picker.onRequestClose}
            multiColumn={picker.multiColumn}
            onSelect={picker.onSelect}
            selectedOptionControls={picker.selectedOptionControls}
            modelOptionOverrides={picker.modelOptionOverrides}
            onSelectOptionControlValue={picker.onSelectOptionControlValue}
            gatewaySlotTitle={gatewaySlotTitle}
            searchRef={picker.searchRef}
            scope={scope}
            sourceUsage={sourceUsage}
        />
    );
}

function readProjectedPickerSourceLabel(source: SessionModelPickerSource): string | undefined {
    return source.options.find(option => option.source)?.source?.label;
}

function SessionModelPickerPane(props: SessionModelPickerRenderProps & Readonly<{
    sourceUsage?: ReturnType<typeof useProviderConnectionUsageForSource>;
    onBrowseSource?: (scope: SessionModelBrowseScope) => void;
    onAddProvider?: () => void;
    focusOrigin?: SessionModelBrowseOrigin;
    /** While one Gateway is browsed: names the subscription behind each vendor slot so models group by it. */
    gatewaySlotTitle?: (slot: SessionModelGatewaySlot) => string | null;
    /** Set while one source is browsed: the scope bar and its way back to every shown source. */
    scope?: Readonly<{ scope: SessionModelBrowseScope; onExit: () => void; attachEntry: ReturnType<typeof useInlineLevelFocusReturn>['attachEntry'] }>;
}>) {
    const { declarationContext } = props;
    const router = useRouter();
    const selectedOptionControls = React.useMemo(() => {
        const selected = props.selectedTeamCredentialModel ?? props.selected;
        if (!selected) return undefined;
        const descriptor = resolveSessionModelSourceDescriptor({
            selected, providerGroups: props.providerGroups, teamCredentialResources: props.teamCredentialResources,
        });
        // Native controls may include runtime-applied/pending state. Source-backed
        // choices instead use their exact catalog descriptor, never a same-id native row.
        if (!isTeamCredentialProviderModelPickerValue(selected) && !isSessionModelRefSourceBound(selected) && !descriptor) {
            return props.selectedOptionControls;
        }
        // A surface must supply editable intent before these declaration-only
        // controls can reflect changes. Runtime native controls retain their own state above.
        if (!props.onSelectOptionControlValue || props.modelOptionOverrides === undefined) return undefined;
        return computeAcpConfigOptionControlsForProvider({
            providerId: props.agentTargetKey,
            configOptions: descriptor?.modelOptions,
            overrides: Object.fromEntries(Object.entries(props.modelOptionOverrides ?? {})
                .map(([id, value]) => [id, { value }])),
        }) ?? undefined;
    }, [props.agentTargetKey, props.modelOptionOverrides, props.onSelectOptionControlValue,
        props.providerGroups, props.selected, props.selectedOptionControls,
        props.selectedTeamCredentialModel, props.teamCredentialResources]);
    const sourceUsageApprovalHref = props.sourceUsage?.pendingApproval?.href ?? null;
    const sourceUsageApprovalOpen = React.useMemo(() => sourceUsageApprovalHref
        ? () => router.pushRetainingCurrent(sourceUsageApprovalHref as never)
        : null, [sourceUsageApprovalHref, router]);
    const projectionApprovalHref = props.projectionApproval?.href ?? null;
    const projectionApprovalOpen = React.useMemo(() => projectionApprovalHref
        ? () => router.pushRetainingCurrent(projectionApprovalHref as never)
        : null, [projectionApprovalHref, router]);
    const hostNativeSourceLabel = React.useContext(SessionModelNativeSourceLabelContext);
    const hostApplyTiming = React.useContext(SessionModelApplyTimingContext);
    const nativeSourceLabel = props.nativeSourceLabel ?? hostNativeSourceLabel;
    const connectedAccountGroups = React.useMemo(() => {
        const connected = props.providerGroups.filter(group => group.connectedAccountTarget !== undefined);
        return connected.length > 0 ? connected : EMPTY_PROJECTION_GROUPS;
    }, [props.providerGroups]);
    const connectedAccountSlotTitle = useGatewaySlotTitle(connectedAccountGroups, props.sourceBrowse?.serverId ?? null);
    const connectedAccountTitle = React.useCallback<ConnectedAccountTitle>(group => group.connectedAccountTarget
        ? connectedAccountSlotTitle?.({ target: group.connectedAccountTarget }) ?? null : null, [connectedAccountSlotTitle]);
    const listedGroups = React.useMemo(() => oneEndpointPerConnectedAccountModel(props.providerGroups, {
        providerProtocols: props.providerProtocols,
        keptKeys: new Set([
            ...(props.selected ? [sessionModelSelectionKey(props.selected)] : []),
            ...(props.reportedModel ? [sessionModelSelectionKey(props.reportedModel.ref)] : []),
            ...(props.favoriteEntries ?? []).map(entry => sessionModelSelectionKey(sessionModelPickerValueFromRef(entry.ref))),
        ]),
    }), [props.favoriteEntries, props.providerGroups, props.providerProtocols, props.reportedModel, props.selected]);
    const nativeModels = useNativeModelsWhileCatalogAnswers(props.nativeModels, {
        catalogKey: JSON.stringify([props.agentTargetKey, props.sourceBrowse?.serverId ?? null, props.sourceBrowse?.machineId ?? null]),
        pending: props.probe?.namesPending === true,
    });
    const nativeSignedOut = useObservedAgentNeedsSignIn({ serverId: props.sourceBrowse?.serverId,
        machineId: props.sourceBrowse?.machineId, agentTargetKey: props.agentTargetKey, connectedServices: props.connectedServices });
    const baseSections = React.useMemo(() => buildSessionModelPickerSections({
        purpose: props.purpose,
        agentTargetKey: props.agentTargetKey,
        declarationContext,
        nativeModels,
        nativeSignedOut,
        providerGroups: listedGroups,
        providerProtocols: props.providerProtocols,
        hiddenNativeModelKeys: props.hiddenNativeModelKeys ?? new Set<string>(),
        providerProjectionAuthoritative: props.providerProjectionAuthoritative,
        selected: props.selected,
        allowAutomatic: props.allowAutomatic,
        clearOption: props.clearOption,
        selectedTeamCredentialModel: props.selectedTeamCredentialModel ?? undefined,
        currentSelectionRecovery: props.currentSelectionRecovery,
        teamCredentialResources: props.teamCredentialResources,
        teamCredentialUsePrimaryTeamId: props.teamCredentialUsePrimaryTeamId,
        forWorkflowStep: props.forWorkflowStep,
        teamCredentialDisplayNames: props.teamCredentialDisplayNames,
        teamNameById: props.teamNameById,
        homeNameByTeamId: props.homeNameByTeamId,
        teamCredentialResourceStatusByKey: props.teamCredentialResourceStatusByKey,
        onRecoverTeamCredentialResource: props.onRecoverTeamCredentialResource,
        nativeSourceLabel,
        recoverMissingSelection: props.scope === undefined,
        nativeCatalogPending: props.probe?.phase === 'loading',
        gatewaySlotTitle: props.gatewaySlotTitle,
        connectedAccountTitle,
    }), [
        connectedAccountTitle,
        props.probe?.phase,
        props.purpose,
        props.agentTargetKey,
        declarationContext,
        props.allowAutomatic,
        props.clearOption,
        nativeSourceLabel,
        props.scope,
        props.gatewaySlotTitle,
        props.currentSelectionRecovery,
        props.hiddenNativeModelKeys,
        nativeModels,
        nativeSignedOut,
        listedGroups,
        props.providerProtocols,
        props.providerProjectionAuthoritative,
        props.selected,
        props.selectedTeamCredentialModel,
        props.teamCredentialResources,
        props.teamCredentialUsePrimaryTeamId,
        props.forWorkflowStep,
        props.teamCredentialDisplayNames,
        props.teamNameById,
        props.homeNameByTeamId,
        props.teamCredentialResourceStatusByKey,
        props.onRecoverTeamCredentialResource,
    ]);
    const reportedModelPresentation = React.useMemo(() => {
        const reportedModel = props.reportedModel;
        if (!reportedModel) {
            return { sections: baseSections, label: null };
        }
        const reportedKey = sessionModelSelectionKey(reportedModel.ref);
        const reportedOption = baseSections
            .flatMap((section) => section.options)
            .find((option) => sessionModelSelectionKey(option.value) === reportedKey);
        const label = reportedOption?.label ?? reportedModel.label ?? reportedModel.ref.modelId;
        const summary = reportedModelSummary(reportedModel.status, label);
        // One mark per state (lab A2 review 4): the check marks the choice; "Running" lives in the header line
        // only. The running row still says so to assistive tech.
        return {
            label,
            sections: baseSections.map((section) => ({
                ...section,
                options: section.options.map((option) => (
                    sessionModelSelectionKey(option.value) === reportedKey
                        ? { ...option, accessibilityLabel: `${option.accessibilityLabel ?? option.label}. ${summary}` }
                        : option
                )),
            })),
        };
    }, [baseSections, props.reportedModel]);
    const sections = React.useMemo(() => {
        const favoriteEntries = props.favoriteEntries ?? [];
        if (favoriteEntries.length === 0) return reportedModelPresentation.sections;

        const optionByKey = new Map<string, SessionModelPickerOption | null>();
        for (const section of reportedModelPresentation.sections) {
            for (const option of section.options) {
                if (section.id === 'current-selection-recovery' && isTeamCredentialProviderModelPickerValue(option.value)) continue;
                const key = favoriteModelPickerKey(option.value);
                const previous = optionByKey.get(key);
                const source = option.connectedAccountGroup?.connectionId;
                if (previous === null) continue;
                optionByKey.set(key, source && previous?.connectedAccountGroup && previous.connectedAccountGroup.connectionId !== source
                    ? null : option);
            }
        }
        const favoriteKeys = new Set<string>();
        const favoriteOptions = favoriteEntries.flatMap((entry) => {
            const value = sessionModelPickerValueFromRef(entry.ref);
            const key = favoriteModelPickerKey(value);
            const projected = optionByKey.get(key);
            // A saved model without a source cannot replace rows that select different Accounts or Pools.
            if (projected === null || favoriteKeys.has(key)) return [];
            favoriteKeys.add(key);
            // A favourite names the Thinking it was saved with after its name ("Opus 5.5 High", lab r4).
            const effort = entry.reasoningEffort ? formatReasoningEffortTierLabel(entry.reasoningEffort) : undefined;
            // A Team row leaves the heading that named its account and said what choosing it means.
            if (projected) return [{ ...projected, ...(effort ? { labelSuffix: effort } : {}),
                ...(projected.standaloneDescription ? { description: projected.standaloneDescription } : {}) }];
            const unavailableReason = 'source' in entry.ref && entry.ref.source === 'team_resource'
                ? retainedTeamModelUnavailableReason(entry.ref, props)
                : undefined;
            return [{
                ...(effort ? { labelSuffix: effort } : {}),
                value,
                label: entry.label ?? entry.ref.modelId,
                searchText: entry.ref.modelId,
                description: unavailableReason ?? entry.description,
                accessibilityLabel: joinHappierFacts(entry.accessibilityLabel ?? entry.label ?? entry.ref.modelId, unavailableReason),
                disabled: true,
                // Its saved source still tells same-model rows apart; the shared suffix owner says "via <source>".
                ...(entry.sourceLabel ? { source: { label: entry.sourceLabel, native: false } } : {}),
            }];
        });
        return [
            ...(favoriteOptions.length > 0 ? [{
                id: 'favorites',
                title: t('profiles.groups.favorites'),
                options: favoriteOptions,
            }] : []),
            ...reportedModelPresentation.sections.flatMap((section) => {
                const options = section.options.filter((option) => (
                    !favoriteKeys.has(favoriteModelPickerKey(option.value))
                ));
                return options.length > 0 ? [{ ...section, options }] : [];
            }),
        ];
    }, [props.favoriteEntries, props.teamCredentialResources, props.teamCredentialResourceStatusByKey, props.teamCredentialCatalogCondition, reportedModelPresentation.sections]);
    // "Built-in" only tells the agent's own models apart from provider and team groups; over the
    // only group it is noise (0.2 had none). A selected account/pool is identity and stays visible.
    // Browsing one source, the scope bar already names it, so
    // its lone group goes unheaded too. A lone Favorites group keeps its label: it still says what
    // the list is.
    const browsing = props.scope !== undefined;
    // With no preference-clear row, the ordinary Session picker still displays null as Automatic.
    const selectedValue = React.useMemo(() => props.selectedTeamCredentialModel ?? props.selected
        ?? (props.clearOption ? null : { agentTargetKey: props.agentTargetKey, providerConnectionId: null, modelId: 'default' }),
    [props.agentTargetKey, props.clearOption, props.selected, props.selectedTeamCredentialModel]);
    const selectedKey = sessionModelSelectionKey(selectedValue);
    const labeledSections = React.useMemo((): ReadonlyArray<SessionModelPickerSection> => {
        // What can run reads first; every model that can't sits in one "Unavailable (n)" group last, each
        // row naming its source and a few words of why (the full reason stays its accessible label). A reason
        // several rows share ("Broker offline") heads their own group instead, said once.
        const folded = foldUnavailableRows<SessionModelPickerOption, SessionModelPickerSection>({
            sections,
            // A chosen model this use refuses stays in sight with its reason: waiting doesn't help, choosing another does.
            isUnavailable: (option) => option.availability === 'unavailable'
                && !(option.refusedHere && sessionModelSelectionKey(option.value) === selectedKey),
            reason: (option) => option.unavailableReason,
            group: (options, title, reason): SessionModelPickerSection => ({
                // One closed disclosure row each (owner 11-16): what can run stays the list.
                id: reason === null ? 'unavailable' : `unavailable:${reason}`, title, options, collapsible: true }),
            title: t('common.unavailable'),
            present: (option, _section, sharedReason) => ({
                ...option,
                description: sharedReason
                    ? option.source?.label
                    : joinHappierFacts(option.source?.label, option.unavailableReason) || option.description,
                descriptionLines: undefined,
                ...(option.source ? { source: { ...option.source, inDescription: true } } : {}),
            }),
        });
        const suffixed = withSessionModelSourceSuffixes(folded, 'favorites', selectedKey);
        return suffixed.length === 1 && !isSessionModelGatewaySlotSection(suffixed[0]!)
            && ((suffixed[0]!.id === 'native' && !nativeSourceLabel) || browsing)
            ? [{ ...suffixed[0]!, title: undefined }]
            : suffixed;
    }, [browsing, nativeSourceLabel, sections, selectedKey]);
    // What is drawn stays put while the Machine catalog and source projections answer (DESIGN.md): rows and their
    // headings, judged on the final list so a heading the lone-group rule adds later never lands above shown rows.
    const shownSections = useKeepShownModelPickerRows(labeledSections,
        JSON.stringify([props.agentTargetKey, props.scope?.scope.connectionId ?? null]));
    // The pane's failure line says why the current selection could not be listed; its row does not repeat it.
    const paneSaysUnavailable = props.probe?.failed === true || (props.notes ?? []).includes(t('agentInput.model.unavailable'));
    const selectedAttribution = props.selectedAttribution ?? null;
    // The header names the model the next message uses when it is not the one running (lab A2 review 10).
    const nextModelLabel = props.reportedModel && selectedKey !== sessionModelSelectionKey(props.reportedModel.ref)
        ? baseSections.flatMap(section => section.options)
            .find(option => sessionModelSelectionKey(option.value) === selectedKey)?.label ?? null
        : null;
    const presentedSections = React.useMemo((): ReadonlyArray<SessionModelPickerSection> => {
        const unavailable = t('agentInput.model.unavailable');
        if (!paneSaysUnavailable && selectedAttribution === null) return shownSections;
        return shownSections.map((section) => ({ ...section, options: section.options.map((option) => {
            const quiet = paneSaysUnavailable && section.id === 'current-selection-recovery' && option.description === unavailable
                ? { ...option, description: undefined } : option;
            // Provenance lives on the selected picker row only (owner ruling 2026-11-16), never on the chip.
            return selectedAttribution !== null && sessionModelSelectionKey(option.value) === selectedKey
                ? { ...quiet, attribution: selectedAttribution } : quiet;
        }) }));
    }, [shownSections, paneSaysUnavailable, selectedAttribution, selectedKey]);
    const hiddenSources = props.hiddenSources ?? EMPTY_HIDDEN_SOURCES;
    const favoriteSlots = React.useMemo(() => assignFavoriteModelSlots(props.favoriteKeys ?? []), [props.favoriteKeys]);
    const favoriteOptions = React.useMemo<OptionPickerFavoriteOptions<SessionModelPickerOptionValue> | undefined>(() => {
        if (!props.favoriteKeys || !props.onToggleFavorite) return undefined;
        const favorites = props.favoriteKeys;
        return {
            values: new Set(presentedSections.flatMap(section => section.options.flatMap(option =>
                favorites.has(favoriteModelPickerKey(option.value)) ? [sessionModelSelectionKey(option.value)] : [],
            ))),
            isFavoritable: (option) => {
                const ref = favoriteModelRefFromPickerValue(option.value);
                return ref !== null && isFavoriteModelRefSelectable(ref);
            },
            onToggle: (option) => {
                const ref = favoriteModelRefFromPickerValue(option.value);
                if (!ref) return;
                const effort = sessionModelSelectionKey(option.value) === selectedKey
                    ? selectedOptionControls?.find(control => control.option.id === PROVIDER_REASONING_EFFORT_OPTION_ID)?.effectiveValue
                    : undefined;
                if ('source' in ref && ref.source === 'team_resource') {
                    props.onToggleFavorite?.(ref, undefined, option.label);
                } else if (typeof effort === 'string') props.onToggleFavorite?.(ref, effort);
                else props.onToggleFavorite?.(ref);
            },
        };
    }, [presentedSections, props.favoriteKeys, props.onToggleFavorite, selectedKey, selectedOptionControls]);
    const customTarget = React.useMemo(() => {
        if (props.canEnterCustomValue === false || (props.selected && 'source' in props.selected)) return null;
        const selectedConnectionId = props.selected?.providerConnectionId ?? null;
        const selectedConnection = selectedConnectionId
            ? props.providerGroups.find((group) => group.connectionId === selectedConnectionId) ?? null
            : null;
        if (selectedConnection?.authorization.authorized
            && providerCatalogPermitsUnlistedModelIdV1({
                manualModelPolicy: selectedConnection.manualModelPolicy,
                agentSupportsFreeformModelIds: selectedConnection.supportsFreeformModelIds,
            })) {
            return {
                kind: 'connection' as const,
                connectionId: selectedConnection.connectionId,
                label: sessionModelConnectionTitle(selectedConnection),
            };
        }
        if (props.canEnterCustomNativeValue) {
            // The Agent's own source names where the id goes; without one, say what the entry does.
            // "Built-in" is only a heading that tells native models apart from provider groups.
            return { kind: 'native' as const, label: nativeSourceLabel || t('agentInput.model.customDescription') };
        }
        const eligibleConnections = props.providerGroups.filter((group) => (
            group.authorization.authorized
            && providerCatalogPermitsUnlistedModelIdV1({
                manualModelPolicy: group.manualModelPolicy,
                agentSupportsFreeformModelIds: group.supportsFreeformModelIds,
            })
        ));
        const onlyEligibleConnection = eligibleConnections.length === 1 ? eligibleConnections[0] : null;
        return onlyEligibleConnection ? {
            kind: 'connection' as const,
            connectionId: onlyEligibleConnection.connectionId,
            label: sessionModelConnectionTitle(onlyEligibleConnection),
        } : null;
    }, [nativeSourceLabel, props.canEnterCustomNativeValue, props.canEnterCustomValue, props.providerGroups, props.selected]);
    // A discovery failure already has its own line (what failed + retry). The generic "discovery
    // is unavailable" note would say the same thing a second time, so it yields to the error line.
    // One cause can fail both reads (none of the person's own computers is on): the list's own line then says it.
    const discoveryFailures = [
        ...(props.projectionError ? [{ connectionId: props.projectionError.connectionId, error: props.projectionError }] : []),
        ...(props.projectionErrors ?? []).map(error => ({ connectionId: error.connectionId, error })),
        ...(props.projectionFailures ?? []),
    ].filter(({ error }) => !props.probe?.failed || props.probe.refreshErrorMessage !== t(presentProviderError(error).descriptionKey));
    const hasDiscoveryErrorLine = discoveryFailures.length > 0;
    const unavailableNote = t('agentInput.model.unavailable');
    const notes = React.useMemo(() => {
        const ownNotes = [...(props.notes ?? []), ...(hostApplyTiming?.notes ?? [])];
        return buildSessionModelPickerNotes({
            notes: hasDiscoveryErrorLine
                ? ownNotes.filter((note) => note !== unavailableNote)
                : ownNotes,
            groups: props.providerGroups,
            selected: props.selected,
            suppressionNote: t('settingsProviders.models.connectedServiceSuppressed'),
        });
    }, [hasDiscoveryErrorLine, hostApplyTiming?.notes, props.notes, props.providerGroups, props.selected, unavailableNote]);
    const readConnectedAccountBinding = React.useCallback((
        ref: Extract<PersonalSessionModelRef, { source: 'connected_account' }>,
        group?: SessionModelProjectionGroup,
    ) => {
        const purposeKey = qualifiedPurposeKey(ref.purpose);
        const modelKey = sessionModelSelectionKey(ref);
        const bindings = (group ? [group] : props.providerGroups).flatMap(source =>
            source.rows.flatMap(row => sessionModelSelectionKey(row.ref) === modelKey
                ? (row.gatewaySlots ?? []).filter(slot => qualifiedPurposeKey(slot.purpose) === purposeKey)
                : []));
        return bindings.length === 1 ? bindings[0] : undefined;
    }, [props.providerGroups]);
    const commitSelection = React.useCallback((ref: SessionModelPickerOptionValue) => {
        if (isTeamCredentialProviderModelPickerValue(ref)) {
            return props.onSelectTeamCredentialModel?.(ref);
        }
        if (ref && 'source' in ref) {
            const binding = readConnectedAccountBinding(ref);
            if (binding) return props.onSelect(ref, binding);
            return;
        }
        if (ref && ref.providerConnectionId === null) {
            const row = findSessionModelProjectionRow(props.providerGroups, sessionModelSelectionKey(ref));
            const binding = row?.gatewaySlots?.[0];
            if (binding) return props.onSelect(ref, binding);
        }
        return props.onSelect(!props.clearOption && ref && isNativeAutomaticModelSelectionInputV1(ref) ? null : ref);
    }, [props.clearOption, props.onSelect, props.onSelectTeamCredentialModel, props.providerGroups, readConnectedAccountBinding]);
    const selectOption = useEventCallback((option: SessionModelPickerOption) => {
        const { value, connectedAccountGroup } = option;
        if (!connectedAccountGroup || !value || !('source' in value) || value.source !== 'connected_account') {
            void commitSelection(value);
            return;
        }
        const binding = readConnectedAccountBinding(value, connectedAccountGroup);
        if (!binding) return;
        void props.onSelect(value, binding);
    });
    const selectionSections = React.useMemo(() => {
        const modelGroups = new Map<string, Set<string>>();
        for (const section of presentedSections) {
            for (const option of section.options) {
                if (!option.connectedAccountGroup) continue;
                const modelKey = sessionModelSelectionKey(option.value);
                const groups = modelGroups.get(modelKey) ?? new Set<string>();
                groups.add(option.connectedAccountGroup.connectionId);
                modelGroups.set(modelKey, groups);
            }
        }
        if (modelGroups.size === 0) return presentedSections;
        return presentedSections.map(section => ({
            ...section,
            options: section.options.map(option => {
                if (!option.connectedAccountGroup) return option;
                const modelKey = sessionModelSelectionKey(option.value);
                const sharesModel = (modelGroups.get(modelKey)?.size ?? 0) > 1;
                return {
                    ...option,
                    ...(sharesModel ? { key: JSON.stringify([modelKey, option.connectedAccountGroup.connectionId]) } : {}),
                    onActivate: () => selectOption(option),
                };
            }),
        }));
    }, [presentedSections, selectOption]);
    const hostClose = React.useContext(AgentInputChipPickerCloseContext);
    const close = props.onRequestClose ?? hostClose;
    const selectFavoriteModel = props.onSelectFavoriteModel;
    const favoriteEfforts = props.favoriteReasoningEffortByKey;
    const chooseFavorite = useEventCallback((ref: NonNullable<SessionModelPickerOptionValue>, effort: string | undefined) => {
        if (isTeamCredentialProviderModelPickerValue(ref)) {
            void Promise.resolve(commitSelection(ref)).then(selected => { if (selected !== false) close?.(); });
            return;
        }
        const binding = 'source' in ref ? readConnectedAccountBinding(ref) : undefined;
        if ('source' in ref && !binding) return;
        const result = binding
            ? selectFavoriteModel?.(ref, effort, binding)
            : selectFavoriteModel?.(ref, effort);
        void Promise.resolve(result).then((selected) => {
            if (selected) close?.();
        });
    });
    const favoriteBindings = React.useMemo(() => {
        if (!close || favoriteSlots.size === 0) return undefined;
        const options = presentedSections.flatMap(section => section.options);
        const seen = new Set<string>();
        return options.flatMap(option => {
            const ref = option.value;
            if (!ref || option.disabled || option.availability === 'unavailable') return [];
            if (isTeamCredentialProviderModelPickerValue(ref) ? !props.onSelectTeamCredentialModel : !selectFavoriteModel) return [];
            const key = favoriteModelPickerKey(ref);
            const digit = favoriteSlots.get(key);
            if (digit === undefined || seen.has(key)) return [];
            seen.add(key);
            if ('source' in ref && ref.source === 'connected_account' && !readConnectedAccountBinding(ref)) return [];
            return [{ key, ref, digit }];
        });
    }, [close, favoriteSlots, presentedSections, props.onSelectTeamCredentialModel, readConnectedAccountBinding, selectFavoriteModel]);
    const favoriteSlotByKey = React.useMemo(
        () => favoriteBindings && new Map(favoriteBindings.map(({ ref, digit }) => [sessionModelSelectionKey(ref), digit])),
        [favoriteBindings],
    );
    const favoriteOptionsWithShortcuts = React.useMemo(
        () => favoriteOptions && { ...favoriteOptions, shortcutSlotByKey: favoriteSlotByKey },
        [favoriteOptions, favoriteSlotByKey],
    );
    const quickActionShortcuts = React.useMemo<readonly SelectionListQuickActionShortcut[] | undefined>(
        () => favoriteBindings?.map(({ key, ref, digit }) => ({
            shortcut: `cmd+${digit}`,
            onActivate: () => chooseFavorite(ref, favoriteEfforts?.get(key)),
        })),
        [chooseFavorite, favoriteBindings, favoriteEfforts],
    );
    // Keys only, shown by SelectionList's footer with a hardware keyboard (lab r4-cmd). ⌘1–9 is named only while
    // favourites are bound to digits.
    const bindsFavoriteDigits = Boolean(quickActionShortcuts?.length);
    const footerHints = React.useMemo<readonly SelectionListKeyboardHint[]>(() => [
        { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
        { id: 'choose', label: '↵', description: t('agentInput.model.keyHintChoose') },
        ...(bindsFavoriteDigits ? [{
            id: 'favorite',
            label: `${resolveModModifier(resolveKeyboardPlatform()) === 'meta' ? '⌘' : 'Ctrl+'}1–9`,
            description: t('agentInput.model.keyHintFavorite'),
        }] : []),
        { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
    ], [bindsFavoriteDigits]);
    const pickSource = useEventCallback((source: SessionModelPickerSource, label: string) => {
        const option = source.state === 'ready'
            ? source.options.find(candidate => candidate.disabled !== true && candidate.availability !== 'unavailable')
            : undefined;
        if (option) return selectOption(option);
        if (source.providerConnectionId === null) return;
        // A hidden source offers this model only through browsing it; one that needs sign-in or a key opens its recovery.
        if (source.state === 'ready' && props.onBrowseSource) {
            props.onBrowseSource({ connectionId: source.providerConnectionId, label });
            return;
        }
        router.pushRetainingCurrent(providerConnectionDetailRoute(source.providerConnectionId) as never);
    });
    const updateFavoriteEffort = useEventCallback((ref: PersonalSessionModelRef, effort: string) => {
        props.onUpdateFavoriteModelReasoningEffort?.(ref, effort);
    });
    const selectedRef = props.selectedTeamCredentialModel ?? props.selected;
    const effortControl = selectedOptionControls?.find(control => control.option.id === PROVIDER_REASONING_EFFORT_OPTION_ID);
    const favoriteEffort = props.favoriteReasoningEffortByKey?.get(selectedKey);
    const sessionEffort = typeof effortControl?.effectiveValue === 'string' ? effortControl.effectiveValue : undefined;
    const favoriteSlot = favoriteSlots.get(selectedKey) ?? 0;
    const favoriteEffortLabel = favoriteEffort
        ? effortControl?.option.options?.find(choice => choice.value === favoriteEffort)?.name ?? favoriteEffort
        : null;
    const canUpdateFavorite = Boolean(props.onUpdateFavoriteModelReasoningEffort) && selectedRef !== null
        && !isTeamCredentialProviderModelPickerValue(selectedRef);
    // The selected model's sources, decided once by the grouping selector (PICKER-DATA-1118).
    const projectedSourceGroup = React.useMemo(() => selectSessionModelPickerSourceGroups(presentedSections,
        { agentTargetKey: props.agentTargetKey, hiddenSources: props.hiddenSources ?? [] })
        .find(candidate => candidate.sources.some(source => source.options.some(option => (
            option.source !== undefined && sessionModelSelectionKey(option.value) === selectedKey)))),
    [presentedSections, props.agentTargetKey, props.hiddenSources, selectedKey]);
    const sourceScope = JSON.stringify([props.sourceBrowse?.serverId, props.sourceBrowse?.machineId, selectedKey]);
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    const settledSource = React.useRef<{
        scope: string;
        accountLifetime: typeof accountLifetime;
        group: typeof projectedSourceGroup;
    } | null>(null);
    const sourceResolving = props.providerProjectionResolving === true;
    React.useLayoutEffect(() => {
        if (!sourceResolving) settledSource.current = { scope: sourceScope, accountLifetime, group: projectedSourceGroup };
    }, [accountLifetime, projectedSourceGroup, sourceResolving, sourceScope]);
    const previousSource = settledSource.current;
    const selectedSourceGroup = sourceResolving
        ? previousSource?.scope === sourceScope && previousSource.accountLifetime === accountLifetime
            ? previousSource.group
            : undefined
        : projectedSourceGroup;
    // A failure line names the source it is about, so two unreachable sources never read as one anonymous line.
    // A failed source has no model group; its name comes from the same connection read the route sources use.
    const failedConnectionIds = [props.projectionError?.connectionId, ...(props.projectionErrors ?? []).map(error => error.connectionId),
        ...(props.projectionFailures ?? []).map((failure) => failure.connectionId)]
        .filter((id) => id !== undefined);
    const unnamedFailure = failedConnectionIds.some((id) => !props.providerGroups.some((group) => group.connectionId === id));
    // The same connection read names the band's Provider sources through the Runs-through content model.
    const bandListsProviderSources = selectedSourceGroup?.sources.some(source => source.providerConnectionId !== null) === true;
    // A single serving source shows only its name, which the current model projection already supplies.
    const bandHasProjectedSourceName = props.providerProjectionAuthoritative && !sourceResolving
        && selectedSourceGroup?.sourceCount === 1 && selectedSourceGroup.sources.length === 1
        && Boolean(readProjectedPickerSourceLabel(selectedSourceGroup.sources[0]!));
    const sharedMachine = useProviderPickerMachineIsShared(props.sourceBrowse?.serverId, props.sourceBrowse?.machineId);
    const browseLocalSources = sharedMachine && !props.scope && props.onBrowseSource !== undefined;
    const sourceConnections = useProviderConnections({
        enabled: browseLocalSources || (unnamedFailure || bandListsProviderSources && !bandHasProjectedSourceName)
            && props.sourceBrowse !== undefined,
        machineId: sharedMachine ? null : props.sourceBrowse?.machineId ?? null,
        serverId: props.sourceBrowse?.serverId ?? null,
    });
    const sourceConnectionViews = sourceConnections.data?.connections;
    const browseSources = React.useMemo(() => browseLocalSources
        ? sourceConnectionViews?.map(connection => ({ connectionId: connection.connectionId,
            providerName: connection.providerName, connectionName: connection.displayName,
            connectionRole: connection.role, connectionDisplayNameMode: connection.displayNameMode })) ?? EMPTY_HIDDEN_SOURCES
        : hiddenSources, [browseLocalSources, hiddenSources, sourceConnectionViews]);
    const routeRows = React.useMemo(() => {
        if (!sourceConnectionViews || !bandListsProviderSources) return undefined;
        const rows = buildSessionRouteSourceRows({ declarationContext: sourceConnections.declarationContext,
            agentTargetKey: props.agentTargetKey, views: sourceConnectionViews, isGateway: () => false,
            shownSources: props.providerGroups, hiddenSources: props.hiddenSources ?? [] });
        return [...rows.gateways, ...rows.providers];
    }, [bandListsProviderSources, props.agentTargetKey, props.hiddenSources, props.providerGroups,
        sourceConnectionViews, sourceConnections.declarationContext]);
    const sourceBrowse = props.sourceBrowse;
    const renderSourceUsage = React.useCallback((source: SessionModelPickerSource, comparisonLabel?: string) => (
        source.providerConnectionId !== null && sourceBrowse ? (
            <SessionModelBandSourceUsage connectionId={source.providerConnectionId} sourceBrowse={sourceBrowse}
                declarationContext={declarationContext} comparisonLabel={comparisonLabel} />
        ) : null
    ), [declarationContext, sourceBrowse]);
    const selectedTeamQuotaResource = selectedRef && isTeamCredentialProviderModelPickerValue(selectedRef)
        ? props.teamCredentialResources?.find(resource => resource.id === selectedRef.resourceId
            && resource.teamId === selectedRef.teamId && resource.mayBroker
            && resource.sourcePresentation?.kind === 'connected_service')
        : undefined;
    const { onAddProvider } = props;
    const selectedTeamQuotaHome = sourceBrowse?.serverId ?? accountLifetime?.scope.serverId;
    const selectedOptionBand = React.useMemo<OptionPickerSelectedBand | undefined>(() => {
        const group = selectedSourceGroup;
        const sourceLabel = (source: SessionModelPickerSource) => {
            const listed = readProjectedPickerSourceLabel(source);
            if (listed) return listed;
            const hidden = props.hiddenSources?.find(candidate => candidate.connectionId === source.providerConnectionId);
            return hidden ? providerConnectionSourceLabel(hidden) : t('settingsProviders.models.builtIn');
        };
        const rows = group || (selectedTeamQuotaResource && selectedTeamQuotaHome) ? (<>
            {group && <SessionModelRunsThrough group={group} selectedKey={selectedKey} sourceLabel={sourceLabel}
                routeRows={routeRows} renderUsage={renderSourceUsage} onAddProvider={onAddProvider}
                onPick={(source) => { if (!sourceResolving) pickSource(source, sourceLabel(source)); }} />}
            {selectedTeamQuotaResource && selectedTeamQuotaHome && <SelectedTeamQuota serverId={selectedTeamQuotaHome}
                resourceId={selectedTeamQuotaResource.id} />}
        </>) : undefined;
        const note = favoriteSlot > 0 && favoriteEffortLabel && sessionEffort && favoriteEffort !== sessionEffort
            && canUpdateFavorite && selectedRef !== null && !isTeamCredentialProviderModelPickerValue(selectedRef) ? (
                <SessionModelFavoriteEffortNote slot={favoriteSlot} effortLabel={favoriteEffortLabel}
                    onUpdate={() => updateFavoriteEffort(selectedRef, sessionEffort)} />
            ) : undefined;
        if (!rows && !note) return undefined;
        return { rows, ...(note ? { controlNotes: { [PROVIDER_REASONING_EFFORT_OPTION_ID]: note } } : {}) };
    }, [canUpdateFavorite, favoriteEffort, favoriteEffortLabel, favoriteSlot, onAddProvider, pickSource, props.hiddenSources,
        renderSourceUsage, routeRows, selectedKey, selectedRef, selectedSourceGroup, selectedTeamQuotaHome,
        selectedTeamQuotaResource, sourceResolving, sessionEffort, updateFavoriteEffort]);
    const failureSubject = (connectionId: string | undefined): string | null => {
        if (!connectionId) return null;
        const group = props.providerGroups.find((candidate) => candidate.connectionId === connectionId);
        if (group) return sessionModelConnectionTitle(group, connectedAccountTitle);
        const view = sourceConnectionViews?.find((candidate) => candidate.connectionId === connectionId);
        return view
            ? providerConnectionSourceLabel({ providerName: view.providerName, connectionName: view.displayName,
                connectionRole: view.role, connectionDisplayNameMode: view.displayNameMode })
            : null;
    };
    // Every failure line carries its next action, even when the header refresh can run the same read.
    const projectionLineRetry = props.retryProjection
        ? async () => { await props.retryProjection?.(); }
        : undefined;
    // Source status closes the pane with the hidden sources (lab rpicker-MP1 footer): an unreachable source
    // is a fact about where models come from, so it never pushes the search and the cards down.
    // Sources failing the same way with the same source-independent recovery (retry) read as one line naming
    // them all; a recovery that opens one source keeps that source's own line.
    const sourceFailureLines: { key: string; error: ProviderErrorV1; subjects: string[] }[] = [];
    for (const failure of discoveryFailures) {
        const subject = failureSubject(failure.connectionId);
        const sharedRecovery = failure.error.action === 'retry' || failure.error.action === 'restart_probe';
        const key = sharedRecovery ? `${failure.error.code}:${failure.error.action}` : `source:${failure.connectionId ?? ''}:${failure.error.code}`;
        const line = sourceFailureLines.find((candidate) => candidate.key === key);
        if (line) { if (subject && !line.subjects.includes(subject)) line.subjects.push(subject); }
        else sourceFailureLines.push({ key, error: failure.error, subjects: subject ? [subject] : [] });
    }
    // Team selection suppresses native discovery, so returning must not depend on native rows
    // or a host's Provider browsing support. Selecting native goes through the usual commit owner.
    const nativeSource = props.selectedTeamCredentialModel ? {
        label: t('connectedServices.authModal.nativeAuthTitle'),
        onSelect: () => { void commitSelection({ agentTargetKey: props.agentTargetKey, providerConnectionId: null, modelId: 'default' }); },
    } : undefined;
    const hiddenSourcesLine = !props.scope && (nativeSource || (props.onBrowseSource && browseSources.length > 0))
        ? <SessionModelHiddenSources sources={props.onBrowseSource ? browseSources : []}
            onBrowse={scope => props.onBrowseSource?.(scope)} nativeSource={nativeSource} focusOrigin={props.focusOrigin} />
        : null;
    const { searchRef } = props;
    const rememberSearch = React.useCallback((search: string) => { if (searchRef) searchRef.current = search; }, [searchRef]);
    const emptyFailureContent = props.scope && !presentedSections.some(section => section.options.length > 0)
        && sourceFailureLines.length > 0 ? <>
            {sourceFailureLines.map(line => <ProviderErrorItems key={line.key} error={line.error} serverId={props.sourceBrowse?.serverId}
                size="line" retry={projectionLineRetry} />)}
        </> : undefined;
    const footerContent = hasDiscoveryErrorLine || hiddenSourcesLine ? (
        <>
            {sourceFailureLines.length > 0 && !emptyFailureContent ? (
                <View style={styles.failureLines}>
                    {sourceFailureLines.map((line) => (
                        <ProviderErrorItems
                            presentation="line"
                            key={line.key}
                            error={line.error}
                            serverId={props.sourceBrowse?.serverId}
                            subject={line.subjects.length > 0 ? line.subjects.join(', ') : null}
                            retry={projectionLineRetry}
                        />
                    ))}
                </View>
            ) : null}
            {hiddenSourcesLine}
        </>
    ) : undefined;
    const currentSelectionRecovery = props.currentSelectionRecovery
        && sessionModelSelectionKey(props.currentSelectionRecovery.ref) === sessionModelSelectionKey(props.selected)
        ? props.currentSelectionRecovery
        : null;

    return (
        <OptionPickerOverlay<SessionModelPickerOptionValue>
            themeSurface={MODEL_PICKER_THEME_SURFACE}
            selectedOptionControlsSurface={MODEL_PICKER_EFFORT_SURFACE}
            fillAvailableSpace={props.fillAvailableSpace}
            showTitle={props.scope ? true : props.showTitle}
            maxHeight={props.maxHeight}
            heightBehavior={props.heightBehavior}
            autoFocusInputOnWeb={props.autoFocusInputOnWeb ?? Boolean(quickActionShortcuts?.length)}
            onRequestClose={props.onRequestClose}
            quickActionShortcuts={quickActionShortcuts}
            footerHints={footerHints}
            favoriteActionVisibility={props.favoriteActionVisibility}
            multiColumn={props.multiColumn}
            title={props.scope ? props.scope.scope.label : t('agentInput.model.title')}
            titleLeading={props.scope ? <SelectionListBackChip testID="model-picker-source-scope-back" label=""
                onPress={props.scope.onExit} controlRef={props.scope.attachEntry} /> : undefined}
            notes={notes}
            options={[]}
            sections={selectionSections}
            selectedValue={selectedValue}
            nothingSelected={props.mixedSelection !== undefined}
            getValueKey={sessionModelSelectionKey}
            emptyText={t('settingsProviders.models.empty')}
            emptyContent={emptyFailureContent}
            initialSearch={searchRef?.current}
            onSearchChange={rememberSearch}
            noMatchText={hiddenSourcesLine ? t('agentInput.model.noMatchLookInMoreSources') : undefined}
            headerAccessory={props.headerAccessory}
            footerContent={footerContent}
            {...(customTarget ? {
                canEnterCustomValue: true as const,
                customLabel: t('modelPickerOverlay.customTitle'),
                customDescription: customTarget.label,
                getCustomValue: (value: SessionModelPickerOptionValue) => value?.modelId ?? null,
                onSubmitCustomValue: (modelId: string) => { void commitSelection({
                    agentTargetKey: props.agentTargetKey,
                    providerConnectionId: customTarget.kind === 'connection' ? customTarget.connectionId : null,
                    modelId,
                }); },
            } : { canEnterCustomValue: false as const })}
            favoriteOptions={favoriteOptionsWithShortcuts}
            probe={hasDiscoveryErrorLine && props.probe?.failed && !props.probe.failureCause
                ? { ...props.probe, failed: false } : props.probe}
            // Keep the handler stable even when a source declares no controls:
            // it owns the popup's ARIA pattern, independently of the selected row.
            selectedOptionControls={selectedOptionControls}
            onSelectOptionControlValue={props.onSelectOptionControlValue}
            selectedOptionBand={selectedOptionBand}
            summary={reportedModelPresentation.label
                || props.mixedSelection
                || currentSelectionRecovery
                || (props.scope && props.sourceUsage)
                || projectionApprovalOpen ? (
                <>
                    {props.mixedSelection ? (
                        <ReportedModelSummary
                            status="running"
                            modelLabel={props.mixedSelection.label}
                            applyTiming={props.mixedSelection.applyTiming ?? hostApplyTiming?.timing}
                        />
                    ) : props.reportedModel && reportedModelPresentation.label ? (
                        <ReportedModelSummary
                            status={props.reportedModel.status}
                            modelLabel={reportedModelPresentation.label}
                            nextModelLabel={nextModelLabel}
                            applyTiming={hostApplyTiming?.timing}
                        />
                    ) : null}
                    {currentSelectionRecovery ? (
                        <ProviderErrorItems presentation="line" error={currentSelectionRecovery.error}
                            serverId={props.sourceBrowse?.serverId} />
                    ) : null}
                    {projectionApprovalOpen ? (
                        <ActionApprovalPendingNotice
                            testID="model-picker-projection-approval"
                            presentation="line"
                            message={t('settingsProvidersCollection.approvalPendingTitle')}
                            openLabel={t('settingsProvidersCollection.openApproval')}
                            onOpenApproval={projectionApprovalOpen}
                        />
                    ) : null}
                    {props.scope && props.sourceUsage && props.scope.scope.connectionId !== null ? (
                        <SessionModelSourceUsage
                            usage={props.sourceUsage}
                            onOpenApproval={sourceUsageApprovalOpen}
                            onOpenConnection={() => router.pushRetainingCurrent(
                                providerConnectionDetailRoute(props.scope!.scope.connectionId!) as never,
                            )}
                        />
                    ) : null}
                </>
            ) : undefined}
            onSelect={(ref) => { void commitSelection(ref); }}
        />
    );
}

function SelectedTeamQuota({ serverId, resourceId }: Readonly<{ serverId: string; resourceId: string }>) {
    const account = useServerCredentialAccountScopeResolution(serverId);
    return account.kind === 'bound' ? <TeamCredentialRecipientQuotaRows scope={account.scope} resourceId={resourceId} /> : null;
}

/** A visible Provider source's usage line in the band, backed by the existing per-source read. */
function SessionModelBandSourceUsage(props: Readonly<{
    connectionId: string;
    sourceBrowse: NonNullable<SessionModelPickerProps['sourceBrowse']>;
    declarationContext?: ProviderDeclarationContext;
    comparisonLabel?: string;
}>) {
    const router = useRouter();
    const usage = useProviderConnectionUsageForSource({ ...props.sourceBrowse, connectionId: props.connectionId,
        declarationContext: props.declarationContext, active: true });
    const approvalHref = usage.pendingApproval?.href ?? null;
    const openApproval = React.useMemo(() => approvalHref
        ? () => router.pushRetainingCurrent(approvalHref as never) : null, [approvalHref, router]);
    const openConnection = React.useCallback(() => router.pushRetainingCurrent(
        providerConnectionDetailRoute(props.connectionId) as never), [props.connectionId, router]);
    return <SessionModelSourceUsage usage={usage} onOpenApproval={openApproval} onOpenConnection={openConnection}
        comparisonLabel={props.comparisonLabel} />;
}

const styles = StyleSheet.create(() => ({
    /** Status lines stand on the cards' text edge, inside the pane's scrolling end. */
    failureLines: { paddingHorizontal: SELECTION_LIST_CARD_CONTENT_INSET_PX },
}));
