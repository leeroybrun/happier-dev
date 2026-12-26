import { WorkflowStepExecutionSelectionSchema, type WorkflowStepExecutionSelection } from '@happier-dev/protocol/workflows/workflowV1';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import { expect, vi } from 'vitest';
import { Modal } from '@/modal';
import { createModalModuleMock } from './mocks/modal';
import { installNativeRuntimeFetchBoundary } from './harness/nativeRuntimeFetch';
import { TokenStorage, type AuthCredentials } from '@/auth/storage/tokenStorage';
import type { RegistryKindV1 } from '@happier-dev/protocol/registries';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import type { MachineAdministrationTargetV1 } from '@happier-dev/protocol/account/settings/machineAdministrationSelectionsV1';
import { DaemonLocalServiceLauncherSnapshotResponseV1Schema, type DaemonLocalServiceLauncherStartRequestV1, type LocalServiceLaunchTargetV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import type { AccountEncryptionModeResponse } from '@happier-dev/protocol/account/encryptionMode';
import type { DeploymentEnvironmentCreateIntentInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isQualifiedConnectedAccountProfileActiveV4 } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { sameQualifiedConnectedAccountRef, type QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { authGetTokenAtEndpoint } from '@/auth/flows/getToken';
import { encodeBase64 } from '@/encryption/base64';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { getServerFeaturesSnapshot, refreshAuthenticatedServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { apiSocket } from '@/sync/api/session/apiSocket';
import { captureActiveServerAccountScopeLifetime, getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { readMachineActivity } from '@/sync/domains/machines/machineActivity';
import { setActiveServerId, upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { storage } from '@/sync/domains/state/storage';
import { selectHomeQualifiedSession } from '@/sync/domains/session/selectHomeQualifiedSession';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { createFrontDoorActionExecute, prepareFrontDoorDeploymentCreate, requireActionSuccess } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { readPluginUiContributionSupplies } from '@/sync/domains/plugins/ui/projectionOrigins';
import { machinePluginStructuredMessageActionExecute } from '@/sync/ops/machineContributionRegistryProjection';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { PluginJsonValueV2Schema } from '@happier-dev/protocol/plugins/contributions/jsonSchema';
import { disconnectActiveServerConnection, restoreConnectionToActiveServer } from '@/sync/runtime/orchestration/connectionManager';
import { loadSyncSingletonForTests } from './harness/syncSingletonLoader';
import { waitForTestEvent } from './hooks/waitForTestEvent';
import { createPublishedHomeOutputFetch } from './machineClientEnrollmentOutputFixture';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
// Project setup journeys mount the same browser surfaces through the Action test boundary.
export { TokenStorage, createFrontDoorActionExecute };
export { storage as projectSetupStorage } from '@/sync/domains/state/storageStore';
export { ModalProvider } from '@/modal';
export { createDeferred } from './hooks/createDeferred';
export { router as projectSetupRouter } from 'expo-router';
export { act } from 'react-test-renderer';
export { renderScreen } from './render/renderScreen';
export { resolveServerCredentialAccountScope, captureServerCredentialAccountScopeLifetime } from '@/sync/domains/scope/serverCredentialAccountScope';
export { decideProjectSharedSetupUpdate } from '@/components/projects/projectSetup/projectSetupConsentDecision';
export { readProjectSourcesCatalog } from '@/components/projects/sources/projectSourcesCatalog';
export { buildProjectSourceSetupUrl, parseProjectSourceSetupLink } from '@/components/projects/sources/projectSourceNavigation';
export { ProjectSourcesScreen } from '@/components/projects/sources/ProjectSourcesScreen';
export { ProjectOpenScreen } from '@/components/projects/activation/ProjectOpenScreen';
export { getSessionDraftSnapshot } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
export { allowRealServerSocketBoundary as allowRealActionServerSocketBoundary } from './harness/serverAccountConnectionHarness';
export { createMachineClientEnrollmentOutputFixture } from './machineClientEnrollmentOutputFixture';
export { createAccountOutputFixture } from './machineAccountOutputContractFixture';
export { createUiMachineOutputFixture } from './machinesOutputContractFixture';

export async function buildUiServiceStartRequest(input: Readonly<{
    target: LocalServiceLaunchTargetV1;
    choice: DaemonLocalServiceLauncherStartRequestV1['choice'];
}>) {
    const { buildLocalServiceLauncherStartRequest } = await import('@/components/sessions/localServices/launcherStartAction');
    return buildLocalServiceLauncherStartRequest(input);
}

export async function readUiServiceStartReview(serverId: string, request: DaemonLocalServiceLauncherStartRequestV1) {
    const { machineRpcWithServerScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc');
    const raw = await machineRpcWithServerScope({
        serverId, machineId: request.machineId, method: RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT,
        payload: { machineId: request.machineId, startReview: { request, surface: 'ui' } },
    });
    return DaemonLocalServiceLauncherSnapshotResponseV1Schema.parse(raw).startReview;
}
export async function mountUiInboxJourney() {
    const { mountUiInboxJourney } = await import('./inboxJourneyIntegrationTestkit');
    return mountUiInboxJourney();
}

export const readUiTargetedPluginProjection: typeof import('./actionClientIntegrationTestkit.d.mts').readUiTargetedPluginProjection =
    async (machineId, input) => {
        const { machinePluginUiTargetedContributionsRead } = await import('@/sync/ops/machineContributionRegistryProjection');
        return machinePluginUiTargetedContributionsRead(machineId, input);
    };

export const captureUiActionClientChangesCursorReader: typeof import('./actionClientIntegrationTestkit.d.mts').captureUiActionClientChangesCursorReader =
    async (accountId) => {
        const app = getSyncSingleton();
        const serverId = getActiveServerSnapshot().serverId;
        await app.resumeSync('changes-catch-up');
        return () => app.readAppliedAccountChangesCursor(serverId, accountId);
    };

export const captureUiSavedSecretUpdate: typeof import('./actionClientIntegrationTestkit.d.mts').captureUiSavedSecretUpdate =
    async (serverId) => {
        const [{ captureLazyActionAccountContext }, { updateSavedSecretResourceInContext }, { runTeamAction }] = await Promise.all([
            import('@/sync/ops/actions/actionAccountContext'),
            import('@/sync/ops/settings/savedSecretResourceOperations'),
            import('@/sync/ops/teams/teamActionClient'),
        ]);
        const context = await captureLazyActionAccountContext(serverId);
        return {
            scope: { serverId: context.serverId, accountId: context.accountId },
            update: (input, actionContext) => updateSavedSecretResourceInContext(context, {
                ...input,
                executeAdmittedMutation: mutation => runTeamAction({ ...mutation, actionContext }),
            }),
            dispose: () => context.dispose(),
        };
    };

export { mountUiWorkflowActionCatalog, readUiBundledClaudeDeclaration } from './workflowAuthoringIntegrationTestkit';

type ModelRow = Readonly<{ disabled: boolean; selected: boolean }>;

/** Mount the shared authoring picker after the journey restores its real UI Account. */
export async function mountUiWorkflowEnginePicker(params: Readonly<{
    serverId: string;
    machineId: string;
    directory: string;
    values: WorkflowStepExecutionSelection;
}>) {
    // Keep the UI graph lazy: the composed caller installs its actual Home/Socket boundary first.
    const [React, { renderHook }, { renderScreen }, { waitForTestEvent },
        { useSessionAuthoringEnginePicker }, { getResolvedBackendCatalogEntries },
        { resolveBundledAgentIdFromContributionIdentity }, { buildBackendTargetKeyV2 },
        { sessionModelSelectionKey }] = await Promise.all([
        import('react'), import('./hooks/renderHook'), import('./render/renderScreen'), import('./hooks/waitForTestEvent'),
        import('@/components/sessions/authoring/controls/useSessionAuthoringEnginePicker'),
        import('@/agents/backendCatalog/getResolvedBackendCatalogEntries'), import('@/agents/catalog/catalog'),
        import('@happier-dev/protocol/backends/targets/backendTargetRefV2'),
        import('@/components/sessions/modelPicker/sessionModelSelectionKey'),
    ]);
    const target = params.values.agentTarget;
    const agentId = target?.kind === 'agent' ? resolveBundledAgentIdFromContributionIdentity(target.identity) : null;
    if (!target || !agentId) throw new Error('Workflow picker journey requires a bundled Agent target');
    const entry = getResolvedBackendCatalogEntries({ enabledAgentIds: [agentId] })
        .find(candidate => candidate.backendTargetKey === buildBackendTargetKeyV2(target));
    if (!entry) throw new Error('Workflow picker Agent is absent from the canonical backend catalog');
    let values = params.values;
    let changed = false;
    const hook = await renderHook((authored: WorkflowStepExecutionSelection) => useSessionAuthoringEnginePicker({
        values: authored,
        onChangeFields: fields => {
            values = WorkflowStepExecutionSelectionSchema.parse({ ...values, ...fields });
            changed = true;
        },
        facts: {
            agentPickerContext: { machineId: params.machineId, serverId: params.serverId, directory: params.directory },
            agentTargets: [{ id: entry.backendTargetKey, label: entry.title, target, agentId, pickerEntry: entry }],
        },
    }), { initialProps: values });
    const detailElement = () => {
        const picker = hook.getCurrent();
        const detail = picker.options.find(option => option.id === entry.backendTargetKey)
            ?.renderDetailContent?.({ onRequestClose: () => {} });
        if (!React.isValidElement(detail)) throw new Error('Workflow picker did not render its Agent detail');
        return detail;
    };
    let screen: Awaited<ReturnType<typeof renderScreen>>;
    try {
        screen = await renderScreen(detailElement());
    } catch (error) {
        await hook.unmount();
        throw error;
    }
    const rowId = (selection: TeamCredentialProviderModelSelectionV1) =>
        `model-picker-overlay-option:${sessionModelSelectionKey(selection)}`;
    const readModelRow = (selection: TeamCredentialProviderModelSelectionV1): ModelRow | null => {
        const row = screen.findHostByTestId(rowId(selection));
        if (!row) return null;
        return {
            disabled: Boolean(row.props.disabled),
            selected: screen.findByTestId(`model-picker-overlay-option-selected-indicator:${sessionModelSelectionKey(selection)}`) !== null,
        };
    };
    const waitForModelRow = async (selection: TeamCredentialProviderModelSelectionV1, expected?: Readonly<{ selected?: boolean }>): Promise<ModelRow> => {
        await waitForTestEvent(screen.subscribe, () => readModelRow(selection), row =>
            row !== null && !row.disabled && (expected?.selected === undefined || row.selected === expected.selected));
        const row = readModelRow(selection);
        if (!row) throw new Error('Workflow model row disappeared after publication');
        return row;
    };
    return {
        waitForModelRow,
        async chooseModel(selection: TeamCredentialProviderModelSelectionV1): Promise<WorkflowStepExecutionSelection> {
            await waitForModelRow(selection);
            changed = false;
            await screen.pressByTestIdAsync(rowId(selection));
            if (!changed) throw new Error('Workflow model press did not publish authoring fields');
            await hook.rerender(values);
            await screen.update(detailElement());
            return values;
        },
        async reopen(saved: WorkflowStepExecutionSelection): Promise<void> {
            await screen.unmount();
            values = saved;
            await hook.rerender(values);
            screen = await renderScreen(detailElement());
        },
        async close(): Promise<void> {
            try { await screen.unmount(); } finally { await hook.unmount(); }
        },
    };
}

export { mountUiRetainedProjectTerminal } from './projectTerminalPresentationIntegrationTestkit';
export { installBundledPluginUiArtifactsForTests, installBundledPluginUiDeclarationsForTests } from './mocks/bundledPluginUiAssets';
export { prepareAuthenticationInventory } from './fixtures/connectedAccountAuthentication';
export { connectUiTriageActionClient, prepareUiTriageActionPluginsForTest } from './triageActionClientIntegrationTestkit';
export type { BundledPluginUiAppArtifactInventory, PluginHostBundledUiDeclaration } from '@/sync/domains/plugins/availability/bundledPluginUiArtifactInventory';

/** Native desktop HTTP and the person's answer are physical platform boundaries. */
export function installPersonTransientConfirmationBoundary(): () => void {
    const boundary = createModalModuleMock({ confirmResult: true });
    const show = vi.spyOn(Modal, 'show').mockImplementation(boundary.module.Modal.show);
    const restoreTransfer = installNativeRuntimeFetchBoundary();
    return () => { restoreTransfer(); show.mockRestore(); };
}

async function spyOnNativeAlertForTest(implementation: typeof import('react-native').Alert.alert) {
    const { Alert } = await import('react-native');
    return vi.spyOn(Alert, 'alert').mockImplementation(implementation);
}

/** Acknowledge a native informational alert without replacing the UI lifecycle. */
export async function installUiNativeAlertAcknowledgementForTest(): Promise<() => void> {
    const alert = await spyOnNativeAlertForTest((_title, _message, buttons) => buttons?.[0]?.onPress?.());
    return () => alert.mockRestore();
}

/**
 * Answer the first Full-use disclosure at the native alert boundary used by the headless client.
 * The actual disclosure callback and Account notice write still go through their owners.
 */
export async function continueUiRequesterMachineFirstFullUse<T>(
    expected: Readonly<{ serverId: string; machineId: string; memberAccountId: string; owner: string }>,
    execute: () => Promise<T>,
): Promise<T> {
    const [{ t }, { resolveServerScopedMachine }, { keepHyphenatedNameTogether, readDisplayedMachineName }] = await Promise.all([
        import('@/text'), import('@/sync/domains/machines/resolveServerScopedMachine'),
        import('@/utils/sessions/machineDisplayNames'),
    ]);
    const alert = await spyOnNativeAlertForTest((title, body, buttons) => {
        const record = resolveServerScopedMachine(storage.getState(), expected.serverId, expected.machineId);
        const machine = keepHyphenatedNameTogether(readDisplayedMachineName(record) ?? expected.machineId);
        expect(title).toBe(t('machines.sharing.accessClass.firstUseTitle', { owner: expected.owner }));
        expect(body).toBe(t('machines.sharing.accessClass.firstUseBody', { owner: expected.owner, machine }));
        const proceed = buttons?.find(button => button.text === t('machines.sharing.accessClass.firstUseContinue'));
        if (!proceed?.onPress) throw new Error('Expected the requester Machine Full-use disclosure');
        proceed.onPress();
    });
    let result: T;
    try {
        result = await execute();
        expect(alert).toHaveBeenCalledTimes(1);
    } finally {
        alert.mockRestore();
    }

    const [{ captureLazyActionAccountContext }, { createAccountKvJsonTransport }, { requesterMachineNoticeKey }] = await Promise.all([
        import('@/sync/ops/actions/actionAccountContext'), import('@/sync/ops/account/accountKvJsonTransport'),
        import('@happier-dev/protocol/machines/managed/requesterMachineNotice'),
    ]);
    const account = await captureLazyActionAccountContext(expected.serverId);
    try {
        expect(account.accountId).toBe(expected.memberAccountId);
        const notice = await createAccountKvJsonTransport({
            credentials: account.credentials, request: account.request, shouldContinue: account.accountLifetime.isCurrent,
            key: requesterMachineNoticeKey(expected.machineId),
        }).read();
        expect(notice.value).toBe(true);
    } finally {
        account.dispose();
    }
    return result;
}

/** The person's answer to the question asked before their first use of another person's Machine, Full or scoped. */
export function installPersonFirstUseAnswerBoundary(): () => void {
    const ask = vi.spyOn(Modal, 'alertAsync').mockImplementation(async (title, _message, buttons) => {
        const { t } = await import('@/text');
        const go = [t('machines.sharing.accessClass.firstUseContinue'), t('machines.sharing.accessClass.scopedStartContinue')];
        const answer = buttons?.find(button => button.text !== undefined && go.includes(button.text));
        if (!answer) throw new Error(`Unexpected question: ${title}`);
        answer.onPress?.();
    });
    return () => ask.mockRestore();
}

/** What the open App does beside any page: it saves a trigger again whose copy on another person's computer holds an older AI account. */
export async function observeUiAccountsKeptElsewhere(): Promise<() => void> {
    const [{ captureActiveServerAccountScopeLifetime }, { observeAccountsKeptElsewhere }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/sync/domains/workflows/renewTriggersAfterKeyChange'),
    ]);
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('The App has no signed-in person');
    return observeAccountsKeptElsewhere(lifetime);
}

export const pressUiEnvironmentDatabaseAction: typeof import('./actionClientIntegrationTestkit.d.mts').pressUiEnvironmentDatabaseAction =
    async ({ target, action, input, execute }) => {
        const [{ createPluginSurfaceActionControls }, { projectNativeJsonValueForTransport }, { PluginUiActionControlExecutionV1Schema }] = await Promise.all([
            import('@/components/plugins/surfaces/pluginSurfaceActionControls'),
            import('@happier-dev/protocol/json/strictJsonValue'),
            import('@happier-dev/protocol/plugins/ui'),
        ]);
        const lifetime = new AbortController();
        const isCurrent = () => !lifetime.signal.aborted;
        const controls = createPluginSurfaceActionControls({
            pluginId: action.pluginId, surfaceId: 'environment-console', hostAction: { execute },
            environmentDatabaseTarget: target, signal: lifetime.signal, isPageFromOwnComputer: () => true, isCurrent,
            captureCurrentBinding: () => isCurrent,
        });
        try {
            const result = await controls.commit({ action,
                prepare: () => ({ input: projectNativeJsonValueForTransport(input) }), onSettled: execution => execution }, undefined);
            return PluginUiActionControlExecutionV1Schema.parse(result);
        } finally {
            lifetime.abort();
        }
    };

/** Mount the actual managed detail surface after restoring the journey's Account. */
export async function mountUiManagedMachineDetail(params: Readonly<{ serverId: string; managedId: string }>) {
    const [{ createElement }, { ManagedMachineDetail }, { renderMountedCurrentUiContext }] = await Promise.all([
        import('react'), import('@/components/settings/machines/managed/ManagedMachineDetail'),
        import('./harness/mountedCurrentUiContext'),
    ]);
    const screen = await renderMountedCurrentUiContext(createElement(ManagedMachineDetail, params));
    return {
        readControls: () => ({
            delete: screen.findByTestId('managed-machine.delete') !== null,
            stop: screen.findByTestId('managed-machine.stop') !== null,
            remove: screen.findByTestId('managed-machine.remove') !== null,
        }),
        close: screen.unmount,
    };
}

/** Exercise the native picker read owner under the journey's restored Account. */
export async function mountUiAutomationSubjectPicker(params: Omit<Extract<
    import('@/sync/domains/workflows/useAutomationSubjectPicker').AutomationSubjectPickerInput,
    { kind: { kind: 'plugin' } }
>, 'lifetime' | 'demanded' | 'context'> & Readonly<{ machineId: string }>) {
    const [{ captureActiveServerAccountScopeLifetime }, { useAutomationSubjectPicker }, { renderHook }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/sync/domains/workflows/useAutomationSubjectPicker'), import('./hooks/renderHook'),
    ]);
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('Restored Account lifetime unavailable');
    const input = { ...params, lifetime, demanded: true,
        context: { externalActionTarget: { kind: 'machine' as const, machineId: params.machineId } } };
    const hook = await renderHook(() => useAutomationSubjectPicker(input));
    return { read: hook.getCurrent, close: hook.unmount,
        async waitForSettled() {
            await waitForTestEvent(hook.subscribe, hook.getCurrent,
                state => state.status === 'ready' || state.status === 'error' || state.status === 'unsupported');
        } };
}

/** Read the canonical UI projection under the restored Account's lifetime. */
export async function readUiMachineProjection(params: Readonly<{
    serverId: string;
    machineId: string;
    sections: readonly string[];
}>) {
    const [{ captureActiveServerAccountScopeLifetime }, { loadDaemonMergedProjectionCacheEntry }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs'),
    ]);
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    if (!accountLifetime) throw new Error('Restored Account lifetime unavailable');
    return loadDaemonMergedProjectionCacheEntry({ ...params, accountLifetime });
}

async function joinMountedUiAccountLifecycle(credentials: AuthCredentials) {
    const connection = await import('@/sync/runtime/orchestration/connectionManager');
    // Join restore's authenticated discovery before reading the selected
    // generation; it can still reflect only public discovery.
    await refreshAuthenticatedServerFeaturesSnapshot({
        credentials, serverId: getActiveServerSnapshot().serverId, force: true,
    });
    // The mounted provider owns restore reconciliation, including a Home
    // descriptor learned before its subscription mounted.
    await waitForTestEvent(notify => {
        const releaseApplied = connection.subscribeAppliedActiveServer(notify);
        const releaseAvailability = connection.subscribeAppliedActiveServerRuntimeAvailability(notify);
        return () => { releaseApplied(); releaseAvailability(); };
    }, () => {
        const selected = getActiveServerSnapshot();
        const applied = connection.getAppliedActiveServerSnapshot();
        return connection.isAppliedActiveServerRuntimeAvailable()
            && applied.serverId === selected.serverId && applied.generation === selected.generation;
    }, Boolean);
    await getSyncSingleton().awaitBootstrapForegroundAcquisition();
}

export async function createUiTeamSharedSecretReference(teamId: string,
    content: Extract<import('@happier-dev/protocol/account/settings/savedSecretResourceContentSchemaV1').SavedSecretResourceContentV1, { v: 2 }>) {
    const [{ createSavedSecretResource }, { runTeamAction }] = await Promise.all([
        import('@/sync/ops/settings/savedSecretResourceOperations'),
        import('@/sync/ops/teams/teamActionClient'),
    ]);
    const scope = getActiveServerAccountScope();
    if (!scope) throw new Error('Owner Account unavailable for sharing');
    const shared = await createSavedSecretResource({ scope, name: content.name, kind: content.kind, source: content.source,
        accountGrants: [], teamGrants: [teamId], groupGrants: [],
        executeAdmittedMutation: request => runTeamAction({ ...request, approval: 'surface_confirmed' }),
    });
    if (!shared.ok) throw new Error(`Reference sharing failed: ${shared.reason}`);
    return { resourceRef: shared.resourceRef, revision: shared.revision };
}

/** Real UI client for cross-app journeys, including the App's Home/Account lifecycle. */
export async function connectUiActionClient(params: Readonly<{ serverUrl: string; publicEndpoint?: string; addressAnchorUrl?: string; credentials: AuthCredentials;
    /** A Person client mounts this lifecycle in its existing AppShell instead. */
    withAccountLifecycle?: boolean;
}>) {
    const locks = installWebLockManagerMock();
    // A recording proxy carries the Home's bytes; it is not another Home profile.
    const profileUrl = params.addressAnchorUrl ?? params.serverUrl;
    const forwardedOrigin = params.addressAnchorUrl ?? params.publicEndpoint;
    if (forwardedOrigin) setRuntimeFetch(createPublishedHomeOutputFetch({
        publishedOrigin: forwardedOrigin, loopbackUrl: params.serverUrl }));
    let bridge: Awaited<ReturnType<typeof loadSyncSingletonForTests>> | undefined;
    let unmountAccountLifecycle: (() => Promise<void>) | undefined;
    const close = async () => {
        try {
            await unmountAccountLifecycle?.();
        } finally {
            try {
                if (bridge) await disconnectActiveServerConnection();
            } finally {
                try { await bridge?.dispose(); } finally {
                    if (forwardedOrigin) resetRuntimeFetch();
                    locks.restore();
                }
            }
        }
    };
    try {
        const { id: configuredServerId } = await upsertServerProfile({ name: 'Composed Action client', serverUrl: profileUrl });
        await setActiveServerId(configuredServerId, { scope: 'device' });
        const discovery = await getServerFeaturesSnapshot({ serverId: configuredServerId, force: true });
        if (discovery.status !== 'ready') {
            throw new Error(`UI Home discovery did not become ready (${discovery.status}: ${discovery.reason}${
                discovery.status === 'error' && discovery.httpStatus !== undefined ? `, HTTP ${discovery.httpStatus}` : ''})`);
        }
        // Discovery learns the Home's stable credential scope before this sign-in
        // replaces it. Device reset can remove profiles while native credentials remain.
        if (!await TokenStorage.setCredentialsForServerUrl(profileUrl, { serverId: configuredServerId }, params.credentials)) {
            throw new Error('UI credential storage failed');
        }
        bridge = await loadSyncSingletonForTests();
        await restoreConnectionToActiveServer(params.credentials);
        // Cold restore prepares transport; bootstrap publishes Account readiness
        // separately. A composed caller starts after that real initial read.
        await getSyncSingleton().awaitBootstrapForegroundAcquisition();
        if (!storage.getState().isDataReady) await new Promise<void>(resolve => {
            const unsubscribe = storage.subscribe(state => {
                if (!state.isDataReady) return;
                unsubscribe();
                resolve();
            });
        });
        if (params.withAccountLifecycle !== false) {
            const [{ renderHook }, { AuthProvider, useAuth }, { createElement }] = await Promise.all([
                import('./hooks/renderHook'), import('@/auth/context/AuthContext'), import('react'),
            ]);
            const lifecycle = await renderHook(useAuth, {
                wrapper: ({ children }) => createElement(AuthProvider, { initialCredentials: params.credentials, children }),
            });
            unmountAccountLifecycle = lifecycle.unmount;
            await joinMountedUiAccountLifecycle(params.credentials);
        }
        await getSyncSingleton().refreshMachines();
        const serverId = getActiveServerSnapshot().serverId;
        const execute = createFrontDoorActionExecute(createDefaultActionExecutor());
        // Substitute only the native confirmation renderer: this facade is the
        // fixture's explicit person choosing Confirm on the carried review.
        const confirmed = createFrontDoorActionExecute(createDefaultActionExecutor({
            presentUserActionConfirmation: async () => true,
        }));
        return {
            serverId,
            execute,
            // The composed fixture supplies the designed user's explicit Confirm.
            executeConfirmed: confirmed.confirmed,
            // An initial press lets the receiving owner supply its exact review
            // before the fixture's person confirms through the real UI executor.
            executePresented: confirmed,
            /** `file` goes to the Session first and the message names it, as when the person attaches one. */
            async submitSessionMessage(sessionId: string, text: string, file?: Readonly<{ name: string; bytes: Uint8Array<ArrayBuffer> }>,
                recipient?: import('@happier-dev/protocol/messages/structured/participantMessageV1').ParticipantRecipientV1) {
                const [{ submitAppSessionComposerMessage }, { createSyncBackedSubmitPort },
                    { captureActiveServerAccountScopeLifetime }, { getPermissionModeOverrideForSpawn }] = await Promise.all([
                    import('@/components/sessions/transcript/source/appSessionTranscriptActions'),
                    import('@/sync/domains/session/input/syncBackedSubmitPort'),
                    import('@/sync/domains/scope/activeServerAccountScope'),
                    import('@/sync/domains/permissions/permissionModeOverride'),
                ]);
                const visible = await getSyncSingleton().ensureSessionVisibleForMessageRoute(sessionId,
                    { serverId, forceRefresh: true, hydrateMessages: false });
                const session = selectHomeQualifiedSession(storage.getState(), sessionId, serverId, serverId);
                const accountLifetime = captureActiveServerAccountScopeLifetime();
                // As in the open Session: a newer background read may replace this one, and the Session is still there.
                if (!session || !accountLifetime) {
                    throw new Error(`Composer Session Account unavailable: ${JSON.stringify({ visible, session: !!session, account: !!accountLifetime })}`);
                }
                const settings = storage.getState().settings;
                const readFileMeta = async () => {
                    if (!file) return {};
                    const [{ uploadAttachmentDraftsToSession, buildSessionAttachmentIngressMeta }, { readAttachmentsUploadConfig }] = await Promise.all([
                        import('@/components/sessions/attachments/uploadAttachmentDraftsToSession'),
                        import('@/components/sessions/attachments/useAttachmentsUploadConfig'),
                    ]);
                    const { uploaded, messageLocalId } = await uploadAttachmentDraftsToSession({
                        sessionId, sessionTarget: { ...accountLifetime.scope, sessionId }, config: readAttachmentsUploadConfig(),
                        drafts: [{ id: 'file', source: { kind: 'memory', ...file }, status: 'pending' }], applyDraftPatch: () => {},
                    });
                    return { localId: messageLocalId, metaOverrides: buildSessionAttachmentIngressMeta(uploaded) };
                };
                return await submitAppSessionComposerMessage(createSyncBackedSubmitPort(), {
                    sessionId, session, text, serverId, accountLifetime,
                    configuredMode: settings.sessionMessageSendMode,
                    busySteerSendPolicy: settings.sessionBusySteerSendPolicy,
                    sessionInactiveResumePolicy: settings.sessionInactiveResumePolicy,
                    resumeCapabilityOptions: { accountSettings: settings },
                    permissionOverride: getPermissionModeOverrideForSpawn(session),
                    callerSurface: 'session_composer',
                    ...(recipient ? { recipient } : {}),
                    ...await readFileMeta(),
                });
            },
            /** The person opens the Session; the App reads its conversation wherever that is kept. */
            async openSession(sessionId: string) {
                const sync = getSyncSingleton();
                const visible = await sync.ensureSessionVisibleForMessageRoute(sessionId, { serverId, forceRefresh: true });
                if (visible.kind !== 'available') throw new Error(`Session could not be opened: ${JSON.stringify(visible)}`);
                // As the page does: only a Session on the screen gets its whole conversation read.
                const { markSessionSurfaceHidden, markSessionSurfaceVisible } = await import('@/sync/domains/session/sessionSurfaceVisibility');
                markSessionSurfaceVisible(sessionId, serverId);
                sync.onSessionVisible(sessionId);
                // As the page does: it follows the Session from the moment it runs.
                const { isRunningOutsideHome } = await import('@/sync/ops/runningSessionFollow');
                let looking: AbortController | undefined;
                let followEnded: string | null = null;
                const follow = () => {
                    const running = isRunningOutsideHome(storage.getState().sessions[sessionId]);
                    if (running === (looking !== undefined)) return;
                    looking?.abort();
                    looking = running ? new AbortController() : undefined;
                    if (looking) sync.followRunningSessionConversation(sessionId, looking.signal).catch((error: unknown) => { followEnded = String(error); });
                };
                const stopFollowing = storage.subscribe(follow);
                follow();
                return {
                    close: () => { stopFollowing(); looking?.abort(); markSessionSurfaceHidden(sessionId, serverId); },
                    issue: () => storage.getState().getSessionTranscriptLoadIssue(sessionId),
                    text: () => JSON.stringify(storage.getState().sessionMessages[sessionId]?.messagesMap ?? {}),
                    /** What the page says about the Agent's work, and whether it offers Stop. */
                    status: async () => {
                        const { getSessionStatus, shouldShowAbortButtonForSessionState } = await import('@/utils/sessions/sessionUtils');
                        const session = storage.getState().sessions[sessionId];
                        if (!session) throw new Error('The opened Session left the App');
                        const { state, actionRequiredReason } = getSessionStatus(session);
                        const { active, presence, latestTurnStatus } = session;
                        return { state, stop: shouldShowAbortButtonForSessionState(state, actionRequiredReason), active, presence, latestTurnStatus, followEnded };
                    },
                    /** The Agent's questions that the page waits on. */
                    questions: async () => {
                        const { listPendingUserActionRequestsFromSession } = await import('@/sync/domains/session/pending/listPendingSessionRequests');
                        const session = storage.getState().sessions[sessionId];
                        return session ? listPendingUserActionRequestsFromSession(session) : [];
                    },
                    /** Pressing a file of the conversation: its text as the file page reads it, or `null` while no message has that file. */
                    openFile: async (name: string) => {
                        const [{ readTranscriptAttachmentsMeta }, { resolveWorkspaceFilePath }, { resolveWorkspaceTargetForSession },
                            { normalizeSessionAddress }, { workspaceReadFile }, { decodeBase64 }] = await Promise.all([
                            import('@/components/sessions/transcript/structured/happierMetaEnvelope'),
                            import('@/utils/workspaceFileReferences/resolveWorkspaceFileReference'),
                            import('@/sync/domains/session/resolveWorkspaceTargetForSession'),
                            import('@/sync/domains/session/sessionAddress'),
                            import('@/sync/ops/workspaceFileSystem/fileReadWrite'),
                            import('@/encryption/base64'),
                        ]);
                        const file = Object.values(storage.getState().sessionMessages[sessionId]?.messagesMap ?? {})
                            .flatMap(message => readTranscriptAttachmentsMeta(message.meta)?.attachments ?? []).find(attachment => attachment.name === name);
                        if (!file) return null;
                        const target = resolveWorkspaceTargetForSession(normalizeSessionAddress(serverId, sessionId) ?? sessionId);
                        const path = resolveWorkspaceFilePath({ path: file.path, workspacePath: target?.rootPath });
                        if (!target || !path) throw new Error(`The page has no place for the file: ${JSON.stringify({ target, path: file.path })}`);
                        const read = await workspaceReadFile(target, path);
                        if (!read.success) throw new Error(`The file could not be opened: ${JSON.stringify(read)}`);
                        return new TextDecoder().decode(decodeBase64(read.content));
                    },
                    readAgain: async () => { await sync.refreshSessionMessages(sessionId); },
                    readOlder: async () => { await sync.loadOlderMessages(sessionId); },
                    /** What this person's own program could ask the running Session, whatever the App would send. */
                    ask: async (method: string, input: Readonly<Record<string, unknown>>) => {
                        const { sessionRpcWithServerScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc');
                        return await sessionRpcWithServerScope<unknown, unknown>({ sessionId, serverId, method, payload: { sessionId, ...input } });
                    },
                };
            },
            async createPrivateSavedSecret(input: Readonly<{ name: string; kind: 'password' | 'token'; value: string }>) {
                const [{ createSavedSecretResource }, { runTeamAction }] = await Promise.all([
                    import('@/sync/ops/settings/savedSecretResourceOperations'),
                    import('@/sync/ops/teams/teamActionClient'),
                ]);
                const scope = getActiveServerAccountScope();
                if (!scope || scope.serverId !== serverId) throw new Error('Saved Secret requires the signed-in Home Account');
                const saved = await createSavedSecretResource({
                    ...input, scope, accountGrants: [], teamGrants: [], groupGrants: [],
                    executeAdmittedMutation: request => runTeamAction({ ...request, approval: 'surface_confirmed' }),
                });
                if (!saved.ok) throw new Error(`Saved Secret creation refused (${saved.reason})`);
                return { kind: 'secret' as const, ref: saved.resourceRef, resourceRevision: saved.revision };
            },
            async readDeploymentReceipt(environmentId: string, deploymentId: string) {
                const [{ captureLazyActionAccountContext }, { createDeploymentReadTransport }] = await Promise.all([
                    import('@/sync/ops/actions/actionAccountContext'),
                    import('@/components/projects/deployments/deploymentReadTransport'),
                ]);
                const account = await captureLazyActionAccountContext(serverId);
                try {
                    return await createDeploymentReadTransport(account.accountLifetime).readReceipt(
                        account.accountLifetime.scope, environmentId, deploymentId, { signal: new AbortController().signal });
                } finally { account.dispose(); }
            },
            async executeVoiceSpawn(input: unknown, effectId: string) {
                const [{ createVoiceToolHandlers }, { VOICE_ACTION_EXECUTE_TOOL_NAME }, voiceSession] = await Promise.all([
                    import('@/voice/tools/handlers'), import('@/voice/tools/voiceActionExecution'),
                    import('@/voice/session/voiceSessionStore'),
                ]);
                voiceSession.setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: effectId,
                    status: 'connected', mode: 'listening', canStop: true });
                try {
                    const tools = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
                    return await tools[VOICE_ACTION_EXECUTE_TOOL_NAME]!({ actionId: 'session.spawn_new', input },
                        { serverId, effectId, turnOrigin: 'person' });
                } finally { voiceSession.resetVoiceSessionStoreForTests(); }
            },
            async openDaemonVoiceAgent() {
                const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
                const scope = getActiveServerAccountScope();
                if (!scope || scope.serverId !== serverId) throw new Error('Voice requires the signed-in Home Account');
                return new DaemonVoiceAgentClient(scope);
            },
            isAccountReady: () => Boolean(getActiveServerAccountScope()),
            async waitForConnectedAccountProfile(ref: QualifiedConnectedAccountRef): Promise<void> {
                const lifetime = captureActiveServerAccountScopeLifetime();
                if (!lifetime) throw new Error('Person App Account scope unavailable');
                await waitForTestEvent(storage.subscribe, () => {
                    if (!lifetime.isCurrent()) throw new Error('Person App Account scope changed');
                    const profile = storage.getState().profile;
                    return profile.id === lifetime.scope.accountId && profile.connectedAccountsV4.some(connected =>
                        sameQualifiedConnectedAccountRef(connected.ref, ref)
                        && isQualifiedConnectedAccountProfileActiveV4(connected, Date.now()));
                }, ready => ready);
            },
            lendScopedSocketClient: () => apiSocket.lendScopedSocketClient({
                serverUrl: params.serverUrl, reachabilityServerUrl: profileUrl, token: params.credentials.token,
            }),
            async waitForPluginAccountAvailability(): Promise<void> {
                await getSyncSingleton().refreshPluginAccountAvailability();
                const scope = getActiveServerAccountScope();
                if (!scope) throw new Error('Person App Account scope unavailable');
                const reader = readPluginAccountAvailability(scope);
                // Observe the real projection push, as the mounted App does.
                const availability = await waitForTestEvent(reader.subscribe, () => ({
                    admission: reader.readMaterializations(),
                    failure: reader.readUiProjectionInputs()?.unavailableReasonCode,
                }), value => value.admission.kind === 'available' || value.failure !== undefined);
                if (availability.admission.kind !== 'available') {
                    throw new Error('UI plugin availability unavailable: ' + JSON.stringify(availability.failure ?? availability.admission.kind));
                }
            },
            readSessionAgentState: (sessionId: string) => selectHomeQualifiedSession(storage.getState(),
                sessionId, serverId, serverId)?.agentState ?? null,
            isMachineActive: (machineId: string) => {
                const machine = storage.getState().machines[machineId];
                return machine ? readMachineActivity(machine).active === true : false;
            },
            // ApiMachine publishes running only after core registration ACKs
            // and its operation-capability publication have completed.
            isMachineControlReady: (machineId: string) => {
                const machine = storage.getState().machines[machineId];
                return Boolean(machine && readMachineActivity(machine).active === true && machine.daemonState?.status === 'running');
            },
            close,
        };
    } catch (error) {
        await close();
        throw error;
    }
}

type UiPersonSignIn = Readonly<{
    serverUrl: string;
    addressAnchorUrl?: string;
    accountSecret: Uint8Array;
    /** Persisted fixture mode; signing in to a plain Account installs no Account encryption material. */
    accountEncryptionMode?: AccountEncryptionModeResponse['mode'];
}>;

async function signInUiPerson(params: UiPersonSignIn): Promise<AuthCredentials> {
    const credentials = await authGetTokenAtEndpoint({
        endpointUrl: params.serverUrl,
        addressAnchorUrl: params.addressAnchorUrl,
        secret: params.accountSecret,
        proofSuite: 'discover',
        requireExistingAccount: true,
    });
    return params.accountEncryptionMode === 'plain'
        ? { token: credentials.token } : { ...credentials, secret: encodeBase64(params.accountSecret, 'base64url') };
}

/** Drive core UI Actions through the signed-in Account and its real lifecycle. */
export async function connectUiSignedInActionClient(params: UiPersonSignIn & Readonly<{ withAccountLifecycle?: boolean }>) {
    const credentials = await signInUiPerson(params);
    return await connectUiActionClient({ serverUrl: params.serverUrl, addressAnchorUrl: params.addressAnchorUrl, credentials,
        withAccountLifecycle: params.withAccountLifecycle });
}

/** Mount the AppShell for journeys that exercise contributed or registry surfaces. */
export async function connectUiPersonActionClient(params: UiPersonSignIn & Readonly<{
    /** Triage fixtures provide their own Account projection and executable port. */
    withAppShellActions?: boolean;
    withCurrentUiActionPort?: boolean;
    withClientActionReverseRuntime?: boolean;
    withRequesterMachineNoticeRuntime?: boolean;
    /** Triage fixtures keep the restored Account lifetime as their authority. */
    withAccountLifecycle?: boolean;
    /** The contributed control the fixture presents before a Person presses it. */
    presentedMachineAction?: Readonly<{ action: PluginContributionIdentityV1; target: MachineAdministrationTargetV1 }>;
}>): Promise<Awaited<ReturnType<typeof connectUiActionClient>> & Readonly<{
    isPresentedMachineActionReady(): boolean;
    readStoredApproval(artifactId: string): ReturnType<NonNullable<import('@happier-dev/protocol/actions/executor/types').ActionExecutorDeps['approvalsGet']>>;
    pressInOwnPage(pageLocalId: string, input: unknown): Promise<unknown>;
    createReviewedDeploymentEnvironment(input: DeploymentEnvironmentCreateIntentInputV1, machineId: string): Promise<unknown>;
    hasRegisteredClientActionMethod(machineId: string, method: string): boolean;
    hasActivatedClientAction(identity: PluginContributionIdentityV1): Promise<boolean>;
}>> {
    const accountCredentials = await signInUiPerson(params);
    const client = await connectUiActionClient({ serverUrl: params.serverUrl, addressAnchorUrl: params.addressAnchorUrl,
        withAccountLifecycle: false, credentials: accountCredentials });
    let unmount: (() => Promise<void>) | undefined;
    const registeredClientMethods = new Set<string>();
    let reverseSocket: ReturnType<typeof client.lendScopedSocketClient> = null;
    try {
        if (params.withClientActionReverseRuntime) {
            reverseSocket = client.lendScopedSocketClient();
            if (!reverseSocket) throw new Error('UI reverse Action requires the live Account socket');
            reverseSocket.on(SOCKET_RPC_EVENTS.REGISTERED, (payload: { method?: string }) => {
                if (typeof payload.method === 'string') registeredClientMethods.add(payload.method);
            });
        }
        if (params.presentedMachineAction) await getSyncSingleton().refreshPluginAccountAvailability();
        const [{ renderHook }, { createMountedCurrentUiContextWrapper }, { createElement, Fragment },
            { PluginSurfaceProjectionDemand }, { PLUGIN_UI_SECTIONS, REGISTRY_SOURCE_PROJECTION_SECTIONS, pluginUiSections },
            { useRegistryListSourceSelection }, { REGISTRY_ACTION_IDS_V1, RegistryKindV1Schema }, { waitForTestEvent },
            { useAppShellPluginUiProjection }, { resolveCurrentContributedAction }, { readCurrentAppShellPluginUiProjection }] = await Promise.all([
            import('./hooks/renderHook'), import('./harness/mountedCurrentUiContext'),
            import('react'), import('@/components/plugins/surfaces/PluginSurfaceProjectionDemand'),
            import('@/sync/domains/plugins/ui/projectionSections'), import('@/registries/useRegistrySourceRevision'),
            import('@happier-dev/protocol/registries'), import('./hooks/waitForTestEvent'),
            import('@/components/appShell/plugins/AppShellPluginUiProjection'),
            import('@/components/appShell/currentUiContext/contributedActionInvocation'),
            import('@/components/appShell/plugins/committedPluginUiProjection'),
        ]);
        const AppShell = await createMountedCurrentUiContextWrapper({ withAppShellActions: params.withAppShellActions !== false,
            withCurrentUiActionPort: params.withCurrentUiActionPort, withAccountLifecycle: params.withAccountLifecycle !== false });
        const reverseRuntime = params.withClientActionReverseRuntime
            ? createElement((await import('@/components/appShell/runtime/ClientActionReverseRuntime')).ClientActionReverseRuntime)
            : null;
        const requesterMachineNotices = params.withRequesterMachineNoticeRuntime
            ? createElement((await import('@/components/machines/managed/RequesterMachineNoticeRuntime')).RequesterMachineNoticeRuntime)
            : null;
        const scope = getActiveServerAccountScope();
        const shell = await renderHook((kind: RegistryKindV1 | undefined) => {
            const registrySourcesPending = useAppShellPluginUiProjection(value => value.registrySourcesPending === true);
            const selection = useRegistryListSourceSelection(kind);
            return registrySourcesPending || selection.resolving;
        }, {
            wrapper: ({ children }) => createElement(AppShell, null, createElement(Fragment, null,
                createElement(PluginSurfaceProjectionDemand, { accountScope: scope,
                    presents: 'allInstallations', sections: params.withClientActionReverseRuntime
                        ? PLUGIN_UI_SECTIONS : REGISTRY_SOURCE_PROJECTION_SECTIONS }),
                params.presentedMachineAction && createElement(PluginSurfaceProjectionDemand, {
                    accountScope: scope, pluginId: params.presentedMachineAction.action.pluginId,
                    contextualTarget: params.presentedMachineAction.target,
                }), reverseRuntime, requesterMachineNotices, children)),
        });
        unmount = shell.unmount;
        if (params.withAccountLifecycle !== false) await joinMountedUiAccountLifecycle(accountCredentials);
        if (params.presentedMachineAction) {
            const { action, target } = params.presentedMachineAction;
            // Join the real projection reader before simulating the press. A
            // Machine control can be ready before AppShell has acquired its Actions.
            await readUiMachineProjection({ serverId: client.serverId,
                machineId: target.machineId, sections: pluginUiSections(action.pluginId) });
        }
        const waitForRegistry = async (actionId: string, input: unknown) => {
            if (REGISTRY_ACTION_IDS_V1.some(id => id === actionId)) {
                // Foreground bootstrap need not acquire optional Availability;
                // this presented registry surface joins its real producer.
                await getSyncSingleton().refreshPluginAccountAvailability();
                const kind = RegistryKindV1Schema.safeParse(input && typeof input === 'object' && 'kind' in input ? input.kind : undefined);
                await shell.rerender(kind.success ? kind.data : undefined);
                // The person fixture takes a one-shot snapshot. Known built-ins can
                // render while the publication owner still owes plugin sources.
                await waitForTestEvent(shell.subscribe, shell.getCurrent, pending => !pending);
            }
        };
        const executeConfirmed: typeof client.executeConfirmed = async (...args) => {
            await waitForRegistry(args[0], args[1]);
            return client.executeConfirmed(...args);
        };
        const execute: typeof client.execute = Object.assign(async (...args: Parameters<typeof client.execute>) => {
            await waitForRegistry(args[0], args[1]);
            return client.execute(...args);
        }, { prepare: client.execute.prepare, confirmed: client.execute.confirmed });
        const executePresented: typeof client.executePresented = Object.assign(async (...args: Parameters<typeof client.executePresented>) => {
            await waitForRegistry(args[0], args[1]);
            return client.executePresented(...args);
        }, { prepare: client.executePresented.prepare, confirmed: client.executePresented.confirmed });
        const isPresentedMachineActionReady = (): boolean => {
            const presentation = params.presentedMachineAction;
            if (!presentation || !scope) return false;
            const action = resolveCurrentContributedAction(
                () => readCurrentAppShellPluginUiProjection({ scope, declarationsOnly: true }), presentation.action);
            return action?.kind === 'machine' && action.origin.machineId === presentation.target.machineId;
        };
        return { ...client, execute, executeConfirmed, executePresented, isPresentedMachineActionReady,
            async readStoredApproval(artifactId: string) {
                const { createApprovalArtifactAccess } = await import('@/sync/ops/actions/approvalReading');
                return await createApprovalArtifactAccess({
                    read: id => getSyncSingleton().fetchArtifactWithBody(id, { fresh: true, prepareRecipientKeys: false, expectedScope: scope ?? undefined }),
                }).get({ artifactId, serverId: client.serverId });
            },
            /** Presses the presented Action in its plugin's own open page and confirms what the App asks, as a form does. */
            async pressInOwnPage(pageLocalId: string, input: unknown): Promise<unknown> {
                const presentation = params.presentedMachineAction;
                const accountLifetime = captureActiveServerAccountScopeLifetime();
                const current = presentation && scope ? resolveCurrentContributedAction(
                    () => readCurrentAppShellPluginUiProjection({ scope, declarationsOnly: true }), presentation.action) : null;
                if (!presentation || !accountLifetime || !current) throw new Error('The page has no Action to press');
                const { pluginId, localId } = presentation.action;
                // The page and its Action come from the same installed copy, so the page's caller facts are the Action's.
                const supply = readPluginUiContributionSupplies(current.action)
                    .find(item => item.machineId === presentation.target.machineId);
                if (!supply?.occurrenceId || !supply.sourceCustody || !supply.executionOrigin) throw new Error('The page has no installed copy');
                const { occurrenceId, sourceCustody, executionOrigin } = supply;
                const response = await machinePluginStructuredMessageActionExecute(presentation.target.machineId, {
                    accountLifetime, serverId: accountLifetime.scope.serverId, mountedHostedUiAction: true,
                    qualifiedActionId: buildQualifiedPluginContributionKey({ pluginId, localId }), expectedContributorOccurrenceId: occurrenceId,
                    input: PluginJsonValueV2Schema.parse(input), executionSurface: 'ui', presentUserIntent: 'confirmed',
                    invocation: { kind: 'mountedPluginSurface', mountedBinding: { pluginId, contributionLocalId: pageLocalId, occurrenceId, sourceCustody,
                        ...('materializationRef' in executionOrigin ? { materializationRef: executionOrigin.materializationRef } : {}) } },
                });
                if (!response.supported || !response.result.ok) throw new Error(`The press was refused: ${JSON.stringify(response)}`);
                return response.result.result;
            },
            async createReviewedDeploymentEnvironment(input: DeploymentEnvironmentCreateIntentInputV1, machineId: string): Promise<unknown> {
                const lifetime = captureActiveServerAccountScopeLifetime();
                if (!lifetime) throw new Error('Environment Create requires the mounted Account');
                const { review, prepared } = await prepareFrontDoorDeploymentCreate(executePresented, {
                    ...input, serverId: lifetime.scope.serverId,
                }, {
                    surface: 'ui', serverId: lifetime.scope.serverId, expectedAccountId: lifetime.scope.accountId,
                    serverIdentityId: input.serverId, externalActionTarget: { kind: 'machine', machineId },
                }, { retainReview: true, assertCurrent: () => {
                    if (!lifetime.isCurrent()) throw new Error('Environment Create lost its mounted Account');
                } });
                if (!review) throw new Error('Environment Create omitted its review');
                const result = prepared.kind === 'ready' ? await prepared.invocation.run() : prepared.result;
                requireActionSuccess(result);
                return result.result;
            },
            hasRegisteredClientActionMethod: (machineId: string, method: string) => registeredClientMethods.has(`${machineId}:${method}`),
            async hasActivatedClientAction(identity: PluginContributionIdentityV1) {
                const [{ createPluginUiProjectedActionResolver }, { resolvePluginUiClientActionRegistration }] = await Promise.all([
                    import('@/sync/domains/plugins/ui/projection'),
                    import('@/components/plugins/reactNative/clientExecutableContributions'),
                ]);
                const action = createPluginUiProjectedActionResolver(readCurrentAppShellPluginUiProjection()?.actionsById)(identity);
                return Boolean(action && resolvePluginUiClientActionRegistration({ action, platform: 'web' }));
            },
            async close() {
                reverseSocket?.disconnect();
                try { await unmount?.(); } finally { await client.close(); }
        } };
    } catch (error) {
        reverseSocket?.disconnect();
        try { await unmount?.(); } finally { await client.close(); }
        throw error;
    }
}

/** Press the deployment editor's fresh Connect against the journey's actual Home Account. */
export async function connectFreshVercelThroughDeploymentUi(params: Readonly<{
    serverUrl: string;
    credentials: AuthCredentials;
    teamId: string;
    token: string;
    providerFetch: typeof globalThis.fetch;
}>) {
    const [{ createElement }, { act }, { expect, vi }, { Asset }, { File },
        { prepareAuthenticationInventory }, assets] = await Promise.all([
        import('react'), import('react-test-renderer'), import('vitest'), import('expo-asset'), import('expo-file-system'),
        import('./fixtures/connectedAccountAuthentication'), import('./mocks/bundledPluginUiAssets'),
    ]);
    const packaged = { artifacts: [] as unknown[], declarations: [] as unknown[], files: new Map<number, Uint8Array>(), reads: 0 };
    const [{ PLUGIN_MANIFEST }, { plugin: deploymentPlugin }] = await Promise.all([
        import('../../../../../packages/plugins/machine-vercel/src/manifest'),
        import('../../../../../packages/plugins/deploy-vercel/src/manifest'),
    ]);
    const authentication = PLUGIN_MANIFEST.contributes.connectedAccountDescriptors.find(descriptor => descriptor.id === 'vercel-account')?.authentication.account;
    if (!authentication) throw new Error('Vercel portable Account authentication declaration missing');
    await prepareAuthenticationInventory(packaged, { manifest: PLUGIN_MANIFEST,
        target: authentication, projectPath: 'packages/plugins/machine-vercel',
        entryPath: 'packages/plugins/machine-vercel/src/account.ts', packageName: '@happier-dev/plugins-machine-vercel' });
    await prepareAuthenticationInventory(packaged, { manifest: deploymentPlugin.manifest,
        target: { artifactId: 'account-runtime', exportName: 'activateAccount' }, projectPath: 'packages/plugins/deploy-vercel',
        entryPath: 'packages/plugins/deploy-vercel/src/account.ts', packageName: '@happier-dev/plugins-deploy-vercel' });
    // The compiler fixture's unknown arrays cross only this physical app-package boundary.
    const restoreArtifacts = assets.installBundledPluginUiArtifactsForTests(packaged.artifacts as import('@/sync/domains/plugins/availability/bundledPluginUiArtifactInventory').BundledPluginUiAppArtifactInventory);
    const restoreDeclarations = assets.installBundledPluginUiDeclarationsForTests(packaged.declarations as readonly import('@/sync/domains/plugins/availability/bundledPluginUiArtifactInventory').PluginHostBundledUiDeclaration[]);
    const originalAsset = Asset.fromModule;
    const localFiles = [...packaged.files].map(([id, bytes]) => {
        const file = new File(`file:///deployment-connect-${id}.js`);
        file.writeSync(bytes);
        return file;
    });
    const assetBoundary = vi.spyOn(Asset, 'fromModule').mockImplementation(asset => {
        if (typeof asset !== 'number' || !packaged.files.has(asset)) return originalAsset(asset);
        const uri = `file:///deployment-connect-${asset}.js`;
        const result = Asset.fromURI(uri);
        result.localUri = uri;
        result.downloaded = true;
        return result;
    });
    let closeClient: (() => Promise<void>) | undefined;
    let disposeAccount: (() => void) | undefined;
    let unmountScreen: (() => Promise<void>) | undefined;
    try {
        const client = await connectUiActionClient({ serverUrl: params.serverUrl, credentials: params.credentials });
        closeClient = client.close;
        const nativeFetch = globalThis.fetch.bind(globalThis);
        setRuntimeFetch((input, init) => new URL(input instanceof Request ? input.url : String(input)).hostname === 'api.vercel.com'
            ? params.providerFetch(input, init) : nativeFetch(input, init));
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(client.serverId);
        disposeAccount = account.dispose;
        const [{ renderScreen }, { InjectedAuthProvider }, { AppShellPluginUiProjectionProvider }, { ModalProvider, Modal },
            { showDeploymentPlatformTargetSheet }, { createDeploymentActions }, { ConnectedAccountPurposeTargetChooser }, { waitForTestEvent }, { SurfaceStateCard }] = await Promise.all([
            import('./render/renderScreen'), import('@/auth/context/AuthContext'),
            import('@/components/appShell/plugins/AppShellPluginUiProjection'), import('@/modal'),
            import('@/components/projects/deployments/DeploymentPlatformTargetSheet'),
            import('@/components/projects/deployments/deploymentActions'),
            import('@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'),
            import('./hooks/waitForTestEvent'),
            import('@/components/ui/surfaces/SurfaceStateCard'),
        ]);
        const screen = await renderScreen(createElement(InjectedAuthProvider, { credentials: params.credentials,
            children: createElement(AppShellPluginUiProjectionProvider, { children: createElement(ModalProvider) }) }));
        unmountScreen = async () => { await act(async () => Modal.hideAll()); await screen.unmount(); };
        await act(async () => showDeploymentPlatformTargetSheet({ name: 'First Vercel app',
            environment: { id: 'fresh-environment', revision: 1, projectSourceId: '', definition: { kind: 'repository' } }, ownerAccountId: account.accountId,
            lifetime: account.accountLifetime, actions: createDeploymentActions(account.accountLifetime, ''),
            onApproval: () => {}, initialTargetKey: 'happier.deploy.vercel/runtime' }));
        await waitForTestEvent(screen.subscribe, () => expect(screen.findHostByTestId('project-deployments.platform.connect.add'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('project-deployments.platform.connect.add');
        await waitForTestEvent(screen.subscribe, () => expect(screen.findHostByTestId('connected-account-configuration:teamId'), screen.getTextContent()).not.toBeNull());
        await act(async () => {
            screen.changeTextByTestId('connected-account-configuration:teamId', params.teamId);
            screen.changeTextByTestId('connected-account-manual:token', params.token);
        });
        await waitForTestEvent(screen.subscribe, () => expect(screen.findHostByTestId('connected-account-manual:submit')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        const { QualifiedConnectedAccountRefSchema } = await import('@happier-dev/protocol/connect/qualified-connected-account-persistence');
        let connected: import('@happier-dev/protocol/connect/qualified-connected-account-persistence').QualifiedConnectedAccountRef | undefined;
        await waitForTestEvent(screen.subscribe, () => {
            const refusal = screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === 'connected-account:error');
            if (refusal) throw new Error(`Fresh Vercel Connect refused: ${String(refusal.props.diagnosticCode)} (${String(refusal.props.diagnosticDetail ?? 'no requestId')})`);
            const selected = screen.findAllByType(ConnectedAccountPurposeTargetChooser).map(node => node.props.value)
                .find(value => value?.kind === 'account');
            expect(selected, screen.getTextContent()).toBeDefined();
            connected = QualifiedConnectedAccountRefSchema.parse(selected.account);
        });
        expect(screen.findHostByTestId('project-deployments.platform.connect')).toBeNull();
        expect(screen.findHostByTestId('project-deployments.platform.check')).not.toBeNull();
        if (!connected) throw new Error('Platform editor did not retain the connected credential');
        return connected;
    } finally {
        await unmountScreen?.();
        disposeAccount?.();
        await closeClient?.();
        resetRuntimeFetch();
        assetBoundary.mockRestore();
        restoreDeclarations();
        restoreArtifacts();
        for (const file of localFiles) file.delete();
    }
}

/** Submit the mounted New Session action with the same manual custody completion as the UI. */
export async function mountUiTriageComposeJourney(machineId: string) {
    return await (await import('./triageNewSessionJourneyTestkit')).mountUiTriageComposeJourney(machineId);
}

export async function mountUiTriageComposerAttachmentJourney(
    input: import('./triageComposeJourneyTestkit').TriageComposerAttachmentJourneyInput,
): Promise<import('./triageComposeJourneyTestkit').TriageComposerAttachmentJourneyProbe> {
    return await (await import('./triageComposeJourneyTestkit')).mountUiTriageComposerAttachmentJourney(input);
}

export async function mountUiTriageDispatchComposer(input: Parameters<typeof import('./triageComposeJourneyTestkit').mountUiTriageDispatchComposer>[0]) {
    return await (await import('./triageComposeJourneyTestkit')).mountUiTriageDispatchComposer(input);
}

export async function submitUiSessionSpawnNew(params: Readonly<{
    serverUrl: string;
    addressAnchorUrl?: string;
    accountSecret: Uint8Array;
    input: import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2').SessionSpawnNewInputV2;
    machineHomeDir: string;
    userAttemptId: string;
}>) {
    const [{ getActiveServerAccountScope }, {
        buildManualSessionCreationKey, completeManualSessionSpawnNewActionCustody, executeManualSessionSpawnNewAction,
    }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/sync/ops/actions/sessionSpawnNewAction'),
    ]);
    const ui = await connectUiPersonActionClient(params);
    try {
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('New Session Account scope unavailable');
        const result = await executeManualSessionSpawnNewAction({
            ...params.input,
            executionTarget: { ...params.input.executionTarget, serverId: scope.serverId },
            creationKey: buildManualSessionCreationKey(params.userAttemptId),
        }, { surface: 'ui', actionRequestId: params.userAttemptId }, {
            scope, machineHomeDir: params.machineHomeDir, userAttemptId: params.userAttemptId,
        });
        if (result.status !== 'executed') throw new Error(`New Session submission: ${result.reason}`);
        await completeManualSessionSpawnNewActionCustody(result.custody);
        return result.action;
    } finally { await ui.close(); }
}
