import { ProviderConnectionBatchRows } from './detail/ProviderConnectionBatchRows';
import * as React from 'react';
import { SettingAnchor } from '@/components/settings/shell/SettingRow';
import { PROVIDER_DETAIL_SETTINGS } from './providersSettings';
import { useConnectedAccountIdentityPrivacy } from '@/hooks/ui/useConnectedAccountIdentityPrivacy';
import { useIsFocused } from '@/components/appShell/workspace/destinationRoute';
import { areProviderContributionKeysEqualV1, parseProviderContributionIdentityV1 } from '@happier-dev/protocol/providers/contribution-identity';
import type { PluginLocalizedStringV2 } from '@happier-dev/protocol/plugins/contributions/public-types';
import type { ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { ProviderUsageSourceV1 } from '@happier-dev/protocol/providers/contributions';
import { hasSavedProviderConnectionKeyV1 } from '@happier-dev/protocol/providers/connections/v1';
import { readOwnRecordValue } from '@happier-dev/protocol/providers/ownRecordValue';
import { readSavedSecretSlotBindingIdAtScopeV1 } from '@happier-dev/protocol/providers/settings/operationsV1';
import type { QualifiedConnectedAccountPurposeBindingTargetV1 } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { PROVIDER_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/providers/providerActionsV1';
import {
    type DaemonProviderConnectionMutationRequestV1,
    type DaemonProviderConnectionViewV1,
} from '@happier-dev/protocol/rpc';
import { useNavigation, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { readCurrentRouteAddress } from '@/components/appShell/workspace/currentRouteLocation';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Switch } from '@/components/ui/forms/Switch';
import type { PopoverAnchor } from '@/components/ui/popover/_types';
import { presentConnectSheet } from '@/components/settings/connectedServices/setup/ConnectedServiceSetupModal';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { ProviderFieldRow } from '@/components/settings/providers/authoring/ProviderFieldRow';
import { StatusPill } from '@/components/ui/status/StatusPill';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { PageHeader } from '@/components/ui/layout/PageHeader';
import { PageHeaderMarkSlot } from '@/components/ui/layout/PageHeaderMarkSlot';
import { PageHeaderMenu, PageHeaderStateSwitch, type PageHeaderMenuAction } from '@/components/ui/layout/PageHeaderEntityParts';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { SectionButtonRow } from '@/components/ui/lists/SectionButtonRow';
import { useUnsavedDraftNavigationGuard } from '@/utils/navigation/useUnsavedDraftNavigationGuard';
import { runGuardedNavigation } from '@/utils/navigation/runGuardedNavigation';
import { MachineScopedSection } from '@/components/settings/machines/MachineScopedSection';
import { openExternalUrlWithFeedback } from '@/hooks/ui/useOpenExternalUrl';
import { ProviderErrorItems } from '@/components/settings/providers/ProviderErrorItems';
import { ProviderExternalLinkItem } from '@/components/settings/providers/ProviderExternalLinkItem';
import { ProviderHeaderActions, ProviderProbeResult, ProviderSavedSecretControl } from '@/components/settings/providers/ProviderPageParts';
import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { ConnectedAccountPurposeTargetChooser } from '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser';
import {
    useProjectedConnectedServicesRegistry,
    useProjectedPluginLocalizedTextResolver,
} from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { resolveQualifiedConnectedServiceRegistryDisplayName } from '@/components/settings/connectedServices/model/resolveConnectedServiceDisplayName';
import { Modal } from '@/modal';
import { randomUUID } from '@/platform/randomUUID';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import {
    presentProviderConnectionDetail,
    presentProviderConnectionIdentity,
    PROVIDER_CONNECTION_STATUS_KEY,
} from '@/providers/connection/presentation';
import { ProviderIcon } from '@/providers/connection/ProviderIcon';
import { readAccountProviderDeclaration, readProviderConnectionPickerKind } from '@/providers/catalog/accountProviderDeclarations';
import { ProviderConnectionUsageSection } from '@/components/settings/providers/ProviderConnectionUsageSection';
import { providerConnectionUsageAuthority } from '@/providers/hooks/useProviderConnectionUsage';
import {
    providerSettingsMachineRowKey,
    useProviderGatewayMachineRows,
    useProviderSettingsMachineChoices,
    useProviderSettingsTarget,
} from '@/providers/hooks/targetMachine';
import {
    useRetireProviderStateOnAccountChange,
} from '@/providers/hooks/accountLifetimeRetirement';
import { useProviderConnectionMutation } from '@/providers/hooks/useProviderConnectionMutation';
import { useProviderEndpointConfiguration } from '@/providers/hooks/useProviderEndpointConfiguration';
import { useProviderConnectionMachineViews } from '@/providers/hooks/useProviderConnectionMachineViews';
import { buildProviderConnectionEnableMutation, findLocalProviderAddress } from '@/providers/connection/enableMutation';
import { useProviderConnections, type ProviderConnectionRefreshScope } from '@/providers/hooks/useProviderConnections';
import { useProviderModelPickerVisibility } from '@/providers/hooks/useProviderModelPickerVisibility';
import { providerErrorFromRpcFailure } from '@/providers/actions/client';
import { useProviderActionClient } from '@/providers/actions/useProviderActionClient';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { useProfile } from '@/sync/store/hooks';
import { selectConnectedMetadataLabels, useConnectedMetadataCatalog } from '@/hooks/server/connectedServices/useConnectedMetadataCatalog';
import { sync } from '@/sync/sync';
import { t } from '@/text';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { CredentialShareButton, useCredentialShareAction } from '@/components/sharing/credentials/CredentialShareSheet';
import { useNavigationTitleChromeShowsTitle } from '@/components/ui/layout/navigationTitleChrome';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { SharedWithTeamsForSource } from '@/components/settings/teams/credentials/SharedWithTeamsSourceAdministration';
import { useUnsavedChangesBeforeRemoveGuard } from '@/utils/navigation/useUnsavedChangesBeforeRemoveGuard';
import { promptUnsavedChangesAlert } from '@/utils/ui/promptUnsavedChangesAlert';
import {
    buildConnectedAccountPurposeTargetChoices,
    connectedAccountPurposeTargetChoiceId,
    resolveConnectedAccountPurposeTargetDisplay,
} from '@/sync/domains/connectedServices/connectedAccountPurposeTargetChoices';
import { getConnectedAccountAuthentication } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { resolveConnectedAccountUiNegotiation } from '@/sync/domains/connectedServices/resolveConnectedAccountUiNegotiation';
import { useServerFeaturesRuntimeSnapshot } from '@/sync/domains/features/featureDecisionRuntime';
import {
    ProviderCompatibilitySection,
    ProviderEndpointOverridesSection,
    ProviderPickerVisibilityRow,
} from './detail/ProviderConnectionDetailSections';
import { ProviderFeatureAvailabilityNotice, useProviderFeatureAvailability } from './ProviderFeatureAvailability';
import { providerConnectionDetailRoute, providerConnectionModelsRoute, readProviderGatewayPurposeDeclarations,
    providerConnectionEditRoute, readProviderGatewayViewDeclarations, resolveProviderConnectionIcon, isProviderGatewayOn } from './collection/providerCollectionModel';
import { createCustomProviderDraftFromTemplate } from '@/providers/authoring/state';
import { ConnectedServiceGatewayUsedBy } from '@/components/settings/connectedServices/ConnectedServiceGatewayUsedBy';
import { ProviderGatewaySections, providerGatewayHasSource, resolveProviderGatewayChosenMachine, type ProviderGatewayHubReachability,
    type ProviderGatewayMachine } from './gateway/ProviderGatewaySections';
import { buildProviderGatewaySlotMutation, readProviderGatewayModelRoles, readProviderGatewayFamilyAvailability, presentProviderGatewayFamilyFacts, type ProviderGatewayConfigurationPatch } from '@/providers/connection/gatewayConfiguration';
import { presentProviderGatewayServiceSummary } from '@/providers/connection/gatewayPresentation';
import { useProviderGatewayConfiguration } from '@/providers/hooks/useProviderGatewayConfiguration';
import { refreshProviderCatalog } from '@/sync/engine/settings/providerCatalogEngine';
import { readOwnMachines } from '@/sync/store/domains/machines/ownMachines';
import { useAccountSettingsScope } from '@/sync/store/settingsWriters';
import { parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { useProviderConnectionCatalogCount } from '@/providers/hooks/useProviderCatalogCounts';
import { useProviderConnectionModels } from '@/providers/hooks/useProviderConnectionModels';
import {
    ServerCredentialAccountScopeBindingProvider,
    useServerCredentialAccountScopeBinding,
} from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { joinList } from '@/utils/text/joinList';
import { buildPluginDetailRoute } from '@/components/settings/plugins/model/pluginsSurfaceRoutes';

type ManagedDeployment = Extract<
    DaemonProviderConnectionViewV1['deployment'],
    { kind: 'managedLocal' }
>;
type ManagedDeploymentUpdate = Extract<
    NonNullable<
        Extract<
            DaemonProviderConnectionMutationRequestV1,
            { action: 'update' }
        >['deployment']
    >,
    { kind: 'managedLocal' }
>;

type ManagedPurposeDraft = Readonly<{
    machineId: string | null;
    connectionId: string;
    revision: number;
    initialTargetsKey: string;
    targets: Readonly<Record<string, QualifiedConnectedAccountPurposeBindingTargetV1 | null>>;
}>;

/** The host a person recognises ("api.deepseek.com"), not the full request URL. */
function endpointHost(baseUrl: string): string {
    try {
        return new URL(baseUrl).host || baseUrl;
    } catch {
        return baseUrl;
    }
}

function ProviderDuplicateDraft(props: Readonly<{
    mode: 'sameSource' | 'asCustom';
    initialName: string;
    pending: boolean;
    providerName: string;
    /** The Create waiting for its approval: the draft stays, and the way to the approval sits under it. */
    pendingApproval: Readonly<{ onOpen: () => void }> | null;
    onCreate: (name: string, allowNavigation: () => void) => Promise<void>;
    onCancel: () => void;
}>) {
    const navigation = useNavigation();
    const [name, setName] = React.useState(props.initialName);
    const guard = useUnsavedDraftNavigationGuard({ navigation, isDirty: name !== props.initialName,
        onDiscard: props.onCancel, tag: 'provider-duplicate-draft' });
    return <>
        <ItemGroup title={t(props.mode === 'asCustom' ? 'settingsProviders.customTitle' : 'settingsProviders.detail.duplicateTitle')}
            description={t(props.mode === 'asCustom' ? 'settingsProviders.customFooter' : 'settingsProviders.detail.duplicateDescription')}>
            <ProviderFieldRow testID="provider-connection-duplicate-name" title={t('settingsProviders.authoring.name')}
                value={name} onChangeText={setName} editable={!props.pending} />
            <SectionContentRow><SectionButtonRow>
                <RoundButton testID="provider-connection-duplicate-save" title={t('common.create')} size="small"
                    loading={props.pending && !props.pendingApproval} disabled={props.pending || !name.trim()}
                    onPress={() => { void props.onCreate(name, guard.allowSavedNavigation); }} />
                <RoundButton testID="provider-connection-duplicate-cancel" title={t('common.cancel')} size="small" display="secondary"
                    disabled={props.pending} onPress={props.onCancel} />
            </SectionButtonRow></SectionContentRow>
        </ItemGroup>
        {props.pending && props.pendingApproval ? (
            // Names the connection being added ("DeepSeek · Work"), not the one already on this page.
            <ActionApprovalPendingNotice presentation="banner" testID="provider-connection-duplicate-approval"
                    message={t('settingsProvidersCollection.approvalPendingTitle')}
                    description={t('settingsProvidersCollection.approvalPendingDescription', { provider: name.trim() || props.providerName })}
                    openLabel={t('settingsProvidersCollection.openApproval')}
                    onOpenApproval={props.pendingApproval.onOpen}
                />
        ) : null}
    </>;
}

type ProviderConnectionDetailScreenProps = Readonly<{
    connectionId: string;
    /** The connection was created a moment ago by the add flow (its completion note may show). */
    justConnected?: boolean;
    /** An embedding collection retains its own selection after canonical mutations. */
    onDeleted?: () => void;
    onDuplicated?: (connectionId: string) => void;
}>;

export const ProviderConnectionDetailScreen = React.memo(function ProviderConnectionDetailScreen(props: ProviderConnectionDetailScreenProps) {
    const providerTarget = useProviderSettingsTarget();
    const binding = useServerCredentialAccountScopeBinding(providerTarget.accountServerId);
    return (
        <ServerCredentialAccountScopeBindingProvider serverId={providerTarget.accountServerId} state={binding}>
            <ProviderConnectionDetailContent {...props} providerTarget={providerTarget} />
        </ServerCredentialAccountScopeBindingProvider>
    );
});

const ProviderConnectionDetailContent = React.memo(function ProviderConnectionDetailContent(
    props: ProviderConnectionDetailScreenProps & Readonly<{ providerTarget: ReturnType<typeof useProviderSettingsTarget> }>,
) {
    const router = useRouter();
    const navigation = useNavigation();
    const { theme } = useUnistyles();
    const styles = stylesheet;
    const profile = useProfile(profile => ({
        connectedAccountsV4: profile.connectedAccountsV4,
        connectedAccountGroupsV4: profile.connectedAccountGroupsV4,
    }), ['connectedAccountsV4', 'connectedAccountGroupsV4']);
    const { present } = useConnectedAccountIdentityPrivacy();
    const layoutPresented = useLayoutPresentationActive();
    const connectedServicesRegistry = useProjectedConnectedServicesRegistry();
    const localizePluginText = useProjectedPluginLocalizedTextResolver();
    const connectedAccountUiNegotiation = resolveConnectedAccountUiNegotiation(
        useServerFeaturesRuntimeSnapshot({ enabled: true }),
    );
    const { enabled, presentation: availabilityPresentation } = useProviderFeatureAvailability();
    const { providerTarget } = props;
    const {
        machineId,
        machineRows,
        machineGrantTargetReady,
        resolveCurrentTarget,
        selectedTargetServerMatchesActiveAccount,
        accountServerId: serverId,
        accountAddressAvailable,
    } = providerTarget;
    const { probeProviderConnection, runProviderBatch, accountScope: { resolution } } = useProviderActionClient(serverId, accountAddressAvailable ? undefined : null);
    const addressedScope = accountAddressAvailable && resolution.kind === 'bound' ? resolution.scope : null;
    const teamCredentialResourcesEnabled = useFeatureEnabled('teams.credentialResources', {
        scopeKind: 'spawn',
        serverId,
    });
    // Row presses reach the same Machine Administration selection owner the
    // shared selector writes, so no Provider route keeps a second preference.
    const targetSelection = providerTarget.selection;
    const selectedMachineId = targetSelection.selectedTarget?.machineId ?? null;
    const focused = useIsFocused();
    const query = useProviderConnections({ enabled: enabled && accountAddressAvailable, active: focused, machineId, serverId, connectionId: props.connectionId });
    const connection = query.data?.connections.find((item) => item.connectionId === props.connectionId) ?? null;
    const refreshConnectionQuery = React.useCallback(async (scope?: ProviderConnectionRefreshScope): Promise<void> => {
        await query.refresh(scope);
    }, [query.refresh]);
    const mutation = useProviderConnectionMutation({
        resolveTarget: resolveCurrentTarget,
        serverId,
        initiatingLifetime: accountAddressAvailable ? undefined : null,
        refresh: refreshConnectionQuery,
    });
    // The unknown-outcome notice asks for a fresh read; once one lands, the question is answered.
    const reviewMutationOutcome = React.useCallback(async (): Promise<void> => {
        if (await query.refresh()) mutation.clearError();
    }, [mutation.clearError, query.refresh]);
    const mutationApprovalHref = mutation.pendingApproval?.href ?? null;
    const mutationApproval = React.useMemo(() => mutationApprovalHref ? {
        onOpen: () => router.pushRetainingCurrent(mutationApprovalHref as never),
    } : null, [mutationApprovalHref, router]);
    const deleteInFlightRef = React.useRef(false);
    const [deletePending, setDeletePending] = React.useState(false);
    const [probeState, setProbeState] = React.useState<'idle' | 'probing' | 'success' | 'notSupported'>('idle');
    const [probeError, setProbeError] = React.useState<ProviderErrorV1 | null>(null);
    const [managedPurposeDraft, setManagedPurposeDraft] = React.useState<ManagedPurposeDraft | null>(null);
    const [duplicateMode, setDuplicateMode] = React.useState<'sameSource' | 'asCustom' | null>(null);
    const discardDuplicate = React.useCallback(() => setDuplicateMode(null), []);
    useRetireProviderStateOnAccountChange(discardDuplicate, addressedScope);
    React.useEffect(discardDuplicate, [discardDuplicate, machineId, serverId, props.connectionId]);
    // A purpose draft names Account-scoped Connected Account targets, so it is
    // retired with the Account that authored it rather than surviving into the
    // next Account on the same machine and connection.
    const discardManagedPurposeDraft = React.useCallback(() => {
        setManagedPurposeDraft(null);
    }, []);
    const managedPurposeLifetime = useRetireProviderStateOnAccountChange(discardManagedPurposeDraft, addressedScope);
    const managedPurposeDraftDirtyRef = React.useRef(false);
    const ignoreManagedPurposeGuardRef = React.useRef(false);
    const probeGenerationRef = React.useRef(0);
    const pendingProbe = React.useRef<AbortController | null>(null);
    const [helperModelsOpen, setHelperModelsOpen] = React.useState(false);
    const models = useProviderConnectionModels({
        connectionId: props.connectionId,
        enabled: enabled && accountAddressAvailable,
        active: focused,
        open: connection !== null && (helperModelsOpen
            || (connection.deployment.kind === 'external' && connection.probeCapability === 'catalog' && connection.authorized)),
        machineId,
        serverId,
    });
    const catalogCount = useProviderConnectionCatalogCount({
        serverId, declarationContext: query.declarationContext, connectionId: props.connectionId,
        enabled: enabled && accountAddressAvailable && focused && connection !== null,
        models: models.models, retainedModelCount: connection?.runtime?.modelCount,
    });
    const helperModels = React.useMemo(() => models.snapshot === null || models.catalogUnobserved ? null
        : models.models.map(model => model.descriptor ?? { id: model.id, name: model.name ?? model.id }),
    [models.catalogUnobserved, models.models, models.snapshot]);
    const storedConnection = query.catalog?.connections.find(item => item.id === props.connectionId);
    // A saved custom connection reopens in the editor it was added with, where that form can express it (F08).
    const customTemplate = storedConnection?.source.kind === 'custom' ? storedConnection.source.template : null;
    const customEditable = React.useMemo(
        () => customTemplate !== null && createCustomProviderDraftFromTemplate(customTemplate) !== null,
        [customTemplate],
    );
    // A connected contribution is no longer "available to add": its kind comes from its declaration.
    const pickerSourceKind = readProviderConnectionPickerKind(storedConnection?.source, query.declarationContext);
    // Usage appears only when the connection's Provider declares where to read it.
    const storedContributionKey = storedConnection?.source.kind === 'contribution' ? storedConnection.source.contributionKey : null;
    const usageDeclaration = storedContributionKey
        ? readAccountProviderDeclaration(storedContributionKey, query.declarationContext) : null;
    const usageSources = usageDeclaration?.definition.usageSources ?? NO_USAGE_SOURCES;
    const accountProbe = machineId === null && addressedScope !== null && connection?.probeCapability === 'catalog';
    const pickerVisibility = useProviderModelPickerVisibility(connection ? props.connectionId : null,
        pickerSourceKind ? { kind: pickerSourceKind, serverId, enabled: focused } : undefined);
    // The Connection section's Models row opens the connection's Models page (lab PD1).
    const openModels = React.useCallback(() => {
        const result = runGuardedNavigation(() => router.push(providerConnectionModelsRoute(props.connectionId, {
            machine: providerTarget.selection.selectedTarget ?? undefined,
        }) as never));
        if (result !== true) fireAndForget(result, { tag: 'ProviderConnectionDetailScreen.openModels' });
    }, [props.connectionId, providerTarget.selection.selectedTarget, router]);
    // Availability, machine grants, Team sharing and endpoint addresses are rare: one Advanced
    // disclosure holds them, opened by the person, or by itself when one of them needs attention.
    const [advancedOpen, setAdvancedOpen] = React.useState(false);
    const toggleAdvanced = React.useCallback(() => setAdvancedOpen((open) => !open), []);
    // Setup ends by explaining the one surprise: a source that lists many models starts hidden from
    // the picker. Said once, right after connecting.
    const [completionNoteDismissed, setCompletionNoteDismissed] = React.useState(false);
    const dismissCompletionNote = React.useCallback(() => setCompletionNoteDismissed(true), []);
    // The Name field: `null` shows the connection's current name; typing holds a draft until it is
    // committed (leaving the field or Enter) through the connection's `update` write.
    const [nameDraft, setNameDraft] = React.useState<string | null>(null);
    const [nameError, setNameError] = React.useState<string | null>(null);
    const discardNameDraft = React.useCallback(() => {
        setNameDraft(null);
        setNameError(null);
    }, []);
    useRetireProviderStateOnAccountChange(discardNameDraft, addressedScope);
    React.useEffect(discardNameDraft, [discardNameDraft, machineId, props.connectionId]);
    const managedDeployment = connection?.deployment.kind === 'managedLocal'
        ? connection.deployment
        : null;
    const managedLocalOption =
        connection?.managedLocalOption?.targetMachineId === machineId
            ? connection.managedLocalOption
            : null;
    const connectedAccountScopeMatchesTarget = selectedTargetServerMatchesActiveAccount;
    React.useEffect(() => {
        if (!connectedAccountScopeMatchesTarget) discardManagedPurposeDraft();
    }, [connectedAccountScopeMatchesTarget, discardManagedPurposeDraft]);
    const probeObservationIdentity = connection?.probeObservationIdentity ?? null;
    // A null identity cannot establish semantic equivalence. Treat the connection
    // snapshot as an opaque fail-closed sentinel instead of reconstructing daemon facts.
    const legacyProbeSnapshot = probeObservationIdentity === null ? connection : null;
    const probeScope = React.useMemo(() => ({
        machineId,
        connectionId: props.connectionId,
        probeObservationIdentity,
        legacyProbeSnapshot,
    }), [legacyProbeSnapshot, machineId, probeObservationIdentity, props.connectionId]);
    const activeProbeScopeRef = React.useRef(probeScope);
    activeProbeScopeRef.current = probeScope;
    const localCandidate = query.data?.discoveryCandidates.find((candidate) =>
        candidate.machineId === machineId
        && candidate.connection.status === 'matched'
        && candidate.connection.connectionId === props.connectionId) ?? null;
    const connectionContributionKey = connection?.contributionKey;
    // Localized managed-purpose descriptors are authored by the Provider
    // contribution plugin, not by the Connected Account service they target.
    // Opaque forward-compatible keys intentionally miss the plugin registry and
    // therefore resolve their descriptor fallback instead of borrowing another
    // plugin's translations.
    const contributionIdentity = parseProviderContributionIdentityV1(connectionContributionKey);
    const contributionAuthorPluginId = contributionIdentity?.identity.pluginId ?? connectionContributionKey ?? '';
    const localizeContributionText = React.useCallback((value: PluginLocalizedStringV2) => localizePluginText(contributionAuthorPluginId, value),
        [localizePluginText, contributionAuthorPluginId]);
    const localInstallation = connectionContributionKey
        ? query.data?.localInstallations.find((installation) =>
            installation.machineId === machineId
            && areProviderContributionKeysEqualV1(
                installation.contributionKey,
                connectionContributionKey,
            )) ?? null
        : null;

    const invalidateProbe = React.useCallback(() => {
        probeGenerationRef.current += 1;
        pendingProbe.current?.abort();
        pendingProbe.current = null;
        setProbeState('idle');
        setProbeError(null);
    }, []);

    const setMachineEnabled = React.useCallback(async (targetMachineId: string, next: boolean) => {
        invalidateProbe();
        await mutation.run(buildProviderConnectionEnableMutation({
            machineId: targetMachineId,
            connectionId: props.connectionId,
            enabled: next,
            access: 'machine',
        }), `machine:${targetMachineId}`);
    }, [invalidateProbe, mutation, props.connectionId]);
    // The header's switch for one machine stays that machine's after it was turned off here, so on brings back what off took.
    const [headerMachineTurnedOff, setHeaderMachineTurnedOff] = React.useState<string | null>(null);
    const headerMachineKey = `${props.connectionId}:${selectedMachineId}`;
    const enableSelectedMachine = React.useCallback(async () => {
        if (!selectedMachineId) return;
        await setMachineEnabled(selectedMachineId, true);
    }, [selectedMachineId, setMachineEnabled]);

    React.useEffect(() => {
        invalidateProbe();
        return () => {
            probeGenerationRef.current += 1;
            pendingProbe.current?.abort();
            pendingProbe.current = null;
        };
    }, [focused, invalidateProbe, probeScope, serverId]);

    // A gateway is tested where its saved placement runs it (its hub machine), not on the page's inspection
    // machine; every other connection is tested on the selected machine.
    const runProbe = React.useCallback(async (placement?: Readonly<{ machineId: string; refresh: () => Promise<unknown> }>) => {
        // Re-resolve immediately before the probe: the rendered target may have
        // moved to another machine or server profile since this row rendered.
        const target = accountProbe && !placement ? null : resolveCurrentTarget();
        if (!focused || (!accountProbe && (!target || target.machineId !== machineId))) return;
        const probeMachineId = placement?.machineId ?? target?.machineId;
        const refreshPlacement = placement && placement.machineId !== machineId ? placement.refresh : null;
        const generation = ++probeGenerationRef.current;
        pendingProbe.current?.abort();
        const controller = new AbortController();
        pendingProbe.current = controller;
        const requestScope = probeScope;
        setProbeState('probing');
        setProbeError(null);
        try {
            const result = await probeProviderConnection({
                ...(probeMachineId ? { machineId: probeMachineId } : { scope: 'account' as const }),
                serverId: target?.serverId ?? serverId,
                connectionId: props.connectionId,
            }, { signal: controller.signal });
            if (probeGenerationRef.current !== generation || activeProbeScopeRef.current !== requestScope) return;
            if (result.status === 'error') {
                setProbeState('idle');
                setProbeError(result.error);
            } else {
                setProbeState(result.status === 'success' ? 'success' : 'notSupported');
            }
            if (probeMachineId) await Promise.all([query.refresh(), refreshPlacement?.()]);
        } catch (caught) {
            if (probeGenerationRef.current !== generation || activeProbeScopeRef.current !== requestScope) return;
            setProbeState('idle');
            setProbeError(providerErrorFromRpcFailure(caught, {
                connectionId: props.connectionId,
                machineId: probeMachineId,
            }));
        } finally {
            if (pendingProbe.current === controller) pendingProbe.current = null;
        }
    }, [accountProbe, focused, machineId, probeProviderConnection, probeScope, props.connectionId, query.refresh, resolveCurrentTarget, serverId]);

    // One Saved Secret writer for every declared slot: the inference key and a usage source's billing key.
    const bindSecret = React.useCallback((scope: 'account' | 'machine', targetMachineId: string | null, credentialSlotId = 'apiKey') => {
        if (scope === 'machine' && !targetMachineId) return;
        if (!selectedTargetServerMatchesActiveAccount) return;
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime?.isCurrent()) return;
        const bindings = storedConnection ? readOwnRecordValue(query.catalog?.secretBindingsByConnectionId, storedConnection.id) : undefined;
        const current = readSavedSecretSlotBindingIdAtScopeV1(bindings, scope === 'account' ? null : targetMachineId, credentialSlotId);
        void presentConnectSheet({ service: { kind: 'key', keyKind: 'apiKey' }, intent: 'link', scope: accountLifetime.scope, ...(connectionContributionKey ? { bindingTarget: { kind: 'provider', contributionKey: connectionContributionKey, slot: credentialSlotId } } : {}), ...(current ? { current } : {}) }).then(result => {
            if (result.kind === 'dismissed' || !accountLifetime.isCurrent()) return;
            invalidateProbe();
            void mutation.run({
                action: 'bindSecret', ...(targetMachineId ? { machineId: targetMachineId } : {}), connectionId: props.connectionId,
                credentialSlotId, savedSecretId: result.secretRef, scope,
            }, `secret:${credentialSlotId}:${scope}:${targetMachineId}`,
            // The person picked this key here: that is their yes. An Ask they set themselves still asks.
            { presentUserConfirmation: { actionId: 'providers.connections.secrets.bind' } });
        });
    }, [connectionContributionKey, invalidateProbe, mutation, props.connectionId, query.catalog?.secretBindingsByConnectionId, selectedTargetServerMatchesActiveAccount, storedConnection]);

    const chooseBillingKey = React.useCallback((slotId: string) => bindSecret('account', machineId, slotId), [bindSecret, machineId]);
    // The same picker and writer as the API key row's Choose key.
    const chooseApiKey = React.useCallback(() => bindSecret('account', machineId, 'apiKey'), [bindSecret, machineId]);

    const duplicate = React.useCallback(async (mode: 'sameSource' | 'asCustom', name: string, allowNavigation: () => void) => {
        if (!connection) return;
        if (!name.trim()) return;
        const result = await mutation.run({
            action: 'duplicate', ...(machineId ? { machineId } : {}), connectionId: props.connectionId,
            newConnectionId: `pc_${randomUUID()}`, displayName: name.trim(), mode,
        }, `duplicate:${mode}`);
        if (result?.status === 'success' && result.action === 'duplicate') {
            allowNavigation();
            setDuplicateMode(null);
            if (props.onDuplicated) props.onDuplicated(result.connection.connectionId);
            else router.replace(providerConnectionDetailRoute(result.connection.connectionId, {
                machine: providerTarget.selection.selectedTarget ?? undefined,
            }) as never);
        }
    }, [connection, machineId, mutation, props.connectionId, props.onDuplicated, providerTarget.selection.selectedTarget, router]);

    const remove = React.useCallback(async () => {
        if (!connection || deleteInFlightRef.current) return;
        const originPathname = readCurrentRouteAddress()?.pathname;
        deleteInFlightRef.current = true;
        setDeletePending(true);
        try {
            const result = await mutation.run({ action: 'delete', ...(machineId ? { machineId } : {}), connectionId: props.connectionId }, 'delete');
            if (result?.status === 'success') {
                // A receipt can settle after the person opens another connection in this tab.
                const stillOnOrigin = originPathname
                    ? readCurrentRouteAddress()?.pathname === originPathname
                    : navigation.isFocused();
                if (!stillOnOrigin) return;
                if (props.onDeleted) props.onDeleted();
                else router.replace('/(app)/settings/providers' as never);
            }
        } catch {
            // Never leak navigation boundary errors from row activation.
        } finally {
            deleteInFlightRef.current = false;
            setDeletePending(false);
        }
    }, [connection, machineId, mutation, navigation, props.connectionId, props.onDeleted, router]);

    const endpointConfiguration = useProviderEndpointConfiguration({
        connection, machineId, mutation, onChange: invalidateProbe,
    });
    const setEndpointOverride = React.useCallback((input: Readonly<{
        endpointTemplateId: string;
        currentUrl: string;
        scope: 'account' | 'machine';
        reset?: boolean;
    }>) => endpointConfiguration.patch({
        scope: input.scope,
        endpointTemplateId: input.endpointTemplateId, baseUrl: input.reset ? null : input.currentUrl,
    }), [endpointConfiguration.patch]);

    const startLocal = React.useCallback(async () => {
        if (!machineId || !connection?.contributionKey || !localInstallation?.managedStartAvailable) return;
        invalidateProbe();
        await mutation.run({
            action: 'startLocal',
            machineId,
            connectionId: props.connectionId,
            contributionKey: connection.contributionKey,
        }, `start:${connection.contributionKey}`);
    }, [connection?.contributionKey, invalidateProbe, localInstallation?.managedStartAvailable, machineId, mutation, props.connectionId]);

    const beginManagedPurposeConfiguration = React.useCallback(() => {
        if (!connection || !managedLocalOption || !connectedAccountScopeMatchesTarget) return;
        const currentTargets = new Map(
            storedConnection ? Object.entries(storedConnection.purposeBindingDefaults ?? {}) : managedDeployment?.effects?.connectedAccountPurposes.map(
                (binding) => [binding.purpose, binding.target] as const,
            ) ?? [],
        );
        const targets: Record<string, QualifiedConnectedAccountPurposeBindingTargetV1 | null> = {};
        for (const declaration of managedLocalOption.connectedAccountPurposes) {
            targets[declaration.purpose] = currentTargets.get(declaration.purpose) ?? null;
        }
        setManagedPurposeDraft({
            machineId,
            connectionId: connection.connectionId,
            revision: connection.revision,
            initialTargetsKey: JSON.stringify(targets),
            targets,
        });
    }, [
        connectedAccountScopeMatchesTarget,
        connection,
        machineId,
        managedDeployment?.effects?.connectedAccountPurposes,
        managedLocalOption,
        storedConnection,
    ]);

    const updateManagedPurposeDraftTarget = React.useCallback((purpose: string, target: QualifiedConnectedAccountPurposeBindingTargetV1 | null) => {
        setManagedPurposeDraft((current) => current
            ? { ...current, targets: { ...current.targets, [purpose]: target } }
            : current);
    }, []);

    managedPurposeDraftDirtyRef.current = managedPurposeDraft !== null
        && JSON.stringify(managedPurposeDraft.targets) !== managedPurposeDraft.initialTargetsKey;
    const requestDetailDraftDecision = React.useCallback(async () => {
        const accountStillCurrent = () => managedPurposeLifetime?.isCurrent() ?? true;
        const decision = await promptUnsavedChangesAlert(
            (title, message, buttons) => {
                if (accountStillCurrent()) Modal.alert(title, message, buttons);
            },
            {
                title: t('common.discardChanges'),
                message: t('common.unsavedChangesWarning'),
                discardText: t('common.discard'),
                saveText: t('common.save'),
                keepEditingText: t('common.keepEditing'),
            },
        );
        return accountStillCurrent() ? decision : 'keepEditing' as const;
    }, [managedPurposeLifetime]);
    const continueDetailNavigation = React.useCallback((action: unknown) => {
        if (action) (navigation as { dispatch?: (value: unknown) => void } | null)?.dispatch?.(action);
    }, [navigation]);

    const reloadManagedPurposeTargets = React.useCallback(async () => {
        await Promise.all([sync.refreshProfile(), refreshConnectionQuery()]);
    }, [refreshConnectionQuery]);

    const saveManagedPurposeConfiguration = React.useCallback(async (): Promise<boolean> => {
        if (!connection || !managedLocalOption || !managedPurposeDraft) return false;
        if (
            managedPurposeDraft.machineId !== machineId
            || managedPurposeDraft.connectionId !== connection.connectionId
            || managedPurposeDraft.revision !== connection.revision
            || !connectedAccountScopeMatchesTarget
        ) {
            await Modal.alert(
                t('settingsProviders.errors.connectionChangedTitle'),
                t('settingsProviders.errors.connectionChangedDescription'),
            );
            return false;
        }
        const purposeBindingDefaults: ManagedDeploymentUpdate['purposeBindingDefaults'] = {};
        for (const declaration of managedLocalOption.connectedAccountPurposes) {
            const target = managedPurposeDraft.targets[declaration.purpose] ?? null;
            if (!target && declaration.required) {
                await Modal.alert(
                    t('settingsProviders.local.invalidPurposeTargetTitle'),
                    t('settingsProviders.local.invalidPurposeTargetDescription'),
                );
                return false;
            }
            if (target) {
                // Re-validate against the Account as it stands now: a refresh
                // while the editor was open can have removed the chosen account
                // or group, and an unresolvable reference must never be stored.
                const choices = buildConnectedAccountPurposeTargetChoices({
                    declaration,
                    selectedTarget: target,
                    accounts: profile.connectedAccountsV4 ?? [],
                    groups: profile.connectedAccountGroupsV4 ?? [],
                    labelsByKey: {},
                    acceptsBorrowedAccounts: true,
                    serviceTitle: resolveQualifiedConnectedServiceRegistryDisplayName(
                        connectedServicesRegistry, declaration.service, t, localizePluginText,
                    ),
                    resolveAuthentication: getConnectedAccountAuthentication,
                });
                const chosenId = connectedAccountPurposeTargetChoiceId(target);
                if (!choices.some((choice) => choice.id === chosenId && choice.selectable)) {
                    await Modal.alert(
                        t('settingsProviders.local.invalidPurposeTargetTitle'),
                        t('settingsProviders.local.invalidPurposeTargetDescription'),
                    );
                    return false;
                }
                purposeBindingDefaults[declaration.purpose] = target;
            }
        }
        if (
            managedLocalOption.connectedAccountPurposeBindingPolicy?.minimumBound === 1
            && Object.keys(purposeBindingDefaults).length === 0
        ) {
            await Modal.alert(
                t('settingsProviders.local.invalidPurposeTargetTitle'),
                t('settingsProviders.local.invalidPurposeTargetDescription'),
            );
            return false;
        }
        invalidateProbe();
        const result = await mutation.run(
            {
                action: 'update',
                ...(machineId ? { machineId } : {}),
                connectionId: props.connectionId,
                expectedRevision: connection.revision,
                deployment: {
                    kind: 'managedLocal',
                    purposeBindingDefaults,
                },
            },
            'deployment:managedLocal',
        );
        if (result?.status !== 'success') return false;
        setManagedPurposeDraft(null);
        return true;
    }, [
        connectedAccountScopeMatchesTarget,
        connectedServicesRegistry,
        connection,
        invalidateProbe,
        localizePluginText,
        machineId,
        managedLocalOption,
        managedPurposeDraft,
        mutation,
        profile.connectedAccountGroupsV4,
        profile.connectedAccountsV4,
        props.connectionId,
    ]);

    const saveDetailDraft = React.useCallback(async () =>
        !managedPurposeDraftDirtyRef.current || await saveManagedPurposeConfiguration(), [saveManagedPurposeConfiguration]);
    useUnsavedChangesBeforeRemoveGuard({
        ignoreRef: ignoreManagedPurposeGuardRef,
        isDirty: managedPurposeDraftDirtyRef.current,
        isDirtyRef: managedPurposeDraftDirtyRef,
        requestDecision: requestDetailDraftDecision,
        onDiscard: discardManagedPurposeDraft,
        onSave: saveDetailDraft,
        continueOnSave: true,
        onContinue: continueDetailNavigation,
        tag: 'ProviderConnectionDetailScreen.beforeRemove',
    });

    const useExternalDeployment = React.useCallback(async () => {
        if (!connection || !managedDeployment) return;
        invalidateProbe();
        await mutation.run(
            {
                action: 'update',
                ...(machineId ? { machineId } : {}),
                connectionId: props.connectionId,
                expectedRevision: connection.revision,
                deployment: { kind: 'external' },
            },
            'deployment:external',
        );
    }, [
        connection,
        invalidateProbe,
        machineId,
        managedDeployment,
        mutation,
        props.connectionId,
    ]);

    const commitName = React.useCallback(async (mode: 'custom' | 'automatic' = 'custom') => {
        if (!connection || (mode === 'custom' && nameDraft === null)) return;
        const displayName = nameDraft?.trim();
        if (mode === 'custom' && displayName === presentProviderConnectionIdentity(connection).title) {
            setNameDraft(null);
            setNameError(null);
            return;
        }
        const request = {
            action: 'update' as const,
            ...(machineId ? { machineId } : {}),
            connectionId: props.connectionId,
            expectedRevision: connection.revision,
            ...(mode === 'custom' ? { displayName } : {}),
            displayNameMode: mode,
        };
        // The connection's own schema decides what a name may be; its refusal is shown under the
        // field instead of being sent to the daemon.
        const parsed = PROVIDER_ACTION_INPUT_SCHEMAS_V1['providers.connections.update'].safeParse(request);
        const nameIssue = parsed.success
            ? null
            : parsed.error.issues.find((issue) => issue.path[0] === 'displayName') ?? null;
        if (nameIssue) {
            setNameError(nameIssue.code === 'too_big'
                ? t('settingsProvidersCollection.nameTooLong', { max: Number(nameIssue.maximum) })
                : t('settingsProvidersCollection.nameRequired'));
            return;
        }
        setNameError(null);
        const result = await mutation.run(request, 'rename');
        if (result?.status === 'success') setNameDraft(null);
    }, [connection, machineId, mutation, nameDraft, props.connectionId]);

    // A gateway is the managed connection whose contribution declares vendor slots: one classifier,
    // shared with both Settings collections. Bundled admitted declarations own its identity;
    // machine views supply runtime status only.
    const gatewayDeclarations = storedConnection ? readProviderGatewayPurposeDeclarations(storedConnection, query.declarationContext) : null;
    const gatewayFamilies = React.useMemo(() => connectionContributionKey
        ? readProviderGatewayFamilyAvailability(connectionContributionKey, query.declarationContext) : null,
    [connectionContributionKey, query.declarationContext]);
    const gateway = storedConnection && gatewayDeclarations && gatewayDeclarations.length > 0
        ? { saved: storedConnection, declarations: gatewayFamilies ?? gatewayDeclarations } : null;
    const machineSectionVisible = gateway !== null
        || connection?.scope === 'machine'
        || (connection?.grants.enabledMachineIds.length ?? 0) > 0
        || Object.values(storedConnection?.endpointOverridesByMachineId ?? {}).some(overrides => overrides.length > 0);
    const gatewayFamilyFacts = React.useMemo(() => gatewayFamilies && connectionContributionKey
        ? presentProviderGatewayFamilyFacts({ contributionKey: connectionContributionKey, purposes: gatewayFamilies, localize: localizePluginText, catalogSnapshot: models.snapshot })
        : {}, [gatewayFamilies, connectionContributionKey, localizePluginText, models.snapshot]);
    const gatewayModelRoles = React.useMemo(() => gatewayDeclarations?.length
        ? readProviderGatewayModelRoles(query.declarationContext, localizePluginText) : [], [gatewayDeclarations?.length, query.declarationContext, localizePluginText]);
    const addresses = connection?.endpoints.flatMap(endpoint => endpoint.baseUrl ?? []) ?? [];
    // Consent for one machine says nothing about where the address answers.
    const worksWhereLocalAddressIsReached = addresses.length > 0
        ? findLocalProviderAddress(addresses) !== null : connection?.scope === 'machine';
    const availabilityVisible = connection !== null && (gateway !== null || connection.scope === 'account' || connection.grants.accountState !== 'absent');
    const teamsSharingAvailable = Boolean(teamCredentialResourcesEnabled && selectedTargetServerMatchesActiveAccount && serverId);
    // An intentionally absent grant reports Off, not a broken configuration. Stale grants and actual
    // authorization failures still need the repair controls without the person opening Advanced first.
    const authorizationNeedsRepair = connection?.authorizationError != null
        && connection.authorizationError.code !== 'provider_connection_disabled'
        && connection.authorizationError.code !== 'provider_not_enabled_on_machine';
    const advancedRepairError = authorizationNeedsRepair ? connection?.authorizationError
        : connection?.grants.accountState === 'stale' ? 'provider_account_grant_stale'
        : machineSectionVisible && connection?.grants.machineState === 'stale' ? 'provider_machine_grant_stale'
        : null;
    const advancedNeedsAttention = advancedRepairError != null;
    // A repair the presenter scopes to the Account (and the Account grant fact itself) is made by Use on all machines.
    const accountGrantStale = advancedRepairError === 'provider_account_grant_stale'
        || (advancedRepairError != null && presentProviderError(advancedRepairError).scope === 'account');
    // Individual gateway grants remain editable in Advanced even when none are enabled.
    const advancedAvailable = availabilityVisible || machineSectionVisible || teamsSharingAvailable || (connection?.endpoints.length ?? 0) > 0;
    // A stale Account grant needs only Availability, which then stands on its own with the cause under its switch;
    // the rest of Advanced (Machines, sharing, endpoints) stays behind its toggle.
    const availabilityRepair = accountGrantStale && availabilityVisible;
    const advancedShown = advancedAvailable && (advancedOpen || (advancedNeedsAttention && !availabilityRepair));
    const machineChoices = useProviderSettingsMachineChoices(targetSelection,
        advancedShown && machineSectionVisible ? addressedScope : null);
    const listedMachineRows = machineChoices.rows.length > 0 ? machineChoices.rows : machineRows;
    const readableMachineRows = React.useMemo(
        () => listedMachineRows.filter((row) => row.online || (row.target.machineId === selectedMachineId && machineGrantTargetReady)),
        [machineGrantTargetReady, listedMachineRows, selectedMachineId],
    );
    const machineViews = useProviderConnectionMachineViews({
        enabled,
        active: focused, open: advancedShown && machineSectionVisible,
        connectionId: props.connectionId,
        targets: readableMachineRows,
        selectedTarget: targetSelection.selectedTarget,
        detailTarget: machineId && selectedTargetServerMatchesActiveAccount ? targetSelection.selectedTarget : null,
    });
    // The machine already says "gateway" while the Account's saved row is still arriving: hold the
    // older managed-service controls back rather than show them for a moment.
    const gatewayArriving = !gateway && query.loading && query.catalog === null && connection !== null
        && (readProviderGatewayViewDeclarations(connection, query.declarationContext)?.length ?? 0) > 0;
    const accountSettingsScope = useAccountSettingsScope();
    const gatewaySaved = gateway?.saved ?? null;
    const gatewaySlots = gatewaySaved?.purposeBindingDefaults ?? NO_GATEWAY_SLOTS;
    const showManagedSection = !gateway && !gatewayArriving && (managedDeployment !== null || managedLocalOption !== null);
    const showsSelectedPurpose = gateway
        ? providerGatewayHasSource(gateway.declarations, gatewaySlots)
        : showManagedSection && (
            (managedDeployment?.effects?.connectedAccountPurposes.length ?? 0) > 0
            || managedLocalOption?.connectedAccountPurposes.some(purpose => managedPurposeDraft?.targets[purpose.purpose] != null) === true
        );
    const hasConnectedEntities = profile.connectedAccountsV4.length > 0 || profile.connectedAccountGroupsV4.length > 0;
    const labelsByKey = useConnectedMetadataCatalog(undefined, selectConnectedMetadataLabels, {
        enabled: layoutPresented && connectedAccountScopeMatchesTarget && showsSelectedPurpose && hasConnectedEntities,
    });
    const gatewayConfiguration = useProviderGatewayConfiguration({ connection: gatewaySaved, machineId, mutation });
    // The page shows the Account's saved row, so a write is followed by reading that row again.
    const refreshSavedGateway = React.useCallback(async () => {
        if (accountSettingsScope) await refreshProviderCatalog(accountSettingsScope);
    }, [accountSettingsScope]);
    const changeGatewaySlot = React.useCallback((purpose: string, target: QualifiedConnectedAccountPurposeBindingTargetV1 | null) => {
        if (!gatewaySaved) return;
        invalidateProbe();
        fireAndForget((async () => {
            await mutation.run(buildProviderGatewaySlotMutation({
                connectionId: gatewaySaved.id,
                expectedRevision: gatewaySaved.revision,
                purposeBindingDefaults: gatewaySaved.purposeBindingDefaults ?? {},
                machineId,
                purpose,
                target,
            }), `gateway:slot:${purpose}`);
            await refreshSavedGateway();
        })(), { tag: 'ProviderConnectionDetailScreen.gatewaySlot' });
    }, [gatewaySaved, invalidateProbe, machineId, mutation, refreshSavedGateway]);
    const saveGatewayConfiguration = gatewayConfiguration.save;
    const changeGatewayConfiguration = React.useCallback((patch: ProviderGatewayConfigurationPatch) => {
        if (!gatewaySaved) return;
        fireAndForget((async () => {
            await saveGatewayConfiguration(patch);
            await refreshSavedGateway();
        })(), { tag: 'ProviderConnectionDetailScreen.gatewayConfiguration' });
    }, [gatewaySaved, machineId, refreshSavedGateway, saveGatewayConfiguration]);
    const [gatewayComputerMenuConnection, setGatewayComputerMenuConnection] = React.useState<string | null>(null);
    const onGatewayComputerMenuOpenChange = React.useCallback((open: boolean) => {
        setGatewayComputerMenuConnection(open ? props.connectionId : null);
    }, [props.connectionId]);
    const gatewayComputerMenuOpen = focused && gatewayComputerMenuConnection === props.connectionId;
    const gatewayComputerMenu = React.useMemo(() => ({
        open: gatewayComputerMenuOpen, onOpenChange: onGatewayComputerMenuOpenChange,
    }), [gatewayComputerMenuOpen, onGatewayComputerMenuOpenChange]);
    const gatewayPlacement = gatewaySaved?.gatewayPlacement;
    const gatewayPlacedMachineId = gatewayPlacement?.kind === 'machine' ? gatewayPlacement.machineId : null;
    const gatewayMachineRows = useProviderGatewayMachineRows(gatewaySaved ? addressedScope : null,
        gatewayPlacedMachineId !== selectedMachineId ? gatewayPlacedMachineId : null,
        gatewayComputerMenuOpen);
    const gatewayDisplayRows = gatewayMachineRows.length > 0 ? gatewayMachineRows : machineRows;
    const gatewayMachines = React.useMemo<readonly ProviderGatewayMachine[]>(() => gatewayDisplayRows.map((row) => ({
        machineId: row.target.machineId, displayName: row.displayName, online: row.online,
    })), [gatewayDisplayRows]);
    const gatewayChosenMachine = gateway
        ? resolveProviderGatewayChosenMachine(gateway.saved.gatewayPlacement, gatewayMachines) : null;
    const gatewayHubMachineId = gatewayChosenMachine?.machineId ?? machineId;
    const gatewayHubOnline = gatewayMachines.some(row => row.machineId === gatewayHubMachineId && row.online);
    // Saved placement, not the page's inspection selection, identifies the custody owner.
    // Reuse the existing Account-scoped reader; no polling or second runtime projection.
    const gatewayHubQuery = useProviderConnections({
        enabled: enabled && selectedTargetServerMatchesActiveAccount && gateway !== null
            && gatewayHubOnline && gatewayHubMachineId !== machineId,
        active: focused,
        machineId: gatewayHubMachineId,
        serverId,
        connectionId: props.connectionId,
    });
    const gatewayRuntimeQuery = gatewayHubMachineId === machineId ? query : gatewayHubQuery;
    const gatewayRuntimeConnection = gatewayHubOnline && selectedTargetServerMatchesActiveAccount && !gatewayRuntimeQuery.error
        ? gatewayRuntimeQuery.data?.connections.find(row => row.connectionId === props.connectionId) ?? null
        : null;
    const gatewayRuntime = gatewayRuntimeConnection?.runtime.gateway;
    const connectGatewayService = React.useCallback((serviceKey: string) => {
        const service = parseQualifiedPluginContributionKey(serviceKey) ?? undefined;
        fireAndForget(presentConnectSheet({ scope: addressedScope, service, intent: 'link' }), {
            tag: 'ProviderConnectionDetailScreen.connectGatewayService',
        });
    }, [addressedScope]);

    const setConnectionEnabled = React.useCallback(async (next: boolean) => {
        if (!next) {
            if (!query.catalog) return;
            const affectedMachines = new Set(query.catalog.machineGrants
                .filter(grant => grant.connectionId === props.connectionId)
                .map(grant => grant.machineId));
            const confirmed = await Modal.confirm(
                t('settingsProvidersCollection.turnOffAccountScope', { count: affectedMachines.size }),
                undefined,
                { confirmText: t('common.disable'), destructive: true },
            );
            if (!confirmed) return;
        }
        invalidateProbe();
        await mutation.run(buildProviderConnectionEnableMutation({
            connectionId: props.connectionId, enabled: next, access: 'connection',
        }), 'enable:connection', next ? undefined : { confirmed: true });
    }, [invalidateProbe, mutation, props.connectionId, query.catalog]);

    const setAccountEnabled = React.useCallback(async (next: boolean) => {
        invalidateProbe();
        await mutation.run(buildProviderConnectionEnableMutation({
            connectionId: props.connectionId, enabled: next, access: 'account',
        }), 'enable:account');
    }, [invalidateProbe, mutation, props.connectionId]);

    // Share is a header button where the page draws its own actions, and a row of the one menu where the
    // phone's navigation bar holds them (the fold cannot run a button that needs its own hook).
    const shareOffer = connection?.teamCredentialSourceOffer;
    const credentialShareSource = teamCredentialResourcesEnabled && selectedTargetServerMatchesActiveAccount && serverId && machineId && shareOffer ? {
        kind: 'provider_connection' as const,
        serverId,
        machineId,
        connectionId: shareOffer.connectionId,
        credentialSlotId: shareOffer.credentialSlotId,
        connectionSecurityFingerprint: shareOffer.connectionSecurityFingerprint,
    } : null;
    const shareTitle = connection ? presentProviderConnectionDetail(connection, null).title : '';
    const shareCredential = useCredentialShareAction({ name: shareTitle, ...(credentialShareSource ? { source: credentialShareSource } : {}) });
    const headerActionsFold = useNavigationTitleChromeShowsTitle();

    // What runs on one computer (test, endpoint access, a local runtime) sits in its own section
    // with the machine chip; the connection itself is Account data and never waits for a machine.
    const machineSection = (rows: React.ReactNode) => (
        <MachineScopedSection
            title={t('settingsProvidersCollection.onThisComputerTitle')}
            selection={providerTarget.selection}
            unselectedInvitation={t('settingsProvidersCollection.onThisComputerNoComputer')}
            testIDPrefix="settings.providers.administration.target"
        >
            {rows}
        </MachineScopedSection>
    );

    if (availabilityPresentation) {
        return (
            <ItemList>
                <ItemGroup><ProviderFeatureAvailabilityNotice presentation={availabilityPresentation} /></ItemGroup>
            </ItemList>
        );
    }
    if (query.loading && !query.data) {
        return (
            <ItemList>
                <ItemGroup><Item mode="info" loading title={t('common.loading')} /></ItemGroup>
            </ItemList>
        );
    }
    // No projection is available yet: keep recovery visible without claiming the connection was deleted.
    if (!connection && !query.data && !query.error) {
        return <ItemList>{machineSection(null)}</ItemList>;
    }
    const displayFailure = pickerVisibility?.error
        ? { error: providerErrorFromRpcFailure(pickerVisibility.error, { connectionId: props.connectionId }),
            reviewCurrentState: pickerVisibility.reviewCurrentState }
        : mutation.error
        ? {
            error: mutation.error,
            retry: mutation.retry,
            reviewCurrentState: reviewMutationOutcome,
        }
        : query.error
            ? { error: query.error, retry: refreshConnectionQuery }
            : connection?.authorizationError
                ? { error: connection.authorizationError, retry: refreshConnectionQuery }
                : null;
    // A stale Account grant is repaired by Use on all machines, so it is said once, under that switch (the
    // page is where its "Review account access" leads); only a failed write keeps its own card and Retry.
    const accountGrantStaleShownAtControl = accountGrantStale && displayFailure !== null
        && displayFailure.error !== mutation.error && presentProviderError(displayFailure.error).scope === 'account'
        && (connection?.scope === 'account' || connection?.grants.accountState !== 'absent');
    const gatewayOff = gateway !== null && connection != null && !isProviderGatewayOn({
        accountEnabled: connection.grants.accountEnabled,
        enabledMachineCount: connection.grants.enabledMachineIds.length,
    });
    const displayError = accountGrantStaleShownAtControl
        || (gateway !== null && !connection?.grants.accountEnabled && displayFailure?.error.code === 'provider_not_enabled_on_machine')
        ? null : displayFailure?.error ?? null;
    const failureItems = displayError ? (
        <ProviderErrorItems
            error={displayError}
            layout="inline"
            retry={displayFailure?.retry}
            reviewCurrentState={displayFailure && 'reviewCurrentState' in displayFailure
                ? displayFailure.reviewCurrentState
                : undefined}
            enableOnMachine={displayError.action === 'enable_on_machine'
                ? enableSelectedMachine
                : undefined}
        />
    ) : null;
    if (!connection && failureItems) {
        return (
            <ItemList>
                <ItemGroup>{failureItems}</ItemGroup>
                {machineSection(null)}
            </ItemList>
        );
    }
    if (!connection) {
        const deleted = query.data?.deletedConnection;
        return (
            <ItemList>
                <PageHeader
                    testID="provider-connection-not-found"
                    alwaysShowTitle
                    title={deleted?.lastDisplayName ?? t('settingsProviders.detail.notFoundTitle')}
                    description={deleted ? t('settingsProviders.detail.deletedDescription') : t('settingsProviders.detail.notFoundDescription')}
                />
            </ItemList>
        );
    }

    const presentation = presentProviderConnectionDetail(connection, probeError);
    const probePresentation = gateway
        ? gatewayRuntimeConnection ? presentProviderConnectionDetail(gatewayRuntimeConnection, probeError) : null
        : presentation;
    const visibleProbeError = probePresentation ? probePresentation.probeError : probeError;
    const teamCredentialSourceOffer = connection.teamCredentialSourceOffer;
    const probeErrorPresentation = presentProviderError(visibleProbeError);
    const accountGrantValid = connection.grants.accountState === 'valid';
    const managedTargetMachineName = managedDeployment
        ? machineRows.find((row) => row.target.machineId === managedDeployment.targetMachineId)?.displayName ?? null
        : null;
    const connectionEnabled = gateway ? !gatewayOff : presentation.enabled;
    const gatewayHeader = gateway !== null || gatewayArriving;
    // A gateway that is on for the Account is on for every one of the person's own machines, not for the selected one alone.
    // One that is off everywhere is turned on the same way, except for somebody else's machine, which needs its own yes.
    const gatewayHeaderIsAccount = accountGrantValid || (gatewayOff && headerMachineTurnedOff !== headerMachineKey && addressedScope !== null
        && connection.authorizationError?.code !== 'provider_own_machine_required' && readOwnMachines(addressedScope).some(machine => machine.id === selectedMachineId));
    const headerMachineId = gatewayHeader ? gatewayHeaderIsAccount ? null : selectedMachineId
        : connection.scope === 'machine' ? selectedMachineId : null;
    const headerEnabled = headerMachineId
        ? connection.grants.enabledMachineIds.includes(headerMachineId)
        : gatewayHeader ? accountGrantValid : connectionEnabled;
    // Enablement is configuration, never credential verification. An untested
    // connection keeps its health visible even before a Machine is connected.
    const statusQuiet = presentation.status === 'available' || presentation.status === 'disabled';
    const websiteUrl = connection.sourceStatus === 'available' ? connection.websiteUrl : undefined;
    // Once a key is saved, where to get one is a rare link: it moves from the sheet to the menu.
    const keyUrl = connection.sourceStatus === 'available' ? connection.credential?.keyUrl : undefined;
    const keySaved = connection.credential?.accountBound === true;
    // A gateway's menu holds gateway operations only: no Provider links, copies or custom edit.
    const providerMenu = gateway === null;
    const menuActions: PageHeaderMenuAction[] = [
        ...(headerActionsFold && shareCredential ? [{ id: 'share', testID: 'provider-connection-menu-share', title: t('secretsSettings.share'),
            onSelect: (intent?: { anchor?: PopoverAnchor }) => shareCredential(intent?.anchor) }] : []),
        ...(providerMenu && contributionIdentity ? [{
            id: 'plugin',
            testID: 'provider-connection-menu-plugin',
            title: t('settingsPlugins.managePlugin'),
            onSelect: () => { void runGuardedNavigation(() => router.push(buildPluginDetailRoute('app', contributionIdentity.identity.pluginId) as never)); },
        }] : []),
        ...(providerMenu && websiteUrl ? [{
            id: 'website',
            testID: 'provider-connection-menu-website',
            title: t('settingsProviders.links.providerWebsite'),
            onSelect: () => openExternalUrlWithFeedback(websiteUrl),
        }] : []),
        ...(providerMenu && keyUrl && keySaved ? [{
            id: 'getApiKey',
            testID: 'provider-connection-menu-get-api-key',
            title: t('settingsProviders.links.getApiKey'),
            onSelect: () => openExternalUrlWithFeedback(keyUrl),
        }] : []),
        ...(providerMenu && customEditable ? [{
            id: 'edit',
            testID: 'provider-connection-menu-edit',
            title: t('settingsProvidersCollection.editConnection'),
            onSelect: () => { void runGuardedNavigation(() => router.push(providerConnectionEditRoute(props.connectionId, {
                machine: providerTarget.selection.selectedTarget ?? undefined,
            }) as never)); },
        }] : []),
        ...(connection.role === 'default' && connection.contributionKey !== null && connection.displayNameMode === 'custom' ? [{
            id: 'useAutomaticName',
            testID: 'provider-connection-use-automatic-name',
            title: t('settingsProvidersCollection.useAutomaticName'),
            disabled: mutation.isPending('rename'),
            onSelect: () => commitName('automatic'),
        }] : []),
        ...(providerMenu ? [{
            id: 'duplicate',
            testID: 'provider-connection-menu-duplicate',
            title: t('settingsProviders.detail.duplicateTitle'),
            onSelect: () => { void runGuardedNavigation(() => setDuplicateMode('sameSource')); },
        }, {
            id: 'duplicateAsCustom',
            testID: 'provider-connection-menu-duplicate-custom',
            title: t('settingsProvidersCollection.duplicateAsCustom'),
            onSelect: () => { void runGuardedNavigation(() => setDuplicateMode('asCustom')); },
        }] : []),
        ...(gateway ? [{
            id: 'useExternal',
            testID: 'provider-connection-menu-use-external',
            title: t('settingsProvidersCollection.gateway.useExternalEndpoint'),
            disabled: mutation.isPending('deployment:external'),
            onSelect: () => useExternalDeployment(),
        }] : []),
        {
            id: 'delete',
            testID: 'provider-connection-menu-delete',
            title: providerMenu ? t('settingsProviders.detail.deleteTitle') : t('settingsProvidersCollection.gateway.removeGateway'),
            disabled: deletePending,
            onSelect: () => remove(),
        },
    ];
    // Header and Test row consume the same daemon-owned observation. The local
    // Action state owns progress/refusals, never a second endpoint-health verdict.
    const check = probePresentation?.lastCheck;
    const lastCheck = check
        ? {
            text: [check.errorCode
                ? t(presentProviderError(check.error ?? check.errorCode).descriptionKey)
                : t(PROVIDER_CONNECTION_STATUS_KEY[check.status]),
            t('connectedServicesCollection.checkedAt', { time: formatAsOfTime(check.checkedAt, Date.now()) })].join(' · '),
            failed: check.failed,
        }
        : null;
    const probeDetail = connection.probeCapability === 'none'
        ? t('settingsProviders.detail.testOnFirstSession')
        : visibleProbeError
            ? t(probeErrorPresentation.descriptionKey)
            : probeState === 'notSupported'
                ? t('settingsProviders.detail.testNotSupported')
                : lastCheck?.text ?? (probeState === 'success' ? t('settingsProviders.detail.testSucceeded') : null);
    const probeFailed = Boolean(visibleProbeError)
        || ((probeState === 'idle' || probeState === 'success') && lastCheck?.failed === true);
    // A gateway's last check is read on its hub machine; another machine's observation is not its result.
    const gatewayProbeDetail = gateway && connectionEnabled && connection.probeCapability !== 'none' && probeState !== 'probing'
        ? probeDetail : null;
    const apiKeyActionsDisabled = !selectedTargetServerMatchesActiveAccount;
    const selectedMachineName = selectedMachineId
        ? machineRows.find((row) => row.target.machineId === selectedMachineId)?.displayName ?? null
        : null;
    // A request to an external endpoint leaves the session's computer for the provider's host.
    const endpointHosts = connection.deployment.kind === 'external'
        ? [...new Set(connection.endpoints.flatMap((endpoint) => endpoint.baseUrl ? [endpointHost(endpoint.baseUrl)] : []))]
        : [];

    const connectionTestRow = (
        <Item
            testID="provider-connection-test-row"
            title={t('settingsProviders.detail.testConnection')}
            subtitle={probeDetail ? (
                <ProviderProbeResult testID="provider-connection-probe-result" text={probeDetail} failed={probeFailed} />
            ) : undefined}
            subtitleLines={0}
            showChevron={false}
            rightElement={connection.probeCapability !== 'none' ? (
                <RoundButton
                    testID="provider-connection-test"
                    size="small"
                    display="secondary"
                    title={t('settingsProvidersCollection.test')}
                    accessibilityLabel={t('settingsProviders.detail.testConnection')}
                    loading={probeState === 'probing'}
                    onPress={() => void runProbe()}
                />
            ) : undefined}
            rightElementOutsidePressable
        />
    );
    const onThisComputerRows = machineId ? (
        <>
            {query.machineError ? <ProviderErrorItems error={query.machineError} layout="inline" retry={refreshConnectionQuery} /> : null}
            {focused && serverId && addressedScope && usageDeclaration?.definition.batch ? (
                <ProviderConnectionBatchRows key={JSON.stringify([serverId, addressedScope.accountId, machineId, connection.connectionId])}
                    connectionId={connection.connectionId} machineId={machineId} serverId={serverId} runBatch={runProviderBatch} />
            ) : null}
            {endpointHosts.length > 0 && selectedMachineName ? (
                <Item
                    testID="provider-connection-endpoint-access"
                    mode="info"
                    title={t('settingsProvidersCollection.endpointAccessTitle')}
                    subtitle={t('settingsProvidersCollection.endpointAccessDirect', {
                        machine: selectedMachineName,
                        host: endpointHosts.join(', '),
                    })}
                    subtitleLines={0}
                    detail={t('settingsProvidersCollection.endpointAccessDirectValue')}
                />
            ) : null}
            {connectionTestRow}
            {localCandidate || localInstallation ? (
                <Item
                    testID={localCandidate ? 'provider-connection-local-candidate' : 'provider-connection-local-runtime'}
                    title={t('settingsProvidersCollection.localRuntimeTitle')}
                    subtitle={localCandidate
                        ? localCandidate.ownership === 'owned'
                            ? t('settingsProviders.local.startedByHappier')
                            : t('settingsProviders.local.runningOutsideHappier')
                        : localInstallation?.status === 'app_running_server_off'
                            ? t('settingsProviders.local.appRunningServerOff')
                            : t('settingsProviders.local.installedNotRunning')}
                    subtitleLines={0}
                    showChevron={false}
                    rightElement={localInstallation?.managedStartAvailable ? (
                        <RoundButton
                            testID="provider-connection-local-start-managed"
                            size="small"
                            display="secondary"
                            title={t('settingsProvidersCollection.start')}
                            accessibilityLabel={t('settingsProviders.local.startManaged', { provider: localInstallation.providerName })}
                            loading={mutation.isPending(`start:${localInstallation.contributionKey}`)}
                            onPress={() => void startLocal()}
                        />
                    ) : undefined}
                    rightElementOutsidePressable
                />
            ) : null}
            {connection.credential ? (
                <Item
                    testID="provider-connection-machine-api-key"
                    title={t('settingsProviders.detail.machineApiKey')}
                    subtitle={apiKeyActionsDisabled
                        ? t('settingsProviders.local.accountScopeMismatchDescription')
                        : connection.credential.boundMachineIds.includes(machineId)
                            ? t('settingsProvidersCollection.apiKeyMachineDescription')
                            : t('settingsProviders.detail.useAccountApiKey')}
                    subtitleLines={0}
                    showChevron={false}
                    rightElement={(
                        <ProviderSavedSecretControl
                            testID="provider-connection-machine-api-key"
                            saved={connection.credential.boundMachineIds.includes(machineId)}
                            disabled={apiKeyActionsDisabled}
                            onChoose={() => bindSecret('machine', machineId, 'apiKey')}
                        />
                    )}
                    rightElementOutsidePressable
                />
            ) : null}
        </>
    ) : null;

    const nameRow = (
        <SettingAnchor setting={PROVIDER_DETAIL_SETTINGS.settings.name}><ProviderFieldRow
            testID="provider-connection-name"
            title={t('settingsProviders.authoring.name')}
            value={nameDraft ?? presentation.title}
            placeholder={t('settingsProviders.authoring.namePlaceholder')}
            error={nameError}
            editable={!mutation.isPending('rename')}
            onChangeText={(value) => {
                setNameDraft(value);
                setNameError(null);
            }}
            onBlur={() => { void commitName(); }}
            onSubmitEditing={() => { void commitName(); }}
        /></SettingAnchor>
    );
    // A failed write from a control inside Advanced (account access, a machine grant) keeps its status, with
    // its retry or fresh-read action, right under that control rather than far above it.
    const mutationFailureKey = displayFailure?.error === mutation.error ? mutation.errorKey : null;
    const failureBesideKey = mutationFailureKey !== null
        && (mutationFailureKey === 'enable:account'
            ? availabilityVisible && (advancedShown || availabilityRepair)
            : !advancedShown ? false
            : machineSectionVisible && readableMachineRows.some((row) => `machine:${row.target.machineId}` === mutationFailureKey))
        ? mutationFailureKey
        : null;
    const accountAccessLabel = gateway ? t('settings.account') : t('settingsProviders.detail.accountAccess');
    const availabilitySection = availabilityVisible ? (
        <ItemGroup
            title={t('settingsProvidersCollection.availabilityTitle')}
            description={t('settingsProvidersCollection.availabilityDescription')}
        >
            <Item
                testID="provider-connection-account-access"
                title={accountAccessLabel}
                subtitle={accountGrantStale
                    ? t('settingsProviders.accountAccessStale')
                    : gateway ? undefined : t('settingsProviders.detail.accountAccessDescription')}
                subtitleLines={0}
                showChevron={false}
                rightElement={mutation.isPending('enable:account')
                    ? <ActivitySpinner size="small" />
                    : <Switch accessibilityLabel={accountAccessLabel} value={accountGrantValid}
                        onValueChange={(next) => void setAccountEnabled(next)} />}
                rightElementOutsidePressable
            />
            {failureBesideKey === 'enable:account' ? failureItems : null}
        </ItemGroup>
    ) : null;
    // Peer reachability is owner-originated evidence, never inferred from machine presence.
    const gatewayReachability: ProviderGatewayHubReachability = gatewayRuntime?.reachability ?? 'not_checked';
    const gatewayUnavailableMachineName = gatewayChosenMachine?.machine && !gatewayChosenMachine.machine.online
        ? gatewayChosenMachine.machine.displayName : null;
    const gatewayRunningMachineName = gatewayRuntime?.status === 'running'
        ? gatewayMachines.find((row) => row.machineId === gatewayHubMachineId)?.displayName ?? null : null;
    // The header meta says which subscriptions the gateway draws on (lab GW1).
    const gatewayServices = gateway ? [...new Set(gateway.declarations
        .filter((declaration) => gateway.saved.purposeBindingDefaults?.[declaration.purpose])
        .map((declaration) => resolveQualifiedConnectedServiceRegistryDisplayName(
            connectedServicesRegistry, declaration.service, t, localizePluginText,
        )))] : [];

    const header = (
        <>
            <PageHeader
                testID="provider-connection-header"
                alwaysShowTitle
                title={presentation.title}
                // The purpose names the page's whole scope; which families it serves is the header meta's fact.
                description={gateway ? t('settingsProvidersCollection.gateway.description') : undefined}
                // A gateway says "Experimental" once, in its Details section's What to know row.
                titleAccessory={connection.provenance === 'external' && !gateway ? (
                    <StatusPill
                        testID="provider-connection-experimental"
                        variant="neutral"
                        label={t('settingsProviders.compatibility.experimental')}
                        hideDot
                    />
                ) : undefined}
                leading={(
                    <PageHeaderMarkSlot>
                        <ProviderIcon contributionKey={connection.contributionKey} icon={resolveProviderConnectionIcon(connection, query.declarationContext)} size={24} color={theme.colors.text.secondary} />
                    </PageHeaderMarkSlot>
                )}
                meta={[
                    // A gateway leads with its known live state, or its saved service intent until checked.
                    // Its model count belongs to the Models row.
                    // A named connection says which provider it is; otherwise the line leads with what kind of
                    // provider this is (lab PD1 "Model provider · 2 models").
                    ...(!gateway && (presentation.subtitle || pickerSourceKind && pickerSourceKind !== 'custom') ? [{
                        key: 'provider',
                        text: presentation.subtitle || t(`settingsProviders.kind.${pickerSourceKind as Exclude<typeof pickerSourceKind, 'custom' | undefined>}`),
                    }] : []),
                    ...(gateway || catalogCount === null ? [] : [{
                        key: 'models',
                        text: t('settingsProvidersCollection.modelsShown', catalogCount),
                    }]),
                    ...(gatewayUnavailableMachineName ? [{
                        key: 'gateway-status',
                        testID: 'provider-gateway-status',
                        text: t('settingsProvidersCollection.gateway.statusUnavailable', { machine: gatewayUnavailableMachineName }),
                    }] : gateway ? [
                        // Its live custody as its machine reports it: running there, or idle until a session
                        // needs it. Until custody is reported, describe the saved service intent, never infer idle.
                        ...(connectionEnabled && gatewayRunningMachineName ? [{
                            key: 'gateway-status',
                            testID: 'provider-gateway-status',
                            text: t('settingsProvidersCollection.gateway.statusRunningOn', { machine: gatewayRunningMachineName }),
                        }] : connectionEnabled && gatewayRuntime?.status === 'idle' ? [{
                            key: 'gateway-status',
                            testID: 'provider-gateway-status',
                            text: t('settingsProvidersCollection.gateway.statusIdle'),
                        }] : !connectionEnabled ? [{
                            key: 'gateway-status',
                            testID: 'provider-gateway-status',
                            text: t('settingsProvidersCollection.gateway.statusOff'),
                        }] : [{
                            key: 'gateway-status',
                            testID: 'provider-gateway-status',
                            text: presentProviderGatewayServiceSummary({ enabled: connectionEnabled, services: joinList(gatewayServices) }),
                        }]),
                        // The header Test's outcome, as one fact beside the status.
                        ...(gatewayProbeDetail ? [{
                            key: 'gateway-probe',
                            testID: 'provider-connection-probe-result',
                            text: gatewayProbeDetail,
                            ...(probeFailed ? { icon: 'warning' as const } : {}),
                        }] : []),
                    ] : statusQuiet ? [] : [{
                        key: 'status',
                        testID: 'provider-connection-status',
                        text: t(PROVIDER_CONNECTION_STATUS_KEY[presentation.status]),
                    }]),
                ]}
                actions={(
                    <ProviderHeaderActions>
                        {/* A gateway has no per-machine section, so its Test sits in the header and runs where the
                            gateway runs (lab crProv/gw). */}
                        {gateway && connection.probeCapability !== 'none' ? (
                            <RoundButton
                                testID="provider-connection-test"
                                size="small"
                                display="secondary"
                                title={t('settingsProvidersCollection.test')}
                                accessibilityLabel={t('settingsProviders.detail.testConnection')}
                                loading={probeState === 'probing'}
                                disabled={!connectionEnabled || (!accountProbe
                                    && (gatewayUnavailableMachineName !== null || !selectedTargetServerMatchesActiveAccount))}
                                onPress={() => void runProbe(accountProbe ? undefined
                                    : { machineId: gatewayHubMachineId ?? machineId!, refresh: gatewayHubQuery.refresh })}
                            />
                        ) : null}
                        {/* Share is a header action, as on an account or a pool (lab crDetail). */}
                        {credentialShareSource && !headerActionsFold ? <CredentialShareButton testID="provider-connection-share" name={presentation.title}
                            source={credentialShareSource} /> : null}
                        {headerMachineId && connection.authorizationError?.code === 'provider_own_machine_required' ? null : <PageHeaderStateSwitch
                            testID="provider-connection-enabled"
                            label={headerMachineId ? t('settingsProvidersCollection.onMachine', { machine: selectedMachineName ?? headerMachineId })
                                : gatewayHeader ? t('settings.account') : t('settingsProvidersCollection.enabled')}
                            accessibilityHint={gatewayHeader || headerMachineId ? undefined : t('settingsProvidersCollection.enabledDescription')}
                            value={headerEnabled}
                            busy={headerMachineId ? (!headerEnabled && !machineGrantTargetReady) || mutation.isPending(`machine:${headerMachineId}`)
                                : mutation.isPending('enable:connection') || mutation.isPending('enable:account')}
                            onValueChange={(next) => {
                                if (headerMachineId) setHeaderMachineTurnedOff(next ? null : headerMachineKey);
                                void (headerMachineId ? setMachineEnabled(headerMachineId, next) : setConnectionEnabled(next));
                            }}
                        />}
                        <PageHeaderMenu testID="provider-connection-menu" actions={menuActions} />
                    </ProviderHeaderActions>
                )}
            />

            {failureItems && failureBesideKey === null ? <ItemGroup>{failureItems}</ItemGroup> : null}

            {gatewayUnavailableMachineName ? (
                <AttentionBanner
                    testID="provider-gateway-offline"
                    title={t('settingsProvidersCollection.gateway.offlineTitle', { machine: gatewayUnavailableMachineName })}
                    description={t('settingsProvidersCollection.gateway.offlineDescription', {
                        gateway: presentation.title,
                        machine: gatewayUnavailableMachineName,
                    })}
                />
            ) : null}

            {props.justConnected && !completionNoteDismissed && pickerVisibility
                && !pickerVisibility.shown && pickerVisibility.defaultReason === 'manyModels' ? (
                <AttentionBanner
                    testID="provider-connection-completion-note"
                    tone="neutral"
                    title={t('settingsProvidersCollection.connectedTitle', { provider: presentation.title })}
                    description={catalogCount === null
                        ? t('settingsProvidersCollection.connectedHiddenDescription', { provider: presentation.title })
                        : t('settingsProvidersCollection.connectedHiddenCountDescription', {
                            provider: presentation.title,
                            count: catalogCount.total,
                        })}
                    action={{
                        testID: 'provider-connection-completion-show',
                        label: t('settingsProvidersCollection.showInPickerAction'),
                        display: 'secondary',
                        onPress: () => {
                            pickerVisibility.setShown(true);
                            dismissCompletionNote();
                        },
                    }}
                    onDismiss={dismissCompletionNote}
                />
            ) : null}

            {duplicateMode ? <ProviderDuplicateDraft key={duplicateMode} mode={duplicateMode}
                initialName={t('settingsProviders.detail.copyName', { name: connection.displayName })}
                pending={mutation.isPending(`duplicate:${duplicateMode}`)}
                providerName={presentation.title}
                pendingApproval={mutationApproval}
                onCreate={(name, allowNavigation) => duplicate(duplicateMode, name, allowNavigation)} onCancel={discardDuplicate} /> : null}
            {gateway ? (
                <ProviderGatewaySections
                    key={connection.connectionId}
                    localizedTextPluginId={contributionAuthorPluginId}
                    declarations={gateway.declarations}
                    familyFacts={gatewayFamilyFacts}
                    slots={gatewaySlots}
                    onChangeSlot={changeGatewaySlot}
                    onConnectService={connectGatewayService}
                    placement={gateway.saved.gatewayPlacement}
                    machines={gatewayMachines}
                    computerMenu={gatewayComputerMenu}
                    reachability={gatewayReachability}
                    onChangePlacement={(gatewayPlacement) => changeGatewayConfiguration({ gatewayPlacement })}
                    helperModels={gateway.saved.roleModels}
                    modelRoles={gatewayModelRoles}
                    models={helperModels}
                    modelsLoading={models.loading}
                    onHelperMenuOpenChange={setHelperModelsOpen}
                    modelsError={models.error}
                    onChangeHelperModels={(roleModels) => changeGatewayConfiguration({ roleModels })}
                    disabled={!connectedAccountScopeMatchesTarget || query.loading || query.catalog === null}
                    // Read-only (another Account's machine) and not ready (still reading, or never read) say
                    // different things: only the first explains a limit the user cannot lift here.
                    disabledReason={!connectedAccountScopeMatchesTarget
                        ? t('settingsProviders.local.accountScopeMismatchDescription')
                        : query.loading
                            ? t('common.loading')
                            : query.catalog === null
                                ? t('common.unavailable')
                                : undefined}
                    nameRow={nameRow}
                    usedBy={<ConnectedServiceGatewayUsedBy connectionId={connection.connectionId} />}
                    pickerRows={(
                        <>
                            {pickerVisibility ? (
                                <ProviderPickerVisibilityRow
                                    providerName={presentation.title}
                                    visibility={pickerVisibility}
                                    description={pickerVisibility.defaultReason === 'manyModels'
                                        ? t('settingsProvidersCollection.gateway.showInPickerGateway')
                                        : undefined}
                                />
                            ) : null}
                            <Item
                                testID="provider-connection-models-row"
                                title={t('settingsProviders.detail.modelsTitle')}
                                detail={catalogCount !== null && catalogCount.total > 0
                                    ? t('settingsProvidersCollection.gateway.modelsAvailable', { count: catalogCount.total })
                                    : undefined}
                                onPress={openModels}
                            />
                        </>
                    )}
                />
            ) : (
            <ItemGroup
                title={t('settingsProvidersCollection.connectionTitle')}
                description={worksWhereLocalAddressIsReached
                    ? t('settingsProvidersCollection.connectionLocalDescription')
                    : t('settingsProvidersCollection.connectionDescription')}
            >
                {nameRow}
                {connection.credential ? (
                    <>
                        <Item
                            testID="provider-connection-account-api-key"
                            title={t('settingsProviders.authoring.apiKey')}
                            subtitle={apiKeyActionsDisabled
                                ? t('settingsProviders.local.accountScopeMismatchDescription')
                                : connection.credential.accountBound
                                    ? t('settingsProvidersCollection.apiKeySavedDescription')
                                    : t('settingsProviders.detail.apiKeyMissing')}
                            subtitleLines={0}
                            showChevron={false}
                            rightElement={(
                                <ProviderSavedSecretControl
                                    testID="provider-connection-account-api-key"
                                    saved={connection.credential.accountBound}
                                    disabled={apiKeyActionsDisabled}
                                    onChoose={() => bindSecret('account', machineId, 'apiKey')}
                                />
                            )}
                            rightElementOutsidePressable
                        />
                        {/* A second key the endpoint needs (Claude's own Anthropic key beside the gateway token). */}
                        {(connection.credential.additionalCredentials ?? []).map((slot) => (
                            <Item
                                key={slot.slotId}
                                testID={`provider-connection-account-key:${slot.slotId}`}
                                title={slot.label ? localizePluginText(contributionAuthorPluginId, slot.label) : t('settingsProviders.authoring.apiKey')}
                                subtitle={apiKeyActionsDisabled
                                    ? t('settingsProviders.local.accountScopeMismatchDescription')
                                    : slot.accountBound
                                        ? t('settingsProvidersCollection.apiKeySavedDescription')
                                        : t('settingsProviders.detail.apiKeyMissing')}
                                subtitleLines={0}
                                showChevron={false}
                                rightElement={(
                                    <ProviderSavedSecretControl
                                        testID={`provider-connection-account-key:${slot.slotId}`}
                                        saved={slot.accountBound}
                                        disabled={apiKeyActionsDisabled}
                                        onChoose={() => bindSecret('account', machineId, slot.slotId)}
                                    />
                                )}
                                rightElementOutsidePressable
                            />
                        ))}
                        {connection.credential.authorityDescription ? (
                            <Item
                                testID="provider-connection-key-authority"
                                mode="info"
                                title={t('settingsProvidersCollection.keyAuthorityTitle')}
                                subtitle={localizePluginText(contributionAuthorPluginId, connection.credential.authorityDescription)}
                                subtitleLines={0}
                            />
                        ) : null}
                        {keyUrl && !keySaved ? <ProviderExternalLinkItem kind="getApiKey" url={keyUrl} /> : null}
                    </>
                ) : null}
                {accountProbe ? connectionTestRow : null}
                <Item
                    testID="provider-connection-models-row"
                    title={t('settingsProviders.detail.modelsTitle')}
                    detail={catalogCount !== null && catalogCount.total > 0
                        ? t('settingsProvidersCollection.modelsShownCount', { count: catalogCount.shown })
                        : undefined}
                    onPress={openModels}
                />
                {pickerVisibility ? (
                    <ProviderPickerVisibilityRow providerName={presentation.title} visibility={pickerVisibility} />
                ) : null}
            </ItemGroup>
            )}

            {usageSources.length > 0 ? (
                <ProviderConnectionUsageSection
                    connectionId={connection.connectionId}
                    {...providerConnectionUsageAuthority({ sources: usageSources, connection: storedConnection,
                        declaration: usageDeclaration, machineId, grants: query.catalog,
                        secretBindings: readOwnRecordValue(query.catalog?.secretBindingsByConnectionId, connection.connectionId) })}
                    providerName={presentation.title}
                    websiteUrl={websiteUrl}
                    serverId={serverId}
                    scope={addressedScope}
                    sources={usageSources}
                    active={focused}
                    onChooseBillingKey={apiKeyActionsDisabled ? null : chooseBillingKey}
                    keyUrl={keyUrl}
                    onChooseApiKey={apiKeyActionsDisabled || !connection.credential ? null : chooseApiKey}
                    localizeText={localizeContributionText}
                />
            ) : null}

            {/* A gateway's machine is chosen in Runs on; it has no per-machine test, key or runtime here. */}
            {gateway || gatewayArriving ? null : machineSection(onThisComputerRows)}
        </>
    );
    const footer = (
        <>
            {showManagedSection ? (
                <ItemGroup title={t('settingsProvidersCollection.managedTitle')}>
                    <Item
                        testID="provider-connection-managed-subscription-policy"
                        mode="info"
                        title={t('settingsProviders.local.subscriptionPolicyTitle')}
                        subtitle={t('settingsProviders.local.subscriptionPolicyDescription')}
                        subtitleLines={0}
                    />
                    {managedDeployment?.effects ? (
                        <>
                            <Item
                                testID="provider-connection-managed-implementation"
                                mode="info"
                                title={connection.providerName}
                                subtitle={[
                                    t('settingsProviders.local.startedByHappier'),
                                    managedTargetMachineName ?? t('common.unavailable'),
                                ].join(' · ')}
                            />
                            <Item
                                testID="provider-connection-managed-protocols"
                                mode="info"
                                title={t('settingsProviders.authoring.protocolTitle')}
                                subtitle={managedDeployment.effects.protocols.join(' · ')}
                            />
                            {managedDeployment.effects.connectedAccountPurposes.map((purpose) => (
                                <Item
                                    key={`${purpose.service.pluginId}/${purpose.service.localId}/${purpose.purpose}`}
                                    testID={`provider-connection-managed-purpose:${purpose.purpose}`}
                                    mode="info"
                                    title={(purpose.title
                                        ? localizePluginText(contributionAuthorPluginId, purpose.title)
                                        : '') || resolveQualifiedConnectedServiceRegistryDisplayName(
                                        connectedServicesRegistry, purpose.service, t, localizePluginText,
                                    )}
                                    subtitle={connectedAccountScopeMatchesTarget
                                        ? resolveConnectedAccountPurposeTargetDisplay({
                                            target: purpose.target,
                                            accounts: profile.connectedAccountsV4 ?? [],
                                            groups: profile.connectedAccountGroupsV4 ?? [],
                                            labelsByKey,
                                            serviceTitle: resolveQualifiedConnectedServiceRegistryDisplayName(
                                                connectedServicesRegistry,
                                                purpose.service,
                                                t,
                                                localizePluginText,
                                            ),
                                            sourceNegotiation: connectedAccountUiNegotiation,
                                            presentIdentity: present,
                                        })
                                        // The binding belongs to another server's Account; this
                                        // Account's labels would name a different connected account.
                                        : t('common.unavailable')}
                                />
                            ))}
                        </>
                    ) : managedDeployment ? (
                        <Item
                            testID="provider-connection-managed-unavailable"
                            mode="info"
                            title={connection.providerName}
                            subtitle={connection.sourceStatus === 'unavailable'
                                ? t('settingsProviders.status.sourceUnavailable')
                                : t('settingsProviders.status.needsAttention')}
                        />
                    ) : null}
                    {managedLocalOption && !connectedAccountScopeMatchesTarget ? (
                        <Item
                            testID="provider-connection-managed-account-scope"
                            mode="info"
                            title={t('settingsProviders.local.accountScopeMismatchTitle')}
                            subtitle={t('settingsProviders.local.accountScopeMismatchDescription')}
                        />
                    ) : null}
                    {managedLocalOption && connectedAccountScopeMatchesTarget && !managedPurposeDraft ? (
                        <Item
                            testID="provider-connection-managed-configure"
                            title={managedDeployment
                                ? t('settingsProviders.local.editManagedDefaults')
                                : t('settingsProviders.local.configureManaged')}
                            subtitle={managedDeployment
                                ? t('settingsProviders.local.editManagedDefaultsDescription')
                                : t('settingsProviders.local.configureManagedDescription')}
                            subtitleLines={0}
                            loading={mutation.isPending('deployment:managedLocal')}
                            onPress={beginManagedPurposeConfiguration}
                        />
                    ) : null}
                    {managedLocalOption && connectedAccountScopeMatchesTarget && managedPurposeDraft ? (
                        <>
                            {managedLocalOption.connectedAccountPurposes.map((declaration) => (
                                <ConnectedAccountPurposeTargetChooser
                                    key={`${declaration.service.pluginId}/${declaration.service.localId}/${declaration.purpose}`}
                                    testID={`provider-connection-managed-purpose-chooser:${declaration.purpose}`}
                                    localizedTextPluginId={contributionAuthorPluginId}
                                    declaration={declaration}
                                    acceptsBorrowedAccounts
                                    value={managedPurposeDraft.targets[declaration.purpose] ?? null}
                                    onChange={(target) => updateManagedPurposeDraftTarget(declaration.purpose, target)}
                                    onReload={reloadManagedPurposeTargets}
                                    reloadSubtitle={t(PROVIDER_CONNECTION_STATUS_KEY[presentation.status])}
                                />
                            ))}
                            <SectionContentRow testID="provider-connection-managed-purpose-actions">
                                <View style={styles.formActions}>
                                    <RoundButton
                                        testID="provider-connection-managed-purpose-save"
                                        size="small"
                                        title={t('common.save')}
                                        loading={mutation.isPending('deployment:managedLocal')}
                                        onPress={() => void saveManagedPurposeConfiguration()}
                                    />
                                    <RoundButton
                                        testID="provider-connection-managed-purpose-cancel"
                                        size="small"
                                        display="secondary"
                                        title={t('common.cancel')}
                                        onPress={() => setManagedPurposeDraft(null)}
                                    />
                                </View>
                            </SectionContentRow>
                        </>
                    ) : null}
                    {managedDeployment ? (
                        <Item
                            testID="provider-connection-managed-use-external"
                            title={t('settingsProviders.local.useExternal')}
                            subtitle={t('settingsProviders.local.useExternalDescription')}
                            subtitleLines={0}
                            loading={mutation.isPending('deployment:external')}
                            onPress={() => void useExternalDeployment()}
                        />
                    ) : null}
                </ItemGroup>
            ) : null}

            <ProviderCompatibilitySection summaries={connection.compatibility} />

            {availabilityRepair ? availabilitySection : null}
            {advancedAvailable ? (
                <ItemGroup>
                    <Item
                        testID="provider-connection-advanced"
                        title={t('settingsProviders.detail.advancedTitle')}
                        subtitle={advancedRepairError && !availabilityRepair ? t(presentProviderError(advancedRepairError).descriptionKey)
                            : advancedShown ? undefined : gateway ? t('settingsProvidersCollection.availabilityDescription')
                                : t('settingsProvidersCollection.advancedSummary')}
                        accessibilityExpanded={advancedShown}
                        onPress={advancedNeedsAttention && !availabilityRepair ? undefined : toggleAdvanced}
                    />
                </ItemGroup>
            ) : null}
            {advancedShown ? (
                <>
                    {availabilityRepair ? null : availabilitySection}

                    {machineSectionVisible ? (
                        <ItemGroup title={t('settingsProviders.detail.machinesTitle')} description={t('settingsProviders.detail.machinesFooter')}>
                            {readableMachineRows.map((row) => {
                                const rowKey = providerSettingsMachineRowKey(row.target);
                                const rowMachineId = row.target.machineId;
                                const selected = rowMachineId === selectedMachineId;
                                const machineViewState = machineViews.byTargetKey[rowKey];
                                const machineView = machineViewState?.connection ?? null;
                                const granted = machineViewState?.status === 'success'
                                    && machineView?.grants.machineState === 'valid';
                                // On or off for all machines together (a public address, a gateway that is on for the Account): no switch of its own here.
                                const gatewayOnForAccount = gateway !== null && machineView?.grants.accountState === 'valid';
                                const sharedAccess = (machineView?.scope === 'account' || gatewayOnForAccount)
                                    && machineView?.authorizationError?.code !== 'provider_not_enabled_on_machine'
                                    ? machineView?.authorized || gatewayOnForAccount ? t('settingsProviders.detail.onForAllMachines') : t('common.off') : undefined;
                                const machineEndpoint = machineView?.endpoints
                                    .flatMap((endpoint) => endpoint.baseUrl ? [endpoint.baseUrl] : [])
                                    .join(' · ');
                                const machineError = machineViewState?.status === 'error' ? machineViewState.error : null;
                                // This gateway can't run there whatever the person answers, so the row says why and asks nothing.
                                const cannotRunHere = machineView?.authorizationError?.code === 'provider_own_machine_required';
                                const machineErrorPresentation = presentProviderError(cannotRunHere ? machineView?.authorizationError : machineError);
                                return (
                                    <React.Fragment key={rowKey}>
                                        <Item
                                            title={row.displayName}
                                            subtitle={machineError || cannotRunHere
                                                ? t(machineErrorPresentation.descriptionKey)
                                                : machineViewState?.status === 'loading'
                                                    ? t('common.loading')
                                                    : machineEndpoint || (selected
                                                        ? t('settingsProviders.detail.currentMachine')
                                                        : t('settingsProviders.detail.selectMachineToManage'))}
                                            detail={sharedAccess}
                                            rightElement={!selected || sharedAccess || cannotRunHere ? undefined : mutation.isPending(`machine:${rowMachineId}`)
                                                || (!granted && !machineGrantTargetReady)
                                                || machineViewState?.status === 'loading'
                                                ? <ActivitySpinner size="small" />
                                                : <Switch
                                                    accessibilityLabel={row.displayName}
                                                    disabled={machineViewState?.status !== 'success' || machineView === null}
                                                    value={granted}
                                                    onValueChange={(next) => void setMachineEnabled(rowMachineId, next)}
                                                />}
                                            rightElementOutsidePressable
                                            showChevron={!selected}
                                            onPress={!selected ? () => machineChoices.selectTarget(row.target) : undefined}
                                        />
                                        {machineError ? (
                                            <ProviderErrorItems
                                                error={machineError}
                                                layout="inline"
                                                retry={() => machineViews.refresh(row.target)}
                                                enableOnMachine={machineError.action === 'enable_on_machine'
                                                    ? () => setMachineEnabled(rowMachineId, true)
                                                    : undefined}
                                            />
                                        ) : null}
                                        {failureBesideKey === `machine:${rowMachineId}` ? failureItems : null}
                                    </React.Fragment>
                                );
                            })}
                        </ItemGroup>
                    ) : null}

                    {teamsSharingAvailable && serverId && (!gateway || advancedNeedsAttention) ? (
                        <SharedWithTeamsForSource
                            serverId={serverId}
                            source={{ v: 1, kind: 'provider_connection', connectionId: connection.connectionId }}
                        />
                    ) : null}

                    {!gateway || advancedNeedsAttention ? <ProviderEndpointOverridesSection
                        endpoints={endpointConfiguration.endpoints}
                        machineSelected={machineId !== null}
                        keySaved={connection !== null && hasSavedProviderConnectionKeyV1(connection)}
                        onSetOverride={setEndpointOverride}
                        onSetHeaders={(input) => { void endpointConfiguration.patch(input); }}
                        localizeText={(value) => localizePluginText(contributionAuthorPluginId, value)}
                    /> : null}
                </>
            ) : null}
        </>
    );

    return (
        // A gateway's page sits in the Connected services column beside account and pool details, at their width.
        <ItemList testID="provider-connection-detail" pageColumn={gateway ? 'wide' : undefined}>
            {header}
            {footer}
        </ItemList>
    );
});

const NO_GATEWAY_SLOTS = Object.freeze({});
const NO_USAGE_SOURCES: readonly ProviderUsageSourceV1[] = Object.freeze([]);

const stylesheet = StyleSheet.create(() => ({
    formActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
}));
