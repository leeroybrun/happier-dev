import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { GITHUB_CHANNEL_APP_CONNECTED_ACCOUNT_MODE_ID } from '@happier-dev/protocol/identity/githubApps';
import { GITHUB_CONNECTED_ACCOUNT_SERVICE } from '@happier-dev/plugin-sdk/connected-accounts';
import { resolveConnectedAccountAccessMode } from '@/components/settings/connectedServices/model/resolveConnectedAccountAccessMode';
import * as React from 'react';
import { Redirect, useLocalSearchParams, useNavigation } from '@/components/appShell/workspace/destinationRoute';
import { allSignals, followSignal, useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { readHostActivelyViewed, subscribeToHostActivelyViewed } from '@/utils/runtime/useHostActivelyViewed';

import type {
    BuiltInLegacyConnectedAccountOperation} from '@happier-dev/protocol/connect/generatedBuiltInLegacyConnectedAccountCompatibility';
import {
    buildConnectedAccountListDescriptionCommand,
    type ConnectedAccountPeerOperationTransport,
} from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';
import type {
    PluginConnectedAccountAuthenticationModeV2} from '@happier-dev/protocol/connect/plugin-connected-account-authentication-v2';
import type {
    QualifiedConnectedAccountRef,
} from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import { sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { presentQualifiedConnectedAccountTarget } from '@/sync/domains/connectedServices/qualifiedConnectedAccountTargetPresentation';
import { useConnectedAccountIdentityPrivacy } from '@/hooks/ui/useConnectedAccountIdentityPrivacy';
import { BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID } from '@happier-dev/protocol/connect/generatedBuiltInLegacyConnectedAccountCompatibility';
import { ConnectedServiceIdSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/connect/configurationActionsV1';
import type { ManagedResourceDispositionV1 } from '@happier-dev/protocol/machines/managed/managedDependencyV1';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { ConnectedAccountActionApprovalNotice } from '../ConnectedAccountActionApprovalNotice';
import { ConnectedServicesSettingsView } from '../ConnectedServicesSettingsView';

import {
    useProjectedPluginLocalizedTextResolver,
    useProjectedConnectedServicesRegistry,
} from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { MachineAdministrationTargetSelector, type MachineAdministrationTargetSelectorProps } from '@/components/settings/machines/MachineAdministrationTargetSelector';
import { readConnectedAccountHomeOAuthClientState, startsConnectedAccountSignInOnHome, usesConnectedAccountHomeOAuthClient } from '@/sync/domains/connectedServices/connectedAccountHomeOAuthClient';
import { BROWSER_SIGN_IN_MACHINE_RECONNECTING, readConnectedAccountSignInMachineSupport, SIGN_IN_MACHINE_RESTRICTED } from '@/sync/domains/connectedServices/connectedAccountBrowserSignInMachineSupport';
import { presentMachineAddSheet } from '@/components/machines/add/presentMachineAddSheet';
import { isMachineAdministrationCandidateSelectable, machineAdministrationTargetsEqual } from '@/sync/domains/machines/administration/targetSelection';
import { reviewManagedResourceRemoval } from '@/components/settings/machines/managed/reviewManagedResourceRemoval';
import { useMachinePresetsUsingAccount } from '@/components/settings/machines/managed/useMachinePresetsUsingAccount';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { MachineScopedSection } from '@/components/settings/machines/MachineScopedSection';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { useActiveServerSnapshot } from '@/hooks/server/useActiveServerSnapshot';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { useQualifiedConnectedAccountGroups } from '@/hooks/server/connectedServices/useQualifiedConnectedAccountGroups';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { useServerFeaturesSnapshotForServerId } from '@/sync/domains/features/featureDecisionRuntime';
import { useConnectedAccountHomeFeatures } from '@/hooks/server/connectedServices/useConnectedAccountHomeFeatures';
import { resolveConnectedAccountOAuthCallbackUrlV1 } from '@happier-dev/protocol/connect/oauthAuthorizationResponse';
import type { PluginDiagnosticDataV1 } from '@happier-dev/protocol/daemon/pluginContributionIntrospection';
import { Modal } from '@/modal';
import { getPreferredLanguage, t } from '@/text';
import {
    readConnectedAccountAddRequest,
    readConnectedAccountConfigureRequest,
    CONNECTED_ACCOUNTS_SETTINGS_ROUTE,
    resolveQualifiedConnectedAccountSettingsRoute,
} from '@/sync/domains/connectedServices/connectedAccountSettingsRoute';
import {
    resolveConnectedAccountModeTitle,
    resolveConnectedAccountSetupMethodDescription,
    resolveConnectedAccountSetupMethodIcon,
    resolveConnectedAccountSetupMethodSwitchLabels,
    resolveConnectedAccountSetupMethodTitle,
} from '../model/resolveConnectedAccountModeTitle';
import { ConnectedAccountFormSection } from './ConnectedAccountFormSection';
import { MACHINE_ADMINISTRATION_SELECTION_KEYS_V1 } from '@/sync/domains/machines/administration/selectionPreferences';
import {
    useMachineAdministrationTargetSelection,
    type MachineAdministrationTargetSelectionV1,
} from '@/sync/domains/machines/administration/useTargetSelection';
import {
    isQualifiedConnectedAccountLegacyOperationSupported,
    type QualifiedConnectedAccountUiPeerTransport,
} from '@/sync/domains/connectedServices/qualifiedConnectedAccountUiSource';
import {
    resolveQualifiedConnectedAccountLabel,
} from '@/sync/domains/connectedServices/connectedServiceProfilePreferences';
import type { ConnectedAccountServiceConfigurationStatusByModeId } from '@/sync/domains/connectedServices/configurationReadiness';
import {
    runConnectedAccountAuthenticationAction,
    listPendingConnectedAccountAuthenticationActions,
    runConnectedAccountControlCommand,
    type ConnectedAccountAttemptResponse,
    type ConnectedAccountConfigurationTarget,
    type ConnectedAccountDaemonControlResponse,
} from '@/sync/ops/connectedAccounts/connectedAccountDaemon';
import {
    useActiveServerAccountScope,
    useProfile,
} from '@/sync/store/hooks';
import { selectConnectedMetadataLabels, useConnectedMetadataCatalog } from '@/hooks/server/connectedServices/useConnectedMetadataCatalog';
import {
    captureActiveServerAccountScopeCurrentness,
} from '@/sync/domains/scope/activeServerAccountScope';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { subscribeToConnectedAccountOAuthSettlement } from '@/sync/ops/connectedAccounts/connectedAccountOAuthCallback';

import {
    readConnectedServiceSettingsErrorCode,
    readConnectedServiceSettingsErrorDetailsCode,
    readConnectedServiceSettingsErrorDiagnostic,
    readConnectedServiceSettingsErrorRequestId,
    readConnectedAccountOAuthDenialReason,
    resolveConnectedServiceSettingsErrorMessage,
    readAlreadyConnectedAccountId, resolveConnectedServiceSettingsErrorRecovery,
} from '../connectedServiceSettingsErrors';
import { ConnectedAccountConfigurationForm, displayedConnectedAccountConfigurationFields, type ConnectedAccountConfigurationSubmission } from './ConnectedAccountConfigurationForm';
import { ConnectedAccountDeviceForm } from './ConnectedAccountDeviceForm';
import { ConnectedAccountManualForm } from './ConnectedAccountManualForm';
import { ConnectedAccountOAuthForm } from './ConnectedAccountOAuthForm';
import { ConnectedAccountSetupStepCue, type ConnectedAccountSetupStep } from './ConnectedAccountSetupStepCue';
import { useConnectedAccountSetupCompletion, type ConnectedAccountSetupFacts } from './useConnectedAccountSetupCompletion';
import { useConnectedAccountServiceDescription } from './useConnectedAccountServiceDescription';
import {
    ConnectedAccountServiceContent,
    type ConnectedAccountServiceProfile,
} from './ConnectedAccountServiceContent';
import { resolveProjectedLocalizedText } from '@/components/plugins/surfaces/resolvePluginDisplayString';
import { SettingsPageHeader } from '@/components/settings/shell/SettingsPageHeader';
import { resolveConnectedServiceRegistryEntryDisplayName } from '../model/resolveConnectedServiceDisplayName';
import { ConnectedServiceMark } from '../ConnectedServiceMark';
import { getConnectedAccountAuthentication, readConnectedServiceDeclaredCapabilities, type ConnectedServiceRegistrySnapshot } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { CONNECTED_ACCOUNT_CONNECTION_TEST_CAPABILITY, isAccountDirectConnectedAccountModeV1, listConnectedAccountSecretCredentialKeysV1 } from '@happier-dev/protocol/connect/plugin-connected-account-authentication-v2';
import { resolveAccountDirectSaveTarget } from './accountDirectSaveTarget';
import { randomUUID } from '@/platform/randomUUID';
import { filterConnectedAccountSetupModesByKind, rankConnectedAccountSetupModes, resolveConnectedAccountLeadModeId, resolveConnectedAccountSetupMode } from '../setup/rankConnectedAccountSetupModes';
import { ConnectedServiceBrowserHandoff, ConnectedServiceSetupFlowActions, ConnectedServiceSetupFlowBody } from '../setup/ConnectedServiceSetupFlowBody';
import { ConnectedAccountMachineInstallation } from '../setup/ConnectedAccountMachineInstallation';
import { presentConnectSheet } from '../setup/ConnectedServiceSetupModal';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { getMachineSentenceName } from '@/utils/sessions/machineDisplayNames';
import type { ConnectedServiceCredentialKind } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import type { PluginJsonValueV2 } from '@happier-dev/protocol/plugins/contributions/jsonSchema';
import {
    type PluginLocalizedTextResolver,
} from '@/sync/domains/plugins/ui/i18n';

type ServiceDescription = Extract<
    ConnectedAccountDaemonControlResponse,
    { status: 'described' }
>;
type ConfigurationDescription = ReturnType<typeof CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.get']['parse']>;
type PendingIntent =
    | Readonly<{
        kind: 'connect';
        service: QualifiedConnectedAccountRef['service'];
        modeId: string;
    }>
    | Readonly<{
        kind: 'reconnect';
        account: QualifiedConnectedAccountRef;
    }>;

function resolveManualReconnectMethods(
    authentication: ReturnType<typeof getConnectedAccountAuthentication>,
    savedModeId: string | null | undefined,
) {
    const savedManualMode = authentication?.modes.find(mode => mode.id === savedModeId);
    if (savedManualMode?.kind !== 'manual') return null;
    const defaultReconnectMode = authentication?.modes.find(mode => mode.id === authentication.defaultModeId);
    return defaultReconnectMode?.kind === 'oauthAuthorizationCode' ? { savedManualMode, defaultReconnectMode } : null;
}

function asStringParam(value: unknown): string {
    if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0].trim() : '';
    return typeof value === 'string' ? value.trim() : '';
}

function isTerminalAttempt(response: ConnectedAccountAttemptResponse): boolean {
    return response.status === 'connected'
        || response.status === 'cancelled'
        || response.status === 'rejected'
        || response.status === 'unavailable'
        || response.status === 'conflict';
}

function readControlFailureCode(
    response: ConnectedAccountDaemonControlResponse,
    fallback: string,
): string {
    return response.status === 'conflict' || response.status === 'unavailable'
        ? response.code
        : fallback;
}

function readLegacyAuthenticationModeId(
    mapping: Readonly<Partial<Record<'oauth' | 'token', string>>>,
    kind: 'oauth' | 'token',
): string | null {
    return mapping[kind] ?? null;
}

function projectDaemonPeerTransport(
    transport: ConnectedAccountPeerOperationTransport,
): QualifiedConnectedAccountUiPeerTransport {
    return transport.kind === 'v4'
        ? { protocol: 'v4' }
        : {
            protocol: 'legacy',
            peerClass: transport.peerClass === 'exact_v0_2_1'
                ? 'exact-v0.2.1'
                : 'revisioned-v2-v3',
            legacyServiceId: transport.serviceId,
        };
}

function createLinkedAbortController(parentSignal: AbortSignal): Readonly<{
    signal: AbortSignal;
    dispose(): void;
}> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (parentSignal.aborted) {
        abort();
    } else {
        parentSignal.addEventListener('abort', abort, { once: true });
    }
    return {
        signal: controller.signal,
        dispose(): void {
            parentSignal.removeEventListener('abort', abort);
            controller.abort();
        },
    };
}

function useConnectedAccountControllerLifetime(operationAbortControllerRef?: React.RefObject<AbortController | null>) {
    const activeControllerRef = React.useRef(true);
    const accountLifetime = React.useMemo(
        () => captureActiveServerAccountScopeCurrentness(),
        [],
    );
    const accountAbortLifetime = React.useMemo(() => ({ controller: new AbortController() }), []);
    const getAccountSignal = React.useCallback(() => accountAbortLifetime.controller.signal, [accountAbortLifetime]);
    const isAccountControllerCurrent = React.useCallback(() => (
        'scope' in accountLifetime
        && activeControllerRef.current
        && !getAccountSignal().aborted
        && accountLifetime.isCurrent()
    ), [accountLifetime, getAccountSignal]);
    const assertCapturedAccountCurrent = React.useCallback(() => {
        if (!accountLifetime.isCurrent()) throw Object.assign(new Error('scope-retired'), { code: 'scope-retired' });
    }, [accountLifetime]);
    React.useEffect(() => {
        // A replay renews this mounted view's interest, never a retired Account.
        if (accountAbortLifetime.controller.signal.aborted) accountAbortLifetime.controller = new AbortController();
        const controller = accountAbortLifetime.controller;
        activeControllerRef.current = true;
        const registration = accountLifetime.onRetire(() => {
            activeControllerRef.current = false;
            controller.abort();
            operationAbortControllerRef?.current?.abort();
        });
        return () => {
            activeControllerRef.current = false;
            registration.dispose();
            controller.abort();
            operationAbortControllerRef?.current?.abort();
        };
    }, [accountAbortLifetime, accountLifetime, operationAbortControllerRef]);
    return { accountLifetime, getAccountSignal, isAccountControllerCurrent, assertCapturedAccountCurrent };
}

type ServiceConfigurationObservation = Readonly<{
    description: ServiceDescription;
    statuses: ConnectedAccountServiceConfigurationStatusByModeId;
}>;
const emptyServiceConfigurationStatuses: ConnectedAccountServiceConfigurationStatusByModeId = Object.freeze({});

type ConnectedAccountServiceControllerProps = Readonly<{
    params: ReturnType<typeof useLocalSearchParams>;
    connectedServicesRegistry:
        ReturnType<typeof useProjectedConnectedServicesRegistry>;
    activeServer: ReturnType<typeof useActiveServerSnapshot>;
    targetSelection: MachineAdministrationTargetSelectionV1;
    onMachineRequirementChange?: (required: boolean, availability?: MachineAdministrationTargetSelectorProps['resolveCandidateAvailability']) => void;
    localizePluginText: PluginLocalizedTextResolver;
    navigation: unknown;
    /**
     * Host the sign-in in a setup panel (the in-place Connect panel, its modal twin) instead of the
     * service page: the panel shows only the selected way and its Ready action or running flow,
     * and reports the connected account. Device codes require explicit intent.
     */
    panel?: ConnectedAccountSetupPanelIntent;
    serviceFacts?: Readonly<{
        description: ReturnType<typeof useConnectedAccountServiceDescription>;
        configuration: ServiceConfigurationObservation | null;
        setConfiguration: React.Dispatch<React.SetStateAction<ServiceConfigurationObservation | null>>;
    }>;
}>;

/** What a setup panel asks the controller for, and how it hears back. */
export type ConnectedAccountSetupPanelIntent = Readonly<{
    intent: Readonly<{ kind: 'add' }> | Readonly<{ kind: 'reconnect'; accountId: string; repair?: 'configuration' }>;
    onConnected: (account: QualifiedConnectedAccountRef, facts?: ConnectedAccountSetupFacts) => void;
    modeId?: string | null;
    /**
     * `declaredDefault`: a use no agent signs in for (a repository's previews) leads with the service's declared default
     * method instead of the agent sign-in ranking.
     */
    methodOrder?: 'declaredDefault';
    /** The credentials the caller's use accepts; a new sign-in offers only the methods that make one. */
    credentialKinds?: readonly ConnectedServiceCredentialKind[];
    onModeChange?: (modeId: string) => void;
    /** The registered selected mode, not its display kind, decides Machine demand. */
    onMachineRequirementChange?: (required: boolean, availability?: MachineAdministrationTargetSelectorProps['resolveCandidateAvailability']) => void;
    /** Cancel was pressed: the sign-in has already left; the panel steps back or closes. */
    onCancel?: () => void;
    /**
     * Set by a host that draws the sign-in's Machine in the body (the Connect sheet): the flow names it as a field
     * under its steps. `disabled`: the host's request fixed the Machine.
     */
    machineField?: Readonly<{ disabled: boolean }>;
}>;

const ConnectedAccountServiceController = React.memo(
    function ConnectedAccountServiceController(
        controllerProps: ConnectedAccountServiceControllerProps,
    ) {
    const {
        params,
        connectedServicesRegistry,
        activeServer,
        targetSelection,
        navigation,
    } = controllerProps;
    const locale = getPreferredLanguage();
    const profile = useProfile(profile => ({
        id: profile.id,
        connectedAccountsV4: profile.connectedAccountsV4,
        connectedAccountGroupsV4: profile.connectedAccountGroupsV4,
        connectedServicesV2: profile.connectedServicesV2,
    }), ['id', 'connectedAccountsV4', 'connectedAccountGroupsV4', 'connectedServicesV2']);
    const activeServerId = asStringParam(activeServer.serverId);
    const activeServerGeneration = activeServer.generation;
    const nativeSetup = controllerProps.panel !== undefined;
    const route = React.useMemo(
        () => resolveQualifiedConnectedAccountSettingsRoute(
            {
                pluginId: params.pluginId,
                localId: params.localId,
                serviceId: params.serviceId,
                accountId: params.accountId,
                groupId: params.groupId,
                newPool: params.newPool,
                serverId: params.serverId,
                machineId: params.machineId,
            },
            connectedServicesRegistry.entries,
            nativeSetup ? 'nativeSetup' : undefined,
        ),
        [
            connectedServicesRegistry.entries,
            nativeSetup,
            params.localId,
            params.pluginId,
            params.serviceId,
            params.accountId,
            params.groupId,
            params.newPool,
            params.serverId,
            params.machineId,
        ],
    );
    const serverId = activeServerId;
    const teamCredentialResourcesEnabled = useFeatureEnabled('teams.credentialResources', {
        scopeKind: 'spawn',
        serverId,
    });
    const expectedActiveServer = React.useMemo(
        () => serverId === activeServerId
            ? {
                serverId,
                generation: activeServerGeneration,
            }
            : null,
        [activeServerGeneration, activeServerId, serverId],
    );
    const servicePluginId = route?.service.pluginId ?? '';
    const serviceLocalId = route?.service.localId ?? '';
    const service = React.useMemo(
        () => servicePluginId && serviceLocalId
            ? Object.freeze({
                pluginId: servicePluginId,
                localId: serviceLocalId,
            })
            : null,
        [serviceLocalId, servicePluginId],
    );
    const registryEntry = route?.entry ?? null;
    const serviceId = registryEntry?.serviceId ?? '';
    const localizeServiceText = React.useCallback(
        (value: Parameters<typeof resolveProjectedLocalizedText>[0]) => (
            servicePluginId ? controllerProps.localizePluginText(servicePluginId, value) : ''
        ),
        [controllerProps.localizePluginText, servicePluginId],
    );
    const parsedLegacyServiceId = ConnectedServiceIdSchema.safeParse(
        route?.legacyServiceId,
    );
    const legacyServiceId = parsedLegacyServiceId.success
        ? parsedLegacyServiceId.data
        : null;
    const exactRoute = route !== null;

    const [describedOperation, setDescribedOperation] = React.useState<Readonly<{
        description: ServiceDescription; signal: AbortSignal;
    }> | null>(null);
    const [localServiceConfiguration, setLocalServiceConfiguration] = React.useState<ServiceConfigurationObservation | null>(null);
    const [attempt, setAttempt] = React.useState<ConnectedAccountAttemptResponse | null>(null);
    // Pending replies omit the already issued code. Keep only that display projection for the
    // same attempt; the daemon response remains the lifecycle authority.
    const deviceCodeRef = React.useRef<Extract<ConnectedAccountAttemptResponse, { status: 'awaitingDeviceAuthorization' }> | null>(null);
    // Keep the submitted values in this flow while a refusal replaces the editor.
    // Only the queued phase owes a credential submission when its attempt becomes ready.
    const submittedManualDraftRef = React.useRef<Readonly<Parameters<React.ComponentProps<typeof ConnectedAccountManualForm>['onSubmit']>[0] & {
        selectedTarget: MachineAdministrationTargetSelectionV1['selectedTarget'];
        queued: boolean;
        descriptorFields: React.ComponentProps<typeof ConnectedAccountManualForm>['fields'];
    }> | null>(null);
    // A pressed Connect shows in progress while its draft waits for the service description or target.
    const [manualDraftQueued, setManualDraftQueued] = React.useState(false);
    const setSubmittedManualDraft = React.useCallback((draft: typeof submittedManualDraftRef.current) => {
        submittedManualDraftRef.current = draft;
        setManualDraftQueued(draft?.queued === true);
    }, []);
    const [configuration, setConfiguration] = React.useState<ConfigurationDescription | null>(null);
    const [
        configurationContinuationAttemptId,
        setConfigurationContinuationAttemptId,
    ] = React.useState<string | null>(null);
    const [pendingIntent, setPendingIntent] = React.useState<PendingIntent | null>(null);
    // The settings step of this add/reconnect flow was saved, so signing in is its second step.
    const [settingsStepSaved, setSettingsStepSaved] = React.useState(false);
    // The person submitted one settings-and-key draft: it stays on screen with their values through
    // its save, its sign-in and a failure, so a retry never asks them to type it again.
    const [combinedDraftSubmitted, setCombinedDraftSubmitted] = React.useState(false);
    const [chosenModeId, setActiveModeId] = React.useState<string | null>(controllerProps.panel?.modeId ?? null);
    const githubService = service?.pluginId === GITHUB_CONNECTED_ACCOUNT_SERVICE.pluginId
        && service.localId === GITHUB_CONNECTED_ACCOUNT_SERVICE.localId;
    const githubAppEnabled = useFeatureEnabled(githubService ? 'plugins.githubChannelsApp' : null, {
        scopeKind: 'spawn', serverId,
    });
    const panelIntent = controllerProps.panel?.intent ?? null;
    const configurationRepair = panelIntent?.kind === 'reconnect' && panelIntent.repair === 'configuration';
    const serviceDeclaration = React.useMemo(() => service ? getConnectedAccountAuthentication(service, connectedServicesRegistry) : null,
        [service, connectedServicesRegistry]);
    // Re-entering an Account-direct key edits it through the same Account-direct owner (convert on edit), never the daemon.
    const reconnectedAccount = panelIntent?.kind === 'reconnect' && service
        ? profile.connectedAccountsV4.find(account => account.ref.accountId === panelIntent.accountId
            && account.ref.service.pluginId === service.pluginId && account.ref.service.localId === service.localId) ?? null
        : null;
    const manualReconnectMethods = configurationRepair ? null
        : resolveManualReconnectMethods(serviceDeclaration, reconnectedAccount?.authenticationModeId);
    const serviceCapabilities = service ? readConnectedServiceDeclaredCapabilities(service, connectedServicesRegistry) : null;
    // A new sign-in and a reconnect ask the Home the same question before they offer a method that runs with its client.
    const asksHomeOAuthClient = panelIntent !== null && !configurationRepair && (manualReconnectMethods !== null
        || serviceDeclaration?.modes.some(mode => usesConnectedAccountHomeOAuthClient(mode, serviceCapabilities)
            && (panelIntent.kind === 'add' || mode.id === reconnectedAccount?.authenticationModeId)) === true);
    const { features: homeSignInFeatures, loading: homeSignInLoading } = useConnectedAccountHomeFeatures(serverId, asksHomeOAuthClient);
    const waitingForHomeSignIn = asksHomeOAuthClient && homeSignInFeatures === null && Boolean(serverId)
        && homeSignInLoading;
    const readHomeClientState = React.useCallback((mode: PluginConnectedAccountAuthenticationModeV2) => service
        ? readConnectedAccountHomeOAuthClientState({ service, mode, capabilities: serviceCapabilities, features: homeSignInFeatures })
        : 'notNeeded', [service, serviceCapabilities, homeSignInFeatures]);
    const addsAccount = panelIntent?.kind === 'add';
    const credentialKinds = addsAccount ? controllerProps.panel?.credentialKinds : undefined;
    const fittingModeIds = React.useMemo(() => new Set(
        filterConnectedAccountSetupModesByKind(serviceDeclaration?.modes ?? [], credentialKinds).map(mode => mode.id),
    ), [serviceDeclaration, credentialKinds]);
    const offersMode = React.useCallback((mode: PluginConnectedAccountAuthenticationModeV2) => (
        (!githubService || githubAppEnabled || mode.id !== GITHUB_CHANNEL_APP_CONNECTED_ACCOUNT_MODE_ID)
        && (!credentialKinds?.length || !serviceDeclaration || fittingModeIds.has(mode.id))
        // A saved account keeps its method's name; only a new sign-in needs the Home's client to be there.
        && (!addsAccount || !service || startsConnectedAccountSignInOnHome({ service, mode, capabilities: serviceCapabilities, features: homeSignInFeatures }))
    ), [githubService, githubAppEnabled, addsAccount, service, serviceCapabilities, homeSignInFeatures, credentialKinds, serviceDeclaration, fittingModeIds]);
    const declaredAuthentication = React.useMemo(() => serviceDeclaration && !serviceDeclaration.modes.every(offersMode)
        ? { ...serviceDeclaration, modes: serviceDeclaration.modes.filter(offersMode) } : serviceDeclaration,
    [serviceDeclaration, offersMode]);
    // A method this Home can't run is never the chosen one, even when a caller named it.
    const activeModeId = addsAccount && serviceDeclaration?.modes.some(mode => mode.id === chosenModeId && !offersMode(mode)) ? null : chosenModeId;
    const leadModeId = resolveConnectedAccountLeadModeId(declaredAuthentication?.modes ?? [],
        controllerProps.panel?.methodOrder === 'declaredDefault' ? declaredAuthentication?.defaultModeId ?? null : null,
        declaredAuthentication?.defaultModeId ?? null, mode => readHomeClientState(mode) === 'ownClient');
    const selectedSetupMode = resolveConnectedAccountSetupMode(declaredAuthentication?.modes ?? [], activeModeId, leadModeId);
    // Nothing this service offers can sign in on this Home, or the account being reconnected signed in with a method it can't run.
    const homeSignInUnavailable = panelIntent?.kind === 'add'
        ? Boolean(serviceDeclaration?.modes.length) && declaredAuthentication?.modes.length === 0
        : panelIntent?.kind === 'reconnect' && !configurationRepair && serviceDeclaration?.modes.some(mode =>
            mode.id === reconnectedAccount?.authenticationModeId && readHomeClientState(mode) === 'unavailable') === true;
    const installationScope = JSON.stringify([serverId, selectedSetupMode?.id, targetSelection.selectedTarget?.serverIdentityId,
        targetSelection.selectedTarget?.machineId]);
    const [completedInstallation, setCompletedInstallation] = React.useState<Readonly<{
        scope: string; configuration: Record<string, PluginJsonValueV2>;
    }> | null>(null);
    const machineSetupDeclaration = panelIntent?.kind === 'add' && selectedSetupMode?.kind === 'manual'
        ? selectedSetupMode.machineSetup : undefined;
    const machineInstallationPending = machineSetupDeclaration !== undefined
        && completedInstallation?.scope !== installationScope && !attempt && !configuration;
    const savedManualMode = manualReconnectMethods?.savedManualMode;
    const defaultReconnectMode = manualReconnectMethods?.defaultReconnectMode;
    const reconnectOAuthMode = defaultReconnectMode && readHomeClientState(defaultReconnectMode) === 'available' ? defaultReconnectMode : null;
    const offersFreshOAuth = reconnectOAuthMode !== null && activeModeId !== savedManualMode?.id;
    const defersManualReconnect = waitingForHomeSignIn || homeSignInUnavailable || offersFreshOAuth;
    const reconnectDirectMode = declaredAuthentication?.modes.find(mode => mode.id === reconnectedAccount?.authenticationModeId
        && isAccountDirectConnectedAccountModeV1(mode)) ?? null;
    const hasAccountDirectSetup = panelIntent?.kind === 'add'
        ? declaredAuthentication?.modes.some(isAccountDirectConnectedAccountModeV1) === true
        : reconnectDirectMode !== null;
    const accountDirectMode = panelIntent?.kind === 'add'
        ? hasAccountDirectSetup && isAccountDirectConnectedAccountModeV1(selectedSetupMode) ? selectedSetupMode : null
        : configurationRepair || defersManualReconnect ? null : reconnectDirectMode;
    const accountDirectIdRef = React.useRef<string | null>(null);
    const [busy, setBusy] = React.useState(false);
    // Presentation reads which step failed so it can explain what the person can safely do next.
    const [{ code: errorCode, phase: errorPhase, requestId: errorRequestId, detailsCode: errorDetailsCode, diagnostic: errorDiagnostic }, setError] = React.useState<{
        code: string | null; phase: 'load' | 'change' | 'oauthCompletion'; requestId?: string; detailsCode?: string;
        diagnostic?: PluginDiagnosticDataV1;
    }>({ code: null, phase: 'change' });
    const setErrorCode = React.useCallback((code: string | null, phase: 'load' | 'change' | 'oauthCompletion' = 'change', requestId?: string,
        detailsCode?: string, diagnostic?: PluginDiagnosticDataV1) => {
        setError(previous => phase === 'load' && code !== null && previous.code !== null && previous.phase !== 'load'
            ? previous : { code, phase, requestId, detailsCode, diagnostic });
    }, []);
    const panelRef = React.useRef(controllerProps.panel);
    panelRef.current = controllerProps.panel;
    // A panel starts its sign-in only once it knows no earlier attempt is waiting to be resumed.
    const [noPendingAttempt, setNoPendingAttempt] = React.useState(false);
    /** A sign-in restored from an earlier visit waits collapsed on the account page until the person continues it. */
    const [collapsedRestoredAttemptId, setCollapsedRestoredAttemptId] = React.useState<string | null>(null);
    const panelStartedRef = React.useRef(false);
    const [retryingDescription, setRetryingDescription] = React.useState(false);
    const [targetPickerOpen, setTargetPickerOpen] = React.useState(false);
    // Advances when the setup flow is cancelled or changes method. An earlier reply
    // belongs to a sign-in the user abandoned: it is not shown, and a live attempt it
    // reports is cancelled.
    const setupAttemptEpochRef = React.useRef(0);
    const flowGenerationRef = React.useRef(0);
    const discoveredScopeRef = React.useRef<string | null>(null);
    const operationAbortControllerRef = React.useRef<AbortController | null>(null);
    const { accountLifetime, getAccountSignal, isAccountControllerCurrent, assertCapturedAccountCurrent } =
        useConnectedAccountControllerLifetime(operationAbortControllerRef);
    const onDescriptionError = React.useCallback((error: unknown) => {
        setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_account_service_description_unavailable', 'load',
            readConnectedServiceSettingsErrorRequestId(error));
    }, [setErrorCode]);
    const hasExplicitAuthenticationIntent = activeModeId !== null || panelIntent?.kind === 'reconnect' || Boolean(route?.focus);
    // A fresh configurable browser method prepares its settings before any sign-in.
    const preparesInitialClientConfiguration = panelIntent?.kind === 'add' && activeModeId === null
        && selectedSetupMode?.kind === 'oauthAuthorizationCode' && selectedSetupMode.clientConfiguration !== undefined
        && selectedSetupMode.configuration?.scope === 'account';
    const selectedDescriptionMachineId = hasExplicitAuthenticationIntent
        && targetSelection.selectedTargetServerMatchesActiveAccount
        ? targetSelection.selectedTarget?.machineId : undefined;
    const localServiceDescription = useConnectedAccountServiceDescription({
        serverId, expectedAccountId: 'scope' in accountLifetime ? accountLifetime.scope.accountId : null,
        service, selectedMachineId: selectedDescriptionMachineId,
        ...(expectedActiveServer ? { expectedActiveServer } : {}),
        getSignal: getAccountSignal, assertCurrent: assertCapturedAccountCurrent,
        isCurrent: isAccountControllerCurrent, onError: onDescriptionError,
        enabled: !controllerProps.serviceFacts && exactRoute && accountDirectMode === null,
    });
    const accountServiceDescription = controllerProps.serviceFacts?.description ?? localServiceDescription;
    const accountDescriptionResponse = accountServiceDescription.current?.result.description;
    const accountDescription = accountDescriptionResponse?.status === 'described' ? accountDescriptionResponse : null;
    const accountAuthenticationModes = accountServiceDescription.current?.result.accountAuthenticationModes;
    const accountModeIds = accountAuthenticationModes?.status === 'available' ? accountAuthenticationModes.modeIds : null;
    const describedAccountId = route?.focus?.kind === 'account' ? route.focus.accountId : null;
    const focusedSavedAccount = describedAccountId === null ? null : accountDescription?.accounts.find(account => account.ref.accountId === describedAccountId
        && account.ref.service.pluginId === servicePluginId && account.ref.service.localId === serviceLocalId)
        ?? profile.connectedAccountsV4.find(account => account.ref.accountId === describedAccountId
            && account.ref.service.pluginId === servicePluginId && account.ref.service.localId === serviceLocalId);
    const focusedModeId = describedAccountId !== null
        ? focusedSavedAccount?.authenticationModeId
        : reconnectedAccount?.authenticationModeId;
    const selectedAuthenticationModeId = configuration?.mode.id ?? activeModeId ?? focusedModeId
        ?? (panelIntent?.kind === 'add' || !controllerProps.panel ? selectedSetupMode?.id ?? null : null);
    const machineRequired = accountDirectMode === null && accountModeIds !== null
        && selectedAuthenticationModeId !== null && !accountModeIds.includes(selectedAuthenticationModeId);
    // Opening a native device step can restore its Machine's sign-in before the person chooses to start one.
    const initialDeviceSetup = panelIntent?.kind === 'add' && !hasExplicitAuthenticationIntent
        && selectedSetupMode?.kind === 'oauthDeviceCode';
    const restoresInitialDeviceAttempt = initialDeviceSetup && machineRequired;
    const hasPortableAuthenticationModes = accountModeIds !== null && accountModeIds.length > 0;
    const selectedModeIsPortable = selectedAuthenticationModeId !== null && accountModeIds?.includes(selectedAuthenticationModeId) === true;
    const browserRequiresMachine = selectedAuthenticationModeId !== null && accountAuthenticationModes?.status === 'available'
        && accountAuthenticationModes.browserRequiredModeIds?.includes(selectedAuthenticationModeId) === true;
    const signInRunsOnMachine = browserRequiresMachine || machineRequired;
    const resolveBrowserMachineAvailability = React.useCallback<NonNullable<MachineAdministrationTargetSelectorProps['resolveCandidateAvailability']>>((candidate) => {
        if (!signInRunsOnMachine) return undefined;
        const row = targetSelection.pickerRows.find(value => machineAdministrationTargetsEqual(value.candidate.target, candidate.target));
        const support = readConnectedAccountSignInMachineSupport(row?.machine, browserRequiresMachine);
        // Coming back online doesn't change a Restricted Machine, so its row says this even while it is offline.
        if (support === SIGN_IN_MACHINE_RESTRICTED) return { detail: t('errors.restrictedMachineOperationUnsupported'), selectable: false };
        if (support === 'custodian_only') return {
            detail: t('connectedServices.errors.browserSignInMachineCustodianRequired'),
            selectable: false,
            hidden: true,
        };
        if (!isMachineAdministrationCandidateSelectable(candidate)) return undefined;
        return support === 'supported' ? undefined : {
            detail: support === 'cli_update_required' ? t('sessionInfo.cliVersionOutdated')
                : support === BROWSER_SIGN_IN_MACHINE_RECONNECTING ? t('connectionStatus.summary.reconnecting') : resolveConnectedServiceSettingsErrorMessage({ code: support }),
            selectable: false,
        };
    }, [browserRequiresMachine, signInRunsOnMachine, targetSelection.pickerRows]);
    const browserMachineAvailability = signInRunsOnMachine ? resolveBrowserMachineAvailability : undefined;
    const onlineBrowserMachineSupports = signInRunsOnMachine ? targetSelection.pickerRows
        .filter(row => isMachineAdministrationCandidateSelectable(row.candidate))
        .map(row => readConnectedAccountSignInMachineSupport(row.machine, browserRequiresMachine)).filter(support => support !== 'custodian_only') : [];
    const hasOnlineBrowserMachine = onlineBrowserMachineSupports.length > 0;
    const onlyRestrictedMachinesOnline = onlineBrowserMachineSupports.every(support => support === SIGN_IN_MACHINE_RESTRICTED);
    const hasSupportedBrowserMachine = onlineBrowserMachineSupports.includes('supported');
    const selectedExecutionTarget = targetSelection.resolveExecutionTarget();
    const executionTarget = machineRequired ? selectedExecutionTarget : null;
    const selectedBrowserMachineSupport = signInRunsOnMachine && executionTarget !== null
        ? readConnectedAccountSignInMachineSupport(executionTarget.machine, browserRequiresMachine) : null;
    // An online Machine that can't run the sign-in is reconnecting or too old: the chosen one speaks for itself, and
    // with none chosen a reconnecting one is worth waiting for. The sign-in goes on once its support is published.
    const waitingBrowserMachineSupport = selectedBrowserMachineSupport === 'cli_update_required'
        || selectedBrowserMachineSupport === BROWSER_SIGN_IN_MACHINE_RECONNECTING
        || selectedBrowserMachineSupport === SIGN_IN_MACHINE_RESTRICTED ? selectedBrowserMachineSupport
        : hasOnlineBrowserMachine && !hasSupportedBrowserMachine
            ? onlineBrowserMachineSupports.includes(BROWSER_SIGN_IN_MACHINE_RECONNECTING) ? BROWSER_SIGN_IN_MACHINE_RECONNECTING
                : onlyRestrictedMachinesOnline ? SIGN_IN_MACHINE_RESTRICTED : 'cli_update_required'
            : undefined;
    const selectedMachineId = targetSelection.selectedTargetServerMatchesActiveAccount
        && selectedExecutionTarget?.target.serverIdentityId === targetSelection.selectedTarget?.serverIdentityId
        && selectedExecutionTarget?.target.machineId === targetSelection.selectedTarget?.machineId
        ? selectedExecutionTarget?.machine.id ?? '' : '';
    const machineId = machineRequired && (selectedBrowserMachineSupport === null || selectedBrowserMachineSupport === 'supported')
        ? selectedMachineId : '';
    const browserMachineInventoryLoading = browserRequiresMachine && !machineId && !attempt && !configuration
        && !hasSupportedBrowserMachine && targetSelection.inventoryStatus === 'loading';
    const browserMachineUnavailableCode = !browserMachineInventoryLoading && !machineId && !attempt && !configuration
        && signInRunsOnMachine && accountAuthenticationModes?.status === 'available'
        ? waitingBrowserMachineSupport ?? (browserRequiresMachine ? accountAuthenticationModes.machineUnavailableCode : undefined) : undefined;
    // A Machine change retires native work, but cannot retire a portable Account attempt.
    const nativeMachineId = machineRequired ? targetSelection.selectedTarget?.machineId : undefined;
    const nativeServerIdentityId = machineRequired ? targetSelection.selectedTarget?.serverIdentityId : undefined;
    const operationAbortLifetime = React.useMemo(() => ({ controller: new AbortController() }),
        [nativeMachineId, nativeServerIdentityId, serverId]);
    const getLifecycleSignal = React.useCallback(() => operationAbortLifetime.controller.signal, [operationAbortLifetime]);
    const description = machineRequired
        ? describedOperation?.signal === getLifecycleSignal() ? describedOperation.description
            : machineId && accountDescription?.operationTransport
                && accountServiceDescription.current?.machineId === machineId ? accountDescription : null
        : accountDescription;
    React.useEffect(() => {
        controllerProps.onMachineRequirementChange?.(machineRequired || machineInstallationPending, machineInstallationPending ? undefined : browserMachineAvailability);
        controllerProps.panel?.onMachineRequirementChange?.(machineRequired || machineInstallationPending, machineInstallationPending ? undefined : browserMachineAvailability);
    }, [controllerProps.onMachineRequirementChange, controllerProps.panel?.onMachineRequirementChange, machineRequired, machineInstallationPending, browserMachineAvailability]);
    React.useEffect(() => {
        if (accountDirectMode || !accountServiceDescription.current) return;
        const diagnostic = accountDescriptionResponse?.status === 'unavailable'
            ? readConnectedServiceSettingsErrorDiagnostic(accountDescriptionResponse) : undefined;
        if (accountDescriptionResponse?.status === 'unavailable' && diagnostic) {
            setErrorCode(accountDescriptionResponse.code, 'load', readConnectedServiceSettingsErrorRequestId(accountDescriptionResponse),
                diagnostic.code, diagnostic);
        } else if (accountAuthenticationModes?.status === 'unavailable') {
            setErrorCode(accountAuthenticationModes.code, 'load');
        } else if (accountDescriptionResponse && accountDescriptionResponse.status !== 'described') {
            setErrorCode(readControlFailureCode(accountDescriptionResponse, 'connected_account_service_description_unavailable'), 'load',
                readConnectedServiceSettingsErrorRequestId(accountDescriptionResponse));
        } else {
            // A fresh description settles what could not be loaded. A refused sign-in stays: it can arrive before this effect.
            setError(previous => previous.phase === 'load' ? { code: null, phase: 'change' } : previous);
        }
    }, [accountAuthenticationModes, accountDescriptionResponse, accountDirectMode, accountServiceDescription.current, setErrorCode]);
    React.useEffect(() => {
        if (accountServiceDescription.loadError) onDescriptionError(accountServiceDescription.loadError.cause);
    }, [accountServiceDescription.loadError, onDescriptionError]);
    const isControllerCurrent = React.useCallback(() => (
        isAccountControllerCurrent() && !getLifecycleSignal().aborted
    ), [isAccountControllerCurrent, getLifecycleSignal]);
    /** Triggers held by Happier keep a copy of this account's key, so a new sign-in or new settings renew them. */
    const renewTriggersHoldingAccount = async (connectedAccount: QualifiedConnectedAccountRef) => {
        if (!('scope' in accountLifetime)) return;
        const { renewTriggersAfterKeyChange } = await import('@/sync/domains/workflows/renewTriggersAfterKeyChange');
        await renewTriggersAfterKeyChange(accountLifetime.scope, { connectedAccount });
    };
    const { completed: setupCompleted, complete: completeSetup, reset: resetSetupCompletion } = useConnectedAccountSetupCompletion({
        isCurrent: isControllerCurrent,
        onConnected: (account, facts) => {
            if (panelIntent?.kind === 'reconnect') void renewTriggersHoldingAccount(account);
            if (facts) panelRef.current?.onConnected(account, facts);
            else panelRef.current?.onConnected(account);
        },
    });
    const actionExecution = useMountedActionExecution('scope' in accountLifetime ? accountLifetime.scope : null);
    const executeAction = actionExecution.execute;
    const hasConnectedEntities = profile.connectedAccountsV4.length > 0
        || profile.connectedAccountGroupsV4.length > 0
        || profile.connectedServicesV2.some(serviceEntry => serviceEntry.profiles.length > 0);
    const labelsByKey = useConnectedMetadataCatalog('scope' in accountLifetime ? accountLifetime.scope : null, selectConnectedMetadataLabels, { enabled: hasConnectedEntities });
    const renameAccount = React.useCallback(async (account: QualifiedConnectedAccountRef, label: string): Promise<boolean> => {
        if (!isAccountControllerCurrent() || !('scope' in accountLifetime)) return false;
        try {
            const result = await executeAction('connectedServices.accounts.rename', { account, label }, { signal: getAccountSignal() });
            if (!isAccountControllerCurrent()) return false;
            if (!result.ok) throw createActionExecuteFailureError(result);
            return CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.accounts.rename'].safeParse(result.result).success;
        } catch (error) {
            if (isAccountControllerCurrent()) await Modal.alert(t('common.error'), resolveConnectedServiceSettingsErrorMessage(error));
            return false;
        }
    }, [accountLifetime, executeAction, isAccountControllerCurrent, getAccountSignal]);
    const accountDirectContext = JSON.stringify([servicePluginId, serviceLocalId, accountDirectMode?.id ?? null]);
    React.useEffect(() => {
        accountDirectIdRef.current = null;
    }, [accountDirectContext]);
    const saveAccountCredential = React.useCallback(async (input: Parameters<React.ComponentProps<typeof ConnectedAccountManualForm>['onSubmit']>[0]): Promise<boolean> => {
        if (!accountDirectMode || !service || !panelIntent || !isAccountControllerCurrent()) return false;
        const draftEpoch = setupAttemptEpochRef.current;
        const displayName = input.displayName?.trim();
        const target = resolveAccountDirectSaveTarget({ intent: panelIntent, service, modeId: accountDirectMode.id,
            accounts: profile.connectedAccountsV4, newAccountId: () => accountDirectIdRef.current ??= randomUUID() });
        if (target.kind !== 'save') { setErrorCode('connected_account_credential_changed'); return false; }
        setBusy(true);
        try {
            const result = await executeAction('connectedServices.accounts.credentials.save', {
                account: target.account, modeId: accountDirectMode.id, fields: input.fields,
                ...(displayName ? { savedSecretName: displayName } : {}),
                ...(input.selectedSecrets ? { selectedSecrets: input.selectedSecrets } : {}),
                ...(target.expectedCredentialRevision ? { expectedCredentialRevision: target.expectedCredentialRevision } : {}),
            }, { signal: getAccountSignal() });
            if (!isAccountControllerCurrent() || draftEpoch !== setupAttemptEpochRef.current) return false;
            if (!result.ok) throw createActionExecuteFailureError(result);
            const saved = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.accounts.credentials.save'].parse(result.result).account;
            // A personal label is a secondary presentation write. Its existing
            // visible error must not erase an acknowledged credential creation.
            if (displayName) await renameAccount(saved, displayName);
            if (!isAccountControllerCurrent() || draftEpoch !== setupAttemptEpochRef.current) return false;
            setErrorCode(null);
            completeSetup(saved);
            return true;
        } catch (error) {
            if (isAccountControllerCurrent() && draftEpoch === setupAttemptEpochRef.current) setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_service_request_failed');
            return false;
        } finally { if (isAccountControllerCurrent() && draftEpoch === setupAttemptEpochRef.current) setBusy(false); }
    }, [accountDirectMode, getAccountSignal, completeSetup, executeAction, isAccountControllerCurrent, panelIntent, profile.connectedAccountsV4, renameAccount, service]);
    const retireNativeWork = useEventCallback(() => {
        // Account presentation stays mounted; only the exact machine's native work retires.
        flowGenerationRef.current += 1;
        discoveredScopeRef.current = null;
        deviceCodeRef.current = null;
        // A queued first submit may still be waiting for its selected Machine.
        if (!submittedManualDraftRef.current?.queued) setSubmittedManualDraft(null);
        panelStartedRef.current = false;
        setDescribedOperation(null);
        setAttempt(null);
        resetSetupCompletion();
        setConfigurationContinuationAttemptId(null);
        setPendingIntent(null);
        setSettingsStepSaved(false);
        setNoPendingAttempt(false);
        setRetryingDescription(false);
        // Service settings and their draft belong to the Account, including an in-flight save.
        if (configuration?.target.kind !== 'service') {
            setConfiguration(null);
            setLocalServiceConfiguration(null);
            setBusy(false);
            setErrorCode(null);
        }
    });
    React.useLayoutEffect(() => {
        if (operationAbortLifetime.controller.signal.aborted) operationAbortLifetime.controller = new AbortController();
        const controller = operationAbortLifetime.controller;
        operationAbortControllerRef.current = controller;
        retireNativeWork();
        return () => controller.abort();
    }, [operationAbortLifetime, retireNativeWork]);
    const accountPeer = React.useMemo(() => {
        if (description?.operationTransport) {
            return {
                status: 'ready' as const,
                transport:
                    projectDaemonPeerTransport(description.operationTransport),
                errorCode: null,
            };
        }
        // No transport AND a failed description read is the only way this route
        // learns the peer cannot be resolved at all; without emitting it, the
        // groups hook would report "unsupported" for what is really a failure.
        // The raw daemon code travels as a CODE; the groups hook owns turning it
        // into copy, exactly as this screen's own error row does below.
        return errorCode
            ? {
                status: 'error' as const,
                transport: null,
                errorCode,
            }
            : {
                status: 'loading' as const,
                transport: null,
                errorCode: null,
            };
    }, [description?.operationTransport, errorCode]);
    const groups = useQualifiedConnectedAccountGroups({
        serverId,
        service,
        selectedGroupId: route?.focus?.kind === 'group' ? route.focus.groupId : null,
    });
    const { present: presentAccountIdentity } = useConnectedAccountIdentityPrivacy();
    const focusedAccountId = route?.focus?.kind === 'account' ? route.focus.accountId
        : configurationRepair && panelIntent?.kind === 'reconnect' ? panelIntent.accountId : null;
    const focusedPool = route?.focus?.kind === 'group';
    const machineAccounts = React.useMemo<
        readonly ConnectedAccountServiceProfile[]
    >(() => {
        const transport = description?.operationTransport;
        if (!description) return [];
        if (!transport) return description.accounts;
        if (transport.kind === 'v4') return description.accounts;
        const compatibility =
            BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID[
                transport.serviceId
            ];
        if (!compatibility) return [];
        const legacyService = profile.connectedServicesV2.find(
            (candidate) => candidate.serviceId === transport.serviceId,
        );
        return Object.freeze((legacyService?.profiles ?? []).map(
            (legacyProfile) => {
                const kind = legacyProfile.kind === 'oauth'
                    || legacyProfile.kind === 'token'
                    ? legacyProfile.kind
                    : null;
                const authenticationModeId = kind
                    ? readLegacyAuthenticationModeId(
                        compatibility.authenticationModeByCredentialKind,
                        kind,
                    )
                        ?? readLegacyAuthenticationModeId(
                            compatibility
                                .unsupportedAuthenticationModeByCredentialKind,
                            kind,
                        )
                        ?? null
                    : compatibility.defaultAuthenticationModeId;
                return Object.freeze({
                    ref: Object.freeze({
                        service: description.service,
                        accountId: legacyProfile.profileId,
                    }),
                    status: legacyProfile.status,
                    authenticationModeId,
                    revisionSemantics: 'legacy_unfenced' as const,
                    credentialRevision: null,
                    configurationReady: false,
                    configurationRevision: null,
                    displayName: legacyProfile.providerEmail
                        ?? legacyProfile.providerAccountId
                        ?? legacyProfile.profileId,
                    scopes: [] as string[],
                    ...(legacyProfile.expiresAt === undefined
                        ? {}
                        : { expiresAt: legacyProfile.expiresAt }),
                    ...(legacyProfile.lastUsedAt === undefined
                        ? {}
                        : { lastUsedAt: legacyProfile.lastUsedAt }),
                });
            },
        ));
    }, [description, profile.connectedServicesV2]);
    const visibleAccounts = React.useMemo<readonly ConnectedAccountServiceProfile[]>(() => {
        if (!('scope' in accountLifetime) || profile.id !== accountLifetime.scope.accountId) return machineAccounts;
        // Keep native augmentation when available; the Account profile supplies stored detail without a Machine.
        // The service's whole list in the Account's order, so an account without a name has the same number as elsewhere.
        const savedAccounts = profile.connectedAccountsV4.filter(account =>
            account.ref.service.pluginId === servicePluginId && account.ref.service.localId === serviceLocalId);
        if (savedAccounts.length === 0) return machineAccounts;
        const savedIds = new Set(savedAccounts.map(account => account.ref.accountId));
        const machineById = new Map(machineAccounts.map(account => [account.ref.accountId, account]));
        return [...savedAccounts.map(account => machineById.get(account.ref.accountId) ?? account),
            ...machineAccounts.filter(account => !savedIds.has(account.ref.accountId))];
    }, [accountLifetime, machineAccounts, profile.connectedAccountsV4, profile.id, serviceLocalId, servicePluginId]);
    const focusedAccountHasMachineAugmentation = focusedAccountId === null
        || machineAccounts.some(account => account.ref.accountId === focusedAccountId
            && account.ref.service.pluginId === servicePluginId
            && account.ref.service.localId === serviceLocalId);
    const accountDetailAvailable = !controllerProps.panel && (focusedPool && 'scope' in accountLifetime
        || focusedAccountId !== null && visibleAccounts.some(account => account.ref.accountId === focusedAccountId
            && account.ref.service.pluginId === servicePluginId
            && account.ref.service.localId === serviceLocalId));

    const refreshDescription = React.useCallback(async (signal: AbortSignal = getLifecycleSignal()) => {
        if (!machineRequired) return accountServiceDescription.refresh();
        if (
            !isControllerCurrent()
            || signal.aborted
            || !servicePluginId
            || !serviceLocalId
            || !serverId
            || !machineId
            || !exactRoute
            || accountDirectMode !== null
        ) return;
        const requestId = randomUUID();
        const result = await runConnectedAccountControlCommand({
            serverId,
            machineId,
            ...(expectedActiveServer ? { expectedActiveServer } : {}),
            command: buildConnectedAccountListDescriptionCommand({
                pluginId: servicePluginId,
                localId: serviceLocalId,
            }),
            signal,
            requestId,
        });
        if (!isControllerCurrent() || signal.aborted) return;
        if (
            result.status !== 'described'
            || result.operationTransport === undefined
        ) {
            const diagnostic = result.status === 'unavailable' ? readConnectedServiceSettingsErrorDiagnostic(result) : undefined;
            setErrorCode(readControlFailureCode(
                result,
                'connected_account_service_description_unavailable',
            ), 'load', requestId, diagnostic?.code, diagnostic);
            return;
        }
        setDescribedOperation({ description: result, signal: getLifecycleSignal() });
        setErrorCode(null);
        return result;
    }, [
        exactRoute, accountDirectMode, machineId, machineRequired, accountServiceDescription.refresh,
        expectedActiveServer, isControllerCurrent, getLifecycleSignal, serverId, serviceLocalId, servicePluginId,
    ]);

    React.useEffect(() => {
        if (panelIntent?.kind === 'add' && !hasExplicitAuthenticationIntent) return;
        if (!machineRequired || description || !machineId
            || accountServiceDescription.current?.machineId !== selectedDescriptionMachineId) return;
        const request = createLinkedAbortController(getLifecycleSignal());
        void refreshDescription(request.signal).catch(error => {
            if (isControllerCurrent() && !request.signal.aborted) {
                onDescriptionError(error);
            }
        });
        return () => request.dispose();
    }, [accountServiceDescription.current, description, hasExplicitAuthenticationIntent, isControllerCurrent, getLifecycleSignal, machineId, machineRequired, onDescriptionError, panelIntent?.kind, refreshDescription, selectedDescriptionMachineId]);

    // Only the settled read for this shared description survives the flow. Dispatch,
    // refusal presentation and in-flight cancellation stay with the invoking flow.
    const sharedServiceFacts = description === accountDescription ? controllerProps.serviceFacts : undefined;
    const serviceConfiguration = sharedServiceFacts ? sharedServiceFacts.configuration : localServiceConfiguration;
    const setServiceConfiguration = sharedServiceFacts?.setConfiguration ?? setLocalServiceConfiguration;
    const hasSharedServiceConfiguration = sharedServiceFacts?.configuration?.description === description;
    const serviceConfigurationStatusByModeId = serviceConfiguration && serviceConfiguration.description === description
        ? serviceConfiguration.statuses : emptyServiceConfigurationStatuses;
    React.useEffect(() => {
        if (!description || hasSharedServiceConfiguration) return;
        const result = description;
        const modes = result.descriptor.authentication.modes.filter(mode => mode.configuration?.scope === 'service');
        if (modes.length === 0) return;
        const request = createLinkedAbortController(getLifecycleSignal());
        const signal = request.signal;
        void Promise.all(
            modes.map(async (mode) => {
                try {
                    const execution = await executeAction('connectedServices.configuration.get',
                        { service: result.service, modeId: mode.id }, { signal });
                    if (!execution.ok) return [mode.id, { failure: createActionExecuteFailureError(execution) }] as const;
                    const configurationResult = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.get'].parse(execution.result);
                    const current =
                        configurationResult.target.kind === 'service'
                        && configurationResult.target.service.pluginId
                            === result.service.pluginId
                        && configurationResult.target.service.localId
                            === result.service.localId
                        && configurationResult.target.modeId === mode.id
                        && configurationResult.mode.id === mode.id;
                    return [
                        mode.id,
                        current
                            ? configurationResult.configuration.status
                            : 'configurationRequired',
                    ] as const;
                } catch (error) {
                    if (signal.aborted) throw error;
                    return [mode.id, { failure: error }] as const;
                }
            }),
        ).then(entries => {
            if (!isControllerCurrent() || signal.aborted) return;
            setServiceConfiguration({ description: result, statuses: Object.freeze(Object.fromEntries(entries)) });
        }).catch(error => {
            if (isControllerCurrent() && !signal.aborted) onDescriptionError(error);
        });
        return () => request.dispose();
    }, [description, executeAction, hasSharedServiceConfiguration, isControllerCurrent, getLifecycleSignal,
        onDescriptionError, setServiceConfiguration]);


    /** Cancels an abandoned attempt without showing its reply: its setup flow is gone. */
    const cancelDiscardedAttempt = React.useCallback((attemptIdToCancel: string) => {
        if (!serverId || !('scope' in accountLifetime)) return;
        void runConnectedAccountAuthenticationAction({
            serverId,
            expectedAccountId: accountLifetime.scope.accountId,
            assertCurrent: assertCapturedAccountCurrent,
            ...(expectedActiveServer ? { expectedActiveServer } : {}),
            command: { operation: 'cancel', attemptId: attemptIdToCancel },
        }).catch(() => {
            // The captured Home/machine transport still owns authentication.
            // This release outlives the setup view that just closed.
        });
    }, [accountLifetime, assertCapturedAccountCurrent, expectedActiveServer, serverId]);

    const readConfiguration = React.useCallback(async (
        target: ConnectedAccountConfigurationTarget,
        /** The setup epoch the flow that asks for this read started in (defaults to now). */
        requestEpoch: number = setupAttemptEpochRef.current,
    ): Promise<boolean> => {
        const accountOwned = target.kind === 'service';
        const isConfigurationCurrent = accountOwned ? isAccountControllerCurrent : isControllerCurrent;
        if (!isConfigurationCurrent() || !serverId || !('scope' in accountLifetime)
            || (target.kind === 'account' && machineRequired && !machineId)) return false;
        const execution = await executeAction('connectedServices.configuration.get', target.kind === 'service'
            ? { service: target.service, modeId: target.modeId }
            : target.kind === 'attempt' ? { target: { kind: 'attempt', attemptId: target.attemptId } }
                : { ...(machineRequired && machineId ? { machineId } : {}), target: { kind: 'account', account: target.account } },
        { signal: accountOwned ? getAccountSignal() : getLifecycleSignal() });
        if (!isConfigurationCurrent()) return false;
        // A form for a setup flow cancelled while it loaded is never shown.
        if (requestEpoch !== setupAttemptEpochRef.current) return false;
        if (!execution.ok) {
            setErrorCode(execution.errorCode ?? 'connected_account_configuration_unavailable', 'load', execution.requestId);
            return false;
        }
        const result = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.get'].parse(execution.result);
        setConfiguration(result);
        setActiveModeId(result.mode.id);
        setErrorCode(null);
        return true;
    }, [accountLifetime, executeAction, isAccountControllerCurrent, isControllerCurrent, getAccountSignal, getLifecycleSignal, machineId, machineRequired, serverId]);

    /**
     * The one place an authentication reply is applied. `requestEpoch` is the setup epoch captured
     * when the request was sent: a reply to a request sent before the setup flow was
     * cancelled belongs to the abandoned sign-in, so it is not shown and a live attempt it reports
     * is cancelled. Every caller passes the epoch it captured, so no reply path is unfenced.
     */
    const acceptAttemptResponse = React.useCallback(async (
        response: ConnectedAccountAttemptResponse,
        requestEpoch: number,
        options?: Readonly<{
            /**
             * Set by a lost-reply recovery whose exact read proved the attempt neither
             * advanced nor settled. The outcome of the lost effectful command is still
             * unknown, so the shown uncertainty must survive this response.
             */
            retainUnresolvedError?: boolean;
        }>,
    ) => {
        if (!isControllerCurrent()) return;
        if (requestEpoch !== setupAttemptEpochRef.current) {
            if ('attemptId' in response && response.attemptId) {
                cancelDiscardedAttempt(response.attemptId);
            }
            return;
        }
        if (response.status === 'awaitingDeviceAuthorization') deviceCodeRef.current = response;
        else if (response.status !== 'pending' || deviceCodeRef.current?.attemptId !== response.attemptId) deviceCodeRef.current = null;
        setAttempt(response);
        if (isTerminalAttempt(response)) {
            if (response.status === 'connected' || response.status === 'cancelled') {
                setPendingIntent(null);
            }
            if (response.status === 'cancelled') setSubmittedManualDraft(null);
            setConfigurationContinuationAttemptId(null);
        }
        if (response.status === 'configurationRequired') {
            setConfigurationContinuationAttemptId(
                response.attemptId ?? null,
            );
            await readConfiguration(response.target, requestEpoch);
            return;
        }
        if (response.status === 'connected') {
            cancelDiscardedAttempt(response.attemptId);
            const displayName = submittedManualDraftRef.current?.displayName?.trim();
            if (displayName) await renameAccount(response.account, displayName);
            if (!isControllerCurrent()) return;
            setSubmittedManualDraft(null);
            setAttempt(null);
            setConfiguration(null);
            completeSetup(response.account, response.includesApiKey ? { includesApiKey: response.includesApiKey } : undefined);
            // The new account joins the Collection; the setup flow closes.
            await refreshDescription();
            return;
        }
        if (
            response.status === 'rejected'
            || response.status === 'unavailable'
            || response.status === 'conflict'
            || response.status === 'reconnectRequired'
            || response.status === 'cleanupPending'
        ) {
            setErrorCode(response.code, 'change', readConnectedServiceSettingsErrorRequestId(response),
                readConnectedServiceSettingsErrorDetailsCode(response) ?? undefined);
        } else if (response.status === 'outcomeUnknown') {
            setErrorCode('connected_account_authentication_outcome_unknown', 'change', readConnectedServiceSettingsErrorRequestId(response),
                readConnectedServiceSettingsErrorDetailsCode(response) ?? undefined);
        } else if (!options?.retainUnresolvedError) {
            setErrorCode(null);
        }
    }, [cancelDiscardedAttempt, completeSetup, isControllerCurrent, readConfiguration, refreshDescription, renameAccount, setSubmittedManualDraft]);

    React.useEffect(() => {
        if (attempt?.status !== 'awaitingOAuth' || !attempt.authorizationUrl || !('scope' in accountLifetime)) return;
        const requestEpoch = setupAttemptEpochRef.current;
        return subscribeToConnectedAccountOAuthSettlement({ serverId: accountLifetime.scope.serverId,
            expectedAccountId: accountLifetime.scope.accountId }, attempt.authorizationUrl, response => {
            if (response.attemptId === attempt.attemptId) void acceptAttemptResponse(response, requestEpoch);
        });
    }, [acceptAttemptResponse, accountLifetime, attempt]);

    React.useEffect(() => {
        if (defersManualReconnect) return;
        if (panelIntent?.kind === 'add' && !hasExplicitAuthenticationIntent && !preparesInitialClientConfiguration && !restoresInitialDeviceAttempt) return;
        if ((!description && !restoresInitialDeviceAttempt) || !service || !serverId || machineRequired && !machineId || attempt || busy) return;
        const scopeKey = JSON.stringify([serverId, machineRequired ? machineId : null, service.pluginId, service.localId]);
        if (discoveredScopeRef.current === scopeKey) return;
        discoveredScopeRef.current = scopeKey;
        const generation = flowGenerationRef.current;
        const requestEpoch = setupAttemptEpochRef.current;
        const request = createLinkedAbortController(getLifecycleSignal());
        let completed = false;
        void (async () => {
            if (!('scope' in accountLifetime)) return;
            const listed = await listPendingConnectedAccountAuthenticationActions({
                serverId,
                ...(machineRequired && machineId ? { machineId } : {}),
                expectedAccountId: accountLifetime.scope.accountId,
                executeAction,
                assertCurrent: assertCapturedAccountCurrent,
                ...(expectedActiveServer ? { expectedActiveServer } : {}),
                service,
                signal: request.signal,
            });
            if (!isControllerCurrent() || request.signal.aborted || generation !== flowGenerationRef.current) return;
            if (listed.status !== 'pendingAttempts') {
                discoveredScopeRef.current = null;
                setErrorCode(readControlFailureCode(listed, 'connected_account_attempt_discovery_unavailable'), 'load',
                    readConnectedServiceSettingsErrorRequestId(listed));
                return;
            }
            // An explicit method choice wins over an older, still-cancelling attempt.
            const pending = listed.attempts.find(candidate => restoresInitialDeviceAttempt
                ? candidate.kind === 'device' && candidate.intent === 'connect'
                : activeModeId === null || candidate.modeId === activeModeId);
            if (!pending) {
                completed = true;
                setNoPendingAttempt(true);
                return;
            }
            // The attempt owner keeps a refused key open at awaitingManual for correction, but a
            // settings-and-key draft resumed there shows only the key: the settings it saved (and
            // that may have caused the refusal) are out of reach. The add panel releases it and
            // opens the full draft instead.
            const pendingMode = description?.descriptor.authentication.modes.find(mode => mode.id === pending.modeId);
            if (panelIntent?.kind === 'add' && pending.intent === 'connect' && pending.phase === 'awaitingManual'
                && pendingMode?.kind === 'manual' && pendingMode.configuration !== undefined) {
                cancelDiscardedAttempt(pending.attemptId);
                completed = true;
                setNoPendingAttempt(true);
                return;
            }
            const response = await runConnectedAccountAuthenticationAction({
                serverId,
                expectedAccountId: accountLifetime.scope.accountId,
                executeAction,
                assertCurrent: assertCapturedAccountCurrent,
                ...(expectedActiveServer ? { expectedActiveServer } : {}),
                command: pending.kind === 'device'
                    ? { operation: 'resumeDevice', attemptId: pending.attemptId }
                    : { operation: 'read', attemptId: pending.attemptId },
                signal: request.signal,
            });
            if (!isControllerCurrent() || request.signal.aborted || generation !== flowGenerationRef.current) return;
            setActiveModeId(pending.modeId);
            setCollapsedRestoredAttemptId(pending.attemptId);
            // Restored connects retain the same intent as a fresh begin, including after expiry.
            if (pending.intent === 'connect') {
                setPendingIntent({ kind: 'connect', service, modeId: pending.modeId });
            }
            await acceptAttemptResponse(response, requestEpoch);
            completed = true;
        })().catch((error) => {
            if (isControllerCurrent() && !request.signal.aborted && generation === flowGenerationRef.current) {
                discoveredScopeRef.current = null;
                setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_account_attempt_discovery_unavailable', 'load',
                    readConnectedServiceSettingsErrorRequestId(error));
            }
        });
        return () => {
            request.dispose();
            if (!completed && discoveredScopeRef.current === scopeKey) {
                discoveredScopeRef.current = null;
            }
        };
    }, [acceptAttemptResponse, accountLifetime, activeModeId, assertCapturedAccountCurrent, attempt, busy, cancelDiscardedAttempt, defersManualReconnect, description, executeAction, expectedActiveServer, hasExplicitAuthenticationIntent, isControllerCurrent, getLifecycleSignal, machineId, machineRequired, panelIntent?.kind, preparesInitialClientConfiguration, restoresInitialDeviceAttempt, serverId, service]);

    const runAuthentication = React.useCallback(async (
        command: Parameters<typeof runConnectedAccountAuthenticationAction>[0]['command'],
    ): Promise<boolean> => {
        if (!('scope' in accountLifetime) || !isControllerCurrent() || !serverId) return false;
        const beginModeId = command.operation === 'beginConnect' ? command.modeId
            : command.operation === 'beginReconnect' ? visibleAccounts.find(account => account.ref.accountId === command.account.accountId
                && account.ref.service.pluginId === command.account.service.pluginId
                && account.ref.service.localId === command.account.service.localId)?.authenticationModeId : null;
        const nativeBegin = beginModeId !== null && beginModeId !== undefined && accountModeIds !== null
            && !accountModeIds.includes(beginModeId);
        if (nativeBegin && !machineId) return false;
        const draftEpoch = setupAttemptEpochRef.current;
        setBusy(true);
        try {
            const response = await runConnectedAccountAuthenticationAction({
                serverId,
                ...(nativeBegin && machineId ? { machineId } : {}),
                expectedAccountId: accountLifetime.scope.accountId,
                executeAction,
                assertCurrent: assertCapturedAccountCurrent,
                ...(expectedActiveServer ? { expectedActiveServer } : {}),
                command,
                signal: getLifecycleSignal(),
            });
            if (!isControllerCurrent()) return false;
            await acceptAttemptResponse(response, draftEpoch);
            return isControllerCurrent() && draftEpoch === setupAttemptEpochRef.current;
        } catch (error) {
            if (!isControllerCurrent()) return false;
            setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_account_daemon_unavailable',
                command.operation === 'beginConnect' || command.operation === 'beginReconnect' ? 'load'
                    : command.operation === 'completeOAuth' ? 'oauthCompletion' : 'change',
                readConnectedServiceSettingsErrorRequestId(error));
            return false;
        } finally {
            if (isControllerCurrent()) setBusy(false);
        }
    }, [
        acceptAttemptResponse,
        accountLifetime,
        assertCapturedAccountCurrent,
        executeAction,
        expectedActiveServer,
        isControllerCurrent,
        getLifecycleSignal,
        machineId,
        accountModeIds,
        visibleAccounts,
        serverId,
    ]);

    const beginIntent = React.useCallback(async (
        intent: PendingIntent,
        expectedConfigurationRevision?: string,
    ) => {
        if (!isControllerCurrent()) return;
        flowGenerationRef.current += 1;
        setPendingIntent(intent);
        // A fresh begin starts the flow over; the begin that follows a saved settings step keeps it.
        if (!expectedConfigurationRevision) setSettingsStepSaved(false);
        if (intent.kind === 'connect') {
            setActiveModeId(intent.modeId);
            await runAuthentication({
                operation: 'beginConnect',
                service: intent.service,
                modeId: intent.modeId,
                ...(expectedConfigurationRevision
                    ? { expectedConfigurationRevision }
                    : {}),
            });
            return;
        }
        const account = visibleAccounts.find((candidate) => (
            candidate.ref.accountId === intent.account.accountId
            && candidate.ref.service.pluginId === intent.account.service.pluginId
            && candidate.ref.service.localId === intent.account.service.localId
        ));
        setActiveModeId(account?.authenticationModeId ?? null);
        await runAuthentication({
            operation: 'beginReconnect',
            account: intent.account,
            ...(expectedConfigurationRevision
                ? { expectedConfigurationRevision }
            : {}),
        });
    }, [isControllerCurrent, runAuthentication, visibleAccounts]);

    const retryDescription = React.useCallback(async () => {
        if (!isControllerCurrent() || retryingDescription || !('scope' in accountLifetime)) return;
        setRetryingDescription(true);
        try {
            // A known rejection is finished. Retry starts the same intent again (a submitted
            // settings-and-key draft is queued and continues it); uncertain transport outcomes
            // still recover the exact existing attempt below.
            if (pendingIntent && attempt && (isTerminalAttempt(attempt) || attempt.status === 'reconnectRequired')) {
                if ('attemptId' in attempt && attempt.attemptId) cancelDiscardedAttempt(attempt.attemptId);
                const refreshed = await refreshDescription();
                if (!refreshed) return;
                await beginIntent(pendingIntent);
                return;
            }
            const recoverableAttemptId = attempt && 'attemptId' in attempt
                ? attempt.attemptId
                : null;
            if (recoverableAttemptId && serverId) {
                const requestEpoch = setupAttemptEpochRef.current;
                const response = await runConnectedAccountAuthenticationAction({
                    serverId,
                    expectedAccountId: accountLifetime.scope.accountId,
                    executeAction,
                    assertCurrent: assertCapturedAccountCurrent,
                    ...(expectedActiveServer ? { expectedActiveServer } : {}),
                    command: { operation: 'read', attemptId: recoverableAttemptId },
                    signal: getLifecycleSignal(),
                });
                if (!isControllerCurrent()) return;
                // An unchanged non-terminal read does not resolve a lost effectful reply.
                await acceptAttemptResponse(response, requestEpoch, {
                    retainUnresolvedError: !isTerminalAttempt(response) && attempt !== null && response.status === attempt.status,
                });
                return;
            }
            if (await refreshDescription() && isControllerCurrent()) setErrorCode(null);
        } catch (error) {
            if (isControllerCurrent()) setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_account_daemon_unavailable', errorPhase,
                readConnectedServiceSettingsErrorRequestId(error));
        } finally {
            if (isControllerCurrent()) setRetryingDescription(false);
        }
    }, [acceptAttemptResponse, accountLifetime, assertCapturedAccountCurrent, attempt, beginIntent, cancelDiscardedAttempt, errorPhase, executeAction, expectedActiveServer, isControllerCurrent, getLifecycleSignal,
        pendingIntent, refreshDescription, retryingDescription, serverId]);

    const registryModes = accountDescriptionResponse && accountDescriptionResponse.status !== 'described'
        ? undefined : registryEntry?.authenticationModes;
    const descriptorModes = React.useMemo(() => (
        description?.descriptor.authentication.modes ?? declaredAuthentication?.modes ?? registryModes ?? []
    ).filter(offersMode), [description, declaredAuthentication, registryModes, offersMode]);
    const canReadActiveMode = description !== null || selectedModeIsPortable && pendingIntent?.kind === 'reconnect';
    const activeMode: PluginConnectedAccountAuthenticationModeV2 | null =
        configuration?.mode ?? (canReadActiveMode ? descriptorModes.find(candidate => candidate.id === activeModeId) : null)
        ?? accountDirectMode ?? (panelIntent?.kind === 'add' ? selectedSetupMode : null);
    const activeModeKind = activeMode?.kind ?? null;
    const submitManualAuthentication = useEventCallback((
        attemptId: string,
        { fields, displayName, selectedSecrets }: Pick<NonNullable<typeof submittedManualDraftRef.current>, 'fields' | 'displayName' | 'selectedSecrets'>,
    ) => {
        const savedSecretName = listConnectedAccountSecretCredentialKeysV1(activeMode).size > 0 ? displayName?.trim() : undefined;
        return runAuthentication({
            operation: 'submitManual', attemptId, fields,
            ...(savedSecretName ? { savedSecretName } : {}),
            ...(selectedSecrets ? { selectedSecrets } : {}),
        });
    });
    const flowActive = Boolean(accountDirectMode || attempt || configuration || errorCode
        || panelIntent?.kind === 'add' && activeMode?.kind === 'manual');

    const saveConfiguration = useEventCallback(async ({ values, secretValues, selectedSecrets }: Omit<ConnectedAccountConfigurationSubmission, 'values'>
        & Readonly<{ values: ConfigurationDescription['configuration']['values'] }>,
        options?: Readonly<{ settingsStep?: boolean }>) => {
        if (!configuration) return false;
        const accountOwned = configuration.target.kind === 'service';
        const isConfigurationCurrent = accountOwned ? isAccountControllerCurrent : isControllerCurrent;
        if (!isConfigurationCurrent() || !('scope' in accountLifetime)) return false;
        if (configuration.target.kind === 'account' && machineRequired && !machineId) return false;
        // Replies to this submit belong to the draft as it is now (see `acceptAttemptResponse`).
        const requestEpoch = setupAttemptEpochRef.current;
        const requestId = randomUUID();
        setBusy(true);
        try {
            const replacement = await executeAction('connectedServices.configuration.replace', {
                    ...(configuration.target.kind === 'service'
                        ? { service: configuration.target.service, modeId: configuration.target.modeId }
                        : configuration.target.kind === 'attempt'
                            ? { target: { kind: 'attempt', attemptId: configuration.target.attemptId } }
                            : { ...(machineRequired && machineId ? { machineId } : {}),
                                target: { kind: 'account', account: configuration.target.account } }),
                    expectedRevision: configuration.configuration.revision,
                    values,
                    secretValues,
                    ...(configuration.target.kind === 'service' && selectedSecrets
                        ? { selectedSecrets }
                        : {}),
                }, { signal: accountOwned ? getAccountSignal() : getLifecycleSignal(), actionRequestId: requestId });
            if (!isConfigurationCurrent()) return false;
            // Discarded while saving: the abandoned attempt is not continued.
            if (requestEpoch !== setupAttemptEpochRef.current) return false;
            if (!replacement.ok) {
                setErrorCode(replacement.errorCode ?? 'connected_account_configuration_unavailable', 'change', replacement.requestId ?? requestId);
                return false;
            }
            const committed = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.replace'].parse(replacement.result);
            if (configuration.target.kind === 'account') void renewTriggersHoldingAccount(configuration.target.account);
            setConfiguration(null);
            if ((pendingIntent || configurationContinuationAttemptId) && options?.settingsStep !== false) setSettingsStepSaved(true);
            const revision = committed.revision;
            const changeBehavior =
                configuration.mode.configuration?.changeBehavior;
            // The Account commit survives Machine retirement; its old sign-in cannot continue.
            if ((configurationContinuationAttemptId || pendingIntent)
                && !isControllerCurrent()) return true;
            if (configurationContinuationAttemptId) {
                await acceptAttemptResponse(
                    await runConnectedAccountAuthenticationAction({
                        serverId,
                        expectedAccountId: accountLifetime.scope.accountId,
                        executeAction,
                        assertCurrent: assertCapturedAccountCurrent,
                        ...(expectedActiveServer ? { expectedActiveServer } : {}),
                        command: {
                            operation: 'continueConnect',
                            attemptId:
                                configurationContinuationAttemptId,
                            ...(revision
                                ? { expectedConfigurationRevision: revision }
                                : {}),
                        },
                        signal: getLifecycleSignal(),
                    }),
                    requestEpoch,
                );
                if (!isControllerCurrent() || requestEpoch !== setupAttemptEpochRef.current) return false;
            } else if (pendingIntent) {
                await beginIntent(pendingIntent, revision);
            } else if (configurationRepair && configuration.target.kind === 'account') {
                panelRef.current?.onConnected(configuration.target.account);
            } else {
                await refreshDescription();
                if (changeBehavior) {
                    await Modal.alert(
                        t('connectedServices.account.configurationUpdatedTitle'),
                        changeBehavior === 'refresh'
                            ? t('connectedServices.account.configurationRefreshApplied')
                            : undefined,
                    );
                }
            }
            return isConfigurationCurrent();
        } catch (error) {
            if (!isConfigurationCurrent()) return false;
            setErrorCode(readConnectedServiceSettingsErrorCode(error) ?? 'connected_account_configuration_unavailable', 'change',
                readConnectedServiceSettingsErrorRequestId(error) ?? requestId);
            return false;
        } finally {
            if (isConfigurationCurrent()) setBusy(false);
        }
    });

    // A sign-in whose settings step has nothing to fill (every field is the runtime's own) continues
    // on the press that started it: an empty step with a lone Continue is not a choice.
    const configurationNeedsNoInput = configuration !== null && configuration.target.kind === 'attempt'
        && configurationContinuationAttemptId !== null && configuration.mode.configuration !== undefined
        && displayedConnectedAccountConfigurationFields(configuration.mode.configuration.fields).length === 0;
    const continuedConfigurationRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (!configurationNeedsNoInput || !configuration || configuration.target.kind !== 'attempt') return;
        const key = `${configuration.target.attemptId}:${configuration.configuration.revision ?? 'new'}`;
        if (continuedConfigurationRef.current === key) return;
        continuedConfigurationRef.current = key;
        void saveConfiguration({ values: configuration.configuration.values, secretValues: {} }, { settingsStep: false });
    }, [configuration, configurationNeedsNoInput, saveConfiguration]);

    const continueSubmittedManualDraft = useEventCallback(() => {
        const draft = submittedManualDraftRef.current;
        if (busy || !draft?.queued) return;
        if (machineRequired
            && (draft.selectedTarget?.serverIdentityId !== targetSelection.selectedTarget?.serverIdentityId
                || draft.selectedTarget?.machineId !== targetSelection.selectedTarget?.machineId)) {
            setSubmittedManualDraft(null);
            return;
        }
        if (!attempt && !configuration && !pendingIntent && !errorCode && panelIntent?.kind === 'add'
            && noPendingAttempt && description && service && activeMode?.kind === 'manual'
            && (!machineRequired || machineId)) {
            // A first native submit selects its method before the Machine demand
            // settles. Continue that same submitted draft once its target is ready.
            void beginIntent({ kind: 'connect', service, modeId: activeMode.id });
            return;
        }
        if (configuration && draft.configuration) {
            setSubmittedManualDraft({ ...draft, configuration: undefined });
            void saveConfiguration(draft.configuration);
            return;
        }
        if (attempt?.status !== 'awaitingManual') return;
        setSubmittedManualDraft({ ...draft, queued: false, configuration: undefined });
        void submitManualAuthentication(attempt.attemptId, draft);
    });
    React.useEffect(() => {
        continueSubmittedManualDraft();
    }, [activeMode, attempt, beginIntent, busy, configuration, continueSubmittedManualDraft, description, errorCode, machineId, machineRequired,
        noPendingAttempt, panelIntent?.kind, pendingIntent, saveConfiguration, service, targetSelection.selectedTarget]);

    const attemptPresentation = useLayoutPresentationSignal();
    React.useEffect(() => {
        if (!attempt || busy) return;
        const attemptId = 'attemptId' in attempt ? attempt.attemptId : undefined;
        if (!attemptId) return;
        if (attempt.status !== 'starting' && attempt.status !== 'pending' && attempt.status !== 'awaitingDeviceAuthorization') return;
        if (attempt.status === 'pending' && activeModeKind === null) return;
        const expiresAt = attempt.status === 'awaitingDeviceAuthorization' ? attempt.expiresAtMs
            : attempt.status === 'pending' && activeModeKind === 'oauthDeviceCode' ? deviceCodeRef.current?.expiresAtMs : undefined;
        const delayMs = attempt.status === 'awaitingDeviceAuthorization'
            ? attempt.pollIntervalMs
            : attempt.status === 'pending'
            ? Math.max(250, attempt.retryAfterMs)
            : 250;
        if (delayMs === undefined) return;

        // The provider/daemon owns the cadence. Pausing an external approval check must not
        // reset its due time, so returning can promptly show an approval that already settled.
        let nextPollAt: number | null = Date.now() + delayMs;
        const visible = allSignals(attemptPresentation, { get: readHostActivelyViewed, subscribe: subscribeToHostActivelyViewed });
        return followSignal(visible, (presented) => {
            const now = Date.now();
            if (!presented || nextPollAt === null || (expiresAt !== undefined && expiresAt <= now)) return;
            const timeout = setTimeout(() => {
                nextPollAt = null;
                if (expiresAt !== undefined && expiresAt <= Date.now()) return;
                const operation = attempt.status === 'starting' ? 'read'
                    : attempt.status === 'awaitingDeviceAuthorization' || activeModeKind === 'oauthDeviceCode' ? 'pollDevice' : 'reconcile';
                void runAuthentication({ operation, attemptId });
            }, Math.max(0, nextPollAt - now));
            return () => clearTimeout(timeout);
        });
    }, [activeModeKind, attempt, attemptPresentation, busy, runAuthentication]);

    // Restoring a reconnect and preparing Account client settings retain their existing lifecycle.
    // A fresh method's Ready action owns beginning authentication, including after a method change.
    React.useEffect(() => {
        const panel = panelRef.current;
        if (!panel || configurationRepair || defersManualReconnect || accountDirectMode || panelStartedRef.current || !service || !description || machineRequired && !machineId || attempt || busy || !noPendingAttempt) return;
        if (panel.intent.kind === 'reconnect') {
            panelStartedRef.current = true;
            void beginIntent({ kind: 'reconnect', account: { service, accountId: panel.intent.accountId } });
            return;
        }
        if (!preparesInitialClientConfiguration || !selectedSetupMode) return;
        panelStartedRef.current = true;
        void beginIntent({ kind: 'connect', service, modeId: selectedSetupMode.id });
    }, [accountDirectMode, attempt, beginIntent, busy, configurationRepair, defersManualReconnect, description, machineId, machineRequired, noPendingAttempt, preparesInitialClientConfiguration, selectedSetupMode, service]);

    const title = resolveProjectedLocalizedText(description?.descriptor.title, localizeServiceText)
        || (registryEntry
            ? resolveConnectedServiceRegistryEntryDisplayName(registryEntry, t, controllerProps.localizePluginText)
            : t('connectedServices.fallbackName'));
    // The brand alone ("Vercel"), for copy that already says "account" or names the provider's own site.
    const brand = description?.descriptor.ui?.shortName ?? registryEntry?.shortName ?? title;

    const focusedAccountRef = React.useMemo(() => service && focusedAccountId ? { service, accountId: focusedAccountId } : null, [service, focusedAccountId]);
    const presetsUsingAccount = useMachinePresetsUsingAccount(serverId, focusedAccountRef);

    /** One removal decision precedes the shared Action; managed resources retain their review. */
    const revokeAccount = React.useCallback(async (
        profile: ConnectedAccountServiceProfile,
    ): Promise<boolean> => {
        if (!isControllerCurrent() || !('scope' in accountLifetime) || profile.revisionSemantics !== 'revisioned') return false;
        // Bind the incarnation the person was viewing, not a fresh post-approval read.
        const account = profile.ref;
        const expectedCredentialRevision = profile.credentialRevision;
        const memberships = groups.groups.filter((group) => group.members.some((member) => 'ref' in member && sameQualifiedConnectedAccountRef(member.ref, account)));
        const cleanupGroupReferences = memberships.length > 0;
        const pool = memberships.length === 1 ? presentQualifiedConnectedAccountTarget({
            target: { kind: 'group', ...memberships[0]!.ref },
            accounts: [], groups: memberships, labelsByKey, serviceTitle: title,
        }).primaryLabel : null;
        const name = presentQualifiedConnectedAccountTarget({
            target: { kind: 'account', account }, accounts: visibleAccounts, groups: [], labelsByKey,
            serviceTitle: title, presentIdentity: presentAccountIdentity,
        }).primaryLabel;
        const question = pool ? t('connectedServicesSettings.detailRemovePooledConfirmNamed', { pool })
            : cleanupGroupReferences ? t('connectedServicesSettings.detailRemovePooledConfirm')
                : t('connectedServicesSettings.detailRemoveAccountConfirm', { name });
        const revoke = async (managedResourceDispositions?: ManagedResourceDispositionV1[]) => {
            const result = await executeAction('connectedServices.accounts.revoke', {
                ...(machineId && focusedAccountHasMachineAugmentation ? { machineId } : {}), account, expectedCredentialRevision, cleanupGroupReferences,
                ...(managedResourceDispositions ? { managedResourceDispositions } : {}),
            }, { signal: getLifecycleSignal(), confirmed: true });
            if (!isControllerCurrent()) return null;
            if (!result.ok) throw createActionExecuteFailureError(result);
            const reply = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.accounts.revoke'].safeParse(result.result);
            // Approval receipts are not native settlement and must not remove the detail.
            return reply.success ? reply.data : null;
        };

        setBusy(true);
        try {
            const confirmed = await Modal.confirm(t('connectedServicesSettings.detailRemoveAccount'),
                [question, ...(presetsUsingAccount.length > 0 ? [t('connectedServicesSettings.detailRemovePresets', {
                    names: presetsUsingAccount.map(preset => preset.name).join(', ') })] : []),
                    t('connectedServicesSettings.detailRemoveSavedSecrets'),
                    t('connectedServicesSettings.detailRemoveProviderSignOut', { provider: brand })].join('\n\n'), {
                    confirmText: t('connectedServicesSettings.detailRemoveAccount'),
                    cancelText: t('common.cancel'), destructive: true,
                });
            if (!confirmed || !isControllerCurrent()) return false;
            let result = await revoke();
            if (!result || !isControllerCurrent()) return false;
            while (result.status === 'removalReviewRequired') {
                const dispositions = await reviewManagedResourceRemoval(result.resources, undefined,
                    'scope' in accountLifetime ? { accountId: accountLifetime.scope.accountId } : undefined);
                if (!dispositions || !isControllerCurrent()) return false;
                result = await revoke(dispositions);
                if (!result || !isControllerCurrent()) return false;
            }
            if (result.status === 'revoked') {
                if ('savedSecretCleanup' in result && result.savedSecretCleanup === 'incomplete') {
                    await Modal.alertAsync(t('connectedServicesSettings.detailRemoveAccount'),
                        'savedSecretCleanupReason' in result && result.savedSecretCleanupReason === 'unreadable_references'
                            ? t('connectedServicesSettings.detailRemoveSavedSecretCleanupUnreadablePresets')
                            : t('connectedServicesSettings.detailRemoveSavedSecretCleanupIncomplete'));
                }
                return true;
            }
            setErrorCode(
                result.status === 'outcomeUnknown'
                    ? 'connected_account_revoke_outcome_unknown'
                    : readControlFailureCode(
                        result,
                        'connected_account_revoke_unavailable',
                    ),
            );
            return false;
        } catch (error) {
            if (!isControllerCurrent()) return false;
            const code = readConnectedServiceSettingsErrorCode(error);
            if (isActionApprovalDeclinedErrorCode(code)) return false;
            setErrorCode(code ?? 'connected_account_daemon_unavailable');
            return false;
        } finally {
            if (isControllerCurrent()) setBusy(false);
        }
    }, [
        accountLifetime,
        executeAction,
        isControllerCurrent,
        getLifecycleSignal,
        machineId,
        focusedAccountHasMachineAugmentation,
        groups.groups,
        labelsByKey,
        presentAccountIdentity,
        presetsUsingAccount,
        visibleAccounts,
        title,
        brand,
    ]);

    // A browser mode's own-client guide sits with its client ID field and offers the attempt's callback to copy:
    // the mode's own, else the relay at the Home's web app. Only that guide reads the Home's features.
    // Read before the route's early returns below: every render calls the same hooks in the same order.
    const homeFeatures = useServerFeaturesSnapshotForServerId(serverId, { enabled: activeMode?.kind === 'oauthAuthorizationCode'
        && !activeMode.callbackUrl && activeMode.setup !== undefined && activeMode.clientConfiguration !== undefined });
    const homeWebappUrl = homeFeatures.status === 'ready' ? homeFeatures.features.capabilities.server?.webappUrl : undefined;

    // ONE projection of the daemon transport (the `accountPeer` memo) answers
    // every peer-capability question on this route, so a second copy cannot drift
    // into a different peer-class answer.
    const peerTransport = accountPeer.transport;
    const supportsOperation = (
        operation: BuiltInLegacyConnectedAccountOperation,
    ): boolean => {
        if (!peerTransport || !service) return false;
        if (peerTransport.protocol === 'v4') return true;
        return isQualifiedConnectedAccountLegacyOperationSupported({
            service,
            legacyServiceId: peerTransport.legacyServiceId,
            peerClass: peerTransport.peerClass,
            operation,
        });
    };
    const transport = description?.operationTransport;
    const mutationModes = hasAccountDirectSetup || hasPortableAuthenticationModes || transport?.kind === 'v4'
        ? descriptorModes
        : transport?.kind === 'legacy'
            && transport.peerClass === 'revisioned_v2_v3'
            && descriptorModes.length === 1
            ? descriptorModes.filter((mode) => {
                const compatibility =
                    BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID[
                        transport.serviceId
                    ];
                return compatibility
                    ? (
                        Object.values(
                            compatibility.authenticationModeByCredentialKind,
                        ) as readonly string[]
                    ).includes(mode.id)
                    : false;
            })
            : [];
    const legacyMutationModeIds = new Set(
        mutationModes.map((mode) => mode.id),
    );
    const credentialWriteAllowed = hasAccountDirectSetup || selectedModeIsPortable || supportsOperation('credential_write')
        && focusedAccountHasMachineAugmentation
        && (
            transport?.kind === 'v4'
            || legacyMutationModeIds.size === 1
        );

    const configureAccount = React.useCallback((account: QualifiedConnectedAccountRef) => {
        const modeId = visibleAccounts.find(candidate => sameQualifiedConnectedAccountRef(candidate.ref, account))?.authenticationModeId;
        const mode = description?.descriptor.authentication.modes.find(candidate => candidate.id === modeId);
        if (!mode?.configuration) return false;
        setAttempt(null);
        setPendingIntent(null);
        setConfigurationContinuationAttemptId(null);
        setActiveModeId(mode.id);
        void readConfiguration({ kind: 'account', account, modeId: mode.id });
        return true;
    }, [visibleAccounts, description, readConfiguration]);
    const configureRequested = configurationRepair || !controllerProps.panel && readConnectedAccountConfigureRequest(params);
    const configureOpened = React.useRef(false);
    React.useEffect(() => {
        if (!configureRequested || configureOpened.current || !service || !focusedAccountId
            || !credentialWriteAllowed || machineRequired && !machineId || !isControllerCurrent()) return;
        configureOpened.current = configureAccount({ service, accountId: focusedAccountId });
    }, [configureRequested, service, focusedAccountId, credentialWriteAllowed, machineRequired, machineId, isControllerCurrent, configureAccount]);

    if (controllerProps.panel && (!exactRoute || !service)) {
        return <ConnectedServiceSetupFlowBody state={connectedServicesRegistry.status === 'loading' ? 'preparing' : 'unknownService'} />;
    }
    if (!exactRoute || !service) {
        return (
            <ItemList>
                <SettingsPageHeader title={t('settings.connectedServices')} alwaysShowTitle />
                <ItemGroup>
                    <Item
                        title={t('connectedServices.detail.unknownService')}
                        mode="info"
                        showChevron={false}
                    />
                </ItemGroup>
            </ItemList>
        );
    }

    const serviceHeader = (headerTitle: string, machineChip = true) => (
        <SettingsPageHeader
            testID="connected-account-service-header"
            title={headerTitle}
            alwaysShowTitle
            leading={<ConnectedServiceMark legacyServiceId={legacyServiceId} service={service} size="page" />}
            description={t('connectedServicesSettings.servicePurpose', { service: headerTitle })}
            actions={machineChip ? (
                <MachineAdministrationTargetSelector
                    selection={targetSelection}
                    resolveCandidateAvailability={browserMachineAvailability}
                    presentation="chip"
                    testIDPrefix="connected-account-target"
                    chipOpen={targetPickerOpen}
                    onChipOpenChange={setTargetPickerOpen}
                />
            ) : undefined}
        />
    );

    const browserMachineRequirementMessage = browserMachineUnavailableCode
        ? waitingBrowserMachineSupport !== undefined || !hasOnlineBrowserMachine
            ? resolveConnectedServiceSettingsErrorMessage({ code: browserMachineUnavailableCode })
            : t('connectedServicesSettings.setupChooseMachine') : undefined;
    const machineRequirement = browserMachineInventoryLoading ? <ConnectedServiceSetupFlowBody state="preparing" />
        : browserMachineRequirementMessage ? <SurfaceStateCard
        testID="connected-account-browser-machine-unavailable"
        size="line" kind={browserMachineUnavailableCode === BROWSER_SIGN_IN_MACHINE_RECONNECTING ? 'loading' : 'unavailable'}
        title={browserMachineRequirementMessage}
    /> : <ConnectedServiceSetupFlowBody state="chooseMachine" />;

    if (controllerProps.panel && !homeSignInUnavailable && !hasAccountDirectSetup && !hasPortableAuthenticationModes
        && !browserMachineUnavailableCode && machineRequired && (!serverId || !machineId) && !description && !errorCode && !flowActive) {
        return machineRequirement;
    }
    if (!controllerProps.panel && !hasAccountDirectSetup && machineRequired && (!serverId || !machineId) && !accountDetailAvailable && !description && !errorCode) {
        const pendingTitle = registryEntry
            ? resolveConnectedServiceRegistryEntryDisplayName(registryEntry, t, controllerProps.localizePluginText)
            : t('connectedServices.fallbackName');
        if (targetSelection.selectedTarget && !targetSelection.selectedTargetServerMatchesActiveAccount) {
            return <ItemList>{serviceHeader(pendingTitle)}<ItemGroup><Item
                testID="connected-account-account-scope-mismatch" mode="info"
                title={t('connectedServices.accountScopeMismatchTitle')}
                subtitle={t('connectedServices.accountScopeMismatchDescription')} showChevron={false}
            /></ItemGroup></ItemList>;
        }
        // The same one quiet machine line as an account's page, with its own chooser (lab csvc nomachine).
        return (
            <ItemList>
                {serviceHeader(pendingTitle, false)}
                <MachineScopedSection
                    selection={targetSelection}
                    resolveCandidateAvailability={browserMachineAvailability}
                    unselectedInvitation={browserMachineRequirementMessage
                        ? browserMachineRequirementMessage
                        : t('connectedServicesSettings.chooseMachineDescription')}
                    testIDPrefix="connected-account-target"
                >
                    {/* A chosen machine whose inventory has not answered yet is not usable yet. */}
                    {browserMachineUnavailableCode ? machineRequirement
                        : <SurfaceStateCard testID="connected-account-target.state" size="line" kind="loading" title={t('common.loading')} />}
                </MachineScopedSection>
            </ItemList>
        );
    }

    const attemptId = attempt && 'attemptId' in attempt ? attempt.attemptId : null;
    const accountLabels = Object.fromEntries(visibleAccounts.filter((account) => (
        account.ref.service.pluginId === service.pluginId
        && account.ref.service.localId === service.localId
    )).map((account) => [
        account.ref.accountId,
        resolveQualifiedConnectedAccountLabel({
            service,
            accountId: account.ref.accountId,
            labelsByKey,
        }) ?? undefined,
    ]));

    /**
     * A focused detail screen (account or pool) renders its OWN scroll
     * container, so this route must not nest it inside another list. An account
     * retains its identity and facts while signing in; its Sign-in slot hosts
     * the same controller's flow. Other focused routes retain their existing flow owner.
     */
    const authenticationFlowActive = Boolean(attempt || configuration || (errorCode && !accountDetailAvailable));
    const focusedScreenOwnsScroll = (description !== null || accountDetailAvailable)
        && route.focus !== null
        && (route.focus.kind === 'account' || !authenticationFlowActive);

    /** Changing the setup method abandons and cancels the current sign-in. */
    const cancelSetupAttempt = () => {
        resetSetupCompletion();
        // Explicit abandonment also retires a discovered attempt. Keep the panel's automatic
        // initialization retired, while allowing a later explicit device-code request.
        panelStartedRef.current = true;
        setNoPendingAttempt(true);
        flowGenerationRef.current += 1;
        // Every reply still on its way now belongs to the abandoned sign-in (see `runAuthentication`).
        setupAttemptEpochRef.current += 1;
        setConfiguration(null);
        setPendingIntent(null);
        setSettingsStepSaved(false);
        setConfigurationContinuationAttemptId(null);
        setErrorCode(null);
        setAttempt(null);
        deviceCodeRef.current = null;
        accountDirectIdRef.current = null;
        setSubmittedManualDraft(null);
        setBusy(false);
        if (attemptId && attempt) {
            cancelDiscardedAttempt(attemptId);
        }
    };

    /**
     * A setup panel's Cancel is local: the sign-in leaves at once and the panel steps back, whatever
     * the machine is doing. The same cancellation owner releases a running attempt in the
     * background (never awaited, its reply never shown), so it is not offered for resume next time.
     */
    const cancelPanelFlow = () => {
        cancelSetupAttempt();
        panelRef.current?.onCancel?.();
    };
    const panelCancel = controllerProps.panel || route.focus?.kind === 'account' ? cancelPanelFlow : undefined;

    /**
     * The running sign-in or configuration flow (forms, progress, recovery). A new account's flow
     * runs inside the setup panel (`embedded`); reconnecting and configuring an existing
     * account or the service run as page sections.
     */
    const visibleDeviceCode = attempt?.status === 'awaitingDeviceAuthorization' ? attempt
        : attempt?.status === 'pending' && activeModeKind === 'oauthDeviceCode' && deviceCodeRef.current?.attemptId === attempt.attemptId ? deviceCodeRef.current : null;
    // One projection of a mode's declared `setup` for both guides: a manual key's, and a browser mode's own client.
    const presentSetup = (setup: NonNullable<Extract<typeof activeMode, { kind: 'manual' }>['setup']>) => ({
        consoleUrl: setup.url,
        service: brand,
        steps: setup.checklist.map(step => resolveProjectedLocalizedText(step, localizeServiceText)),
        copyValue: setup.command && { label: resolveProjectedLocalizedText(setup.command.label, localizeServiceText),
            value: setup.command.value },
        permissions: setup.permissions?.map(entry => ({ feature: resolveProjectedLocalizedText(entry.feature, localizeServiceText),
            items: entry.items.map(item => resolveProjectedLocalizedText(item, localizeServiceText)) })),
        createKeyTitle: resolveProjectedLocalizedText(setup.createKeyTitle, localizeServiceText),
        billingNote: resolveProjectedLocalizedText(setup.billingNote, localizeServiceText),
        shapeHint: resolveProjectedLocalizedText(setup.shapeHint, localizeServiceText),
    });
    const manualGuide = activeMode?.kind === 'manual' && activeMode.setup ? presentSetup(activeMode.setup) : undefined;
    const clientGuide = activeMode?.kind === 'oauthAuthorizationCode' && activeMode.setup && activeMode.clientConfiguration ? {
        ...presentSetup(activeMode.setup),
        copyValue: { label: t('connectedServicesSettings.keyRedirectUrl'), value: resolveConnectedAccountOAuthCallbackUrlV1({
            ...(activeMode.callbackUrl ? { declared: activeMode.callbackUrl } : {}),
            ...(homeWebappUrl ? { homeWebappUrl } : {}),
        }) },
    } : undefined;
    const combinedFlowActive = panelIntent?.kind === 'add' || pendingIntent !== null || configurationContinuationAttemptId !== null;
    const combinesManualConfiguration = activeMode?.kind === 'manual' && activeMode.configuration !== undefined && combinedFlowActive;
    // A submitted draft belongs to its flow; the next flow starts from the saved settings again.
    if (combinedDraftSubmitted && !combinedFlowActive) setCombinedDraftSubmitted(false);
    const holdsCombinedDraft = combinesManualConfiguration && combinedDraftSubmitted;
    // The queued draft still owes its credential submission. A later settings offer is a continuation.
    const continuesManualConfiguration = holdsCombinedDraft && configuration?.target.kind === 'attempt'
        && !manualDraftQueued && !configurationNeedsNoInput;
    // A known rejection ends its attempt; submitting again starts the same intent over (`retryDescription`).
    const restartsFailedAttempt = pendingIntent !== null && attempt !== null && isTerminalAttempt(attempt);
    // Settings then sign-in is one flow of two steps; a sign-in with no settings step carries no cue.
    const setupStep: ConnectedAccountSetupStep | null = combinesManualConfiguration || configurationNeedsNoInput ? null
        : configuration && activeMode?.configuration && (pendingIntent || configurationContinuationAttemptId)
        ? 'settings'
        : settingsStepSaved && !configuration && attempt
            && (attempt.status === 'awaitingManual' || attempt.status === 'awaitingOAuth' || attempt.status === 'awaitingDeviceAuthorization' || attempt.status === 'pending')
            ? 'signIn'
            : null;
    const setupError = errorCode ? {
        code: errorCode,
        status: errorDiagnostic ? 'unavailable' : attempt && 'code' in attempt && attempt.code === errorCode ? attempt.status : undefined,
        diagnostic: errorDiagnostic ?? (attempt && 'code' in attempt && attempt.code === errorCode && 'diagnostic' in attempt
            ? attempt.diagnostic : undefined),
    } : null;
    const setupErrorRecovery = resolveConnectedServiceSettingsErrorRecovery(setupError);
    const existingAccountId = panelIntent?.kind === 'add' ? readAlreadyConnectedAccountId(setupError) : null;
    const useExistingAccount = () => {
        if (!service || existingAccountId === null) return;
        setSubmittedManualDraft(null);
        setErrorCode(null);
        setAttempt(null);
        completeSetup({ service, accountId: existingAccountId });
    };
    // The key form is on screen: a failure then stands with it, above its footer, instead of below the sheet.
    const manualFormShown = !setupCompleted && activeMode?.kind === 'manual' && (attempt?.status === 'awaitingManual' || Boolean(accountDirectMode)
        || combinesManualConfiguration && (configuration !== null || combinedDraftSubmitted)
        || panelIntent?.kind === 'add' && !attempt);
    const recoverSetupError = () => {
        if (accountDirectMode) {
            setErrorCode(null);
            return;
        }
        const draft = submittedManualDraftRef.current;
        if (draft?.queued && setupErrorRecovery === 'edit') {
            setSubmittedManualDraft({ ...draft, queued: false });
        }
        void retryDescription();
    };
    /** One failure line with its one next step, through the shared state owner; no step when the form beside it is the fix. */
    const renderSetupError = (retry: (() => void) | null) => errorCode ? (
        <SurfaceStateCard
            testID="connected-account:error"
            size="line"
            kind="error"
            // ONE owner turns a daemon error code into copy, so this
            // screen never re-decides which failures are explainable.
            title={readConnectedAccountOAuthDenialReason(setupError) ?? resolveConnectedServiceSettingsErrorMessage(setupError, errorPhase === 'load'
                ? { phase: 'load', serviceName: title }
                : errorPhase === 'oauthCompletion' ? { phase: 'oauthCompletion' } : undefined)}
            action={existingAccountId !== null ? {
                label: t('machineAgents.useThisAccount'),
                testID: 'connected-account:error:use-existing',
                disabled: busy,
                onPress: useExistingAccount,
            } : retry ? {
                label: setupErrorRecovery === 'edit' ? t('common.edit') : t('common.retry'),
                testID: 'connected-account:error:retry',
                busy: retryingDescription,
                disabled: busy || retryingDescription,
                onPress: retry,
            } : undefined}
            // One row: Details sits beside Retry on the trailing edge; it opens the typed code and the
            // request identity, never provider prose. A new failure starts it closed.
            key={`${errorDetailsCode ?? errorCode}:${errorRequestId ?? attemptId ?? ''}`}
            diagnosticCode={errorDetailsCode ?? errorCode}
            diagnosticDetail={errorRequestId ?? attemptId}
        />
    ) : null;
    const editsFromFooter = !!panelCancel && !!errorCode && !holdsCombinedDraft && !manualFormShown
        && setupErrorRecovery === 'edit' && attempt?.status !== 'outcomeUnknown';
    const renderFlow = (embedded: boolean) => (
        <>
            {setupStep && activeMode ? <ConnectedAccountSetupStepCue step={setupStep} signInLabel={resolveConnectedAccountModeTitle(activeMode, localizeServiceText)} /> : null}
            {manualFormShown && activeMode?.kind === 'manual' ? (
                <ConnectedAccountManualForm
                    embedded={embedded}
                    key={`manual:${activeMode.id}`}
                    title={resolveProjectedLocalizedText(activeMode.title, localizeServiceText) || title}
                    // In the Connect sheet the steps already say what an import reads; a page keeps its lead line.
                    lead={activeMode.credentialOrigin === 'native_import' && !controllerProps.panel?.machineField
                        ? t('connectedServicesSettings.setupImportLead', { service: title }) : undefined}
                    localize={localizeServiceText}
                    fields={activeMode.fields}
                    initialDraft={submittedManualDraftRef.current ?? undefined}
                    // Without it the form takes a new key only: a sign-in accepts a saved key just for the fields its service links.
                    accountLifetime={(!accountDirectMode || panelIntent?.kind === 'add') && 'scope' in accountLifetime
                        && listConnectedAccountSecretCredentialKeysV1(activeMode).size > 0 ? accountLifetime : undefined}
                    configuration={combinesManualConfiguration && activeMode.configuration
                        && (!attempt || configuration || combinedDraftSubmitted) ? {
                            fields: activeMode.configuration.fields,
                            values: configuration?.configuration.values
                                ?? (completedInstallation?.scope === installationScope ? completedInstallation.configuration : {}),
                            configuredSecretFieldIds: configuration?.configuration.configuredSecretFieldIds ?? [],
                            ...(configuration?.target.kind === 'service' ? { secretRefs: configuration.configuration.secretRefs ?? {} } : {}),
                            accountLifetime: 'scope' in accountLifetime ? accountLifetime : undefined,
                        } : undefined}
                    guided={manualGuide}
                    submitting={busy || retryingDescription || manualDraftQueued && !attempt && !configuration && !errorCode}
                    navigation={navigation}
                    onCancel={panelCancel}
                    submitLabel={continuesManualConfiguration ? t('common.continue')
                        : activeMode.credentialOrigin === 'native_import' ? t('connectedServicesSettings.importLogin') : undefined}
                    // The failure sits once with the draft it refused, above its footer (owner 11-19); a submitted combined
                    // draft's Retry submits the values on screen, any other failure keeps its own recovery.
                    renderFailure={errorCode ? resubmit => renderSetupError(holdsCombinedDraft
                        ? setupErrorRecovery === 'retry' ? resubmit : null
                        : recoverSetupError) : undefined}
                    onSubmit={async ({ fields, selectedSecrets, displayName, configuration: configurationDraft }) => {
                        if (accountDirectMode) return saveAccountCredential({ fields, ...(selectedSecrets ? { selectedSecrets } : {}), ...(displayName ? { displayName } : {}) });
                        if (!attempt || configuration || restartsFailedAttempt) {
                            if (configurationDraft) setCombinedDraftSubmitted(true);
                            setSubmittedManualDraft({
                                fields, displayName, selectedTarget: targetSelection.selectedTarget,
                                queued: true, descriptorFields: activeMode.fields,
                                ...(selectedSecrets ? { selectedSecrets } : {}),
                                ...(configurationDraft && !configuration ? { configuration: configurationDraft } : {}),
                            });
                            panelRef.current?.onModeChange?.(activeMode.id);
                            if (configuration && configurationDraft) {
                                await saveConfiguration(configurationDraft);
                                // The queued credential still belongs to this mounted form.
                                return false;
                            }
                            if (restartsFailedAttempt) {
                                // The queued draft continues the restarted intent, settings first.
                                await retryDescription();
                                return false;
                            }
                            if (panelIntent?.kind === 'add' && !pendingIntent && !errorCode) {
                                // Selecting the method can change native readiness. Its
                                // existing queued-draft effect admits the first submission.
                                setActiveModeId(activeMode.id);
                                continueSubmittedManualDraft();
                                return false;
                            }
                            await beginIntent({ kind: 'connect', service, modeId: activeMode.id });
                            return false;
                        }
                        if (attempt?.status !== 'awaitingManual') return false;
                        setSubmittedManualDraft({
                            fields, displayName, selectedSecrets, selectedTarget: targetSelection.selectedTarget,
                            queued: false, descriptorFields: activeMode.fields,
                        });
                        return submitManualAuthentication(attempt.attemptId, { fields, displayName, selectedSecrets });
                    }}
                />
            ) : null}

            {attempt?.status === 'awaitingOAuth' ? (
                <ConnectedAccountOAuthForm
                    embedded={embedded}
                    key={attempt.attemptId}
                    authorizationUrl={attempt.authorizationUrl ?? ''}
                    callbackUrl={attempt.callbackUrl}
                    allowRawAuthorizationCode={activeMode?.kind === 'oauthAuthorizationCode' && activeMode.allowRawAuthorizationCode === true}
                    submitting={busy}
                    navigation={navigation}
                    onCancel={panelCancel}
                    onSubmit={(completion) => runAuthentication({
                        operation: 'completeOAuth',
                        attemptId: attempt.attemptId,
                        completion,
                    })}
                />
            ) : null}

            {visibleDeviceCode ? (
                <ConnectedAccountDeviceForm
                    embedded={embedded}
                    key={visibleDeviceCode.attemptId}
                    verificationUri={visibleDeviceCode.verificationUri}
                    verificationUriComplete={visibleDeviceCode.verificationUriComplete}
                    userCode={visibleDeviceCode.userCode}
                    expiresAtMs={visibleDeviceCode.expiresAtMs}
                    serviceTitle={title}
                    busy={busy}
                    automaticPolling={visibleDeviceCode.pollIntervalMs !== undefined || attempt?.status === 'pending'}
                    onCancel={panelCancel}
                    onPoll={async () => {
                        await runAuthentication({
                            operation: 'pollDevice',
                            attemptId: visibleDeviceCode.attemptId,
                        });
                    }}
                    onResume={async () => {
                        await runAuthentication({
                            operation: 'resumeDevice',
                            attemptId: visibleDeviceCode.attemptId,
                        });
                    }}
                />
            ) : null}

            {configurationNeedsNoInput ? (
                <SurfaceStateCard testID="connected-service-setup:preparing" size="line" kind="loading"
                    title={t('connectedServices.deviceAuth.preparing')} />
            ) : configuration && activeMode?.configuration && !combinesManualConfiguration ? (
                <ConnectedAccountConfigurationForm
                    embedded={embedded}
                    key={`${JSON.stringify(configuration.target)}:${configuration.configuration.revision ?? 'new'}`}
                    title={resolveProjectedLocalizedText(activeMode.title, localizeServiceText) || title}
                    localize={localizeServiceText}
                    fields={activeMode.configuration.fields}
                    values={configuration.configuration.values}
                    configuredSecretFieldIds={
                        configuration.configuration.configuredSecretFieldIds
                    }
                    secretRefs={configuration.target.kind === 'service'
                        ? configuration.configuration.secretRefs ?? {}
                        : undefined}
                    accountLifetime={'scope' in accountLifetime ? accountLifetime : undefined}
                    saving={busy}
                    navigation={navigation}
                    onCancel={panelCancel}
                    guide={clientGuide}
                    guideFieldId={clientGuide && activeMode?.kind === 'oauthAuthorizationCode' ? activeMode.clientConfiguration?.clientIdFieldId : undefined}
                    onSubmit={saveConfiguration}
                />
            ) : null}

            {attempt?.status === 'outcomeUnknown' ? (panelCancel ? (
                <ConnectedServiceSetupFlowActions
                    onCancel={panelCancel}
                    primary={{
                        testID: 'connected-account:reconcile',
                        label: t('common.retry'),
                        disabled: busy,
                        onPress: () => void runAuthentication({ operation: 'reconcile', attemptId: attempt.attemptId }),
                    }}
                />
            ) : (
                <ConnectedAccountFormSection embedded={embedded} title={t('connectedServices.detail.actionsGroupTitle')}>
                    <Item
                        testID="connected-account:reconcile"
                        title={t('common.retry')}
                        disabled={busy}
                        onPress={() => {
                            void runAuthentication({
                                operation: 'reconcile',
                                attemptId: attempt.attemptId,
                            });
                        }}
                    />
                </ConnectedAccountFormSection>
            )) : null}

            {errorCode && !holdsCombinedDraft && !manualFormShown ? (
                <ConnectedAccountFormSection embedded={embedded}>
                    {/* A refused key is fixed by editing it: the sheet's footer carries that one way on, so the line doesn't repeat it (REREVIEW-H P2-3). */}
                    {renderSetupError(editsFromFooter ? null : recoverSetupError)}
                </ConnectedAccountFormSection>
            ) : null}
            {editsFromFooter ? (
                <ConnectedServiceSetupFlowActions
                    onCancel={panelCancel}
                    primary={{
                        testID: 'connected-account:error:primary',
                        label: t('common.edit'),
                        disabled: busy || retryingDescription,
                        onPress: recoverSetupError,
                    }}
                />
            ) : null}

            {/* A setup panel cancels locally, from the flow's own footer (`panelCancel`). */}
            {!panelCancel && attemptId && attempt && !isTerminalAttempt(attempt) ? (
                <ConnectedAccountFormSection embedded={embedded} title={t('connectedServices.detail.actionsGroupTitle')}>
                    <Item
                        testID="connected-account:cancel"
                        title={t('common.cancel')}
                        disabled={busy}
                        onPress={() => {
                            void runAuthentication({ operation: 'cancel', attemptId });
                        }}
                    />
                </ConnectedAccountFormSection>
            ) : null}
        </>
    );

    if (controllerProps.panel && homeSignInUnavailable) {
        return <>
            <SurfaceStateCard testID="connected-account-home-sign-in-unavailable" size="line" kind="unavailable"
                title={t('connectedServicesSettings.setupHomeSignInUnavailable', { service: brand })} />
            <ConnectedServiceSetupFlowActions onCancel={panelCancel} />
        </>;
    }
    if (controllerProps.panel) {
        const panelIntent = controllerProps.panel.intent;
        const ranked = panelIntent.kind === 'add'
            ? rankConnectedAccountSetupModes(descriptorModes, leadModeId)
            : reconnectOAuthMode && savedManualMode ? rankConnectedAccountSetupModes([reconnectOAuthMode, savedManualMode]) : [];
        const switchLabels = resolveConnectedAccountSetupMethodSwitchLabels(ranked.map((entry) => entry.mode), brand, localizeServiceText);
        // Declared methods can be chosen before an execution host is requested.
        // The initial Account-only description is not a native sign-in failure.
        const choosingMethod = panelIntent.kind === 'add' && !hasExplicitAuthenticationIntent
            && ranked.length > 0
            && !accountDirectMode && !attempt && !configuration
            && !(initialDeviceSetup && errorCode);
        // The selected way to sign in shows its own first step: a code or browser sign-in is one primary
        // named for what it does. That press is the explicit choice (R8-9); nothing starts before it.
        const startableMode = !attempt && !configuration && !accountDirectMode
            ? offersFreshOAuth ? reconnectOAuthMode : activeMode : null;
        const startPrimary = service && startableMode
            && (startableMode.kind === 'oauthDeviceCode' || startableMode.kind === 'oauthAuthorizationCode') ? {
            testID: startableMode.kind === 'oauthDeviceCode' ? 'connected-account-device:start' : 'connected-account-oauth:start',
            loading: busy,
            disabled: busy || (initialDeviceSetup && accountModeIds === null)
                || (!offersFreshOAuth && (hasExplicitAuthenticationIntent || restoresInitialDeviceAttempt) && !noPendingAttempt)
                || (hasExplicitAuthenticationIntent && !credentialWriteAllowed) || (machineRequired && !machineId),
            onPress: () => {
                panelStartedRef.current = true;
                panelRef.current?.onModeChange?.(startableMode.id);
                void beginIntent({ kind: 'connect', service, modeId: startableMode.id });
            },
        } : null;
        // A browser sign-in leads with where it goes (lab journey-deploy A2b): the service's mark and name, then what
        // happens there; the primary alone says "Continue on <site>" (DR4 D22: the row never repeats its label).
        // A code sign-in keeps its one line.
        const methodStart = startPrimary && startableMode ? startableMode.kind === 'oauthAuthorizationCode' ? (
            <>
                <ConnectedServiceBrowserHandoff
                    description={resolveConnectedAccountSetupMethodDescription(startableMode, brand)?.text ?? ''}
                />
                <ConnectedServiceSetupFlowActions onCancel={panelCancel}
                    primary={{
                        ...startPrimary,
                        label: offersFreshOAuth ? resolveConnectedAccountModeTitle(startableMode, localizeServiceText) : t('connectedServicesSettings.setupContinueOn', {
                            service: brand,
                        }),
                        opensOutside: true,
                    }} />
            </>
        ) : (
            <ConnectedServiceSetupFlowActions
                onCancel={panelCancel}
                description={t('connectedServicesSettings.setupStartDevice')}
                primary={{ ...startPrimary, label: resolveConnectedAccountModeTitle(startableMode, localizeServiceText) }}
            />
        ) : null;
        // The sheet names the sign-in's Machine under the steps: where a native login is read, or where the sign-in runs.
        const machineFieldHost = controllerProps.panel.machineField;
        const machineFieldMode = descriptorModes.find(mode => mode.id === selectedAuthenticationModeId);
        const machineFieldLabel = machineFieldMode?.kind === 'manual' && machineFieldMode.credentialOrigin === 'native_import'
            ? t('connectedServicesSetup.importFrom') : t('connectedServicesSetup.signInOn');
        // Only another Machine helps an Account whose online ones, if any, are all Restricted.
        // This Account has no Machine at all, so a chooser or a second method would offer nothing: the one notice and
        // "Add a machine" are the whole step.
        const addMachineOffered = browserMachineUnavailableCode !== undefined && onlyRestrictedMachinesOnline;
        const noMachineToSignInOn = addMachineOffered && !hasPortableAuthenticationModes && targetSelection.pickerRows.length === 0;
        const machineField = machineFieldHost && (machineRequired || machineInstallationPending) && !noMachineToSignInOn ? {
            label: machineFieldLabel,
            control: (
                <MachineAdministrationTargetSelector
                    // The Machine is a field of this sign-in: choosing it leaves no editor, so it asks about no draft.
                    selection={{ ...targetSelection, changeIntent: 'draft' }}
                    resolveCandidateAvailability={machineInstallationPending ? undefined : browserMachineAvailability}
                    disabled={machineFieldHost.disabled}
                    presentation="field"
                    chipLabel={machineFieldLabel}
                    testIDPrefix="connected-service-setup-target"
                />
            ),
        } : undefined;
        // Nothing else is under way and the chosen method signs in on a Machine that is not chosen yet.
        const awaitsMachineChoice = machineRequired && !machineId && !flowActive && !choosingMethod;
        const installation = machineInstallationPending && machineSetupDeclaration ? (
            <ConnectedAccountMachineInstallation key={installationScope} declaration={machineSetupDeclaration}
                serverId={serverId} machineId={selectedMachineId}
                machineName={getMachineSentenceName(selectedExecutionTarget?.machine)}
                online={selectedExecutionTarget ? targetSelection.state.kind === 'online' : null}
                localize={localizeServiceText} onCancel={panelCancel}
                onReady={configurationValues => setCompletedInstallation({ scope: installationScope, configuration: configurationValues })} />
        ) : null;
        // What the body shows for the chosen method; its first step is only the footer's start action before it runs.
        const machineRequirementStep = addMachineOffered ? (
            <>
                {machineRequirement}
                <ConnectedServiceSetupFlowActions onCancel={panelCancel}
                    primary={{ testID: 'connected-account-add-machine', label: t('settings.addMachine'),
                        onPress: () => presentMachineAddSheet({ serverId, purpose: 'machine', onUseMachine: () => {} }) }} />
            </>
        ) : machineRequirement;
        const panelFlow = installation ?? (browserMachineUnavailableCode ? machineRequirementStep : choosingMethod ? activeMode?.kind === 'manual' ? renderFlow(true) : methodStart : (hasAccountDirectSetup || hasPortableAuthenticationModes) && machineRequired && !machineId && !attempt && !configuration ? machineRequirement : flowActive ? renderFlow(true) : awaitsMachineChoice ? machineRequirement : methodStart);
        return (
            <>
            <ConnectedAccountActionApprovalNotice execution={actionExecution} testID="connected-account-approval-pending" />
            <ConnectedServiceSetupFlowBody
                // A method that signs in on a Machine waits for one, not for a description it cannot load
                // without one: until it is chosen the body says so, never an endless Preparing line.
                state={waitingForHomeSignIn || browserMachineInventoryLoading && !installation ? 'preparing'
                    : installation || browserMachineUnavailableCode || choosingMethod || offersFreshOAuth || flowActive || awaitsMachineChoice
                    || hasAccountDirectSetup && !machineId ? 'ready' : description === null && !errorCode ? 'preparing' : 'ready'}
                methods={noMachineToSignInOn ? [] : ranked.map((entry, index) => {
                    const description = resolveConnectedAccountSetupMethodDescription(entry.mode, brand);
                    const switchLabel = switchLabels[index];
                    return {
                        id: entry.mode.id,
                        title: resolveConnectedAccountSetupMethodTitle(entry.mode, localizeServiceText),
                        icon: resolveConnectedAccountSetupMethodIcon(entry.mode),
                        ...(description ? { description: description.text, descriptionNeeded: description.needed } : {}),
                        ...(switchLabel ? { switchLabel } : {}),
                    };
                })}
                activeMethodId={offersFreshOAuth ? reconnectOAuthMode?.id : activeMode?.id ?? activeModeId}
                methodsDisabled={busy}
                onSelectMethod={(modeId) => {
                    if (modeId === activeModeId && flowActive || offersFreshOAuth && modeId === reconnectOAuthMode?.id) return;
                    cancelSetupAttempt();
                    discoveredScopeRef.current = null;
                    setNoPendingAttempt(false);
                    panelStartedRef.current = false;
                    setActiveModeId(modeId === reconnectOAuthMode?.id ? null : modeId);
                    panelRef.current?.onModeChange?.(modeId);
                }}
                machineField={machineField}
                flow={panelFlow}
                flowIsStartAction={panelFlow !== null && panelFlow === methodStart}
            />
            </>
        );
    }

    const passiveSignInUnavailable = accountDetailAvailable && errorCode && errorPhase === 'load'
        && !pendingIntent && !attempt && !configuration;
    const routeBody = (
        <>
            <ConnectedAccountActionApprovalNotice execution={actionExecution} testID="connected-account-approval-pending" />
            {(description !== null || accountDetailAvailable)
                && !(route.focus !== null && route.focus.kind !== 'account' && authenticationFlowActive) ? (
                <ConnectedAccountServiceContent
                    machineId={focusedAccountHasMachineAugmentation ? machineId || null : null}
                    testConnectionMachineId={selectedMachineId || undefined}
                    offersConnectionTest={[description?.descriptor.capabilities, serviceCapabilities].some(capabilities =>
                        capabilities?.includes(CONNECTED_ACCOUNT_CONNECTION_TEST_CAPABILITY) === true)}
                    signInUnavailable={passiveSignInUnavailable
                        ? <SurfaceStateCard testID="qualified-account-detail:live-unavailable" size="line" kind="unavailable" title={t('common.unavailable')} />
                        : undefined}
                    signInFlow={focusedScreenOwnsScroll && route.focus?.kind === 'account'
                        && !passiveSignInUnavailable && (attempt || configuration || errorCode)
                        ? attempt && 'attemptId' in attempt && attempt.attemptId === collapsedRestoredAttemptId ? (
                                // Found, not asked for: one line until the person continues it (lab A1).
                                <SurfaceFreshnessLine
                                    testID="qualified-account-detail:sign-in-pending"
                                    reason={t('connectedServicesSettings.signInInProgress')}
                                    glyph="sign-in"
                                    actions={[
                                        { testID: 'qualified-account-detail:sign-in-pending:continue', label: t('common.continue'),
                                            emphasis: 'primary', onPress: () => setCollapsedRestoredAttemptId(null) },
                                        { testID: 'qualified-account-detail:sign-in-pending:cancel', label: t('common.cancel'),
                                            onPress: () => { setCollapsedRestoredAttemptId(null); cancelSetupAttempt(); } },
                                    ]}
                                />
                            ) : renderFlow(true) : undefined}
                    // Stored identity and removal belong to the Account. A native sign-in needs a
                    // machine. One quiet line in the Sign-in group says so, with its own chooser, and nothing
                    // shows while a usable machine is chosen (lab csvc nomachine).
                    machineScopeLine={!machineRequired || targetSelection.state.kind === 'online' ? undefined : (
                        <MachineScopedSection
                            embedded
                            selection={targetSelection}
                            unselectedInvitation={resolveConnectedAccountAccessMode(focusedSavedAccount)?.kind === 'apiKey'
                                ? t('connectedServicesSettings.accountMachineInvitationKey')
                                : t('connectedServicesSettings.accountMachineInvitation')}
                            testIDPrefix="connected-account-target"
                        />
                    )}
                    machineSetupSection={focusedScreenOwnsScroll && route.focus?.kind !== 'account' ? renderFlow(false) : undefined}
                    serverId={serverId}
                    teamCredentialResourcesEnabled={teamCredentialResourcesEnabled}
                    localize={localizeServiceText}
                    title={title}
                    brand={brand}
                    quotaResetSupported={description?.descriptor.recoveryCredits?.supported === true}
                    service={service}
                    legacyServiceId={legacyServiceId}
                    focus={route.focus}
                    modes={description ? mutationModes : descriptorModes}
                    accounts={visibleAccounts}
                    serviceConfigurationStatusByModeId={
                        serviceConfigurationStatusByModeId
                    }
                    accountLabels={accountLabels}
                    labelsByKey={labelsByKey}
                    groups={groups}
                    busy={busy}
                    isControllerCurrent={isControllerCurrent}
                    onRenameAccount={'scope' in accountLifetime && profile.id === accountLifetime.scope.accountId ? renameAccount : undefined}
                    onConfigureAccount={credentialWriteAllowed ? configureAccount : undefined}
                    onConfigureService={'scope' in accountLifetime
                        && descriptorModes.some(mode => mode.configuration?.scope === 'service') ? (modeId) => {
                        // Account configuration admission resolves the current declared
                        // mode through configuration.get; native peer availability is
                        // neither its permission nor its descriptor authority.
                        setAttempt(null);
                        setPendingIntent(null);
                        setConfigurationContinuationAttemptId(null);
                        setActiveModeId(modeId);
                        void readConfiguration({
                            kind: 'service',
                            service,
                            modeId,
                        });
                    } : undefined}
                    onBeginReconnect={credentialWriteAllowed ? (account, intent) => {
                        if (busy) return;
                        if (intent === 'reconnect' && 'scope' in accountLifetime
                            && resolveManualReconnectMethods(declaredAuthentication, account.authenticationModeId)) {
                            fireAndForget(presentConnectSheet({
                                scope: accountLifetime.scope,
                                service: account.ref.service,
                                account: account.ref,
                                intent: 'reconnect',
                                initialMachineTarget: targetSelection.selectedTarget,
                            }).then(result => {
                                if (result.kind === 'connected' && result.account.accountId === account.ref.accountId && isControllerCurrent()) {
                                    return refreshDescription();
                                }
                            }), { tag: 'ConnectedAccountDetail.reconnect' });
                            return;
                        }
                        resetSetupCompletion();
                        setErrorCode(null);
                        void beginIntent({ kind: 'reconnect', account: account.ref });
                    } : undefined}
                    canReconnectAccount={(account) => (
                        account.authenticationModeId !== null && accountModeIds?.includes(account.authenticationModeId) === true
                        || transport?.kind === 'v4'
                        || (
                            account.authenticationModeId !== null
                            && legacyMutationModeIds.has(
                                account.authenticationModeId,
                            )
                        )
                    )}
                    onDisconnectAccount={'scope' in accountLifetime && profile.id === accountLifetime.scope.accountId ? revokeAccount : undefined}
                />
            ) : null}
            {description === null && !accountDetailAvailable && !errorCode ? (
                <ItemGroup>
                    <Item
                        title={t('connectedServices.deviceAuth.preparing')}
                        mode="info"
                        showChevron={false}
                    />
                </ItemGroup>
            ) : null}

            {!focusedScreenOwnsScroll ? renderFlow(false) : null}
        </>
    );

    return focusedScreenOwnsScroll ? routeBody : (
        <ItemList
            keyboardAware={authenticationFlowActive}
            keyboardShouldPersistTaps={authenticationFlowActive ? 'handled' : undefined}
        >
            {route.focus === null ? serviceHeader(title, machineRequired) : null}
            {routeBody}
        </ItemList>
    );
});

function ConnectedAccountDetailServiceShell(
    props: Omit<ConnectedAccountServiceControllerProps, 'panel' | 'serviceFacts'> & Readonly<{
        service: NonNullable<ReturnType<typeof resolveQualifiedConnectedAccountSettingsRoute>>['service'];
        flowKey: string;
    }>,
) {
    const { service, flowKey, ...flowProps } = props;
    const { activeServer, targetSelection } = flowProps;
    const { accountLifetime, getAccountSignal, isAccountControllerCurrent, assertCapturedAccountCurrent } =
        useConnectedAccountControllerLifetime();
    const serverId = asStringParam(activeServer.serverId);
    const expectedActiveServer = React.useMemo(
        () => ({ serverId, generation: activeServer.generation }),
        [activeServer.generation, serverId],
    );
    const serviceRef = React.useMemo(
        () => ({ pluginId: service.pluginId, localId: service.localId }),
        [service.localId, service.pluginId],
    );
    const description = useConnectedAccountServiceDescription({
        serverId,
        expectedAccountId: 'scope' in accountLifetime ? accountLifetime.scope.accountId : null,
        service: serviceRef,
        selectedMachineId: targetSelection.selectedTargetServerMatchesActiveAccount
            ? targetSelection.selectedTarget?.machineId : undefined,
        expectedActiveServer,
        getSignal: getAccountSignal,
        assertCurrent: assertCapturedAccountCurrent,
        isCurrent: isAccountControllerCurrent,
        enabled: true,
    });
    const [configuration, setConfiguration] = React.useState<ServiceConfigurationObservation | null>(null);
    return <ConnectedAccountServiceController key={flowKey} {...flowProps}
        serviceFacts={{ description, configuration, setConfiguration }} />;
}

export function ConnectedAccountServiceView() {
    const params = useLocalSearchParams();
    const localizePluginText = useProjectedPluginLocalizedTextResolver();
    const connectedServicesRegistry =
        useProjectedConnectedServicesRegistry();
    const activeServer = useActiveServerSnapshot();
    const activeAccountScope = useActiveServerAccountScope();
    const focusedRoute = React.useMemo(
        () => resolveQualifiedConnectedAccountSettingsRoute(params, connectedServicesRegistry.entries),
        [connectedServicesRegistry.entries, params],
    );
    const [machineRequired, setMachineRequired] = React.useState(false);
    const onMachineRequirementChange = React.useCallback((required: boolean) => setMachineRequired(required), []);
    // Native-only accounts need a peer to discover their description. Account-hosted
    // descriptions can resolve placement first, so an idle detail need not observe Machines.
    const needsNativeDescription = focusedRoute?.focus?.kind === 'account'
        && !getConnectedAccountAuthentication(focusedRoute.service, connectedServicesRegistry)?.account;
    const targetSelection = useMachineAdministrationTargetSelection(
        MACHINE_ADMINISTRATION_SELECTION_KEYS_V1.connectedAccounts,
        { enabled: machineRequired || needsNativeDescription, rows: machineRequired ? 'choices' : 'selected' },
    );
    const controllerKey = [
        activeAccountScope
            ? serverAccountScopeKeySuffix(activeAccountScope)
            : 'no-active-account',
        String(activeServer.generation ?? ''),
        asStringParam(params.pluginId),
        asStringParam(params.localId),
        asStringParam(params.serviceId),
    ].join('\u0000');
    const flowKey = [
        asStringParam(params.accountId),
        asStringParam(params.groupId),
        asStringParam(params.configure),
    ].join('\u0000');

    const navigation = useNavigation();
    React.useLayoutEffect(() => {
        // Every screen of this route is an entity page whose `PageHeader` names the service,
        // account or pool (`alwaysShowTitle`), so the native header keeps an empty title: one
        // title on phones. `useNavigation` returns null outside a navigator (previews, tests).
        if (!navigation) return;
        navigation.setOptions({ headerTitle: '' });
    }, [navigation]);

    if (focusedRoute && readConnectedAccountAddRequest(params)) {
        return <ConnectedServicesSettingsView connectRequest={{
            service: focusedRoute.service,
            ...(focusedRoute.focus?.kind === 'account' ? { account: { service: focusedRoute.service, accountId: focusedRoute.focus.accountId } } : {}),
        }} />;
    }

    if (focusedRoute && focusedRoute.focus === null) {
        return <Redirect href={CONNECTED_ACCOUNTS_SETTINGS_ROUTE} />;
    }

    const flowProps = {
        params, connectedServicesRegistry, activeServer, targetSelection, onMachineRequirementChange, localizePluginText, navigation,
    };
    return focusedRoute?.focus?.kind === 'account'
        ? <ConnectedAccountDetailServiceShell key={controllerKey} {...flowProps} service={focusedRoute.service} flowKey={flowKey} />
        : <ConnectedAccountServiceController key={`${controllerKey}\u0000${flowKey}`} {...flowProps} />;
}

/**
 * The sign-in for one service hosted in a setup panel (the in-place Connect panel on Connected
 * services and Home, the account's "Sign in again", and their modal twin). It is the same controller
 * as the service page — same commands, forms, recovery and pending-attempt resume — presenting only
 * the way to sign in and the running flow. The panel owns the machine choice (`targetSelection`).
 */
export function ConnectedAccountSetupController(props: Readonly<{
    service: Readonly<{ pluginId: string; localId: string }>;
    panel: ConnectedAccountSetupPanelIntent;
    targetSelection: MachineAdministrationTargetSelectionV1;
    registry?: ConnectedServiceRegistrySnapshot;
}>) {
    const localizePluginText = useProjectedPluginLocalizedTextResolver();
    const focusedRegistry = useProjectedConnectedServicesRegistry();
    const connectedServicesRegistry = props.registry ?? focusedRegistry;
    const activeServer = useActiveServerSnapshot();
    const activeAccountScope = useActiveServerAccountScope();
    const navigation = useNavigation();
    const params = React.useMemo(
        () => ({ pluginId: props.service.pluginId, localId: props.service.localId }),
        [props.service.localId, props.service.pluginId],
    );
    const intentKey = props.panel.intent.kind === 'reconnect' ? `reconnect:${props.panel.intent.accountId}` : 'add';
    // Account scope and intent own the draft. The inner native lifetime owns Machine changes.
    const controllerKey = [
        activeAccountScope ? serverAccountScopeKeySuffix(activeAccountScope) : 'no-active-account',
        String(activeServer.generation ?? ''),
        props.service.pluginId,
        props.service.localId,
        intentKey,
    ].join('\u0000');
    return (
        <ConnectedAccountServiceController
            key={controllerKey}
            params={params as ReturnType<typeof useLocalSearchParams>}
            connectedServicesRegistry={connectedServicesRegistry}
            activeServer={activeServer}
            targetSelection={props.targetSelection}
            localizePluginText={localizePluginText}
            navigation={navigation}
            panel={props.panel}
        />
    );
}
