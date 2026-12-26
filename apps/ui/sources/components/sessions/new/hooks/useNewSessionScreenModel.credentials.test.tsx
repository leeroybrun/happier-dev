import { readExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { rememberLastUsedBackendSelection, readLastUsedBackendSelection } from '@/sync/domains/state/newSessionTargetUiState';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { Modal } from '@/modal';
import { t } from '@/text';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AccountProfileSchema} from '@happier-dev/protocol/account/profile';
import { PluginProjectionV2Schema} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { buildConfiguredAcpAgentSelectionV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { ProviderBoundModelRefSchema } from '@happier-dev/protocol/providers/model-selection';
import { MachineAgentInventoryItemSchema } from '@happier-dev/protocol/capabilities';
import { MachinePublishedResourceSummaryV1Schema } from '@happier-dev/protocol/machines/resources/machineResourceSummaryV1';
import { ConnectedAccountUiProjectionEntryV1Schema } from '@happier-dev/protocol/connect/connectedAccountUiProjectionV1';
import { QualifiedConnectedAccountCredentialSnapshotV4Schema, QualifiedConnectedAccountRefSchema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { parseQualifiedConnectedAccountV4StructuredQueryValue } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4QueryCodec';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { DEFAULT_SESSION_PRESET_ID } from '@happier-dev/protocol/profiles/visibilityV1';
import { NewSessionEmbeddedHostProvider } from '../navigation/newSessionHost';
import type { NewSessionPathSelectionContentProps } from '../components/NewSessionPathSelectionContent';
import { SelectionList, type SelectionListOption, type SelectionListProps } from '@/components/ui/selectionList';
import { createDeferred, createMachineFixture, createPlainMachineRowFixture, flushHookEffects, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { AcpCatalogRecordV1Schema, ACP_CATALOG_ROWS_ROUTE_V1, sealAcpCatalogContentV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { PROFILE_ROWS_ROUTE_V1, PROFILE_REFERENCE_GUARD_ROUTE_V1, ProfileRecordV1Schema, ProfileRowsListResponseV1Schema,
    ProfileReferenceGuardReadResponseV1Schema } from '@happier-dev/protocol/profiles/profileRecordSchemaV1';
import { PROFILE_TRANSFER_ROUTE_V1, ProfileTransferRowReadResponseV1Schema, sealProfileTransferContentV1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { type PersistedBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { storage } from '@/sync/domains/state/storage';
import { buildServerFeaturesResponse } from '@/hooks/server/serverFeaturesTestUtils';
import { createAccountSettingsHttpBoundary } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createHomeHubArtifactHttpBoundary } from '@/dev/testkit/harness/homeHubArtifactHttpBoundary';
import { createE2eeAccountScopedStorageFixture, createLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createProfileCatalogHttpResponse } from './newSessionScreenModelTestHelpers';
import { applyConnectedAccountCatalogSnapshot, getConnectedAccountCatalogValue } from '@/sync/store/settings/connectedAccountCatalogSnapshot';
import { applyAcpCatalogSnapshot, getAcpCatalogSnapshot } from '@/sync/store/settings/acpCatalogSnapshot';
import { installConnectedAccountDescriptorProjection } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { refreshMachineAgents, useMachineAgents } from '@/agents/machineAgents/useMachineAgents';
import { machineAgentInventoryStore } from '@/agents/machineAgents/machineAgentInventoryStore';
import { readCachedDaemonMergedProjectionCacheEntry } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { serverAccountScopedResourceKey } from '@/sync/domains/scope/serverAccountScope';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import { createEmptyCustomProfile } from '@/sync/domains/profiles/profileMutations';
import { prepareSessionDraftPersistenceStorage } from '@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage';
import { getSessionDraftPersistenceStorage } from '@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage';
import { resetSessionDraftRepositoryForTests } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import type { NewSessionDraft } from '@/sync/domains/state/persistence';
import { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } from '@/components/sessions/composer/newSessionDraftRepositoryAdapter';
import { resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { getResolvedBackendCatalogEntries } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { refreshAcpCatalog } from '@/sync/engine/settings/acpCatalogEngine';
import { refreshProfileCatalog } from '@/sync/engine/settings/profileCatalogEngine';
import { getProfileCatalogSnapshot } from '@/sync/store/settings/profileCatalogSnapshot';
import { readAccountAgentProviderRequirements } from '@/providers/catalog/accountProviderDeclarations';
import { createProviderModelProjectionFixture, createProviderModelProjectionGroupFixture } from '@/dev/testkit/harness/providerSettingsHarness';
import { resolveProviderBindingCompatibilityWithFingerprintV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import { ProviderContributionV1Schema } from '@happier-dev/protocol/providers/contributions';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { ProviderConnectionV1Schema } from '@happier-dev/protocol/providers/connections/v1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, ProviderConnectionsRowReadResponseV1Schema } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { ExternalActionRequestEnvelopeV1Schema, projectExternalActionResponseEnvelopeV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { authoringMemoryDefaults, projectAuthoringMemory } from '@/sync/store/domains/authoringMemory';
import { buildRememberedEngineSelectionScopeKeyForTargetKey } from '@/sync/domains/session/authoring/rememberedEngineSelections';
import { SHARED_SAVED_SECRET_ACTION_PATHS_V1, SharedHostedCredentialListInputV1Schema, SharedSavedSecretCreateInputV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { SessionSpawnNewHomeActionInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { RPC_ERROR_CODES, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { resolveActiveSuggestionsHandler } from '@/components/autocomplete/useActiveSuggestions';
import { LMSTUDIO_PROVIDER_CONTRIBUTION } from '../../../../../../../packages/plugins/lmstudio/src/provider/contribution';
import { createAuthoringMemoryHttpBoundary } from '@/dev/testkit/mocks/authoringMemoryHttp';
import { randomUUID } from '@/platform/randomUUID';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { createManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { resolveServerProfileScopeId } from '@/sync/domains/server/serverProfiles';
import { createMachineReadBatchResponseFixture, createPlainMachineReadHttpResponseFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { teamCapabilitiesFixture, teamPolicyFixture, teamSummaryFixture } from '@/dev/testkit/fixtures/teamFixtures';
import { applyTeamProjection, resetTeamsSnapshotsForTests } from '@/sync/store/teams/teamsSnapshots';
import { createTeamAddress } from '@/sync/domains/teams/teamAddress';
import { TRIAGE_SOURCES_TARGET_PLUGIN_ID_V1 } from '@happier-dev/triage-protocol/v1';

vi.mock('socket.io-client', async (importOriginal) => (
    await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));

// Only platform/navigation, secure storage, HTTP, Socket.IO and machine RPC
// boundaries are replaced. The complete launcher and all domain owners stay real.
const authoringRoute = vi.hoisted(() => ({
    prompt: 'hello' as string | undefined,
    machineId: 'credential-devbox' as string | undefined,
    agentType: 'claude' as string | undefined,
    directory: '/repo' as string | undefined,
    backendTarget: undefined as string | undefined,
    backendTargetKey: undefined as string | undefined,
    dataId: undefined as string | undefined,
}));
// Before the static imports: they load the text and the dialogs too, and the launcher must use those same instances.
await vi.hoisted(async () => {
    const { installNewSessionScreenModelCommonModuleMocks } = await import('./newSessionScreenModelTestHelpers');
    installNewSessionScreenModelCommonModuleMocks({ storage: async (importOriginal) => importOriginal(),
        text: async () => vi.importActual<typeof import('@/text')>('@/text'),
        routerConfig: { pathname: '/new', params: () => ({ ...authoringRoute }) } });
});
installDisconnectedServerSocketBoundary();
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({ machineRpcWithServerScope: rpc }));
vi.mock('expo-router/build/react-navigation/native/index', async () => {
    const { createReactNavigationNativeMock } = await import('@/dev/testkit/mocks/reactNavigation');
    return createReactNavigationNativeMock();
});
// IndexedDB is a genuine device-storage boundary; the draft repository remains real.
vi.mock('@/sync/domains/state/browserRecordStorage', async () => {
    const { createBrowserRecordStorageModuleMock } = await import('@/dev/testkit/mocks/browserRecordStorage');
    return createBrowserRecordStorageModuleMock();
});

const { useNewSessionScreenModel } = await import('./useNewSessionScreenModel');
const service = { pluginId: 'happier.agent.claude', localId: 'claude-subscription' };
const declaration = { purpose: 'model_upstream', service, credentialKinds: ['oauth' as const] };
const connectedDescriptor = ConnectedAccountUiProjectionEntryV1Schema.parse({
    id: 'claude-subscription', serviceId: 'claude-subscription', pluginId: service.pluginId,
    provenance: 'first_party', sourceKind: 'bundled', title: 'Claude subscription',
    authentication: { defaultModeId: 'oauth', modes: [{ id: 'oauth', kind: 'oauthAuthorizationCode',
        pkce: 'required', callbackUrl: 'https://platform.claude.com/oauth/code/callback', outcomeReconciliation: 'none' }] },
    capabilities: [], availability: { state: 'available', reason: 'resolved' }, diagnostics: [],
});
const initialState = storage.getState();
let mountedConnection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
let mountedBridge: Awaited<ReturnType<typeof loadSyncSingletonForTests>> | null = null;

function nativeFacts(status: 'signedIn' | 'signedOut') {
    // The daemon probe carries facts; the admitted descriptor supplies its id and title.
    const { agentId: _agentId, title: _title, ...facts } = MachineAgentInventoryItemSchema.parse({
        agentId: 'claude', title: 'Claude', installed: true, version: '1', latestVersion: '1', update: { supported: false, command: null },
        signIn: { status, loginSupport: 'login_terminal' }, platform: { supported: true },
        install: { available: false, mode: 'manual', sizeBytes: null, guideUrl: null }, dependencies: [],
    });
    return facts;
}

const packaged = { artifacts: [], declarations: [], files: new Map<number, Uint8Array>(), reads: 0 };
let restorePackagedOpenRouter: (() => void) | undefined;

beforeAll(async () => {
    const { prepareAuthenticationInventory } = await import('@/dev/testkit/fixtures/connectedAccountAuthentication');
    const { installBundledPluginUiDeclarationsForTests, installBundledPluginUiArtifactsForTests } = await import('@/dev/testkit/mocks/bundledPluginUiAssets');
    const { PLUGIN_MANIFEST } = await import('../../../../../../../packages/plugins/openrouter/src/manifest');
    await prepareAuthenticationInventory(packaged, {
        manifest: PLUGIN_MANIFEST, target: { artifactId: 'provider-parsers', exportName: 'activate' },
        packageName: '@happier-dev/plugins-openrouter', projectPath: 'packages/plugins/openrouter',
        entryPath: 'packages/plugins/openrouter/src/accountProviderParsers.ts',
        additionalArtifacts: [{ target: { artifactId: 'connected-account-authentication', exportName: 'activate' },
            entryPath: 'packages/plugins/openrouter/src/auth/account.ts' }],
    });
    const restoreDeclarations = installBundledPluginUiDeclarationsForTests(packaged.declarations);
    const restoreArtifacts = installBundledPluginUiArtifactsForTests(packaged.artifacts);
    restorePackagedOpenRouter = () => { restoreArtifacts(); restoreDeclarations(); };
});

afterAll(() => restorePackagedOpenRouter?.());

afterEach(async () => { await standardCleanup(); await mountedConnection?.dispose(); mountedConnection = null;
    mountedBridge?.dispose(); mountedBridge = null;
    resetTeamsSnapshotsForTests();
    rpc.mockReset(); storage.setState(initialState, true); authoringRoute.directory = '/repo'; authoringRoute.machineId = 'credential-devbox'; authoringRoute.agentType = 'claude'; authoringRoute.dataId = undefined; authoringRoute.prompt = 'hello'; });

describe('New Session selected credential launch gate', () => {
    it.each(['connected', 'native', 'docked'] as const)('admits model projection at the right time for the %s composer', async (source) => {
        await prepareSessionDraftPersistenceStorage();
        mountedBridge = await loadSyncSingletonForTests();
        const accountId = `credential-model-source-${source}`;
        const museService = { pluginId: 'happier.agent.muse', localId: 'muse-account' };
        const agentTargetKey = 'agent:happier.agent.codex/codex';
        const modelId = 'meta/muse-spark-1.3-contributor';
        const profile = AccountProfileSchema.parse({ id: accountId, connectedAccountsV4: [{
            ref: { service: museService, accountId: 'work' }, revisionSemantics: 'revisioned', credentialRevision: `csr_${'a'.repeat(22)}`,
            status: 'connected', kind: 'oauth', authenticationModeId: 'oauth', configurationReady: true, configurationRevision: null,
            displayName: 'Muse', providerIdentity: {}, expiresAt: null,
        }] });
        const http = createHomeHubArtifactHttpBoundary(accountId, profile, {
            machines: [createPlainMachineRowFixture({ id: 'credential-devbox', accountId })],
        });
        const features = buildServerFeaturesResponse();
        features.capabilities.connectedServices.qualifiedAccounts = { protocolVersion: 4 };
        const purposeValue = { v: 1 as const, bindings: [] };
        const acpRecord = { v: 1 as const, definitions: [] };
        let secretMaterialReads = 0;
        const presets: Array<ReturnType<typeof createEmptyCustomProfile>> = [];
        mountedConnection = await restoreServerAccountForTest({ serverUrl: `https://${accountId}.test`, accountId,
            request: (input, init) => {
                const path = new URL(String(input)).pathname;
                if (path === '/v1/account/saved-secrets/resources/materials') secretMaterialReads++;
                const presetRows = createProfileCatalogHttpResponse(path, { profiles: presets, profileEnabledById: {} });
                if (presetRows) return Promise.resolve(presetRows);
                if (path === '/v1/features') return Promise.resolve(Response.json(features));
                if (path === '/v2/account/settings') return Promise.resolve(Response.json({ version: 1,
                    content: { t: 'plain', v: { useEnhancedSessionWizard: true, lastUsedAgent: 'codex' } } }));
                if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Promise.resolve(Response.json({
                    status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: purposeValue } } }));
                if (path === '/v1/account/entity-rows/acp') return Promise.resolve(Response.json({ status: 'present', revision: 1,
                    content: { t: 'plain', v: acpRecord } }));
                return http.request(input, init);
            } });
        const scope = { serverId: mountedConnection.home.id, accountId };
        rememberLastUsedBackendSelection(scope, { lastUsedAgent: 'codex', lastUsedBackendTarget: null });
        storage.setState({ profileScope: scope, settingsScope: scope, profile,
            settings: { ...settingsDefaults, lastUsedAgent: 'codex', useEnhancedSessionWizard: true } });
        const machine = createMachineFixture({ id: 'credential-devbox', activeAt: Date.now() });
        storage.getState().applyMachines([machine], false, { sourceServerId: scope.serverId });
        applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1,
            record: { key: 'purposes', value: purposeValue } }, true);
        applyAcpCatalogSnapshot(scope, { status: 'ready', revision: 1, record: acpRecord }, true);
        const { BUNDLED_CANONICAL_AGENT_DECLARATIONS } = await import('@/agents/registry/generatedBundledPluginEntries');
        const codex = BUNDLED_CANONICAL_AGENT_DECLARATIONS.codex;
        if (!codex) throw new Error("Expected the bundled Codex agent");
        const descriptor = ConnectedAccountUiProjectionEntryV1Schema.parse({ ...connectedDescriptor,
            id: 'muse-account', serviceId: 'muse-account', pluginId: museService.pluginId, title: 'Muse' });
        installConnectedAccountDescriptorProjection({ scopeKey: accountId, status: 'ready', conflicts: [], errorReason: null,
            descriptors: [descriptor] });
        const projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1,
            familiesById: { connectedAccounts: { family: 'connectedAccounts', entriesById: {
                'happier.agent.muse/muse-account': descriptor,
            } } }, agentsById: { codex: { id: 'codex', identity: codex.identity, title: 'Codex', isBuiltIn: true,
                providerRequirements: codex.providerRequirements,
                capabilities: { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
                connectedAccounts: codex.connectedAccounts.map(purpose => ({ ...purpose,
                    service: typeof purpose.service === 'string' ? { pluginId: codex.identity.pluginId, localId: purpose.service } : purpose.service })),
            } } });
        rpc.mockImplementation(async ({ method, payload }: { method: string; payload?: { method?: string } }) => {
            if (method.includes('contributionRegistryProjection.describe')) return { protocolVersion: 1, projection };
            if (method === 'capabilities.detect') return { protocolVersion: 1, results: { 'cli.codex': {
                ok: true, checkedAt: Date.now(), data: nativeFacts('signedIn'),
            } } };
            if (method === 'capabilities.invoke' && payload?.method === 'probeModels') return { ok: true, result: {
                source: 'dynamic', availableModels: [{ id: 'gpt-6-luna', name: 'GPT 6 Luna' }], supportsFreeform: false,
                ...(source === 'native' ? { configuredDefaultModel: { cwd: '/repo', modelId: 'configured-model' } } : {}),
                runtimeDescriptorV1Accepted: true,
            } };
            if (method === 'capabilities.invoke' && payload?.method === 'probeConfigOptions') return { ok: true, result: {
                source: 'dynamic', configOptions: [],
            } };
            return { jobs: [] };
        });
        authoringRoute.agentType = 'codex';
        const draftId = randomUUID();
        writeNewSessionDraftToRepository({ scope, draftId, draft: {
            input: 'hello', selectedMachineId: machine.id, selectedPath: '/repo', targetServerId: scope.serverId,
            agentType: 'codex', selectedProfileId: null, selectedSecretId: null,
            backendTarget: { kind: 'backend', backendId: 'codex' }, permissionMode: 'default', modelMode: 'default',
            acpSessionModeId: null, updatedAt: 1,
            backendNewSessionOptionStateByTargetKey: source === 'connected' ? { [agentTargetKey]: { connectedServices: {
                v: 2, bindingsByServiceId: { 'happier.agent.muse/muse-account': {
                    source: 'connected', selection: 'profile', profileId: 'work',
                } },
            } } } : {},
        } });
        if (source === 'docked') {
            const frames = new Map<number, FrameRequestCallback>();
            let frameId = 0;
            vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
                frames.set(++frameId, callback);
                return frameId;
            });
            vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
            const paint = async () => {
                const pending = [...frames.values()];
                frames.clear();
                await act(async () => { for (const callback of pending) callback(performance.now()); });
            };
            const projectionReads = () => rpc.mock.calls.filter(([request]) =>
                request.method.includes('contributionRegistryProjection.describe')).length;
            const countBeforeOpen = projectionReads();
            try {
                const hook = await renderHook(() => useNewSessionScreenModel({ draftId }), {
                    wrapper: ({ children }) => <NewSessionEmbeddedHostProvider host={{
                        kind: 'docked', demanded: true, params: { draftId }, setParams: () => {},
                        openDraft: () => {}, onHandedOff: () => {},
                    }}>{children}</NewSessionEmbeddedHostProvider>,
                    flushOptions: { frames: 0 },
                });
                try {
                    expect(hook.getCurrent().variant).toBe('simple');
                    expect(projectionReads() - countBeforeOpen).toBe(0);
                    await paint();
                    expect(projectionReads() - countBeforeOpen).toBe(0);
                    await paint();
                    await vi.waitFor(() => expect(projectionReads() - countBeforeOpen).toBeGreaterThan(0));
                    // Neither a Preset nobody chose nor the list that marks which ones are ready reads a secret's value.
                    const materialReadsBeforePreset = secretMaterialReads;
                    presets.push({ ...createEmptyCustomProfile(), id: 'needs-secret', name: 'Needs a secret',
                        envVarRequirements: [{ name: 'EXAMPLE_API_KEY', kind: 'secret', required: true }] });
                    await act(async () => { await refreshProfileCatalog(scope); });
                    await paint();
                    await flushHookEffects();
                    const popover = () => {
                        const model = hook.getCurrent();
                        if (model.variant !== 'simple') throw new Error('Expected the compact launcher');
                        return model.simpleProps.profilePopover;
                    };
                    await act(async () => { popover()?.onRequestOpen?.(); });
                    await flushHookEffects();
                    await act(async () => { popover()?.onRequestClose?.(); });
                    await flushHookEffects();
                    expect(secretMaterialReads - materialReadsBeforePreset).toBe(0);
                } finally { await hook.unmount(); }
            } finally { vi.unstubAllGlobals(); }
            return;
        }
        const materialReadsBeforeComposer = secretMaterialReads;
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId }));
        try {
            const modelProbes = () => rpc.mock.calls.filter(([request]) =>
                request.method === 'capabilities.invoke' && request.payload?.method === 'probeModels');
            await flushHookEffects();
            expect(modelProbes()).toHaveLength(0);
            expect(secretMaterialReads - materialReadsBeforeComposer).toBe(0);
            const closed = hook.getCurrent();
            if (closed.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
            await act(async () => { closed.wizardProps.agent.onModelPickerOpenChange?.(true); });
            await vi.waitFor(async () => {
                await flushHookEffects();
                const model = hook.getCurrent();
                if (model.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
                expect(model.wizardProps.agent.modelOptions.some(option => option.value === 'gpt-6-luna')).toBe(true);
            });
            expect(modelProbes()).toHaveLength(1);
            expect(secretMaterialReads - materialReadsBeforeComposer).toBe(0);
            const model = hook.getCurrent();
            if (model.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
            if (source === 'native') {
                // The model of the person's own CLI settings isn't in the list: said before Send, without holding it up.
                expect(model.wizardProps.footer.connectionStatus?.text).toContain('configured-model');
                expect(model.wizardProps.footer.connectionStatus?.action?.label).toBe(t('session.providerBinding.chooseModelAction'));
                expect(model.wizardProps.footer.canCreate).toBe(true);
            } else expect(model.wizardProps.footer.connectionStatus?.text ?? '').not.toContain('configured-model');
            const selection = { v: 1 as const, updatedAt: 1, ref: { agentTargetKey, providerConnectionId: null, modelId } };
            await act(async () => {
                model.wizardProps.agent.setModelSelection?.(selection);
                model.wizardProps.agent.setAcpConfigOptionOverride?.('reasoning_effort', 'minimal');
            });
            await flushHookEffects();
            const selected = hook.getCurrent();
            if (selected.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
            expect(selected.wizardProps.agent.modelMode).toBe(source === 'connected' ? modelId : 'default');
            if (source === 'connected') {
                expect(selected.wizardProps.agent.modelSelection?.ref).toEqual(selection.ref);
                expect(selected.wizardProps.agent.acpConfigOptionOverrides?.overrides.reasoning_effort?.value).toBe('minimal');
            }
            if (source === 'native') {
                // A Preset that asks for a secret needs to know which saved secrets there are, not their values.
                presets.push({ ...createEmptyCustomProfile(), id: 'needs-secret', name: 'Needs a secret',
                    envVarRequirements: [{ name: 'EXAMPLE_API_KEY', kind: 'secret', required: true }] });
                await act(async () => { await refreshProfileCatalog(scope); });
                await flushHookEffects();
                expect(secretMaterialReads - materialReadsBeforeComposer).toBe(0);
            }
        } finally { await hook.unmount(); authoringRoute.agentType = 'claude'; }
    });

    describe('a cloud Session the Home runs with no Machine', () => {
        const fixtureCredentialRevision = `csr_${'a'.repeat(22)}`;
        const fixtureCredentialValues = { apiKey: 'fixture-only-cursor-key' };

        const CLOUD_AGENTS = [
            { agentId: 'cursor', localId: 'cursor-account', purpose: 'cloud-session', savedEnvironmentId: 'env-1', modes: ['agent', 'plan'] },
            { agentId: 'devin', localId: 'devin-cloud-account', purpose: 'devin-rest', savedEnvironmentId: 'org-1/owner/repo', modes: [] },
            { agentId: 'droid', localId: 'factory-cloud', purpose: 'factory-cloud', savedEnvironmentId: 'environment:env-1', modes: [] },
        ] as const;

        async function mountHomeCloudComposer(
            agent: (typeof CLOUD_AGENTS)[number], accountIds: readonly string[],
            choices: { picked?: string; savedDefault?: string; consentRequired?: boolean; encrypted?: boolean; requireEncryption?: boolean;
                savedComputerDefault?: string; ownOnlineComputer?: Machine; environmentOpen?: boolean; agentUsedLast?: boolean } = {},
        ) {
            await prepareSessionDraftPersistenceStorage();
            mountedBridge = await loadSyncSingletonForTests();
            const accountId = `home-cloud-${agent.agentId}-${accountIds.length}-${choices.encrypted ? 'encrypted' : 'plain'}${choices.requireEncryption ? '-required' : ''}`;
            const cloudService = { pluginId: `happier.agent.${agent.agentId}`, localId: agent.localId };
            const serviceKey = `${cloudService.pluginId}/${cloudService.localId}`;
            const agentTarget = { kind: 'agent' as const, identity: { pluginId: cloudService.pluginId, localId: agent.agentId } };
            const profile = AccountProfileSchema.parse({ id: accountId, connectedAccountsV4: accountIds.map(id => ({
                ref: { service: cloudService, accountId: id }, revisionSemantics: 'revisioned', credentialRevision: fixtureCredentialRevision,
                status: 'connected', kind: 'token', authenticationModeId: null, configurationReady: true, configurationRevision: null,
                displayName: id === 'studio-sign-in' ? 'Studio sign-in' : id, providerIdentity: {}, expiresAt: null,
            })) });
            const secret = Buffer.alloc(32, 19);
            const machine = choices.ownOnlineComputer;
            const machineRows = [];
            if (machine && !choices.encrypted) machineRows.push(createPlainMachineRowFixture({ id: machine.id, accountId, machine }));
            else if (machine?.metadata) {
                const { Encryption } = await import('@/sync/encryption/encryption');
                const encryption = await Encryption.create(secret);
                const dataKey = new Uint8Array(32).fill(2);
                await encryption.initializeMachines(new Map([[machine.id, dataKey]]));
                const cipher = encryption.getMachineEncryption(machine.id);
                if (!cipher) throw new Error('Expected the synthetic Machine cipher');
                const row = createPlainMachineRowFixture({ id: machine.id, accountId, machine });
                machineRows.push({ ...row, access: { ...row.access, resourceMode: 'e2ee' as const },
                    dataEncryptionKey: Buffer.from(await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'machine' })).toString('base64'),
                    metadata: await cipher.encryptMetadata(machine.metadata),
                });
            }
            const http = createHomeHubArtifactHttpBoundary(accountId, profile, { machines: machineRows });
            const features = buildServerFeaturesResponse();
            features.features.encryption.plaintextStorage.enabled = !choices.requireEncryption;
            features.capabilities.encryption.storagePolicy = choices.requireEncryption ? 'required_e2ee' : 'optional';
            features.capabilities.connectedServices.qualifiedAccounts = { protocolVersion: 4 };
            const acpRecord = { v: 1 as const, definitions: [] };
            const savedDefaults = [[agent.purpose, choices.savedDefault], ['factory-api-key', choices.savedComputerDefault]] as const;
            const purposeValue = { v: 1 as const, bindings: savedDefaults.flatMap(([purpose, savedAccountId]) => savedAccountId ? [{
                purpose: { consumer: agentTarget.identity, purpose },
                target: { kind: 'account' as const, account: { service: cloudService, accountId: savedAccountId } },
            }] : []) };
            const starts: unknown[] = [];
            const consentReads: unknown[] = [];
            const consentWrites: unknown[] = [];
            const credentialReads: unknown[] = [];
            const credentials = choices.encrypted ? {
                token: `e30.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`,
                secret: secret.toString('base64'),
            } : undefined;
            const encryptionCurrentness = credentials ? createLegacyAccountEncryptionCurrentnessFixture({ secret }) : null;
            const credentialStorage = credentials ? createE2eeAccountScopedStorageFixture(credentials) : null;
            const connection = await restoreServerAccountForTest({ serverUrl: `https://${accountId}.test`, accountId, credentials,
                request: (input, init) => {
                    const url = new URL(String(input));
                    const path = url.pathname;
                    if (path === '/v1/features') return Promise.resolve(Response.json(features));
                    if (path === '/v1/account/encryption' && choices.encrypted) {
                        return Promise.resolve(Response.json({ mode: 'e2ee', updatedAt: 0 }));
                    }
                    if (path === '/v1/account/encryption/currentness' && encryptionCurrentness) {
                        return Promise.resolve(Response.json(encryptionCurrentness));
                    }
                    if (path === '/v2/account/settings' && choices.encrypted) {
                        return Promise.resolve(Response.json({ content: null, version: 0 }));
                    }
                    if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Promise.resolve(Response.json({
                        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: purposeValue } } }));
                    if (path === '/v1/account/entity-rows/acp') return Promise.resolve(Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: acpRecord } }));
                    if (path === '/v1/actions/session.spawn_new') {
                        const envelope = ExternalActionRequestEnvelopeV1Schema.parse(JSON.parse(String(init?.body)));
                        starts.push(SessionSpawnNewHomeActionInputV2Schema.parse(envelope.input));
                        const errorCode = choices.consentRequired && consentWrites.length === 0 ? 'cloud_credential_missing' : 'vendor_refused';
                        return Promise.resolve(Response.json(projectExternalActionResponseEnvelopeV1({ v: 1, actionId: 'session.spawn_new',
                            requestId: envelope.requestId, execution: { ok: false, errorCode, error: errorCode } })));
                    }
                    if (path === SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.hostedCredentials.list']) {
                        consentReads.push(SharedHostedCredentialListInputV1Schema.parse(JSON.parse(String(init?.body))));
                        return Promise.resolve(Response.json({ resources: [],
                            ...(choices.encrypted && consentWrites.length ? { cloudSelection: 'ready' } : {}),
                        }));
                    }
                    if (path === '/v4/connect/qualified/credential' && credentialStorage) {
                        const ref = parseQualifiedConnectedAccountV4StructuredQueryValue(QualifiedConnectedAccountRefSchema, url.searchParams.get('ref'));
                        credentialReads.push(ref);
                        const content = sealQualifiedConnectedAccountContentEnvelope({
                            kind: 'credential', accountMode: 'e2ee', material: credentialStorage.material, writePolicy: credentialStorage.writePolicy,
                            payload: { v: 1, values: fixtureCredentialValues }, randomBytes: length => new Uint8Array(length).fill(7),
                        });
                        return Promise.resolve(Response.json(QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
                            ref, authenticationModeId: 'api-key', revisionSemantics: 'revisioned', credentialRevision: fixtureCredentialRevision,
                            configurationRevision: null, content, metadata: { kind: 'token', scopes: [] },
                        })));
                    }
                    if (path === SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.promote']) {
                        return Promise.resolve(Response.json({ error: 'forbidden' }, { status: 403 }));
                    }
                    if (path === SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.create']) {
                        const input = SharedSavedSecretCreateInputV1Schema.parse(JSON.parse(String(init?.body)));
                        consentWrites.push(input);
                        return Promise.resolve(Response.json({ resourceId: input.resourceId, revision: 1 }));
                    }
                    return http.request(input, init);
                } });
            const scope = { serverId: connection.home.id, accountId };
            mountedConnection = connection;
            storage.setState({ profileScope: scope, settingsScope: scope, profile,
                settings: { ...settingsDefaults, useEnhancedSessionWizard: false } });
            if (machine) await publishMachineInventoryForTest(scope, [machine]);
            else storage.getState().applyMachines([], true, { sourceServerId: scope.serverId });
            applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1,
                record: { key: 'purposes', value: purposeValue } }, true);
            applyAcpCatalogSnapshot(scope, { status: 'ready', revision: 1, record: acpRecord }, true);
            const agentTargetKey = resolveBackendTargetKeyV2(agentTarget);
            authoringRoute.machineId = undefined;
            authoringRoute.directory = undefined;
            authoringRoute.agentType = choices.agentUsedLast ? undefined : agent.agentId;
            if (choices.agentUsedLast) rememberLastUsedBackendSelection(scope, { lastUsedAgent: agent.agentId, lastUsedBackendTarget: agentTarget });
            const draftId = randomUUID();
            writeNewSessionDraftToRepository({ scope, draftId, draft: {
                input: 'hello', selectedMachineId: null, selectedPath: null, targetServerId: scope.serverId,
                selectedProfileId: null, selectedSecretId: null,
                agentType: agent.agentId, agentTarget: choices.agentUsedLast ? null : agentTarget, permissionMode: 'default', modelMode: 'default', acpSessionModeId: null, updatedAt: 1,
                backendNewSessionOptionStateByTargetKey: { [agentTargetKey]: {
                    cloudSelected: true,
                    ...(choices.environmentOpen ? {} : { providerEnvironment: { selection: { savedEnvironmentId: agent.savedEnvironmentId } } }),
                    ...(choices.picked ? { connectedServices: { v: 2, bindingsByServiceId: {
                        [serviceKey]: { source: 'connected', selection: 'profile', profileId: choices.picked },
                    } } } : {}),
                } },
            } });
            const hook = await renderHook(() => useNewSessionScreenModel({ draftId }));
            const composer = () => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected the simple composer');
                return model.simpleProps;
            };
            return { hook, composer, starts, serviceKey, agentTarget, cloudService, consentReads, consentWrites, scope, agentTargetKey, credentialReads };
        }

        it('offers the own online computer before Home and keeps it selected until the person chooses Home', async () => {
            const machine = createMachineFixture({ id: 'my-online-computer', activeAt: Date.now() });
            rpc.mockImplementation(async ({ method }: { method: string }) => method === RPC_METHODS.CAPABILITIES_DETECT
                ? { protocolVersion: 1, results: { 'cli.cursor': { ok: true, checkedAt: Date.now(), data: nativeFacts('signedIn') } } }
                : { jobs: [] });
            const { hook, composer, starts, consentReads } = await mountHomeCloudComposer(
                CLOUD_AGENTS[0], ['work'], { picked: 'work', encrypted: true, ownOnlineComputer: machine });
            let picker: Awaited<ReturnType<typeof renderScreen>> | null = null;
            const renderPicker = () => {
                const renderContent = composer().machinePopover?.renderContent;
                if (typeof renderContent !== 'function') throw new Error('Expected the Cloud Where picker');
                return <>{renderContent({ maxHeight: 560, requestClose: () => {} })}</>;
            };
            const plainLabel = t('settingsAccount.notEndToEndEncrypted');
            try {
                await vi.waitFor(() => expect(composer().selectedMachineId).toBe(machine.id));
                expect(composer().statusBadges).not.toContainEqual(expect.objectContaining({ label: plainLabel }));
                await act(async () => { composer().machinePopover?.onRequestOpen?.(); });
                picker = await renderScreen(renderPicker());
                await picker.pressByTestIdAsync('new-session-where-cloud-controller');
                await picker.update(renderPicker());
                const sections: SelectionListProps['rootStep']['sections'] =
                    picker.findByType(SelectionList).props.rootStep.sections;
                const rows: readonly SelectionListOption[] = sections.flatMap(section =>
                    section.kind === 'static' ? section.options : []);
                const computerIndex = rows.findIndex(row => row.id === machine.id || row.id.endsWith(`::${machine.id}`));
                const homeIndex = rows.findIndex(row => row.testID === 'new-session-where-cloud-home');
                expect(computerIndex).toBeGreaterThanOrEqual(0);
                expect(rows[computerIndex]?.disabled, rows[computerIndex]?.subtitle).not.toBe(true);
                expect(homeIndex).toBeGreaterThan(computerIndex);
                expect(rows[homeIndex]).toMatchObject({ label: t('connectedServicesSettings.cloudWithoutComputer', { home: 'Test Home' }), selected: false });
                expect(composer().selectedMachineId).toBe(machine.id);
                const chooseHome = rows[homeIndex]?.onSelect;
                if (!chooseHome) throw new Error('Expected the Home choice to be actionable');
                await act(async () => { chooseHome(); });
                await vi.waitFor(() => expect(composer().selectedMachineId).toBeNull());
                expect(composer().statusBadges).toContainEqual(expect.objectContaining({ label: plainLabel }));
                expect(starts).toEqual([]);
                expect(consentReads).toEqual([]);
            } finally {
                await picker?.unmount();
                await hook.unmount();
            }
        });

        it.each([
            { saved: 'only a computer account', savedDefault: undefined, asks: true },
            { saved: 'an account for each place', savedDefault: 'cloud-key', asks: false },
        ])('asks for the cloud account of a cloud start on the own computer with $saved', async ({ savedDefault, asks }) => {
            const machine = createMachineFixture({ id: 'my-online-computer', activeAt: Date.now() });
            rpc.mockImplementation(async ({ method }: { method: string }) => method === RPC_METHODS.CAPABILITIES_DETECT
                ? { protocolVersion: 1, results: { 'cli.droid': { ok: true, checkedAt: Date.now(), data: nativeFacts('signedIn') } } }
                : { jobs: [] });
            const { hook, composer, starts } = await mountHomeCloudComposer(CLOUD_AGENTS[2], ['computer-key', 'cloud-key'], {
                savedDefault, savedComputerDefault: 'computer-key', ownOnlineComputer: machine });
            const choose = { text: t('newSession.cloudWhere.accountRequired'), action: { label: t('projects.sources.chooseAccount') } };
            let picker: Awaited<ReturnType<typeof renderScreen>> | null = null;
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().selectedMachineId).toBe(machine.id);
                    if (asks) expect(composer().connectionStatus).toMatchObject(choose);
                    else expect(composer().canCreate, composer().connectionStatus?.text).toBe(true);
                });
                if (!asks) return expect(composer().connectionStatus ?? {}).not.toMatchObject(choose);
                expect(composer().canCreate).toBe(false);
                await act(async () => { composer().handleCreateSession(); });
                expect(composer().composerPickerRequest).toMatchObject({ kind: 'chip', chipKey: 'new-session-connected-services-auth' });
                expect(starts).toEqual([]);
                // The computer's own sign-in is not there in this cloud, so it is no choice.
                const renderAccounts = composer().agentInputExtraActionChips
                    ?.find(chip => chip.key === 'new-session-connected-services-auth')?.collapsedContentPopover?.renderContent;
                if (typeof renderAccounts !== 'function') throw new Error('Expected the account picker');
                picker = await renderScreen(<InjectedAuthProvider credentials={null}>
                    {renderAccounts({ maxHeight: 560, requestClose: () => {} })}
                </InjectedAuthProvider>);
                const rootStep: SelectionListProps['rootStep'] = picker.findByType(SelectionList).props.rootStep;
                const offered = rootStep.sections.flatMap(section => section.kind === 'static' ? section.options : []);
                expect(offered.map(option => option.label)).toEqual(expect.arrayContaining(['Factory Cloud account', 'Factory Cloud account 2']));
                expect(offered.map(option => option.label)).not.toContain(t('connectedServices.authModal.nativeAuthTitle'));
                expect(offered.some(option => option.selected)).toBe(false);
            } finally { await picker?.unmount(); await hook.unmount(); }
        });

        it.each(CLOUD_AGENTS)('starts $agentId from the Home before its environment is chosen, when there is no computer', async agent => {
            const { hook, composer } = await mountHomeCloudComposer(agent, ['work'], { picked: 'work', environmentOpen: true });
            let picker: Awaited<ReturnType<typeof renderScreen>> | null = null;
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().statusBadges).toContainEqual(expect.objectContaining({ label: t('settingsAccount.notEndToEndEncrypted') }));
                });
                await act(async () => { composer().machinePopover?.onRequestOpen?.(); });
                const renderContent = composer().machinePopover?.renderContent;
                if (typeof renderContent !== 'function') throw new Error('Expected the Cloud Where picker');
                picker = await renderScreen(<>{renderContent({ maxHeight: 560, requestClose: () => {} })}</>);
                expect(picker.getTextContent()).not.toContain(t('newSession.cloudWhere.controllerRequired'));
                expect(picker.getTextContent()).toContain('Test Home');
                expect(composer().canCreate).toBe(false);
                expect(composer().connectionStatus?.text).not.toBe(t('newSession.noMachineSelected'));
            } finally { await picker?.unmount(); await hook.unmount(); }
        });

        it.each([
            ...CLOUD_AGENTS.map(agent => ({ agent, picked: 'work', expected: 'work', agentUsedLast: false })),
            { agent: CLOUD_AGENTS[0], picked: undefined, expected: 'personal', agentUsedLast: false },
            // Nobody picked the Agent in this form: it is on screen because it was used last.
            ...CLOUD_AGENTS.map(agent => ({ agent, picked: 'work', expected: 'work', agentUsedLast: true })),
        ])('starts $agent.agentId (used last: $agentUsedLast) on $expected with pick $picked and saved default personal', async ({ agent, picked, expected, agentUsedLast }) => {
            const { hook, composer, starts, serviceKey, agentTarget } = await mountHomeCloudComposer(agent, ['work', 'personal'], {
                picked, savedDefault: 'personal', agentUsedLast,
            });
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().canCreate).toBe(true);
                });
                expect((composer().acpSessionModeOptions ?? []).map(mode => mode.id)).toEqual(agent.modes);
                await act(async () => { composer().handleCreateSession(); });
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(starts).toMatchObject([{ sessionPlacement: { kind: 'home' }, agentTarget, connectedServices: { v: 2, bindingsByServiceId: {
                        [serviceKey]: { source: 'connected', selection: 'profile', profileId: expected },
                    } } }]);
                });
                expect(rpc).not.toHaveBeenCalled();
            } finally { await hook.unmount(); }
        });

        it('sends a typed cloud model without inheriting the last model used on a Machine', async () => {
            const { hook, composer, starts, scope, agentTargetKey } = await mountHomeCloudComposer(
                CLOUD_AGENTS[0], ['work'], { picked: 'work' });
            const start = async (count: number) => {
                await vi.waitFor(() => expect(composer().canCreate).toBe(true));
                await act(async () => { composer().handleCreateSession(); });
                await vi.waitFor(() => expect(starts).toHaveLength(count));
                return SessionSpawnNewHomeActionInputV2Schema.parse(starts.at(-1)).configuration?.model.value;
            };
            try {
                await act(async () => {
                    storage.setState({ authoringMemory: projectAuthoringMemory({ ...authoringMemoryDefaults,
                        lastEngineSelectionsByScopeV1: {
                            [buildRememberedEngineSelectionScopeKeyForTargetKey({ serverId: scope.serverId, targetKey: agentTargetKey })]: {
                                v: 1, acpSessionModeId: null, sessionConfigOptionOverrides: null, updatedAt: 1,
                                modelSelection: { v: 1, updatedAt: 1,
                                    ref: { agentTargetKey, providerConnectionId: null, modelId: 'local-only-model' } },
                            },
                        },
                    }) });
                });
                expect(await start(1)).toBeNull();
                await act(async () => { composer().setModelMode?.('typed-model'); });
                expect(await start(2)).toBe('typed-model');
                expect(JSON.stringify(storage.getState().authoringMemory)).not.toContain('typed-model');
            } finally { await hook.unmount(); }
        });

        it('asks before Home runs the chosen account, lets the person decline or use a computer, and starts once allowed', async () => {
            const { hook, composer, starts, cloudService, consentReads, consentWrites } = await mountHomeCloudComposer(
                CLOUD_AGENTS[0], ['work', 'personal'], { picked: 'work', savedDefault: 'personal', consentRequired: true });
            const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
            const panel = await renderScreen(<NewSessionSimplePanel {...composer()} />);
            const startUntilAsked = async (count: number) => {
                await vi.waitFor(() => expect(composer().canCreate).toBe(true));
                await act(async () => { composer().handleCreateSession(); });
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(starts).toHaveLength(count);
                    expect(consentReads).toHaveLength(count);
                    await panel.update(<NewSessionSimplePanel {...composer()} />);
                    expect(panel.findByTestId('home-cloud-consent-action')?.props.disabled).not.toBe(true);
                });
            };
            try {
                await vi.waitFor(() => expect(composer().canCreate).toBe(true));
                expect(composer().machineName).toBe(['Cursor Cloud', 'Test Home'].join(' · '));
                expect(consentReads).toEqual([]);
                await startUntilAsked(1);
                expect(consentReads).toEqual([{ purpose: 'cloud_session', ref: { service: cloudService, accountId: 'work' } }]);
                expect(panel.getTextContent()).toContain(t('connectedServicesSettings.homeCloudConsentTitle'));
                expect(panel.getTextContent()).not.toContain(t('settingsAccount.notEndToEndEncrypted'));

                await panel.pressByTestIdAsync('home-cloud-consent-not-now');
                await panel.update(<NewSessionSimplePanel {...composer()} />);
                expect(panel.findByTestId('home-cloud-consent')).toBeNull();
                expect(composer().promptStore.getPrompt()).toBe('hello');
                expect(starts).toHaveLength(1);

                await startUntilAsked(2);
                await panel.pressByTestIdAsync('home-cloud-consent-use-computer');
                expect(composer().composerPickerRequest).toMatchObject({ kind: 'machine' });
                expect(consentWrites).toEqual([]);

                await panel.update(<NewSessionSimplePanel {...composer()} />);
                await panel.pressByTestIdAsync('home-cloud-consent-action');
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(starts).toHaveLength(3);
                });
                await flushHookEffects({ cycles: 4, turns: 4 });
                expect(starts).toHaveLength(3);
                expect(consentWrites).toHaveLength(1);
            } finally { await panel.unmount(); await hook.unmount(); }
        });

        it.each([{ draft: 'the same draft', starts: 1 }, { draft: 'a draft edited meanwhile', starts: 0 }])(
            'copies the exact encrypted Connected Account key once the person allows it and starts only $draft', async ({ starts: expectedStarts }) => {
            const { hook, composer, starts, cloudService, consentReads, consentWrites, credentialReads } = await mountHomeCloudComposer(
                CLOUD_AGENTS[0], ['studio-sign-in', 'other-sign-in'], {
                    picked: 'studio-sign-in', consentRequired: true, encrypted: true,
                });
            const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
            const panel = await renderScreen(<NewSessionSimplePanel {...composer()} />);
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().canCreate, composer().connectionStatus?.text).toBe(true);
                });
                expect(composer().statusBadges).toContainEqual(expect.objectContaining({ label: t('settingsAccount.notEndToEndEncrypted') }));
                expect(consentReads).toEqual([]);
                expect(credentialReads).toEqual([]);
                await act(async () => { await composer().handleCreateSession(); });
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(starts).toHaveLength(0);
                    await panel.update(<NewSessionSimplePanel {...composer()} />);
                    expect(panel.findByTestId('home-cloud-consent-action')).not.toBeNull();
                });
                const ref = { service: cloudService, accountId: 'studio-sign-in' };
                expect(consentReads).toEqual([{ purpose: 'cloud_session', ref }, { purpose: 'cloud_session', ref }]);
                expect(panel.getTextContent()).toEqual(expect.stringContaining('Studio sign-in'));
                expect(panel.getTextContent()).toEqual(expect.stringContaining('Test Home'));
                expect(panel.getTextContent()).toEqual(expect.stringContaining('Cursor'));
                expect(panel.getTextContent()).toContain(t('connectedServicesSettings.homeCloudConsentEncryptedTitle', { vendor: 'Cursor' }));
                const startsHeldDraft = expectedStarts === 1;
                if (!startsHeldDraft) await act(async () => { composer().promptStore.setPrompt('something else'); });
                expect(panel.findByTestId('home-cloud-consent-action')?.props.accessibilityLabel).toBe(t(startsHeldDraft
                    ? 'connectedServicesSettings.homeCloudConsentAllowAndStart' : 'connectedServicesSettings.homeCloudConsentAllow'));
                expect(credentialReads).toEqual([]);
                expect(consentWrites).toEqual([]);
                await panel.pressByTestIdAsync('home-cloud-consent-action');
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(consentWrites).toMatchObject([{
                        encryptionMode: 'plain', storedContent: { t: 'plain', v: {
                            source: { kind: 'qualified-connected-account', ref },
                            hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_session' }],
                            cloudSessionCredential: { credentialRevision: fixtureCredentialRevision, values: fixtureCredentialValues },
                        } },
                    }]);
                    expect(composer().canCreate).toBe(true);
                });
                expect(credentialReads).toEqual([ref]);
                await vi.waitFor(async () => {
                    await flushHookEffects({ cycles: 4, turns: 4 });
                    expect(starts).toHaveLength(expectedStarts);
                });
                expect(consentWrites).toHaveLength(1);
            } finally { await panel.unmount(); await hook.unmount(); }
        });

        it('holds Cloud start without a computer when the Home requires encrypted storage', async () => {
            const { hook, composer, starts, consentReads } = await mountHomeCloudComposer(
                CLOUD_AGENTS[0], ['work'], { picked: 'work', requireEncryption: true, encrypted: true });
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().connectionStatus?.text).toBe(t('newSession.cloudWhere.controllerRequired'));
                });
                expect(composer().canCreate).toBe(false);
                expect(composer().statusBadges).not.toContainEqual(expect.objectContaining({ label: t('settingsAccount.notEndToEndEncrypted') }));
                expect(starts).toEqual([]);
                expect(consentReads).toEqual([]);
            } finally { await hook.unmount(); }
        });

        it.each([{ accounts: [] }, { accounts: ['work'] }, { accounts: ['work', 'personal'] }])(
            'holds Start and opens the account picker with $accounts.length usable accounts', async ({ accounts }) => {
            const { hook, composer, starts } = await mountHomeCloudComposer(CLOUD_AGENTS[0], accounts);
            try {
                await vi.waitFor(async () => {
                    await flushHookEffects();
                    expect(composer().connectionStatus).toMatchObject({ action: { label: t('projects.sources.chooseAccount') } });
                });
                expect(composer().canCreate).toBe(false);
                await act(async () => { composer().handleCreateSession(); });
                expect(composer().composerPickerRequest).toMatchObject({ kind: 'chip', chipKey: 'new-session-connected-services-auth' });
                expect(starts).toEqual([]);
            } finally { await hook.unmount(); }
        });
    });

    it('does not probe native suggestions after inherited purpose authority withdraws', async () => {
        await (await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage')).prepareSessionDraftPersistenceStorage();
        const bridge = await loadSyncSingletonForTests();
        mountedBridge = bridge;
        const accountId = 'credential-suggestions';
        const profile = AccountProfileSchema.parse({ id: accountId, connectedAccountsV4: [{
            ref: { service, accountId: 'work' }, revisionSemantics: 'revisioned', credentialRevision: `csr_${'a'.repeat(22)}`,
            status: 'connected', kind: 'oauth', authenticationModeId: 'oauth', configurationReady: true, configurationRevision: null,
            displayName: 'Work', providerIdentity: {}, expiresAt: null,
        }] });
        const http = createHomeHubArtifactHttpBoundary(accountId, profile, {
            machines: [createPlainMachineRowFixture({ id: 'credential-devbox', accountId })],
        });
        const features = buildServerFeaturesResponse();
        features.capabilities.connectedServices.qualifiedAccounts = { protocolVersion: 4 };
        const consumer = { pluginId: 'happier.agent.claude', localId: 'claude' };
        const purposeValue = { v: 1 as const, bindings: [{ purpose: { consumer, purpose: declaration.purpose },
            target: { kind: 'account' as const, account: { service, accountId: 'work' } } }] };
        const acpRecord = { v: 1 as const, definitions: [] };
        let withdrawn = false;
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://credential-suggestions.test', accountId,
            request: (input, init) => {
                const path = new URL(String(input)).pathname;
                if (path === '/v1/features') return Promise.resolve(Response.json(features));
                if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Promise.resolve(withdrawn
                    ? Response.json({ error: 'forbidden' }, { status: 403 })
                    : Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: purposeValue } } }));
                if (path === '/v1/account/entity-rows/acp') return Promise.resolve(Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: acpRecord } }));
                return http.request(input, init);
            } });
        const scope = { serverId: connection.home.id, accountId };
        mountedConnection = connection;
        rememberLastUsedBackendSelection(scope, { lastUsedAgent: 'claude', lastUsedBackendTarget: null });
        storage.setState({ profileScope: scope, settingsScope: scope,
            settings: { ...settingsDefaults, lastUsedAgent: 'claude', useEnhancedSessionWizard: false },
            profile });
        const machine = createMachineFixture({ id: 'credential-devbox', activeAt: Date.now() });
        storage.getState().applyMachines([machine], false, { sourceServerId: connection.home.id });
        applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1,
            record: { key: 'purposes', value: purposeValue } }, true);
        applyAcpCatalogSnapshot(scope, { status: 'ready', revision: 1, record: acpRecord }, true);
        installConnectedAccountDescriptorProjection({ scopeKey: 'credential-suggestions', status: 'ready', conflicts: [], errorReason: null,
            descriptors: [connectedDescriptor] });
        const projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1,
            familiesById: { connectedAccounts: { family: 'connectedAccounts', entriesById: {
                'happier.agent.claude/claude-subscription': connectedDescriptor,
            } } }, agentsById: { claude: {
            id: 'claude', identity: consumer, isBuiltIn: true, title: 'Claude', connectedAccounts: [declaration],
            capabilities: { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
        } } });
        const probes: unknown[] = [];
        rpc.mockImplementation(async ({ method, payload }: { method: string; payload?: { method?: string; params?: unknown } }) => {
            if (method.includes('contributionRegistryProjection.describe')) return { protocolVersion: 1, projection };
            if (method === 'capabilities.invoke' && payload?.method === 'probeCatalogs') {
                probes.push(payload.params);
                return { ok: true, result: { commands: { supported: true, items: [{ command: 'project-check' }] },
                    skills: { supported: true, items: [] } } };
            }
            if (method === 'capabilities.detect') return { protocolVersion: 1, results: { 'cli.claude': { ok: true, checkedAt: Date.now(), data: nativeFacts('signedIn') } } };
            return { jobs: [] };
        });
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected restored suggestion Account');
        await refreshMachineAgents({ serverId: scope.serverId, machineId: machine.id, accountLifetime: lifetime });
        let renders = 0;
        const hook = await renderHook(() => {
            if (++renders > 100) throw new Error('New Session suggestion host did not settle within 100 renders');
            return useNewSessionScreenModel({ draftId: 'credential-suggestions' });
        });
        try {
            const published: string[] = [];
            await vi.waitFor(async () => {
                await flushHookEffects();
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                await act(async () => {
                    await resolveActiveSuggestionsHandler(model.simpleProps.emptyAutocompleteSuggestions, '/project')('/project', new AbortController().signal,
                        rows => published.push(...rows.map(row => row.text)));
                });
                expect(probes).toEqual([expect.objectContaining({ connectedServices: expect.objectContaining({
                    bindingsByServiceId: { 'happier.agent.claude/claude-subscription': { source: 'connected', selection: 'profile', profileId: 'work' } },
                }) })]);
                expect(published).toContain('/project-check');
            });
            probes.length = 0;
            withdrawn = true;
            await act(async () => { applyConnectedAccountCatalogSnapshot(scope, 'purposes', {
                status: 'unavailable', reason: 'forbidden',
            }, true); });
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            await act(async () => { await resolveActiveSuggestionsHandler(model.simpleProps.emptyAutocompleteSuggestions, '/project')('/project', new AbortController().signal, () => {}); });
            await flushHookEffects();
            expect(probes).toEqual([]);
        } finally { await hook.unmount(); }
    });
    it.each([
        { native: 'signedOut' as const, connected: true, selected: 'native', acpReady: true, ready: false },
        { native: 'signedIn' as const, connected: true, selected: 'native', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: true, selected: 'connected', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: true, selected: 'connected-native-picker', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: true, selected: 'connected-late', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: true, selected: 'connected-late-edited', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: false, selected: 'native', acpReady: true, ready: false },
        { native: 'signedIn' as const, connected: true, selected: 'native', acpReady: false, ready: true },
        { native: 'signedOut' as const, connected: false, selected: 'provider', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: false, selected: 'provider-catalog-unavailable', acpReady: true, ready: true },
        { native: 'signedIn' as const, connected: false, selected: 'required-catalog-unavailable', acpReady: true, ready: false },
        { native: 'signedOut' as const, connected: false, selected: 'account-provider', acpReady: true, ready: true },
        { native: 'signedIn' as const, connected: false, selected: 'account-provider-picked', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: false, selected: 'native-with-provider', acpReady: true, ready: false },
        // Uncertain Provider facts never hold Start: the Machine's own start answers with the exact reason.
        { native: 'signedOut' as const, connected: false, selected: 'provider-unconfirmed', acpReady: true, ready: true },
        { native: 'signedOut' as const, connected: false, selected: 'provider-unavailable', acpReady: true, ready: true },
    ])('loads readiness with the picker closed and keeps Start on the exact launch credential: %j', async (scenario) => {
        await prepareSessionDraftPersistenceStorage();
        const bridge = await loadSyncSingletonForTests();
        const accountId = `credential-launcher-${scenario.native}-${scenario.connected}-${scenario.selected}-${scenario.acpReady}`;
        const profile = AccountProfileSchema.parse({ id: accountId, connectedAccountsV4: scenario.connected ? [{
            ref: { service, accountId: 'work' }, revisionSemantics: 'revisioned', credentialRevision: `csr_${'a'.repeat(22)}`,
            status: 'connected', kind: 'oauth', authenticationModeId: 'oauth', configurationReady: true, configurationRevision: null,
            displayName: 'Work', providerIdentity: {}, expiresAt: null,
        }] : scenario.selected === 'account-provider-picked' ? ['vercel-named', 'vercel-first', 'vercel-work'].map(id => ({
            ref: { service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: id },
            revisionSemantics: 'revisioned', credentialRevision: `csr_${'a'.repeat(22)}`,
            status: 'connected', kind: 'token', authenticationModeId: 'token', configurationReady: true, configurationRevision: null,
            // Three accounts of one service; only the first has a name of its own.
            ...(id === 'vercel-named' ? { displayName: 'Studio' } : {}), providerIdentity: {}, expiresAt: null,
        })) : [] });
        const machineRow = createPlainMachineRowFixture({ id: 'credential-devbox', accountId });
        const http = createHomeHubArtifactHttpBoundary(accountId, profile, { machines: [machineRow] });
        const features = buildServerFeaturesResponse();
        features.features.providers.enabled = true;
        features.capabilities.connectedServices.qualifiedAccounts = { protocolVersion: 4 };
        const consumer = { pluginId: 'happier.agent.claude', localId: 'claude' };
        const purposeValue = { v: 1 as const, bindings: [] };
        const acpRecord = { v: 1 as const, definitions: [] };
        const nativePicker = scenario.selected === 'connected-native-picker';
        const lateDraft = scenario.selected.startsWith('connected-late');
        const editedLateDraft = scenario.selected === 'connected-late-edited';
        const profileId = 'credential-late-profile';
        const profileRecord = ProfileRecordV1Schema.parse({ v: 1, id: profileId, enabled: true,
            promptStack: [], secretBindings: {}, definition: { kind: 'inline', profile: {
                ...createEmptyCustomProfile(), id: profileId, name: 'Draft profile', compatibilityByTargetKey: { 'agent:happier.agent.claude/claude': true },
                preferredAgentTargetKey: 'agent:happier.agent.claude/claude', createdAt: 1, updatedAt: 1,
            } },
        });
        const profileTransfer = ProfileTransferRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
            content: { t: 'plain', v: { v: 1, phase: 'active', sourceSettingsVersion: 1, migratedLogicalRevision: 1,
                inventory: [{ kind: 'account_row', id: profileId, revision: 1 }] } },
        });
        let catalogFailed = scenario.selected.endsWith('catalog-unavailable');
        const pendingAcpRead = createDeferred<Response>();
        const connection = await restoreServerAccountForTest({ serverUrl: `https://${accountId}.test`, accountId,
            request: (input, init) => {
                const path = new URL(String(input)).pathname;
                if (path === '/v1/features' || path === '/v1/features/authenticated') return Promise.resolve(Response.json(features));
                if (path === '/v1/machines/read-batch' && init?.method === 'POST') return Promise.resolve(createMachineReadBatchResponseFixture(
                    init.body, id => id === machineRow.id ? machineRow : null));
                if (nativePicker && path === '/v2/account/settings') return Promise.resolve(Response.json({ version: 1,
                    content: { t: 'plain', v: { useEnhancedSessionWizard: true, lastUsedAgent: 'claude' } } }));
                if (lateDraft && path === '/v2/account/settings') return Promise.resolve(Response.json({ version: 1,
                    content: { t: 'plain', v: { useEnhancedSessionWizard: false, lastUsedAgent: 'claude' } } }));
                if (lateDraft && path === PROFILE_ROWS_ROUTE_V1) return Promise.resolve(Response.json(ProfileRowsListResponseV1Schema.parse({
                    status: 'listed', rows: [{ id: profileId, revision: 1, content: { t: 'plain', v: profileRecord } }],
                    complete: true, nextCursor: null, referenceGuardRevision: 1, transferControl: profileTransfer, diagnostics: [],
                })));
                if (lateDraft && path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Promise.resolve(Response.json(
                    ProfileReferenceGuardReadResponseV1Schema.parse({ status: 'ready', revision: 1 })));
                if (lateDraft && path === PROFILE_TRANSFER_ROUTE_V1) return Promise.resolve(Response.json(profileTransfer));
                if (path === '/v1/account/entity-rows/connected-accounts/purposes' && catalogFailed) {
                    return Promise.resolve(Response.json({ error: 'unavailable' }, { status: 503 }));
                }
                if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Promise.resolve(Response.json({
                    status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: purposeValue } } }));
                if (path === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1) return Promise.resolve(Response.json(
                    ProviderConnectionsRowReadResponseV1Schema.parse({ status: 'deleted', revision: 1 })));
                if (path === '/v1/account/entity-rows/acp') return scenario.acpReady
                    ? Promise.resolve(Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: acpRecord } }))
                    : pendingAcpRead.promise;
                return http.request(input, init);
            } });
        const scope = { serverId: connection.home.id, accountId };
        mountedConnection = connection;
        rememberLastUsedBackendSelection(scope, { lastUsedAgent: 'claude', lastUsedBackendTarget: null });
        storage.setState({ profileScope: scope, settingsScope: scope, settings: { ...settingsDefaults, lastUsedAgent: 'claude', useEnhancedSessionWizard: nativePicker },
            profile });
        const machine = createMachineFixture({ id: 'credential-devbox', activeAt: Date.now() });
        storage.getState().applyMachines([machine], false, { sourceServerId: connection.home.id });
        if (!catalogFailed) {
            applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1, record: { key: 'purposes', value: purposeValue } }, true);
        }
        applyAcpCatalogSnapshot(scope, scenario.acpReady
            ? { status: 'ready', revision: 1, record: acpRecord }
            : { status: 'loading' }, true);
        installConnectedAccountDescriptorProjection({ scopeKey: 'credential-launcher', status: 'ready', conflicts: [], errorReason: null,
            descriptors: [connectedDescriptor] });
        const projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1,
            familiesById: { connectedAccounts: { family: 'connectedAccounts', entriesById: {
                'happier.agent.claude/claude-subscription': connectedDescriptor,
            } } }, agentsById: { claude: {
            id: 'claude', identity: consumer, isBuiltIn: true, title: 'Claude', connectedAccounts: [declaration],
            capabilities: { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
        }, codex: { // A computer always reports several Agents; with a single one there is nothing to pick.
            id: 'codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' }, isBuiltIn: true, title: 'Codex',
            capabilities: { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
        } } });
        const agentTargetKey = 'agent:happier.agent.claude/claude';
        const agentRequirements = readAccountAgentProviderRequirements(agentTargetKey, { kind: 'account' });
        if (!agentRequirements) throw new Error('Expected real first-party Claude Provider requirements');
        const lmstudio = ProviderContributionV1Schema.parse(LMSTUDIO_PROVIDER_CONTRIBUTION);
        const modelDescriptor = { id: 'local-model', name: 'Local model' };
        const providerRef = ProviderBoundModelRefSchema.parse({ agentTargetKey, providerConnectionId: 'pc_lmstudio', modelId: modelDescriptor.id });
        const providerGroup = createProviderModelProjectionGroupFixture({
            connectionId: 'pc_lmstudio', providerName: lmstudio.name, connectionName: lmstudio.name,
            authorization: scenario.selected === 'provider-unavailable'
                ? { authorized: false, error: createProviderErrorV1('provider_not_enabled_on_machine') }
                : { authorized: true },
            suppressedConnectedServiceIds: agentRequirements.authIsolation.suppressConnectedServiceIds,
            rows: [{ ref: providerRef,
                descriptor: modelDescriptor, sources: { probe: true, manual: false, static: false }, confidence: 'probe',
                compatibility: { ...resolveProviderBindingCompatibilityWithFingerprintV1({ agentTargetKey,
                    endpoints: lmstudio.endpointTemplates, credential: lmstudio.credential, agent: agentRequirements,
                    model: modelDescriptor, adapterVersion: 3 }), confirmed: scenario.selected !== 'provider-unconfirmed' },
                endpointHealth: 'available', catalog: { stale: false }, loadState: 'loaded', visibility: 'visible' }],
        });
        const providerProjection = createProviderModelProjectionFixture({ agentTargetKey, groups: [providerGroup] });
        const accountModel = {
            source: 'connected_account', agentTargetKey, modelId: 'anthropic/claude-sonnet-4.6',
            purpose: { consumer: { pluginId: 'happier.provider.vercel-ai-gateway', localId: 'vercel-ai-gateway' }, purpose: 'model-inference' },
            endpointTemplateId: 'vercel-anthropic',
        } as const;
        const accountBinding = { purpose: accountModel.purpose, target: { kind: 'account', account: {
            service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: 'vercel-work',
        } } } as const;
        const accountProjection = createProviderModelProjectionFixture({ agentTargetKey, groups: [createProviderModelProjectionGroupFixture({
            ...providerGroup, connectionId: 'connected-source:vercel-work', providerName: 'Vercel AI Gateway', connectionName: 'Vercel work',
            connectedAccountTarget: accountBinding.target, connectionRole: 'named', connectionDisplayNameMode: 'custom',
            rows: [{ ...providerGroup.rows[0]!, ref: accountModel, gatewaySlots: [accountBinding],
                descriptor: { id: accountModel.modelId, name: 'Claude Sonnet' } }],
        })] });
        const nativeModelRef = { agentTargetKey, providerConnectionId: null, modelId: 'claude-exact-account-model' };
        const nativeTarget = { kind: 'account', account: { service, accountId: 'work' } } as const;
        const nativeProjection = createProviderModelProjectionFixture({ agentTargetKey, groups: [createProviderModelProjectionGroupFixture({
            ...providerGroup, connectionId: 'connected-source:claude-work', providerName: 'Claude', connectionName: 'Work',
            connectedAccountTarget: nativeTarget, catalogObserved: true,
            // The daemon emits a native model ref but the observed catalog carries its Provider purpose.
            rows: [{ ...providerGroup.rows[0]!, ref: nativeModelRef,
                gatewaySlots: [{ target: nativeTarget, purpose: {
                    consumer: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' }, purpose: 'anthropic-upstream',
                } }],
                descriptor: { id: nativeModelRef.modelId, name: 'Claude work model' } }],
        })] });
        let nativeStatus = scenario.native;
        const accountRead = createDeferred<void>();
        rpc.mockImplementation(async ({ method, payload }: { method: string; payload?: Record<string, unknown> }) => {
            if (method.includes('contributionRegistryProjection.describe')) return { protocolVersion: 1, projection };
            if (method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION) {
                if (scenario.selected === 'account-provider-picked') {
                    const connectedServices = payload?.connectedServices as { bindingsByServiceId: Record<string, unknown> } | undefined;
                    if (connectedServices?.bindingsByServiceId['happier.machine.vercel/vercel-account']) await accountRead.promise;
                    return payload?.includeSavedConnections === true ? { ...accountProjection, combinedProjection: {
                        savedConnections: { status: 'success', groupCount: 0 }, managedSources: { status: 'success' },
                    } } : accountProjection;
                }
                if (payload?.includeSavedConnections === true) {
                    return { ...providerProjection, combinedProjection: {
                        savedConnections: { status: 'success', groupCount: providerProjection.groups.length },
                        managedSources: { status: 'success' },
                    } };
                }
                if (scenario.selected === 'account-provider' && payload?.connectedServices) return accountProjection;
                return providerProjection;
            }
            if (method === 'capabilities.detect') return { protocolVersion: 1, results: {
                'cli.claude': { ok: true, checkedAt: Date.now(), data: nativeFacts(nativeStatus) },
                'cli.codex': { ok: true, checkedAt: Date.now(), data: nativeFacts('signedIn') },
            } };
            return { jobs: [] };
        });
        const draftId = randomUUID();
        const connectedDraft = {
            input: 'hello', selectedMachineId: machine.id, selectedPath: '/repo', targetServerId: scope.serverId,
            agentType: 'claude', acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null,
            backendTarget: { kind: 'backend', backendId: 'claude' }, permissionMode: 'default', updatedAt: 1,
            // The configuration-seed adapter produces this canonical envelope.
            backendNewSessionOptionStateByTargetKey: { [agentTargetKey]: { connectedServices: {
                v: 2, bindingsByServiceId: { 'happier.agent.claude/claude-subscription': {
                    source: 'connected', selection: 'profile', profileId: 'work',
                } },
            } } },
        } satisfies NewSessionDraft;
        if (scenario.selected === 'connected' || nativePicker) writeNewSessionDraftToRepository({ scope, draftId, draft: connectedDraft });
        if (scenario.selected === 'account-provider') {
            const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
            expect(await getServerFeaturesSnapshot({ serverId: scope.serverId })).toMatchObject({
                status: 'ready', features: { features: { providers: { enabled: true } } },
            });
            writeNewSessionDraftToRepository({ scope, draftId, draft: {
                ...connectedDraft,
                agentTarget: { kind: 'agent', identity: consumer },
                modelSelection: { v: 2, updatedAt: 1, ref: accountModel },
                backendNewSessionOptionStateByTargetKey: { [agentTargetKey]: { connectedServices: {
                    v: 2, bindingsByServiceId: { 'happier.machine.vercel/vercel-account': {
                        source: 'connected', selection: 'profile', profileId: accountBinding.target.account.accountId,
                    } },
                } } },
            } });
        }
        if (lateDraft) {
            // The route supplies no new folder intent during persisted recovery.
            authoringRoute.directory = undefined;
            await refreshProfileCatalog(scope);
        }
        if (scenario.selected.startsWith('provider') || scenario.selected === 'native-with-provider') writeNewSessionDraftToRepository({ scope, draftId, draft: {
            input: 'hello', selectedMachineId: machine.id, selectedPath: '/repo', targetServerId: scope.serverId,
            agentType: 'claude', acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null,
            backendTarget: { kind: 'backend', backendId: 'claude' },
            modelSelection: { v: 1, updatedAt: 1, ref: scenario.selected.startsWith('provider')
                ? providerRef : { agentTargetKey, providerConnectionId: null, modelId: 'default' } },
            permissionMode: 'default', updatedAt: 1,
        } });
        if (nativePicker) {
            const { NewSessionWizard } = await import('../components/NewSessionWizard');
            let current!: ReturnType<typeof useNewSessionScreenModel>;
            function Wizard() {
                const popoverBoundaryRef = React.useRef(null);
                current = useNewSessionScreenModel({ draftId });
                if (current.variant !== 'wizard') return null;
                // Supply the schema-parsed daemon catalog at the Wizard's projection input. Its
                // picker, draft Action and exact connected credential all run their real paths.
                return <NewSessionWizard {...current.wizardProps} popoverBoundaryRef={popoverBoundaryRef} sectionPresentation={{ models: 'list' }}
                    agent={{ ...current.wizardProps.agent, providerModelGroups: nativeProjection.groups }} />;
            }
            const screen = await renderScreen(<Wizard />);
            try {
                const exactAccountBinding = { 'happier.agent.claude/claude-subscription': {
                    source: 'connected', selection: 'profile', profileId: 'work',
                } };
                await vi.waitFor(() => {
                    if (current.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
                    expect(current.wizardProps.agent.modelCatalogConnectedServices?.bindingsByServiceId).toMatchObject(exactAccountBinding);
                });
                const row = `model-picker-overlay-option:${JSON.stringify([agentTargetKey, null, nativeModelRef.modelId])}`;
                await vi.waitFor(() => expect(screen.findByTestId(row)).toBeTruthy());
                await screen.pressByTestIdAsync(row);
                await vi.waitFor(() => {
                    if (current.variant !== 'wizard') throw new Error('Expected the enhanced launcher');
                    expect(current.wizardProps.agent.modelSelection?.ref).toEqual(nativeModelRef);
                    expect(current.wizardProps.agent.modelCatalogConnectedServices?.bindingsByServiceId).toMatchObject(exactAccountBinding);
                    expect(current.wizardProps.footer.canCreate).toBe(true);
                });
            } finally { await screen.unmount(); }
            return;
        }
        if (scenario.selected === 'account-provider-picked') {
            writeNewSessionDraftToRepository({ scope, draftId, draft: { ...connectedDraft,
                agentTarget: { kind: 'agent', identity: consumer }, backendNewSessionOptionStateByTargetKey: {} } });
            const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
            const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
            const { sessionModelSelectionKey } = await import('@/components/sessions/modelPicker/sessionModelSelectionKey');
            let current!: Extract<ReturnType<typeof useNewSessionScreenModel>, { variant: 'simple' }>['simpleProps'];
            const close = () => {};
            function Picker() {
                const model = useNewSessionScreenModel({ draftId });
                if (model.variant !== 'simple') throw new Error('Expected simple launcher');
                current = model.simpleProps;
                return <InjectedAuthProvider credentials={connection.credentials}><AgentInputChipPickerPanel title="Agent"
                    options={current.agentPickerOptions ?? []} selectedOptionId={current.agentPickerSelectedOptionId}
                    onSelect={current.onAgentPickerSelect ?? close} onRequestClose={close} /></InjectedAuthProvider>;
            }
            const readBar = async () => {
                const bar = await renderScreen(<InjectedAuthProvider credentials={connection.credentials}><NewSessionSimplePanel {...current} /></InjectedAuthProvider>);
                try { return bar.getTextContent(); } finally { await bar.unmount(); }
            };
            const screen = await renderScreen(<Picker />);
            try {
                await act(async () => { current.onAgentPickerVisibilityChange?.(true); });
                const row = `model-picker-overlay-option:${sessionModelSelectionKey(accountModel)}`;
                await vi.waitFor(() => expect(screen.findByTestId(row)).toBeTruthy());
                await screen.pressByTestIdAsync(row);
                await vi.waitFor(() => expect(current.modelPickerPresentation?.selected).toEqual(accountModel));
                await vi.waitFor(() => expect(rpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION
                    && JSON.stringify(request.payload?.connectedServices ?? {}).includes('vercel-work'))).toBe(true));
                // The account's own list has not answered: the row, the model's name and the account's name stay.
                const chosen = async () => {
                    expect(screen.findByTestId(row)).toBeTruthy();
                    const bar = await readBar();
                    expect(bar).toContain('Claude Sonnet');
                    expect(bar).toContain(t('connectedServices.authChip.runsThrough', { source: 'Vercel account account 2' }));
                    expect(bar).not.toContain(t('common.unavailable'));
                };
                await chosen();
                await act(async () => { accountRead.resolve(); });
                await flushHookEffects();
                await chosen();
            } finally { accountRead.resolve(); await screen.unmount(); }
            return;
        }
        const pickWorkAccount = async (props: Pick<Extract<ReturnType<typeof useNewSessionScreenModel>, { variant: 'simple' }>['simpleProps'], 'agentInputExtraActionChips'>) => {
            const renderAccounts = props.agentInputExtraActionChips
                ?.find(chip => chip.key === 'new-session-connected-services-auth')?.collapsedContentPopover?.renderContent;
            if (typeof renderAccounts !== 'function') throw new Error('Expected the account picker');
            const picker = await renderScreen(<InjectedAuthProvider credentials={connection.credentials}>
                {renderAccounts({ maxHeight: 560, requestClose: () => {} })}
            </InjectedAuthProvider>);
            const sections: SelectionListProps['rootStep']['sections'] = picker.findByType(SelectionList).props.rootStep.sections;
            const work = sections.flatMap(section => section.kind === 'static' ? section.options : [])
                .find(option => option.label.includes('Work'));
            if (!work?.onSelect) throw new Error('Expected the connected account to be offered');
            await act(async () => { work.onSelect?.(); });
            await picker.unmount();
        };
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId }));
        try {
            await vi.waitFor(() => expect(machineAgentInventoryStore.read(serverAccountScopedResourceKey(scope, 'machine-agents', machine.id)))
                .toMatchObject({ status: 'ready', agents: expect.arrayContaining([expect.objectContaining({ agentId: 'claude', installed: true })]) }));
            await flushHookEffects();
            if (lateDraft) {
                const cold = hook.getCurrent();
                if (cold.variant !== 'simple') throw new Error('Expected cold simple launcher');
                expect(cold.simpleProps.canCreate).toBe(false);
                if (editedLateDraft) {
                    // No account is the default here, so the status line offers the sign-in and the person picks the account.
                    expect(cold.simpleProps.connectionStatus?.action?.testID).toBe('new-session-agent-blocker.action');
                    await pickWorkAccount(cold.simpleProps);
                    await vi.waitFor(() => {
                        const edited = hook.getCurrent();
                        if (edited.variant !== 'simple') throw new Error('Expected edited simple launcher');
                        expect(edited.simpleProps.canCreate).toBe(true);
                    });
                }
                // The real repository publishes a late scoped draft, as after a cold
                // Account restore. No reader, subscription or autosave is replaced.
                const restoredDraft = { ...connectedDraft, selectedPath: '/repo/late', selectedProfileId: profileId,
                    modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey, providerConnectionId: null, modelId: 'haiku' } },
                    backendNewSessionOptionStateByTargetKey: {
                        ...(editedLateDraft ? { [agentTargetKey]: { connectedServices: {
                            v: 2, bindingsByServiceId: { 'happier.agent.claude/claude-subscription': { source: 'native' } },
                        } } } : connectedDraft.backendNewSessionOptionStateByTargetKey),
                        'agent:happier.agent.codex/codex': { reasoningEffort: 'low' },
                    },
                } satisfies NewSessionDraft;
                vi.useFakeTimers();
                await act(async () => { writeNewSessionDraftToRepository({ scope, draftId, draft: restoredDraft }); });
                await flushHookEffects();
                await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
                const saved = readNewSessionDraftFromRepository({ scope, draftId });
                expect(saved).toMatchObject({ selectedPath: '/repo/late', selectedProfileId: profileId,
                    modelSelection: { ref: { modelId: 'haiku' } },
                    ...(editedLateDraft ? { backendNewSessionOptionStateByTargetKey: {
                        [agentTargetKey]: { connectedServicesBindingsByServiceId: {
                            'happier.agent.claude/claude-subscription': { source: 'connected', selection: 'profile', profileId: 'work' },
                        } }, 'agent:happier.agent.codex/codex': { reasoningEffort: 'low' },
                    } } : { backendNewSessionOptionStateByTargetKey: restoredDraft.backendNewSessionOptionStateByTargetKey }) });
                const hydrated = hook.getCurrent();
                if (hydrated.variant !== 'simple') throw new Error('Expected hydrated simple launcher');
                expect(hydrated.simpleProps.canCreate, JSON.stringify({
                    statusBadges: hydrated.simpleProps.statusBadges,
                    selectedMachineId: hydrated.simpleProps.selectedMachineId,
                    agentType: hydrated.simpleProps.agentType,
                    inventory: machineAgentInventoryStore.read(serverAccountScopedResourceKey(scope, 'machine-agents', machine.id)),
                })).toBe(true);
                await hook.unmount();
                // Flush device storage, discard the repository's in-memory replicas,
                // and reopen through the same real persisted reader used on reload.
                const draftStorage = getSessionDraftPersistenceStorage();
                if ('flush' in draftStorage) await draftStorage.flush();
                resetSessionDraftRepositoryForTests();
                vi.useRealTimers();
                const reopened = await renderHook(() => useNewSessionScreenModel({ draftId }));
                try {
                    await flushHookEffects();
                    const restored = reopened.getCurrent();
                    if (restored.variant !== 'simple') throw new Error('Expected restored simple launcher');
                    expect(restored.simpleProps.canCreate).toBe(true);
                    expect(restored.simpleProps.selectedPath).toBe('/repo/late');
                    expect(restored.simpleProps.selectedProfileId).toBe(profileId);
                    expect(restored.simpleProps.modelMode).toBe('haiku');
                    const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
                    const panel = await renderScreen(<NewSessionSimplePanel {...restored.simpleProps} />);
                    try { expect(panel.findByTestId('new-session-composer-send')?.props.accessibilityState)
                        .toMatchObject({ disabled: false }); } finally { await panel.unmount(); }
                } finally { await reopened.unmount(); }
                return;
            }
            if (scenario.selected.startsWith('provider')) await vi.waitFor(() => {
                expect(rpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toBe(true);
                const current = hook.getCurrent();
                if (current.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(current.simpleProps.agentInputExtraActionChips?.some(chip =>
                    chip.collapsedContentPopover?.label?.includes(lmstudio.name))).toBe(true);
            });
            if (scenario.selected === 'account-provider') {
                await vi.waitFor(() => {
                    const current = hook.getCurrent();
                    if (current.variant !== 'simple') throw new Error('Expected real simple launcher');
                    expect(current.simpleProps.modelMode).toBe(accountModel.modelId);
                    expect(current.simpleProps.modelPickerPresentation?.selected).toEqual(accountModel);
                    const restoredOptions = readNewSessionDraftFromRepository({ scope, draftId })?.backendNewSessionOptionStateByTargetKey;
                    const projections = rpc.mock.calls.map(([request]) => request).filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION);
                    expect(projections.find(request => request.payload?.connectedServices)?.payload, JSON.stringify({
                        restoredOptions, selectedMachineId: current.simpleProps.selectedMachineId,
                        target: current.simpleProps.modelPickerPresentation?.agentTargetKey,
                        projections: projections.map(({ payload }) => payload),
                        rpcMethods: [...new Set(rpc.mock.calls.map(([request]) => request.method))],
                        projectionFailed: current.simpleProps.modelPickerPresentation?.providerProjectionFailed,
                        sourceBrowse: current.simpleProps.modelPickerProps?.sourceBrowse,
                        status: current.simpleProps.connectionStatus?.text,
                    })).toMatchObject({ connectedAccountSourcePurpose: accountModel.purpose, connectedServices: {
                        bindingsByServiceId: { 'happier.machine.vercel/vercel-account': {
                            selection: 'profile', profileId: 'vercel-work',
                        } },
                    } });
                    expect(current.simpleProps.modelPickerPresentation?.providerGroups).toMatchObject([
                        { connectionName: 'Vercel work', rows: [{ ref: accountModel }] },
                    ]);
                    expect(current.simpleProps.canCreate).toBe(true);
                });
                return;
            }
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            const observedAdmission = JSON.stringify({
                purpose: getConnectedAccountCatalogValue(scope, 'purposes'), acp: getAcpCatalogSnapshot(scope),
                inventory: machineAgentInventoryStore.read(serverAccountScopedResourceKey(scope, 'machine-agents', machine.id)),
                projection: readCachedDaemonMergedProjectionCacheEntry({ serverId: scope.serverId, machineId: machine.id })?.kind,
                profileScope: storage.getState().profileScope, selectedMachineId: model.simpleProps.selectedMachineId,
                agentType: model.simpleProps.agentType,
                statusBadges: model.simpleProps.statusBadges,
            });
            if (scenario.selected === 'required-catalog-unavailable') {
                await vi.waitFor(() => expect(getConnectedAccountCatalogValue(scope, 'purposes'))
                    .toMatchObject({ status: 'unavailable' }));
                const current = hook.getCurrent();
                if (current.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(current.simpleProps.canCreate).toBe(false);
                expect(current.simpleProps.connectionStatus?.text).not.toContain('unreachable');
                expect(current.simpleProps.connectionStatus?.detail).toBe(
                    t('errors.errorWithCode', { message: t('common.retry'), code: 'unreachable' }));
                expect(current.simpleProps.connectionStatus?.action?.label).toBe(t('common.retry'));
                const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
                const panel = await renderScreen(<NewSessionSimplePanel {...current.simpleProps} />);
                try {
                    expect(panel.findByTestId('new-session-composer-send')?.props.accessibilityState)
                        .toMatchObject({ disabled: true });
                    catalogFailed = false;
                    const retry = panel.findByTestId('new-session-catalog.retry');
                    expect(retry).toBeTruthy();
                    await act(async () => { retry!.props.onPress(); });
                    await vi.waitFor(() => {
                        const recovered = hook.getCurrent();
                        if (recovered.variant !== 'simple') throw new Error('Expected recovered launcher');
                        expect(recovered.simpleProps.canCreate).toBe(true);
                        expect(recovered.simpleProps.connectionStatus?.action?.testID).not.toBe('new-session-catalog.retry');
                    });
                } finally { await panel.unmount(); }
                return;
            }
            expect(model.simpleProps.canCreate, observedAdmission).toBe(scenario.ready);
            if (scenario.selected === 'provider-catalog-unavailable') {
                await vi.waitFor(() => expect(getConnectedAccountCatalogValue(scope, 'purposes'))
                    .toMatchObject({ status: 'unavailable' }));
                const current = hook.getCurrent();
                if (current.variant !== 'simple') throw new Error('Expected real simple launcher');
                const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
                const panel = await renderScreen(<NewSessionSimplePanel {...current.simpleProps} />);
                try { expect(panel.findByTestId('new-session-composer-send')?.props.accessibilityState)
                    .toMatchObject({ disabled: false }); } finally { await panel.unmount(); }
                return;
            }
            expect(model.simpleProps.agentPickerOptions?.find(option => option.id === agentTargetKey)?.disabled).toBe(false);
            // An installed signed-out executable still offers its model/source
            // detail, so the Provider credential can actually be selected.
            expect(model.simpleProps.agentPickerOptions?.find(option => option.id === agentTargetKey)?.onSelectImmediate)
                .toBeTypeOf('function');
            if (!scenario.acpReady) {
                expect(model.simpleProps.agentPickerOptions?.map((option) => option.id)).toContain('agent:happier.agent.claude/claude');
                act(() => { model.simpleProps.promptStore.setPrompt('hello'); });
                const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
                const rendered = await renderScreen(<NewSessionSimplePanel {...model.simpleProps} />);
                try {
                    expect(rendered.findByTestId('new-session-composer-send')?.props.accessibilityState)
                        .toMatchObject({ disabled: false });
                } finally { await rendered.unmount(); }
            }
            expect(Boolean(model.simpleProps.connectionStatus?.text),
                observedAdmission).toBe(!scenario.ready);
            // Unknown Provider admission uses the status line, not a native
            // sign-in recovery line that cannot admit the selected route.
            expect(model.simpleProps.connectionStatus?.action?.testID?.startsWith('new-session-agent-blocker.') === true, observedAdmission)
                .toBe(!scenario.ready && !scenario.selected.startsWith('provider'));
            if (scenario.native === 'signedOut' && !scenario.connected && scenario.selected === 'native') {
                // Sign in opens the Agent's own chooser where the person is (owner, 2026-11-05), never another page.
                const shown = vi.spyOn(Modal, 'show');
                await act(async () => { model.simpleProps.connectionStatus?.action?.onPress(); });
                expect(shown).toHaveBeenCalledTimes(1);
                expect(shown.mock.calls[0]![0].props).toMatchObject({ target: { agent: { agentId: 'claude' }, machineId: machine.id } });
                Modal.hide(shown.mock.results[0]!.value as string);
                shown.mockRestore();
                const inventory = await renderHook(() => useMachineAgents({
                    serverId: scope.serverId, machineId: machine.id, load: false,
                }));
                try {
                    // Use the same explicit refresh as Machine Agents' Check again after native
                    // auth changes; passive inventory reads may reuse the five-minute auth cache.
                    // Picker eligibility stays true and cannot substitute for credential admission.
                    for (const status of ['signedIn', 'signedOut'] as const) {
                        nativeStatus = status;
                        await act(async () => { await inventory.getCurrent().refresh(); });
                        await vi.waitFor(() => {
                            const current = hook.getCurrent();
                            if (current.variant !== 'simple') throw new Error('Expected refreshed simple launcher');
                            expect(current.simpleProps.canCreate).toBe(status === 'signedIn');
                            expect(Boolean(current.simpleProps.connectionStatus?.text)).toBe(status === 'signedOut');
                            expect(current.simpleProps.connectionStatus?.action?.testID)
                                .toBe(status === 'signedOut' ? 'new-session-agent-blocker.action' : undefined);
                            expect(current.simpleProps.agentPickerOptions?.find(option => option.id === agentTargetKey)?.disabled).toBe(false);
                        });
                    }
                } finally { await inventory.unmount(); }
            }
            if (!scenario.ready && scenario.connected) {
                await pickWorkAccount(model.simpleProps);
                await act(async () => { await flushHookEffects(); });
                const recovered = hook.getCurrent();
                if (recovered.variant !== 'simple') throw new Error('Expected recovered simple launcher');
                expect(recovered.simpleProps.canCreate).toBe(true);
                expect(recovered.simpleProps.connectionStatus?.text).toBeFalsy();
                if (scenario.selected === 'native' && scenario.native === 'signedOut') {
                    const authoredPath = '/repo/authored-before-send';
                    const renderPathContent = recovered.simpleProps.pathPopover?.renderContent;
                    const pathContent = typeof renderPathContent === 'function'
                        ? renderPathContent({ requestClose: () => {}, maxHeight: 600 }) : renderPathContent;
                    if (!React.isValidElement<NewSessionPathSelectionContentProps>(pathContent)) {
                        throw new Error('Expected the real folder picker');
                    }
                    await act(async () => {
                        // Route text is passive hydration; a real text edit
                        // materializes the new draft before autosave/Send.
                        recovered.simpleProps.promptStore.setPrompt('hello authored before send');
                        pathContent.props.onChangeSelectedPath(authoredPath);
                        recovered.simpleProps.setModelMode?.('haiku');
                    });
                    await act(async () => {
                        const lifetime = captureActiveServerAccountScopeLifetime();
                        if (!lifetime) throw new Error('Expected the current credential Account');
                        await refreshMachineAgents({ serverId: scope.serverId, machineId: machine.id,
                            accountLifetime: lifetime });
                    });
                    const refreshed = hook.getCurrent();
                    if (refreshed.variant !== 'simple') throw new Error('Expected refreshed simple launcher');
                    expect(refreshed.simpleProps.canCreate).toBe(true);
                    expect(refreshed.simpleProps.selectedPath).toBe(authoredPath);
                    expect(refreshed.simpleProps.modelMode).toBe('haiku');
                    await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                        selectedPath: authoredPath, modelSelection: { ref: { modelId: 'haiku' } },
                    }));
                    await act(async () => { await refreshed.simpleProps.handleCreateSession(); });
                    const submitted = readNewSessionDraftFromRepository({ scope, draftId });
                    expect(submitted).toMatchObject({ selectedPath: authoredPath,
                        modelSelection: { ref: { modelId: 'haiku' } },
                        backendNewSessionOptionStateByTargetKey: {
                            [agentTargetKey]: { connectedServicesBindingsByServiceId: {
                                'happier.agent.claude/claude-subscription': { source: 'connected', profileId: 'work' },
                            } },
                        },
                    });
                    await hook.unmount();
                    // Reopening the stored draft carries no new folder intent.
                    authoringRoute.directory = undefined;
                    const reopened = await renderHook(() => useNewSessionScreenModel({ draftId }));
                    try {
                        await flushHookEffects();
                        const restored = reopened.getCurrent();
                        if (restored.variant !== 'simple') throw new Error('Expected reopened simple launcher');
                        expect(restored.simpleProps.canCreate).toBe(true);
                        expect(restored.simpleProps.selectedPath).toBe(authoredPath);
                        expect(restored.simpleProps.modelMode).toBe('haiku');
                    } finally { await reopened.unmount(); }
                }
            }
        } finally {
            vi.useRealTimers();
            pendingAcpRead.resolve(Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: acpRecord } }));
            await hook.unmount();
            await connection.dispose();
            mountedConnection = null;
            bridge.dispose();
        }
    });
});

describe('New Session ACP catalog authority and retained authoring', () => {
    beforeEach(() => {
        // These cases reopen authored drafts, not an explicit Claude route intent.
        Object.assign(authoringRoute, { agentType: undefined, backendTarget: undefined, backendTargetKey: undefined });
    });
    afterEach(() => {
        Object.assign(authoringRoute, { agentType: 'claude', backendTarget: undefined, backendTargetKey: undefined });
    });
    const configuredTarget = { kind: 'agent',
        identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'kiro' } as const;
    const bundledTarget = { kind: 'backend', backendId: 'claude' } as const;
    const pluginTarget = { kind: 'agent', identity: { pluginId: 'acme.review', localId: 'provider' } } as const;
    const configuredKey = resolveBackendTargetKeyV2(configuredTarget);
    const bundledKey = resolveBackendTargetKeyV2(bundledTarget);
    const pluginKey = resolveBackendTargetKeyV2(pluginTarget);
    type AcpPhase = 'ready' | 'loading' | 'unavailable';

    async function restoreCatalogAuthoringFixture(input: Readonly<{
        name: string;
        target: PersistedBackendTargetRefV2;
        profile?: 'configured-only' | 'bundled-only';
        seedDraft?: boolean;
        rememberedProfile?: 'missing' | 'available';
        definitionInventory?: boolean;
        includeCodex?: boolean;
        includeOpenCode?: boolean;
        serverIdentityId?: string;
        prepareHome?: Parameters<typeof restoreServerAccountForTest>[0]['prepareHome'];
        isolated?: boolean;
        seedProfile?: boolean;
        actionDefault?: NewSessionDraft['actionDefault'];
        actionsSettings?: import('@happier-dev/protocol/actions/actionSettings').ActionsSettingsV1;
        credentials?: import('@/auth/storage/tokenStorage').AuthCredentials;
        accountEncryption?: ReturnType<typeof createE2eeAccountScopedStorageFixture>;
        mutableSettings?: boolean;
        providersEnabled?: boolean;
        providerParsersEnabled?: boolean;
        additionalRequestOrigins?: readonly string[];
        externalActionRequest?: (request: URL, init?: RequestInit) => Promise<Response | null>;
        /** The chosen computer is a cloud computer without the bundled Agent. */
        cloudComputerWithoutAgent?: Machine['managedMachineRef'];
        /** A second computer of the Home, whose Agents nothing has read yet. */
        unreadMachine?: Machine;
    }>) {
        await prepareSessionDraftPersistenceStorage();
        mountedBridge = await loadSyncSingletonForTests();
        const accountId = `catalog-authoring-${input.name}`;
        const baseMachine = createMachineFixture({ id: 'credential-devbox', activeAt: Date.now(),
            ...(input.cloudComputerWithoutAgent ? { managedMachineRef: input.cloudComputerWithoutAgent } : {}) });
        const machine: Machine = input.isolated ? { ...baseMachine, isShared: false, metadata: { ...baseMachine.metadata!,
            platform: 'linux', agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } } : baseMachine;
        const http = createHomeHubArtifactHttpBoundary(accountId, undefined, {
            machines: [machine, ...(input.unreadMachine ? [input.unreadMachine] : [])]
                .map(entry => createPlainMachineRowFixture({ id: entry.id, accountId, machine: entry })),
        });
        const authoringMemory = createAuthoringMemoryHttpBoundary();
        let accountSettingsWrites = 0;
        const acpRead = createDeferred<void>();
        let acpPhase: AcpPhase = 'ready';
        let pendingAcpRefresh: Promise<void> | null = null;
        const acpRecord = AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{
            id: 'kiro', name: 'kiro', title: 'Configured Kiro', launch: { kind: 'command' as const, command: 'kiro-cli', args: ['acp'] }, env: {},
            capabilities: { supportsLoadSession: true, supportsModes: 'unknown', supportsModels: 'unknown',
                supportsConfigOptions: 'unknown', promptImageSupport: 'unknown' }, createdAt: 1, updatedAt: 1,
        }] });
        if (input.definitionInventory) {
            acpRecord.definitions[0]!.launch = { kind: 'uv', package: 'kiro-acp', version: '1', args: [] };
            acpRecord.definitions[0]!.auth = { support: 'login_terminal', loginCommand: { command: 'kiro-cli', args: ['login'] } };
            acpRecord.definitions.push({ ...acpRecord.definitions[0]!, id: 'review', name: 'review', title: 'Configured Review',
                launch: { kind: 'uv', package: 'review-acp', version: '1', args: [] } });
        }
        let definitionFacts = input.definitionInventory ? acpRecord.definitions.map((definition, index) =>
            MachineAgentInventoryItemSchema.parse({ ...nativeFacts('signedIn'),
                agentId: buildConfiguredAcpAgentSelectionV1(definition.id).agentId,
                definitionId: definition.id, title: definition.title, installed: index === 0,
                managed: true, fit: { kind: 'can_run', via: 'uv' },
                install: { available: true, mode: 'managed', sizeBytes: null, guideUrl: null } })) : [];
        const profileId = `catalog-profile-${input.name}`;
        const compatibilityByTargetKey = {
            [configuredKey]: input.profile === 'configured-only',
            [bundledKey]: input.profile === 'bundled-only',
            [pluginKey]: false,
            [resolveBackendTargetKeyV2({ kind: 'backend', backendId: 'kiro' })]: false,
        };
        const profileRecord = ProfileRecordV1Schema.parse({ v: 1, id: profileId, enabled: true,
            promptStack: [], secretBindings: {}, definition: { kind: 'inline', profile: {
                ...createEmptyCustomProfile(), id: profileId, name: 'Scoped catalog profile', compatibilityByTargetKey,
                preferredAgentTargetKey: input.profile === 'configured-only' ? configuredKey : bundledKey,
                createdAt: 1, updatedAt: 1,
            } },
        });
        const transferRecord = { v: 1, phase: 'active', sourceSettingsVersion: 1, migratedLogicalRevision: 1,
            inventory: input.profile ? [{ kind: 'account_row', id: profileId, revision: 1 }] : [] } as const;
        const transfer = ProfileTransferRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
            content: input.accountEncryption ? sealProfileTransferContentV1({ ...input.accountEncryption,
                record: { ...transferRecord, inventory: [...transferRecord.inventory] } }) : { t: 'plain', v: transferRecord },
        });
        const profileRows = ProfileRowsListResponseV1Schema.parse({ status: 'listed',
            rows: input.profile ? [{ id: profileId, revision: 1, content: { t: 'plain', v: profileRecord } }] : [],
            complete: true, nextCursor: null, referenceGuardRevision: 1, transferControl: transfer, diagnostics: [],
        });
        const features = buildServerFeaturesResponse();
        if (input.providersEnabled) features.features.providers.enabled = true;
        if (input.providerParsersEnabled) features.features.plugins = { enabled: true,
            ui: { enabled: true, hostedWeb: { enabled: false }, reactNativeBundles: { enabled: true } } };
        const serverUrl = `https://${accountId}.test`;
        const settingsSnapshot = { version: 1, content: { t: 'plain' as const, v: {
            useEnhancedSessionWizard: false,
            lastUsedAgent: 'claude',
            lastUsedBackendTarget: input.target,
            ...(input.actionsSettings ? { actionsSettingsV1: input.actionsSettings } : {}),
        } } };
        const settingsHttp = input.mutableSettings ? createAccountSettingsHttpBoundary({
            serverUrl, initialAccounts: [{ accountId, snapshot: settingsSnapshot }],
        }) : undefined;
        const connection = await restoreServerAccountForTest({ serverUrl, accountId,
            credentials: input.credentials,
            serverIdentityId: input.serverIdentityId,
            prepareHome: input.prepareHome,
            additionalRequestOrigins: input.additionalRequestOrigins,
            request: async (request, init) => {
                const actionResponse = await input.externalActionRequest?.(new URL(String(request)), init);
                if (actionResponse) return actionResponse;
                const memoryResponse = await authoringMemory.handle(request, init);
                if (memoryResponse) return memoryResponse;
                const path = new URL(String(request)).pathname;
                if (path === '/v2/account/settings' && init?.method === 'POST') accountSettingsWrites += 1;
                const machineRead = createPlainMachineReadHttpResponseFixture(path, init, accountId, machine);
                if (machineRead) return machineRead;
                if (path === '/v1/features' || (input.providersEnabled && path === '/v1/features/authenticated')) return Response.json(features);
                if (path === '/v2/account/settings') return settingsHttp?.handle(request, init) ?? Response.json(settingsSnapshot);
                if (path === ACP_CATALOG_ROWS_ROUTE_V1) {
                    if (acpPhase === 'loading') await acpRead.promise;
                    if (acpPhase === 'unavailable') return Response.json({ error: 'unavailable' }, { status: 503 });
                    return Response.json({ status: 'present', revision: 1, content: input.accountEncryption
                        ? sealAcpCatalogContentV1({ ...input.accountEncryption, record: acpRecord }) : { t: 'plain', v: acpRecord } });
                }
                if (path === PROFILE_ROWS_ROUTE_V1) return Response.json(profileRows);
                if (path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json(ProfileReferenceGuardReadResponseV1Schema.parse({ status: 'ready', revision: 1 }));
                if (path === PROFILE_TRANSFER_ROUTE_V1) return Response.json(transfer);
                if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Response.json({ status: 'present', revision: 1,
                    content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } } });
                return http.request(request, init);
            } });
        mountedConnection = connection;
        const scope = { serverId: resolveServerProfileScopeId(connection.home), accountId };
        rememberLastUsedBackendSelection(scope, { lastUsedAgent: 'claude', lastUsedBackendTarget: input.target });
        storage.setState({ settingsScope: scope, profileScope: scope, profile: AccountProfileSchema.parse({ id: accountId }),
            settings: { ...settingsDefaults, useEnhancedSessionWizard: false,
                lastUsedAgent: 'claude', lastUsedBackendTarget: input.target,
                ...(input.actionsSettings ? { actionsSettingsV1: input.actionsSettings } : {}) } });
        storage.getState().applyMachines([machine, ...(input.unreadMachine ? [input.unreadMachine] : [])], false, { sourceServerId: scope.serverId });
        const agentCapabilities = { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } };
        const projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, agentsById: {
            claude: { id: 'claude', identity: { pluginId: 'happier.agent.claude', localId: 'claude' }, isBuiltIn: true,
                title: 'Claude', capabilities: agentCapabilities },
            ...(input.includeCodex ? { codex: { id: 'codex',
                identity: { pluginId: 'happier.agent.codex', localId: 'codex' }, isBuiltIn: true,
                title: 'Codex', capabilities: agentCapabilities } } : {}),
            ...(input.includeOpenCode ? { opencode: { id: 'opencode',
                identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, isBuiltIn: true,
                title: 'OpenCode', capabilities: agentCapabilities } } : {}),
            kiro: { id: 'kiro', identity: { pluginId: 'happier.agent.kiro', localId: 'kiro' }, isBuiltIn: true,
                title: 'Kiro', capabilities: agentCapabilities },
            'acme.review/provider': { id: 'acme.review/provider', identity: pluginTarget.identity,
                title: 'Acme Review', capabilities: agentCapabilities },
        } });
        rpc.mockImplementation(async ({ method }: { method: string }) => {
            if (method.includes('contributionRegistryProjection.describe')) return { protocolVersion: 1, projection };
            if (method === 'capabilities.detect') return { protocolVersion: 1, results: Object.fromEntries(
                [...Object.keys(projection.agentsById).map(agentId => [`cli.${agentId}`, { ok: true, checkedAt: Date.now(),
                    data: input.cloudComputerWithoutAgent && agentId === 'claude' ? { ...nativeFacts('signedOut'), installed: false, version: null,
                        install: { available: true, mode: 'managed', sizeBytes: null, guideUrl: null } } : nativeFacts('signedIn') }]),
                    ...(input.definitionInventory ? [['tool.acpAgentInventory', { ok: true, checkedAt: Date.now(), data: { items: definitionFacts } }]] : [])],
            ) };
            return { jobs: [] };
        });
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected restored catalog authoring Account');
        await Promise.all([refreshAcpCatalog(scope), refreshProfileCatalog(scope),
            refreshMachineAgents({ serverId: scope.serverId, machineId: machine.id, accountLifetime: lifetime })]);
        expect(getAcpCatalogSnapshot(scope)?.catalog.status).toBe('ready');
        const profileCatalog = getProfileCatalogSnapshot(scope)?.catalog;
        expect(profileCatalog?.status, profileCatalog?.status === 'unavailable' ? profileCatalog.reason : undefined).toBe('ready');
        if (input.definitionInventory) {
            await refreshMachineAgents({ serverId: scope.serverId, machineId: machine.id, accountLifetime: lifetime, force: true });
            expect(machineAgentInventoryStore.read(serverAccountScopedResourceKey(scope, 'machine-agents', machine.id))
                .agents.filter(agent => agent.definitionId).map(agent => [agent.definitionId, agent.state]))
                .toEqual([['kiro', 'ready'], ['review', 'notInstalled']]);
        }
        if (input.rememberedProfile) {
            // Seed the real reserved-row owner: its bootstrap must not replace
            // a store-only fixture with the HTTP boundary's empty projection.
            const { sync } = await import('@/sync/sync');
            await sync.applyAuthoringMemoryDelta({
                lastUsedProfile: input.rememberedProfile === 'missing' ? 'deleted-profile' : profileId,
            }, { expectedSettingsScope: scope });
        }
        const inputs = readCachedDaemonMergedProjectionCacheEntry({ serverId: scope.serverId, machineId: machine.id });
        if (inputs?.kind !== 'ready') throw new Error('Expected real ready daemon projection fixture');
        expect(getResolvedBackendCatalogEntries({ enabledAgentIds: Object.keys(projection.agentsById),
            acpCatalogSnapshot: getAcpCatalogSnapshot(scope)?.catalog,
            mergedProviderProjectionById: inputs.inputs.mergedProviderProjectionById,
            mergedBackendProjectionById: inputs.inputs.mergedBackendProjectionById,
            discoveredBackendIds: inputs.inputs.discoveredBackendIds,
        }).map(entry => entry.backendTargetKey)).toContain(configuredKey);
        const draftId = `catalog-draft-${input.name}`;
        if (input.seedDraft !== false) writeNewSessionDraftToRepository({ scope, draftId, draft: { input: 'hello', selectedMachineId: machine.id,
            selectedPath: '/repo', targetServerId: scope.serverId,
            ...(input.target.kind === 'agent' ? { agentTarget: input.target } : { backendTarget: input.target }),
            agentType: 'claude', acpSessionModeId: null,
            selectedProfileId: input.profile && input.seedProfile !== false ? profileId : null, selectedSecretId: null,
            ...(input.actionDefault ? { actionDefault: input.actionDefault } : {}),
            permissionMode: 'default', updatedAt: 1 } });
        return {
            scope, draftId, profileId, home: connection.home, credentials: connection.credentials,
            accountSettingsWrites: () => accountSettingsWrites,
            async refreshDefinitions(selected: 'kiro' | 'review', status: 'signedOut' | 'missing') {
                acpRecord.definitions.reverse();
                definitionFacts = acpRecord.definitions.map(definition => MachineAgentInventoryItemSchema.parse({
                    ...nativeFacts(definition.id === selected && status === 'signedOut' ? 'signedOut' : 'signedIn'),
                    agentId: buildConfiguredAcpAgentSelectionV1(definition.id).agentId, definitionId: definition.id, title: definition.title,
                    managed: true, fit: { kind: 'can_run', via: 'uv' },
                    installed: definition.id !== selected || status !== 'missing',
                    install: { available: true, mode: 'managed', sizeBytes: null, guideUrl: null },
                }));
                await refreshAcpCatalog(scope);
                await refreshMachineAgents({ serverId: scope.serverId, machineId: machine.id, accountLifetime: lifetime, force: true });
            },
            async withdraw(phase: Exclude<AcpPhase, 'ready'>) {
                acpPhase = phase;
                await act(async () => {
                    const refreshing = refreshAcpCatalog(scope);
                    if (phase === 'loading') pendingAcpRefresh = refreshing;
                    else await refreshing;
                });
                await vi.waitFor(() => expect(getAcpCatalogSnapshot(scope)?.catalog.status).toBe(phase));
            },
            async restoreReady() {
                acpPhase = 'ready';
                acpRead.resolve();
                await pendingAcpRefresh;
                await refreshAcpCatalog(scope);
            },
        };
    }

    it('shows current Machine recovery after a refused Side Chat Send and keeps the prompt', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'side-chat-machine-recovery', target: bundledTarget });
        const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
        const { recordMachineRequestFailed } = await import('@/sync/domains/machines/reachability/machineReachability');
        const { t } = await import('@/text');
        const machineId = 'credential-devbox';
        const spawn = vi.fn<NonNullable<React.ComponentProps<typeof NewSessionEmbeddedHostProvider>['host']['executeSpawnAction']>>()
            .mockResolvedValue({ ok: true, result: { type: 'error', code: 'agent_signed_out', agentId: 'claude', retryable: false } });
        const host = { kind: 'sideChat' as const, createdSessionPresentation: 'inPlace' as const,
            params: { machineId, directory: '/repo' }, targetServerId: fixture.scope.serverId, executeSpawnAction: spawn,
            setParams: () => {}, openDraft: () => {}, onHandedOff: () => {}, demanded: true };
        function Composer() {
            const model = useNewSessionScreenModel({ draftId: fixture.draftId });
            return model.variant === 'simple' ? <NewSessionSimplePanel {...model.simpleProps} /> : null;
        }
        const screen = await renderScreen(<NewSessionEmbeddedHostProvider host={host}><Composer /></NewSessionEmbeddedHostProvider>);
        onTestFinished(() => screen.unmount());
        const prompt = 'Keep this Side Chat prompt';
        const signedOutRecovery = t('machineAgents.signInOrSwitchMachine', { agent: 'Claude' });
        const input = () => screen.tree.findHostByTestId('new-session-composer-input');
        await vi.waitFor(() => expect(input()).not.toBeNull());
        await act(async () => screen.tree.changeTextByTestId('new-session-composer-input', prompt));
        const send = 'new-session-composer-send';
        await vi.waitFor(() => expect(screen.tree.findHostByTestId(send)?.props.accessibilityState?.disabled).toBe(false));
        await screen.pressByTestIdAsync(send);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(signedOutRecovery));
        expect(spawn).toHaveBeenCalledOnce();
        expect(input()?.props.value).toBe(prompt);

        await act(async () => { recordMachineRequestFailed({ ...fixture.scope, machineId }); });
        // The card keeps one current Machine cause, in its existing outcome slot.
        expect(screen.findByTestId('session-isolation-outcome')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('machineDetailPage.isolation.outcome.offline', { machine: 'tester.local' }));
        expect(screen.getTextContent()).not.toContain(signedOutRecovery);
        expect(input()?.props.value).toBe(prompt);
    });

    it.each([
        { answer: 'only Codex can run there', installed: ['codex'] },
        { answer: 'nothing can run there', installed: [] },
        { answer: 'the Machine went offline', installed: ['codex'], ends: 'offline' },
        { answer: 'the reading failed', installed: ['codex'], ends: 'failed' },
        { answer: 'the box was closed before', installed: ['codex'], ends: 'closed' },
    ] as readonly { answer: string; installed: string[]; ends?: 'offline' | 'failed' | 'closed' }[])('names no Agent on a device without a last choice, and holds an early Send until the Machine answered: $answer', async ({ installed, ends }) => {
        const machineId = 'first-agent-devbox';
        const machine = createMachineFixture({ id: machineId, activeAt: Date.now(), presenceProtocolVersion: 1 });
        const fixture = await restoreCatalogAuthoringFixture({ unreadMachine: machine, name: `first-agent-${ends ?? installed.length}`, target: bundledTarget, seedDraft: false, includeCodex: true });
        const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
        const { t } = await import('@/text');
        rememberLastUsedBackendSelection(fixture.scope, { lastUsedAgent: null, lastUsedBackendTarget: null });
        const original = rpc.getMockImplementation();
        if (!original) throw new Error('Expected Machine RPC fixture');
        const asked = createDeferred<void>();
        rpc.mockImplementation(async (request: { method: string }) => {
            if (request.method !== RPC_METHODS.CAPABILITIES_DETECT) return original(request);
            await asked.promise;
            return { protocolVersion: 1, results: Object.fromEntries(['claude', 'codex', 'kiro'].map(agentId => [`cli.${agentId}`, { ok: true, checkedAt: Date.now(),
                data: installed.includes(agentId) ? nativeFacts('signedIn') : { ...nativeFacts('signedOut'), installed: false, version: null,
                    platform: { supported: false, reason: 'os' } } }])) };
        });
        const spawn = vi.fn<NonNullable<React.ComponentProps<typeof NewSessionEmbeddedHostProvider>['host']['executeSpawnAction']>>()
            .mockResolvedValue({ ok: true, result: { type: 'error', code: 'agent_signed_out', agentId: 'codex', retryable: false } });
        const host = { kind: 'sideChat' as const, createdSessionPresentation: 'inPlace' as const,
            params: { machineId, directory: '/repo' }, targetServerId: fixture.scope.serverId, executeSpawnAction: spawn,
            setParams: () => {}, openDraft: () => {}, onHandedOff: () => {}, demanded: true };
        function Composer() {
            const model = useNewSessionScreenModel({ draftId: fixture.draftId });
            return model.variant === 'simple' ? <NewSessionSimplePanel {...model.simpleProps} /> : null;
        }
        const screen = await renderScreen(<NewSessionEmbeddedHostProvider host={host}><Composer /></NewSessionEmbeddedHostProvider>);
        onTestFinished(async () => { asked.resolve(); await screen.unmount(); });
        const chip = () => screen.tree.findHostByTestId('agent-input-agent-chip');
        const input = () => screen.tree.findHostByTestId('new-session-composer-input');
        const send = 'new-session-composer-send';
        await vi.waitFor(() => expect(input()).not.toBeNull());
        await act(async () => screen.tree.changeTextByTestId('new-session-composer-input', 'Start where I work'));
        await vi.waitFor(() => expect(screen.tree.findHostByTestId(send)?.props.accessibilityState?.disabled).toBe(false));
        expect(chip()?.props.accessibilityLabel).toContain(t('common.loading'));
        expect(screen.getTextContent()).not.toContain('Claude');
        await screen.pressByTestIdAsync(send);
        // The press shows as taken: Send is busy and the text can't change underneath it.
        await vi.waitFor(() => expect(screen.tree.findHostByTestId(send)?.props.accessibilityState).toEqual({ busy: true, disabled: true }));
        expect(input()?.props.editable).toBe(false);
        expect(input()?.props.value).toBe('Start where I work');
        await screen.pressByTestIdAsync(send);
        await flushHookEffects();
        expect(spawn).not.toHaveBeenCalled();
        if (ends === 'offline') {
            await act(async () => storage.getState().applyMachines([{ ...machine, active: false, activeAt: Date.now() }],
                false, { sourceServerId: fixture.scope.serverId }));
            await vi.waitFor(() => expect(screen.getTextContent()).toContain('offline'));
            expect(screen.tree.findHostByTestId(send)?.props.accessibilityState).toEqual({ busy: false, disabled: true });
            expect(input()?.props.value).toBe('Start where I work');
            expect(spawn).not.toHaveBeenCalled();
            return;
        }
        if (ends === 'failed') {
            // Nothing says which Agent runs there: the Machine itself judges the default one, and its refusal shows above the text.
            await act(async () => { asked.reject(new Error('timed out')); });
            await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
            await vi.waitFor(() => expect(screen.tree.findHostByTestId(send)?.props.accessibilityState?.busy).toBe(false));
            expect(input()?.props.value).toBe('Start where I work');
            return;
        }
        if (ends === 'closed') {
            await screen.unmount();
            await act(async () => { asked.resolve(); });
            await vi.waitFor(() => expect(machineAgentInventoryStore.read(serverAccountScopedResourceKey(fixture.scope, 'machine-agents', machineId)).status).not.toBe('idle'));
            await flushHookEffects();
            expect(spawn).not.toHaveBeenCalled();
            return;
        }
        await act(async () => { asked.resolve(); });
        if (installed.length > 0) {
            await vi.waitFor(() => expect(spawn).toHaveBeenCalled());
            await flushHookEffects();
            expect(spawn).toHaveBeenCalledOnce();
            expect(JSON.stringify(spawn.mock.calls[0])).toContain('happier.agent.codex');
            expect(JSON.stringify(spawn.mock.calls[0])).not.toContain('happier.agent.claude');
        } else {
            await vi.waitFor(() => expect(screen.tree.findHostByTestId(send)?.props.accessibilityState?.disabled).toBe(true));
            expect(spawn).not.toHaveBeenCalled();
            expect(input()?.props.value).toBe('Start where I work');
        }
    });

    it('keeps projected Agent options across unrelated launcher renders and updates favorite actions', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'picker-reprojection', target: bundledTarget, includeCodex: true, mutableSettings: true, providersEnabled: true });
        const builds = vi.spyOn(await import('./screenModel/buildNewSessionAgentPickerOptions'), 'buildNewSessionAgentPickerOptions');
        let launcherRenders = 0;
        const hook = await renderHook(() => {
            launcherRenders++;
            return useNewSessionScreenModel({ draftId: fixture.draftId });
        });
        const options = () => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple' || !model.simpleProps.agentPickerOptions?.length) throw new Error('Expected mounted Agent options');
            return model.simpleProps.agentPickerOptions;
        };
        try {
            await vi.waitFor(() => expect(options().some(option => option.railAction?.selected === false)).toBe(true));
            await flushHookEffects();
            const before = options();
            const rendersBefore = launcherRenders;
            const buildsBefore = builds.mock.calls.length;
            const baseline = builds.mock.calls[buildsBefore - 1]?.[0];
            expect(baseline?.providerProjection?.status).toBe('pending');
            for (let render = 0; render < 3; render++) await hook.rerender();
            const newBuilds = builds.mock.calls.slice(buildsBefore);
            const unrelatedBuilds = newBuilds.length;
            const afterUnrelated = options();
            const projectionChanges = newBuilds.filter(([next]) => next.providerProjection !== baseline?.providerProjection).length;
            console.info(`[launcher picker] builds=${unrelatedBuilds} across ${launcherRenders - rendersBefore} rerenders, projectionChanges=${projectionChanges}`);
            expect(launcherRenders - rendersBefore).toBeGreaterThanOrEqual(3);
            expect(unrelatedBuilds).toBe(0);
            expect(afterUnrelated).toBe(before);
            const candidate = afterUnrelated.find(option => option.railAction?.selected === false);
            if (!candidate) throw new Error('Expected an unfavorited Agent');
            const favoriteAction = () => {
                const action = options().find(option => option.id === candidate.id)?.railAction;
                if (!action) throw new Error('Expected a favorite action');
                return action;
            };
            await act(async () => { favoriteAction().onPress(); });
            await vi.waitFor(() => expect(favoriteAction().selected).toBe(true));
            await act(async () => { favoriteAction().onPress(); });
            await vi.waitFor(() => expect(favoriteAction().selected).toBe(false));
        } finally { await hook.unmount(); builds.mockRestore(); }
    });

    it('projects pushed Team model defaults into New Session while explicit choices stay local', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'managed-defaults', target: bundledTarget, seedDraft: false });
        const teamId = 'managed-defaults-team';
        const address = createTeamAddress(fixture.scope.serverId, teamId)!;
        const publish = (modelId: string) => applyTeamProjection({ scope: fixture.scope, address, observedAt: Date.now(),
            team: teamSummaryFixture({ id: teamId, viewerRole: 'member', capabilities: teamCapabilitiesFixture({}),
                policy: teamPolicyFixture({ managedDefaultsStatus: 'available', managedDefaults: { team: {
                    modelByAgentTargetKey: { [bundledKey]: { v: 1, updatedAt: 1,
                        ref: { agentTargetKey: bundledKey, providerConnectionId: null, modelId } } },
                }, groups: {} } }) }),
        });
        publish('haiku');
        writeNewSessionDraftToRepository({ scope: fixture.scope, draftId: fixture.draftId, draft: {
            input: 'hello', selectedMachineId: 'credential-devbox', selectedPath: '/repo', selectedProfileId: null, selectedSecretId: null,
            agentType: 'claude', permissionMode: 'default', acpSessionModeId: null,
            targetServerId: fixture.scope.serverId, backendTarget: bundledTarget, primaryTeamId: teamId, updatedAt: 1,
        } });
        const settingsBefore = storage.getState().settings;
        const writesBefore = fixture.accountSettingsWrites();
        let hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const simple = () => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            return model.simpleProps;
        };
        try {
            await vi.waitFor(() => expect(simple().modelMode).toBe('haiku'));
            await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope: fixture.scope, draftId: fixture.draftId })?.updatedAt).toBeGreaterThan(1));
            await hook.unmount();
            await act(async () => { publish('sonnet'); });
            hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
            await vi.waitFor(() => expect(simple().modelMode).toBe('sonnet'));
            await act(async () => {
                const setModelMode = simple().setModelMode;
                if (!setModelMode) throw new Error('Expected the simple launcher model control');
                rememberLastUsedBackendSelection(storage.getState().settingsScope, { lastUsedAgent: null, lastUsedBackendTarget: null });
                setModelMode('opus');
            });
            expect(simple().modelMode).toBe('opus');
            // Its Agent is the person's choice too: the next composer must not open on it and then move to another one.
            await vi.waitFor(() => expect(readLastUsedBackendSelection(storage.getState().settingsScope).lastUsedAgent).toBe('claude'));
            await act(async () => { publish('haiku'); });
            expect(simple().modelMode).toBe('opus');
            expect(fixture.accountSettingsWrites() - writesBefore).toBe(0);
            expect(storage.getState().settings).toEqual(settingsBefore);
        } finally { await hook.unmount(); }
    });

    it.each([
        ['pending', { protection: 'setup_pending', status: { kind: 'member_not_prepared' } }],
        ['missing', { protection: 'unavailable', status: { kind: 'unavailable', code: 'agent_user_missing' } }],
        ['unready', { protection: 'unavailable', status: { kind: 'unavailable', code: 'workspace_not_ready' } }],
    ] as const)('first isolated owner launch: %s', async (scenario, status) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `first-launch-${scenario}`,
            target: bundledTarget, seedDraft: false, isolated: true });
        authoringRoute.directory = undefined;
        const original = rpc.getMockImplementation();
        if (!original) throw new Error('Expected Machine RPC boundary');
        const launches: unknown[] = [];
        let statusReads = 0;
        rpc.mockImplementation((request: { method: string; payload?: unknown }) => {
            if (request.method === 'machines.agentIsolation.status') {
                statusReads += 1;
                return Promise.resolve(status);
            }
            if (request.method === RPC_METHODS.SESSION_SPAWN_NEW) {
                launches.push(request.payload);
                return Promise.resolve({ type: 'error', code: 'spawn_failed', retryable: false });
            }
            return original(request);
        });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                expect(model.requesterIsolation?.status).toEqual(status);
            });
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(model.simpleProps.canCreate, JSON.stringify(model.simpleProps.connectionStatus)).toBe(scenario === 'pending');
            });
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            expect(launches).toEqual([]); // Background status must never prepare the member.
            if (scenario === 'pending') {
                expect(model.simpleProps.folderChipState).toMatchObject({ kind: 'launch_preparable' });
                expect(model.simpleProps.selectedPath).toBe('~');
                await act(async () => { model.simpleProps.promptStore.setPrompt('First session'); });
                const authored = hook.getCurrent();
                if (authored.variant !== 'simple') throw new Error('Expected real simple launcher');
                await act(async () => { await authored.simpleProps.handleCreateSession({ initialMessage: 'skip' }); });
                expect(launches).toHaveLength(1);
                expect(launches[0]).toMatchObject({ directory: { kind: 'path', path: '~' } });
            } else {
                expect(model.simpleProps.folderChipState).toMatchObject({ kind: 'failed' });
                const isolation = model.requesterIsolation;
                if (!isolation) throw new Error('Expected requester directory state');
                expect(isolation.failed).toBe(true);
                await act(async () => { isolation.retry(); });
                await vi.waitFor(() => expect(statusReads).toBe(2));
                await vi.waitFor(() => expect(hook.getCurrent().requesterIsolation?.failed).toBe(true));
                expect(launches).toEqual([]);
            }
        } finally { await hook.unmount(); }
    });

    it('consumes Add Create once in the original composer without sending its retained prompt', async () => {
        const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { installRealActionExecutorModuleLoader, createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { ActionsSettingsV1Schema } = await import('@happier-dev/protocol/actions/actionSettings');
        const { ManagedAcceptedV1Schema, managedMachineActionEndpointPathV1 } = await import('@happier-dev/protocol/machines/managed/actionsV1');
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { createMachineReadBatchResponseFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { storeTempData } = await import('@/utils/sessions/tempDataStore');
        const { NewSessionEmbeddedHostProvider, mergeNewSessionHostParams } = await import('@/components/sessions/new/navigation/newSessionHost');
        const restoreExecutor = await installRealActionExecutorModuleLoader();
        onTestFinished(restoreExecutor);
        const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.acquire': ['ui'] } });
        const acquired: unknown[] = [];
        const admission = createDeferred<void>();
        onTestFinished(() => admission.resolve());
        let managed: ReturnType<typeof ManagedMachineV1Schema.parse> | null = null;
        const guest = createMachineFixture({ id: 'created-guest', activeAt: Date.now() });
        const boundary = await createExternalActionAccountHttpBoundary({
            serverUrl: 'https://catalog-authoring-create-return.test', serverIdentityId: 'srv_create_return',
            accountId: 'catalog-authoring-create-return', machineId: 'credential-devbox', installationId: 'installation',
            actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: async input => {
                acquired.push(input);
                await admission.promise;
                return ManagedAcceptedV1Schema.parse({ managedId: 'created-managed' });
            },
        });
        const fixture = await restoreCatalogAuthoringFixture({ name: 'create-return', target: bundledTarget,
            profile: 'bundled-only', serverIdentityId: 'srv_create_return', actionsSettings,
            credentials: { token: createServedHomeAccountToken('catalog-authoring-create-return', true) },
            externalActionRequest: async (request, init) => {
                if (request.pathname === managedMachineActionEndpointPathV1('machines.managed.get')) {
                    if (!managed) throw new Error('Expected admitted managed Machine');
                    return Response.json(managed);
                }
                if (request.pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
                    return createMachineReadBatchResponseFixture(init.body, id => id === guest.id
                        ? createPlainMachineRowFixture({ id, accountId: 'catalog-authoring-create-return', machine: guest })
                        : id === boundary.machine.id ? boundary.machine : null);
                }
                if (request.pathname === `/v1/machines/${guest.id}`) return Response.json({ machine:
                    createPlainMachineRowFixture({ id: guest.id, accountId: 'catalog-authoring-create-return', machine: guest }) });
                return boundary.handle(request, init);
            } });
        authoringRoute.prompt = undefined;
        authoringRoute.machineId = undefined;
        authoringRoute.directory = undefined;
        const selection = createManagedMachineSelectionDraft({
            enrollmentIdentity: { kind: 'guestProcess', role: 'sandbox' },
            selection: { kind: 'one-off', homeId: fixture.scope.serverId,
                launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'credential-devbox', installationId: 'installation' },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            receipt: { launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'credential-devbox', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        managed = ManagedMachineV1Schema.parse({ id: 'created-managed', homeId: fixture.scope.serverId,
            custodianAccountId: fixture.scope.accountId, launch: selection.receipt.launch,
            controller: selection.receipt.controller, enrolledMachineId: guest.id, allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const retained = readNewSessionDraftFromRepository(fixture);
        if (!retained) throw new Error('Expected original composer draft');
        writeNewSessionDraftToRepository({ ...fixture, draft: { ...retained, input: 'Keep the original drafted prompt',
            selectedPath: '/authored/original', permissionMode: 'read-only' } });
        const openDraft = vi.fn();
        let host: import('@/components/sessions/new/navigation/newSessionHost').NewSessionEmbeddedHost = {
            kind: 'docked', demanded: true, params: { draftId: fixture.draftId, spawnServerId: fixture.scope.serverId },
            setParams: patch => { host = { ...host, params: mergeNewSessionHostParams(host.params, patch) }; },
            openDraft, onHandedOff: vi.fn() };
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }), {
            wrapper: ({ children }: React.PropsWithChildren) => <NewSessionEmbeddedHostProvider host={host}>{children}</NewSessionEmbeddedHostProvider>,
        });
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected original simple composer');
                expect(model.simpleProps.canCreate).toBe(true);
                expect(model.simpleProps.promptStore.getPrompt()).toBe('Keep the original drafted prompt');
                expect(model.simpleProps.selectedProfileId).toBe(fixture.profileId);
            });
            const returnedDataId = storeTempData({ managedMachineSelection: selection, managedMachineUseOptions: { create: true } });
            host.setParams({ dataId: returnedDataId,
                machineId: undefined, spawnServerId: fixture.scope.serverId });
            await hook.rerender();
            await vi.waitFor(() => expect(acquired).toHaveLength(1));
            expect(acquired[0]).not.toHaveProperty('agentStart');
            expect(hook.getCurrent().managedMachineDraft?.progress).toMatchObject({ kind: 'acquiring' });
            await act(async () => { admission.resolve(); });
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected original simple composer');
                expect(model.simpleProps.selectedMachineId).toBe(guest.id);
            });
            await flushHookEffects();
            expect(acquired).toHaveLength(1);
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected original simple composer');
            expect(model.simpleProps.promptStore.getPrompt()).toBe('Keep the original drafted prompt');
            expect(model.simpleProps.agentType).toBe('claude');
            expect(model.simpleProps.selectedProfileId).toBe(fixture.profileId);
            expect(model.simpleProps.selectedPath).toBe('/authored/original');
            await vi.waitFor(() => expect(readNewSessionDraftFromRepository(fixture)?.selectedMachineId).toBe(guest.id));
            expect(readNewSessionDraftFromRepository(fixture)?.permissionMode).toBe('read-only');
            expect(openDraft).not.toHaveBeenCalled();
            expect(rpc.mock.calls.some(([request]) => request.method === RPC_METHODS.SESSION_SPAWN_NEW
                || request.payload?.method === RPC_METHODS.SESSION_SPAWN_NEW)).toBe(false);
        } finally {
            admission.resolve();
            await hook.unmount();
            authoringRoute.dataId = undefined;
        }
    });

    // The Home wakes a managed computer when it admits a start that demands its runtime (managedFiniteWake composed specs).
    it('sends the first message to a new cloud computer for an Account that has no computer', async () => {
        const { createManagedMachineSelectionDraft: createDraft, managedMachinePresetOrigin } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        onTestFinished(await installRealActionExecutorModuleLoader());
        const launch = { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Box', choices: {} };
        const presses: { originalActionEnvelope?: { input?: { agentStart?: unknown } } }[] = [];
        const fixture = await restoreCatalogAuthoringFixture({ name: 'no-computer', target: bundledTarget, seedDraft: false, serverIdentityId: 'srv_no_computer',
            credentials: { token: createAccountTokenForTests('catalog-authoring-no-computer', { currentAccount: true }) },
            externalActionRequest: async (request, init) => {
                if (request.pathname === '/v1/machines/presets/get') return Response.json({ kind: 'not_found' });
                if (request.pathname !== '/v1/machines/managed/controller/admit') return null;
                presses.push(JSON.parse(String(init?.body)));
                return Response.json({ error: 'acquisition_disabled', code: 'acquisition_disabled' }, { status: 409 });
            } });
        await publishMachineInventoryForTest(fixture.scope, []);
        storage.getState().applyMachines([], true, { sourceServerId: fixture.scope.serverId });
        authoringRoute.prompt = undefined;
        authoringRoute.machineId = undefined;
        authoringRoute.directory = undefined;
        const selection = { kind: 'preset' as const, homeId: fixture.scope.serverId, id: 'box', revision: 2 };
        const managedMachineSelection = createDraft({ deferredAuthorPreset: true, selection,
            presetContentOverride: { content: { t: 'plain', v: { v: 1, name: 'Box', launch } } },
            presetOrigin: { ...managedMachinePresetOrigin({ id: 'box', homeId: selection.homeId, revision: 2,
                owner: { kind: 'account', accountId: fixture.scope.accountId }, contentEncryptionMode: 'plain', launch,
                hostedProviderSecretRef: { resourceId: 'key', resourceRevision: 1 } }), name: 'Box' } });
        writeNewSessionDraftToRepository({ ...fixture, draft: { input: 'Reply once', targetServerId: fixture.scope.serverId,
            selectedMachineId: null, selectedPath: '', agentType: 'claude', backendTarget: bundledTarget, acpSessionModeId: null,
            selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', updatedAt: 1, managedMachineSelection } });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const composer = () => {
            const current = hook.getCurrent();
            if (current.variant !== 'simple') throw new Error('Expected simple composer');
            return current.simpleProps;
        };
        try {
            await vi.waitFor(() => expect(composer().canCreate, composer().connectionStatus?.text).toBe(true));
            // The new computer has no Agent yet: the person allows its install.
            vi.mocked(Modal.confirm).mockResolvedValue(true);
            onTestFinished(() => { vi.mocked(Modal.confirm).mockReset(); });
            act(() => { void composer().handleCreateSession(); });
            await vi.waitFor(() => expect(presses, JSON.stringify({ progress: hook.getCurrent().managedMachineDraft?.progress, line: composer().connectionStatus?.text,
                creating: composer().isCreating })).toHaveLength(1), { timeout: 10_000 });
            expect(presses[0]?.originalActionEnvelope?.input).toMatchObject({ selection, agentStart: {
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
                directory: { kind: 'managed' }, initialInput: { text: 'Reply once' } } });
        } finally { await hook.unmount(); }
    });

    it.each([
        { draft: 'an earlier Send joined it', name: 'asleep-retry', joined: 'noted' },
        { draft: 'an earlier Send there was let go', name: 'asleep-retry-let-go', joined: 'let go' },
        { draft: 'it was chosen, with a first message', name: 'asleep-chosen', input: 'Say hello' },
        { draft: 'it was chosen, without a first message', name: 'asleep-chosen-empty' },
    ])('keeps one start on a sleeping computer after a reload, however often Retry is pressed: $draft', async ({ name, input, joined }) => {
        const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { installRealActionExecutorModuleLoader, createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { managedMachineActionEndpointPathV1 } = await import('@happier-dev/protocol/machines/managed/actionsV1');
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { createMachineReadBatchResponseFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
        const { captureNewSessionDraftLaunchCurrentness } = await import('@/components/sessions/new/modules/newSessionDraftLifecycle');
        onTestFinished(await installRealActionExecutorModuleLoader());
        const accountId = `catalog-authoring-${name}`;
        const homeId = `srv_${name}`;
        const starts: Readonly<{ input: unknown; machineRuntimeDemand: unknown }>[] = [];
        const managedCalls: string[] = [];
        const answered = createDeferred<void>();
        onTestFinished(() => answered.resolve());
        const asleep = { nativeReady: false, wakeState: 'asleep' as const, newSessionWake: { kind: 'available' as const } };
        const guest = await createExternalActionAccountHttpBoundary({ serverUrl: `https://${accountId}.test`,
            serverIdentityId: homeId, accountId, machineId: 'sleeping-guest', installationId: 'guest-installation',
            machine: { active: false, presenceProtocolVersion: 1, managedMachineRef: { homeId, managedId: 'sleeping' }, managedInputRuntime: asleep },
            actionId: 'session.spawn_new', tokenEpoch: 0,
            execute: async (startInput, { envelope }) => {
                starts.push({ input: startInput, machineRuntimeDemand: envelope.v === 2 ? envelope.machineRuntimeDemand
                    : readExternalActionMachineRuntimeDemandV1('session.spawn_new', envelope) });
                await answered.promise;
                return { type: 'success', sessionId: 'started-session' };
            } });
        const selection = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId, id: 'guest', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'credential-devbox', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } });
        const managed = ManagedMachineV1Schema.parse({ id: 'sleeping', homeId, custodianAccountId: accountId,
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'sleeping-guest', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} }, bootstrapInstalled: true,
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            observation: { availability: 'present', power: 'stopped', storage: 'retained', observedAt: 1 },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const restored = await restoreCatalogAuthoringFixture({ name, target: bundledTarget, seedDraft: false,
            serverIdentityId: homeId, credentials: { token: createServedHomeAccountToken(accountId, true) },
            externalActionRequest: async (request, init) => {
                if (request.pathname.startsWith('/v1/machines/managed/actions/')) managedCalls.push(request.pathname);
                if (request.pathname === managedMachineActionEndpointPathV1('machines.managed.get')) return Response.json(managed);
                if (request.pathname === managedMachineActionEndpointPathV1('machines.managed.list')) return Response.json({ machines: [managed] });
                if (request.pathname === '/v1/machines') return Response.json([guest.machine, createPlainMachineRowFixture({ id: 'credential-devbox',
                    accountId, machine: createMachineFixture({ id: 'credential-devbox', activeAt: Date.now() }) })]);
                if (request.pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
                    return createMachineReadBatchResponseFixture(init.body, id => id === guest.machine.id ? guest.machine : null);
                }
                if (request.pathname === '/v2/sessions/lookup-by-tags') return Response.json({ sessions: [] });
                return request.pathname.startsWith(`/v1/machines/${guest.machine.id}`) || request.pathname.startsWith('/v1/actions/session.spawn_new')
                    ? guest.handle(request, init) : null;
            } });
        // The device keeps drafts under their real ids only.
        const fixture = { ...restored, draftId: randomUUID() };
        storage.getState().applyMachines([{ ...guest.machineProjection, active: false, activeAt: 1, managedInputRuntime: asleep }], false,
            { sourceServerId: fixture.scope.serverId });
        // Nobody answers for a sleeping computer.
        const answer = rpc.getMockImplementation()!;
        rpc.mockImplementation(async request => {
            if (request.machineId === guest.machine.id) throw new Error('The computer sleeps');
            return answer(request);
        });
        const acquisition = joined ? { requestId: 'retained-send', selection: selection.selection, managedId: managed.id } : null;
        authoringRoute.prompt = undefined;
        authoringRoute.machineId = joined ? undefined : guest.machine.id;
        authoringRoute.directory = joined ? undefined : '/work';
        if (acquisition) writeNewSessionDraftToRepository({ ...fixture, draft: { input: 'Say hello', targetServerId: fixture.scope.serverId,
            selectedMachineId: null, selectedPath: '/work', agentType: 'claude', backendTarget: bundledTarget,
            acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', updatedAt: 1,
            managedMachineSelection: selection, managedMachineAcquisition: acquisition } });
        // A Send notes its attempt on the draft, which keeps it until that attempt ended without a Session.
        if (joined === 'noted') captureNewSessionDraftLaunchCurrentness({ scope: fixture.scope, draftId: fixture.draftId,
            launchUserAttemptId: 'retained-send', configurationUpdatedAtMs: 1 });
        const host: import('@/components/sessions/new/navigation/newSessionHost').NewSessionEmbeddedHost = {
            kind: 'docked', demanded: true, params: { ...authoringRoute, draftId: fixture.draftId, spawnServerId: fixture.scope.serverId },
            setParams: () => {}, openDraft: vi.fn(), onHandedOff: vi.fn() };
        const openComposer = () => renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }), {
            wrapper: ({ children }: React.PropsWithChildren) => <NewSessionEmbeddedHostProvider host={host}>{children}</NewSessionEmbeddedHostProvider>,
        });
        let hook = await openComposer();
        const model = () => {
            const current = hook.getCurrent();
            if (current.variant !== 'simple') throw new Error('Expected simple composer');
            return current;
        };
        const send = () => act(() => { void model().simpleProps.handleCreateSession(); });
        try {
            await vi.waitFor(() => expect(model().managedMachineDraft?.acquisition ?? null).toEqual(acquisition));
            if (input) act(() => model().simpleProps.promptStore.setPrompt(input));
            await vi.waitFor(() => expect(model().simpleProps.canCreate, model().simpleProps.connectionStatus?.text).toBe(true));
            send();
            await vi.waitFor(() => expect(starts, JSON.stringify(model().managedMachineDraft?.progress)).toHaveLength(1), { timeout: 30_000 });
            await flushHookEffects();
            // The person sees that the computer is being woken, on the card of their message.
            if (input) expect(model().simpleProps.launchPendingPreviewText).toMatch(/^Waking /);

            // The App is loaded again, and the draft comes back from the device.
            await hook.unmount();
            const draftStorage = getSessionDraftPersistenceStorage();
            if ('flush' in draftStorage) await draftStorage.flush();
            resetSessionDraftRepositoryForTests();
            hook = await openComposer();
            await vi.waitFor(() => expect(model().simpleProps.canCreate, model().simpleProps.connectionStatus?.text).toBe(true));
            await flushHookEffects();
            send();
            send();
            await vi.waitFor(() => expect(starts, JSON.stringify(model().managedMachineDraft?.progress)).toHaveLength(2), { timeout: 10_000 });
            send();
            await flushHookEffects();
            const start = starts[0]!;
            expect(start).toEqual({ machineRuntimeDemand: 'required', input: expect.objectContaining({
                creationKey: joined === 'noted' ? 'manual:retained-send' : expect.not.stringMatching(/^manual:retained-send$/),
                executionTarget: expect.objectContaining({ machineId: 'sleeping-guest' }) }) });
            // The Home starts one Session for one key.
            const key = (sent: typeof start) => (sent.input as { creationKey?: string }).creationKey;
            expect(starts.map(key)).toEqual(starts.map(() => key(start)));
            // The computer exists: Retry reads it, and neither installs it again nor asks for another.
            expect(managedCalls.filter(path => path !== managedMachineActionEndpointPathV1('machines.managed.get')
                && path !== managedMachineActionEndpointPathV1('machines.managed.list'))).toEqual([]);
        } finally { await hook.unmount(); }
    });

    it('starts a Crew on the computer the composer shows, though its lead has a fixed computer of its own', async () => {
        const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { installRealActionExecutorModuleLoader, createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { createArtifactStoreBoundary, createPlainArtifactHttpFixture } = await import('@/dev/testkit/harness/artifactStoreBoundary');
        const { CREW_ARTIFACT_KIND_V1 } = await import('@happier-dev/protocol/artifacts/artifactKindV1');
        const { CrewArtifactHeaderV1Schema, CrewArtifactV1Schema } = await import('@happier-dev/protocol/sessions');
        onTestFinished(await installRealActionExecutorModuleLoader());
        const accountId = 'catalog-authoring-crew-computer';
        const homeId = 'srv_crew_computer';
        const starts: unknown[] = [];
        const shown = await createExternalActionAccountHttpBoundary({ serverUrl: `https://${accountId}.test`,
            serverIdentityId: homeId, accountId, machineId: 'credential-devbox', installationId: 'installation',
            actionId: 'session.spawn_new', tokenEpoch: 0,
            execute: input => { starts.push(input); return { type: 'success', sessionId: 'started-session' }; } });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => accountId, encryptionMode: 'plain' });
        const fixture = await restoreCatalogAuthoringFixture({ name: 'crew-computer', target: bundledTarget, seedDraft: false,
            serverIdentityId: homeId, credentials: { token: createServedHomeAccountToken(accountId, true) },
            externalActionRequest: async (request, init) => {
                if (request.pathname === '/v2/sessions/lookup-by-tags') return Response.json({ sessions: [] });
                if (request.pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
                    return createMachineReadBatchResponseFixture(init.body, id => id === shown.machine.id ? shown.machine : null);
                }
                return await artifacts.handle(request.pathname + request.search, init)
                    ?? (request.pathname.startsWith('/v1/actions/session.spawn_new') || request.pathname === `/v1/machines/${shown.machine.id}/access`
                        ? shown.handle(request, init) : null);
            } });
        const header = CrewArtifactHeaderV1Schema.parse({ kind: CREW_ARTIFACT_KIND_V1, v: 1, title: 'Web crew', startable: true, marks: [] });
        const crew = CrewArtifactV1Schema.parse({ name: header.title, members: [], lead: { rowId: 'lead', as: 'session', label: 'Lead', job: 'Lead the work',
            setup: { kind: 'custom', setup: { placement: { fixed: { serverId: fixture.scope.serverId, machineId: 'the-leads-own' } } } } } });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture({ id: 'crew-web', isDecrypted: true, title: header.title,
            header, rawHeader: header, body: JSON.stringify(crew), headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 }, accountId));
        writeNewSessionDraftToRepository({ ...fixture, draft: { input: 'Say hello', targetServerId: fixture.scope.serverId,
            selectedMachineId: null, selectedPath: '/work', agentType: 'claude', backendTarget: bundledTarget,
            acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', updatedAt: 1,
            authoredAgentChoice: { kind: 'crew', crewId: 'crew-web' } } });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const props = () => {
            const current = hook.getCurrent();
            if (current.variant !== 'simple') throw new Error('Expected simple composer');
            return current.simpleProps;
        };
        try {
            await act(async () => { await vi.waitFor(() => expect({ startAs: props().startAsLabel, machine: props().selectedMachineId, canCreate: props().canCreate })
                .toEqual({ startAs: 'Web crew', machine: 'credential-devbox', canCreate: true }), { timeout: 10_000 }); });
            act(() => { void props().handleCreateSession(); });
            await vi.waitFor(() => expect(starts).toEqual([expect.objectContaining({
                executionTarget: expect.objectContaining({ machineId: 'credential-devbox' }) })]), { timeout: 10_000 });
        } finally { await hook.unmount(); }
    });

    it.each(['route', 'temp-data', 'temporary-computer', 'linked-checkout', 'remounted-temp-data'] as const)('reviews the failed allocation before accepting a %s target request', async (entry) => {
        const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { installRealActionExecutorModuleLoader, createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { ActionsSettingsV1Schema } = await import('@happier-dev/protocol/actions/actionSettings');
        const { managedMachineActionEndpointPathV1 } = await import('@happier-dev/protocol/machines/managed/actionsV1');
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { storeTempData } = await import('@/utils/sessions/tempDataStore');
        const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
        const { WorkspaceRefV1Schema } = await import('@happier-dev/protocol/workspaces/workspaceRefV1');
        const { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        const { RunnerArtifactAvailabilityProjectionV1Schema } = await import('@happier-dev/protocol/ephemeralRunner/runnerArtifact');
        const { EPHEMERAL_RUNNER_ARTIFACTS_PATH_V1 } = await import('@happier-dev/protocol/ephemeralRunner/routes');
        const { NewSessionMachineSelectionContent } = await import('../components/NewSessionMachineSelectionContent');
        const { PromptLinkComposerBanner } = await import('@/components/sessions/composerBanners/PromptLinkComposerBanner');
        const { useNewSessionEmbeddedHostState } = await import('@/components/sessions/new/navigation/useNewSessionEmbeddedHostState');
        const { holdNewSessionPickerReturn, noteOrdinaryNewSessionPickerOrigin, clearOrdinaryNewSessionPickerOrigin } = await import('@/components/sessions/new/navigation/newSessionPickerReturns');
        const { NewSessionEmbeddedHostProvider, mergeNewSessionHostParams } = await import('@/components/sessions/new/navigation/newSessionHost');
        const restoreExecutor = await installRealActionExecutorModuleLoader();
        onTestFinished(restoreExecutor);
        const name = `replacement-${entry}`;
        const accountId = `catalog-authoring-${name}`;
        const homeId = `srv_replacement_${entry.replaceAll('-', '_')}`;
        const workspace = WorkspaceRefV1Schema.parse({ id: 'linked-checkout', serverId: homeId, machineId: 'credential-devbox',
            rootPath: '/replacement', createdAtMs: 1, repositoryIdentity: { kind: 'github', deployment: 'https://github.com', repository: 'acme/example' } });
        const runnerArtifacts = RunnerArtifactAvailabilityProjectionV1Schema.parse({ status: 'available', artifacts: [{
            identity: { product: 'happier-runner', version: '0.3.0', target: 'linux-x64', sha256: 'a'.repeat(64) },
            channel: 'stable', url: 'https://runner.test/runner.tar.gz', checksumsUrl: 'https://runner.test/SHA256SUMS',
            checksumsSignatureUrl: 'https://runner.test/SHA256SUMS.asc', sizeBytes: 1,
            entries: [{ path: 'happier-runner', kind: 'file', sizeBytes: 1, mode: 493 }],
        }] });
        const deleteAccepted = createDeferred<void>();
        onTestFinished(() => deleteAccepted.resolve());
        const deleted: unknown[] = [];
        const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        let managed: ReturnType<typeof ManagedMachineV1Schema.parse>;
        const boundary = await createExternalActionAccountHttpBoundary({ serverUrl: `https://${accountId}.test`,
            serverIdentityId: homeId, accountId, machineId: 'credential-devbox', installationId: 'installation',
            actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: async input => {
                deleted.push(input);
                await deleteAccepted.promise;
                managed = { ...managed, desired: 'delete', intentRevision: 5, allocation: 'confirmed-absent',
                    resource: undefined, enrolledMachineId: undefined, machineSetup: undefined };
                return { kind: 'accepted', managedId: 'retained-paid', intentRevision: 5, operation: { operationId: 'delete' },
                    machineReferences: { homeId, machineId: 'failed-guest', coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const fixture = await restoreCatalogAuthoringFixture({ name, target: bundledTarget, seedDraft: false,
            serverIdentityId: homeId, actionsSettings,
            prepareHome: async home => {
                const { adoptHomeProfile } = await import('@/sync/domains/server/serverProfiles');
                await adoptHomeProfile({ source: 'manual', descriptor: { v: 1, homeServerIdentityId: homeId,
                    canonicalServerUrl: home.serverUrl, revision: 1, endpoints: [{ kind: 'https', url: home.serverUrl }] } });
            },
            credentials: { token: createServedHomeAccountToken(accountId, true) },
            externalActionRequest: async (request, init) => {
                if (entry === 'temporary-computer' && request.pathname === '/v1/features') {
                    const features = buildServerFeaturesResponse();
                    return Response.json({ ...features, features: { ...features.features, sessions: { ...features.features.sessions, enabled: true, drafts: { enabled: true }, ephemeralRunner: { enabled: true } } } });
                }
                if (request.pathname === EPHEMERAL_RUNNER_ARTIFACTS_PATH_V1) return Response.json(runnerArtifacts);
                if (request.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return Response.json(createPlainProjectAccountRowListFixture({ workspaceRefs: [workspace] }));
                if (request.pathname === managedMachineActionEndpointPathV1('machines.managed.get')) return Response.json(managed);
                if (request.pathname === '/v1/deployments/machine-references') return Response.json({ homeId,
                    machineId: 'failed-guest', coverage: 'complete', references: [], nextCursor: null });
                if (request.pathname === '/v1/machines/pools/list') return Response.json({ pools: [] });
                return boundary.handle(request, init);
            },
        });
        const selection = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId, id: 'guest', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'credential-devbox', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        managed = ManagedMachineV1Schema.parse({ id: 'retained-paid', homeId, custodianAccountId: accountId,
            launch: selection.receipt.launch, controller: selection.receipt.controller,
            enrolledMachineId: 'failed-guest', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            preset: { id: 'guest', revision: 1, contentEncryptionMode: 'plain' },
            machineSetup: { setup: { scripts: [{ body: 'echo setup' }] }, state: 'failed', errorCode: 'setup_failed' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const acquisition = { requestId: 'retained-send', selection: selection.selection, managedId: managed.id };
        writeNewSessionDraftToRepository({ ...fixture, draft: { input: 'Keep my held prompt', targetServerId: fixture.scope.serverId,
            selectedMachineId: null, selectedPath: '/authored/retained', agentType: 'claude', backendTarget: bundledTarget,
            acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', updatedAt: 1,
            managedMachineSelection: selection, managedMachineAcquisition: acquisition } });
        if (entry === 'linked-checkout') {
            const { sync } = await import('@/sync/sync');
            const projects = await sync.projectAccountRowsOwnerFor(fixture.scope);
            if (!projects) throw new Error('Expected the restored Account Project census');
            expect((await projects.read()).workspaceRefs).toEqual([workspace]);
        }
        let host: import('@/components/sessions/new/navigation/newSessionHost').NewSessionEmbeddedHost = {
            kind: 'docked', demanded: true, params: { draftId: fixture.draftId, spawnServerId: fixture.scope.serverId },
            ...(entry === 'linked-checkout' ? { promptLink: { text: 'Linked prompt', removedOffsets: [], project: 'acme/example' } } : {}),
            setParams: patch => { host = { ...host, params: mergeNewSessionHostParams(host.params, patch) }; },
            openDraft: vi.fn(), onHandedOff: vi.fn(),
        };
        let hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }), {
            wrapper: ({ children }: React.PropsWithChildren) => <NewSessionEmbeddedHostProvider host={host}>{children}</NewSessionEmbeddedHostProvider>,
        });
        const model = () => {
            const current = hook.getCurrent();
            if (current.variant !== 'simple') throw new Error('Expected simple composer');
            return current;
        };
        let picker: Awaited<ReturnType<typeof renderScreen>> | null = null;
        let replacementDataId: string | null = null;
        const replace = () => {
            if (entry === 'temporary-computer') {
                const row = picker?.findByType(NewSessionMachineSelectionContent).props.temporaryComputers?.[0];
                if (!row || row.disabled) throw new Error('Expected available Temporary computer');
                row.onSelect({ kind: 'choose_on_endpoint' }, undefined);
            } else if (entry === 'linked-checkout') {
                const content = model().simpleProps.composerTopContent;
                if (!React.isValidElement<{ children: React.ReactNode }>(content)) throw new Error('Expected composer banners');
                const banner = React.Children.toArray(content.props.children).find(child => React.isValidElement(child) && child.type === PromptLinkComposerBanner);
                if (!React.isValidElement<React.ComponentProps<typeof PromptLinkComposerBanner>>(banner)) throw new Error('Expected linked prompt banner');
                const row = banner.props.targetRows?.find(row => row.id === 'project');
                expect(row?.detail).toBe('/replacement');
                const action = row?.action;
                if (!action) throw new Error('Expected linked checkout choice');
                action.press();
            } else {
                const patch = entry === 'route' ? { machineId: 'credential-devbox', directory: '/replacement' }
                    : { dataId: replacementDataId ??= storeTempData({ executionTarget: { kind: 'machine', target: {
                        serverId: fixture.scope.serverId, machineId: 'credential-devbox' } }, directory: '/replacement',
                        prompt: 'A new request prompt', replacePersistedDraftSelections: true }) };
                if (entry === 'remounted-temp-data') holdNewSessionPickerReturn(fixture.draftId, patch);
                else host.setParams(patch);
            }
        };
        try {
            await vi.waitFor(() => expect(model().managedMachineDraft?.acquisition).toEqual(acquisition));
            await act(async () => { await model().simpleProps.handleCreateSession(); });
            await vi.waitFor(() => expect(model().managedMachineDraft?.progress).toMatchObject({ kind: 'failed', code: 'setup_failed' }));
            model().simpleProps.promptStore.setPrompt('Preserve my later edits too');
            if (entry === 'route') {
                vi.mocked(Modal.confirm).mockClear();
                host.setParams({ directory: '/authored/changed' });
                await hook.rerender();
                await vi.waitFor(() => expect(model().simpleProps.selectedPath).toBe('/authored/changed'));
                expect(model().managedMachineDraft?.selection).toEqual(selection);
                expect(model().managedMachineDraft?.acquisition).toEqual(acquisition);
                expect(Modal.confirm).not.toHaveBeenCalled();
                host.setParams({ directory: '/authored/retained' });
                await hook.rerender();
                await vi.waitFor(() => expect(model().simpleProps.selectedPath).toBe('/authored/retained'));
            }
            // Opening and dismissing the picker has no target intent.
            vi.mocked(Modal.confirm).mockClear();
            await act(async () => {
                model().simpleProps.machinePopover?.onRequestOpen?.();
                model().simpleProps.machinePopover?.onRequestClose?.();
            });
            expect(Modal.confirm).not.toHaveBeenCalled();
            expect(deleted).toEqual([]);
            if (entry === 'temporary-computer') {
                const renderContent = model().simpleProps.machinePopover?.renderContent;
                if (typeof renderContent !== 'function') throw new Error('Expected Machine picker');
                const content = renderContent({ maxHeight: 560, requestClose: () => {} });
                picker = await renderScreen(<>{content}</>);
                await vi.waitFor(() => expect(picker?.findByType(NewSessionMachineSelectionContent).props.temporaryComputers).toHaveLength(1));
                expect(picker.findByType(NewSessionMachineSelectionContent).props.temporaryComputers[0].disabled).not.toBe(true);
            }
            const declined = createDeferred<boolean>();
            vi.mocked(Modal.confirm).mockReturnValueOnce(declined.promise);
            if (entry === 'remounted-temp-data') {
                await vi.waitFor(() => expect(readNewSessionDraftFromRepository(fixture)?.input).toBe('Preserve my later edits too'));
                expect(readNewSessionDraftFromRepository(fixture)?.managedMachineAcquisition).toEqual(acquisition);
                expect(readNewSessionDraftFromRepository(fixture)?.managedMachineSelection).toEqual(selection);
                await hook.unmount();
                noteOrdinaryNewSessionPickerOrigin(fixture.draftId);
                replace();
                const RestoredHost = ({ children }: React.PropsWithChildren) => {
                    const restored = useNewSessionEmbeddedHostState();
                    return <NewSessionEmbeddedHostProvider host={restored.host}>{children}</NewSessionEmbeddedHostProvider>;
                };
                hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }), { wrapper: RestoredHost });
            } else {
                await act(async () => { replace(); });
                await hook.rerender();
            }
            await vi.waitFor(() => expect(Modal.confirm).toHaveBeenCalledOnce());
            expect(model().managedMachineDraft?.selection).toEqual(selection);
            expect(model().managedMachineDraft?.acquisition).toEqual(acquisition);
            expect(model().simpleProps.selectedPath).toBe('/authored/retained');
            expect(model().simpleProps.promptStore.getPrompt()).toBe('Preserve my later edits too');
            await act(async () => { declined.resolve(false); });
            await flushHookEffects();
            expect(model().managedMachineDraft?.selection).toEqual(selection);
            expect(model().managedMachineDraft?.acquisition).toEqual(acquisition);
            expect(deleted).toEqual([]);
            // The embedded navigation boundary publishes its rollback before another choice.
            await hook.rerender();
            // A second explicit choice of that same target can be accepted.
            vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
            await act(async () => { replace(); });
            await hook.rerender();
            await vi.waitFor(() => expect(deleted).toHaveLength(1));
            expect(model().managedMachineDraft?.selection).toEqual(selection);
            expect(model().managedMachineDraft?.acquisition).toEqual(acquisition);
            if (entry === 'route') {
                model().simpleProps.promptStore.setPrompt('Keep editing while Delete is accepted');
                await hook.rerender();
            }
            await act(async () => { deleteAccepted.resolve(); });
            if (entry === 'temporary-computer') await vi.waitFor(() => expect(model().simpleProps.isTemporaryComputer).toBe(true));
            else await vi.waitFor(() => expect(model().simpleProps.selectedMachineId).toBe('credential-devbox'));
            expect(model().managedMachineDraft?.selection).toBeNull();
            expect(model().managedMachineDraft?.acquisition).toBeNull();
            if (entry !== 'temporary-computer') expect(model().simpleProps.selectedPath).toBe('/replacement');
            if (entry === 'route') expect(model().simpleProps.promptStore.getPrompt()).toBe('Keep editing while Delete is accepted');
            expect(deleted).toEqual([{ homeId, managedId: 'retained-paid', when: 'now', expectedRevision: 4,
                intent: 'delete', reviewedDependencies: true }]);
        } finally { deleteAccepted.resolve(); clearOrdinaryNewSessionPickerOrigin(fixture.draftId); await picker?.unmount(); await hook.unmount(); }
    });

    it('recovers a managed draft and its authored folder through a local Home profile alias', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'managed-home-alias', target: bundledTarget,
            seedDraft: false, serverIdentityId: 'srv_managed_draft_recovery' });
        authoringRoute.machineId = undefined;
        authoringRoute.directory = undefined;
        const managedMachineSelection = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: fixture.scope.serverId, id: 'reviewed-preset', revision: 3 },
            receipt: { launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1,
                name: 'Guest', choices: {} },
                controller: { machineId: 'credential-devbox', installationId: 'installation' }, optionStatus: 'current',
                prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
                retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        const managedMachineAcquisition = { requestId: 'retained-acquire', selection: managedMachineSelection.selection };
        writeNewSessionDraftToRepository({ ...fixture, draft: {
            input: 'retained prompt', targetServerId: fixture.home.id, selectedMachineId: null, selectedPath: '/authored/retained',
            agentType: 'claude', backendTarget: bundledTarget, acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null,
            permissionMode: 'default', updatedAt: 1, managedMachineSelection, managedMachineAcquisition,
        } });
        expect(fixture.home.id).not.toBe(fixture.scope.serverId);
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                expect(model.managedMachineDraft?.selection).toEqual(managedMachineSelection);
                expect(model.managedMachineDraft?.acquisition).toEqual(managedMachineAcquisition);
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(model.simpleProps.selectedPath).toBe('/authored/retained');
            });
        } finally { await hook.unmount(); }
    });

    it('offers the saved Providers\' models for a cloud preset with no computer awake, without asking the own computer', async () => {
        const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_deepseek',
            source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
            role: 'named', displayName: 'Work', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 });
        const fixture = await restoreCatalogAuthoringFixture({ name: 'preset-models', target: bundledTarget,
            seedDraft: false, providersEnabled: true,
            externalActionRequest: async request => request.pathname === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1
                ? Response.json(ProviderConnectionsRowReadResponseV1Schema.parse({ status: 'present', revision: 1, content: { t: 'plain', v: {
                    ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
                    manualModelsByConnectionId: { [connection.id]: [{ id: 'private-model', name: 'Private', addedAt: 1 }] },
                    secretBindingsByConnectionId: { [connection.id]: { account: { apiKey: formatSharedSavedSecretRefV1('secret-account') } } },
                } } })) : null });
        authoringRoute.machineId = undefined;
        authoringRoute.directory = undefined;
        writeNewSessionDraftToRepository({ ...fixture, draft: {
            input: 'hello', targetServerId: fixture.scope.serverId, selectedMachineId: null, selectedPath: '',
            agentType: 'claude', backendTarget: bundledTarget, acpSessionModeId: null, selectedProfileId: null, selectedSecretId: null,
            permissionMode: 'default', updatedAt: 1, managedMachineSelection: createManagedMachineSelectionDraft({
                selection: { kind: 'preset', homeId: fixture.scope.serverId, id: 'preset-one', revision: 1 },
                receipt: { launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1,
                    name: 'Guest', choices: {} },
                    controller: { machineId: 'credential-devbox', installationId: 'installation' }, optionStatus: 'current',
                    prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
                    retentionCapabilities: { supportedIntents: ['delete'] },
                    retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            }),
        } });
        const { SessionModelPicker } = await import('@/components/sessions/modelPicker/SessionModelPicker');
        const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
        let current!: ReturnType<typeof useNewSessionScreenModel>;
        const close = () => {};
        function PickerHarness() {
            current = useNewSessionScreenModel({ draftId: fixture.draftId });
            if (current.variant !== 'simple') throw new Error('Expected simple launcher');
            return <InjectedAuthProvider credentials={fixture.credentials}><AgentInputChipPickerPanel title="Agent" options={current.simpleProps.agentPickerOptions ?? []}
                selectedOptionId={current.simpleProps.agentPickerSelectedOptionId}
                onSelect={current.simpleProps.onAgentPickerSelect ?? close} onRequestClose={close} /></InjectedAuthProvider>;
        }
        rpc.mockClear();
        const screen = await renderScreen(<PickerHarness />);
        try {
            await act(async () => { current.variant === 'simple' && current.simpleProps.onAgentPickerVisibilityChange?.(true); });
            await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${bundledKey}`);
            const model = () => screen.findAll(node => typeof node.type === 'string' && typeof node.props.testID === 'string'
                && node.props.testID.startsWith('model-picker-overlay-option:') && node.props.testID.includes('private-model'))[0];
            await vi.waitFor(() => expect(model()).toBeDefined());
            expect(screen.findByType(SessionModelPicker).props.notes).toContain(t('agentInput.model.presetAsleepNote'));
            await screen.pressByTestIdAsync(model()!.props.testID);
            await vi.waitFor(() => expect(screen.findByType(SessionModelPicker).props.selected)
                .toMatchObject({ providerConnectionId: connection.id, modelId: 'private-model' }));
            expect(rpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each(['bound', 'native', 'encrypted'] as const)('reads the %s OpenCode choice on opening the cold picker', async (choice) => {
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { managedMachinePresetOrigin } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const { createAccountProviderActionExecuteV1 } = await import('@happier-dev/protocol/providers/connections/accountProviderActionV1');
        const { parseProviderActionRequestV1 } = await import('@happier-dev/protocol/providers/providerActionsV1');
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        const { sealProviderConnectionsContentV1 } = await import('@happier-dev/protocol/providers/connections/connectionRowsV1');
        const { readPluginAccountAvailability, replacePluginAccountAvailabilityProjection } = await import('@/sync/domains/plugins/availability/projection');
        const { reconcileProjectedPluginUiClientExecutables } = await import('@/components/plugins/reactNative/clientExecutableActivation');
        const { createPluginUiCommonJsLoaderBackend } = await import('@/components/plugins/reactNative/commonJsLoaderBackend');
        const { createInstalledPluginUiReactNativeRuntimeProjectionSource } = await import('@/components/plugins/reactNative/projectionInvalidation');
        const { PLUGIN_MANIFEST } = await import('../../../../../../../packages/plugins/openrouter/src/manifest');
        const { Asset } = await import('expo-asset');
        const { File } = await import('expo-file-system');
        const uriFor = (id: number) => `file:///cold-provider-picker-${choice}-${id}.js`;
        const files = [...packaged.files].map(([id, bytes]) => {
            const file = new File(uriFor(id));
            file.writeSync(bytes);
            return file;
        });
        const fromModule = Asset.fromModule;
        const assetBoundary = vi.spyOn(Asset, 'fromModule').mockImplementation(id => {
            if (typeof id !== 'number' || !packaged.files.has(id)) return fromModule(id);
            const uri = uriFor(id);
            const asset = Asset.fromURI(uri);
            asset.localUri = uri;
            asset.downloaded = true;
            return asset;
        });
        onTestFinished(() => {
            assetBoundary.mockRestore();
            for (const file of files) file.delete();
        });
        onTestFinished(await installRealActionExecutorModuleLoader());
        const launch = { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Box', choices: {} };
        const presses: { originalActionEnvelope?: { input?: { agentStart?: unknown } } }[] = [];
        const openCodeTarget = { kind: 'backend', backendId: 'opencode' } as const;
        const openCodeKey = resolveBackendTargetKeyV2(openCodeTarget);
        const vendorModel = 'nvidia/nemotron-3.5-lightning:free';
        const typedModel = `openrouter/${vendorModel}`;
        const connectionId = 'pc_openrouter';
        const savedSecretId = formatSharedSavedSecretRefV1('secret-account');
        const vendorCatalogRequests: string[] = [];
        let catalog = DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1;
        const save = createAccountProviderActionExecuteV1({ assertCurrent() {}, now: () => 1,
            readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
            writeCatalog: async input => { catalog = input.catalog; return { status: 'updated' }; },
            readDefinitions: async () => readAccountProviderDeclarations({ kind: 'account' }),
        });
        expect(await save(parseProviderActionRequestV1('providers.connections.create_contribution', { action: 'createContribution',
            connectionId, contributionKey: 'happier.provider.openrouter/openrouter', displayName: 'Work', savedSecretId, enable: true,
        }), {})).toMatchObject({ ok: true });
        if (choice !== 'bound') {
            expect(await save(parseProviderActionRequestV1('providers.models.source_visibility.set', {
                action: 'setConnectionVisibility', connectionId, shown: true,
            }), {})).toMatchObject({ ok: true });
        }
        const name = `preset-router-${choice}`;
        const token = createAccountTokenForTests(`catalog-authoring-${name}`, { currentAccount: true });
        const accountKey = Buffer.alloc(32, 7);
        const credentials = choice === 'encrypted' ? { token, secret: accountKey.toString('base64') } : { token };
        const accountEncryption = choice === 'encrypted' ? createE2eeAccountScopedStorageFixture(credentials) : undefined;
        const catalogContent = accountEncryption
            ? sealProviderConnectionsContentV1({ ...accountEncryption, catalog })
            : { t: 'plain' as const, v: catalog };
        const fixture = await restoreCatalogAuthoringFixture({ name, target: openCodeTarget,
            includeOpenCode: true, seedDraft: false, providersEnabled: true, providerParsersEnabled: true, serverIdentityId: `srv_preset_router_${choice}`,
            credentials, accountEncryption,
            additionalRequestOrigins: ['https://openrouter.ai'],
            externalActionRequest: async (request, init) => {
                if (choice === 'encrypted') {
                    if (request.pathname === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
                    if (request.pathname === '/v1/account/encryption/currentness') {
                        return Response.json(createLegacyAccountEncryptionCurrentnessFixture({ secret: accountKey }));
                    }
                    if (request.pathname === '/v2/account/settings') return Response.json({ content: null, version: 0 });
                }
                if (request.origin === 'https://openrouter.ai') {
                    if (request.pathname === '/api/v1/models/user') {
                        vendorCatalogRequests.push(request.pathname);
                        return choice !== 'native' ? Response.json({ data: [{ id: vendorModel, name: 'Nemotron',
                            supported_parameters: ['tools'], architecture: { input_modalities: ['text'], output_modalities: ['text'] },
                        }] }) : Response.json({ error: { code: 401, message: 'Unauthorized' } }, { status: 401 });
                    }
                    if (request.pathname === '/api/v1/presets') {
                        vendorCatalogRequests.push(request.pathname);
                        return Response.json({ data: [], total_count: 0 });
                    }
                }
                if (request.pathname === '/v1/account/saved-secrets/resources/materials') return Response.json({ resources: [{
                    resourceId: 'secret-account', encryptionMode: 'plain', recipientEnvelope: null,
                    storedContent: { t: 'plain', v: { v: 1, name: 'Work', kind: 'apiKey', value: 'synthetic-key' } },
                    entry: { ref: savedSecretId, source: 'shared_resource', relationship: 'owner', name: 'Work', kind: 'apiKey',
                        revision: 1, materialStatus: 'ready', capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } },
                }] });
                if (request.pathname === '/v1/machines/presets/get') return Response.json({ kind: 'not_found' });
                if (request.pathname === '/v1/machines/managed/controller/admit') {
                    presses.push(JSON.parse(String(init?.body)));
                    return Response.json({ error: 'acquisition_disabled', code: 'acquisition_disabled' }, { status: 409 });
                }
                return request.pathname === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1
                    ? Response.json(ProviderConnectionsRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
                        content: catalogContent })) : null;
            } });
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('Expected the picker Account');
        replacePluginAccountAvailabilityProjection({ scope: accountLifetime.scope,
            snapshot: { availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [] } });
        const reader = readPluginAccountAvailability(accountLifetime.scope);
        const admission = await reader.ensureCurrentAccountExecution(PLUGIN_MANIFEST.id);
        expect(admission.kind, JSON.stringify(admission)).toBe('available');
        const projection = reader.readAccountUiProjection();
        if (!projection) throw new Error('Expected the OpenRouter Account parser declaration');
        const artifactSource = createInstalledPluginUiReactNativeRuntimeProjectionSource();
        onTestFinished(() => artifactSource.dispose());
        artifactSource.update({ projection, accountLifetime, isCurrent: () => accountLifetime.isCurrent() });
        const activations = await reconcileProjectedPluginUiClientExecutables({ actionProjection: { projection }, reader, accountLifetime,
            platform: 'web', loaderBackend: createPluginUiCommonJsLoaderBackend() });
        expect(activations).toEqual(expect.arrayContaining([expect.objectContaining({ result: expect.objectContaining({ ok: true }) })]));
        await publishMachineInventoryForTest(fixture.scope, []);
        storage.getState().applyMachines([], true, { sourceServerId: fixture.scope.serverId });
        authoringRoute.prompt = undefined;
        authoringRoute.machineId = undefined;
        authoringRoute.directory = undefined;
        const selection = { kind: 'preset' as const, homeId: fixture.scope.serverId, id: 'box', revision: 2 };
        const managedMachineSelection = createManagedMachineSelectionDraft({ deferredAuthorPreset: true, selection,
            presetContentOverride: { content: { t: 'plain', v: { v: 1, name: 'Box', launch } } },
            presetOrigin: { ...managedMachinePresetOrigin({ id: 'box', homeId: selection.homeId, revision: 2,
                owner: { kind: 'account', accountId: fixture.scope.accountId }, contentEncryptionMode: 'plain', launch,
                hostedProviderSecretRef: { resourceId: 'key', resourceRevision: 1 } }), name: 'Box' } });
        writeNewSessionDraftToRepository({ ...fixture, draft: { input: 'Reply once', targetServerId: fixture.scope.serverId,
            selectedMachineId: null, selectedPath: '', agentType: 'opencode', backendTarget: openCodeTarget, acpSessionModeId: null,
            selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', updatedAt: 1, managedMachineSelection } });
        const { SessionModelPicker } = await import('@/components/sessions/modelPicker/SessionModelPicker');
        const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
        let current!: ReturnType<typeof useNewSessionScreenModel>;
        let openPicker!: () => void;
        const close = () => {};
        function PickerHarness() {
            const [open, setOpen] = React.useState(false);
            openPicker = () => setOpen(true);
            current = useNewSessionScreenModel({ draftId: fixture.draftId });
            if (current.variant !== 'simple') throw new Error('Expected simple launcher');
            return open ? <InjectedAuthProvider credentials={fixture.credentials}><AgentInputChipPickerPanel title="Agent" options={current.simpleProps.agentPickerOptions ?? []}
                selectedOptionId={current.simpleProps.agentPickerSelectedOptionId}
                onSelect={current.simpleProps.onAgentPickerSelect ?? close} onRequestClose={close} /></InjectedAuthProvider> : null;
        }
        rpc.mockClear();
        const screen = await renderScreen(<PickerHarness />);
        try {
            expect(vendorCatalogRequests).toEqual([]);
            await act(async () => {
                if (current.variant === 'simple') current.simpleProps.onAgentPickerVisibilityChange?.(true);
                openPicker();
            });
            await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${openCodeKey}`);
            await vi.waitFor(() => expect(screen.findByType(SessionModelPicker).props.providerProjectionAuthoritative).toBe(true));
            if (choice !== 'native') {
                const row = `model-picker-overlay-option:${JSON.stringify([openCodeKey, connectionId, vendorModel])}`;
                expect(vendorCatalogRequests).toEqual(['/api/v1/models/user', '/api/v1/presets']);
                if (choice === 'bound') {
                    expect(screen.findByTestId(row)).toBeNull();
                    await screen.pressByTestIdAsync(`model-picker-hidden-source:${connectionId}`);
                }
                await vi.waitFor(() => expect(screen.findByTestId(row)).not.toBeNull());
                await screen.pressByTestIdAsync(row);
                if (choice === 'encrypted') {
                    await vi.waitFor(() => expect(screen.findByType(SessionModelPicker).props.selected)
                        .toMatchObject({ providerConnectionId: connectionId, modelId: vendorModel }));
                    return;
                }
            } else {
                expect(screen.findByType(SessionModelPicker).props.projectionFailures).toMatchObject([
                    { connectionId, error: { code: 'provider_endpoint_unauthorized' } },
                ]);
                expect(screen.findByTestId('provider-error:provider_endpoint_unauthorized')).not.toBeNull();
                expect(screen.findByTestId('model-picker-overlay-refresh')).not.toBeNull();
                expect(vendorCatalogRequests).toEqual(['/api/v1/models/user']);
                await screen.pressByTestIdAsync('model-picker-overlay-custom');
                act(() => screen.changeTextByTestId('model-picker-overlay-custom-input', typedModel));
                const field = screen.findByTestId('model-picker-overlay-custom-input');
                await act(async () => { field!.props.onSubmitEditing(); });
            }
            const composer = () => {
                if (current.variant !== 'simple') throw new Error('Expected simple composer');
                return current.simpleProps;
            };
            await vi.waitFor(() => expect(composer().canCreate, composer().connectionStatus?.text).toBe(true));
            expect(vendorCatalogRequests).toEqual(choice === 'bound'
                ? ['/api/v1/models/user', '/api/v1/presets']
                : ['/api/v1/models/user']);
            vi.mocked(Modal.confirm).mockResolvedValue(true);
            onTestFinished(() => { vi.mocked(Modal.confirm).mockReset(); });
            act(() => { void composer().handleCreateSession(); });
            await vi.waitFor(() => expect(presses, JSON.stringify({ progress: current.managedMachineDraft?.progress, line: composer().connectionStatus?.text,
                creating: composer().isCreating })).toHaveLength(1), { timeout: 10_000 });
            expect(presses[0]?.originalActionEnvelope?.input).toMatchObject({ selection, agentStart: {
                modelSelection: { v: 1, ref: { agentTargetKey: openCodeKey,
                    providerConnectionId: choice === 'bound' ? connectionId : null, modelId: choice === 'bound' ? vendorModel : typedModel } },
                initialInput: { text: 'Reply once' },
            } });
            expect(rpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([false, true])('keeps a retained launcher local across ticks, heartbeats and resource publications (presented=%s)', async (initiallyPresented) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `retained-ticks-${initiallyPresented ? 'visible' : 'hidden'}`, target: bundledTarget });
        const pickerBuilds = vi.spyOn(await import('./screenModel/buildNewSessionAgentPickerOptions'), 'buildNewSessionAgentPickerOptions');
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const initialMachine = storage.getState().machines['credential-devbox'];
        if (!initialMachine) throw new Error('Expected fixture Machine');
        const resourceSummary = (since: number) => MachinePublishedResourceSummaryV1Schema.parse({
            v: 1, vitals: { state: 'unavailable', since, reason: 'reader_failed' }, attention: { level: 'calm', reasons: [] },
        });
        await act(async () => storage.getState().applyMachines([{ ...initialMachine, daemonStateVersion: 10,
            daemonState: { contributionRegistryProjectionRevision: 1, resources: resourceSummary(0) } }], false,
            { sourceServerId: fixture.scope.serverId }));
        let renders = 0;
        let presented = initiallyPresented;
        const hook = await renderHook(() => {
            renders += 1;
            return useNewSessionScreenModel({ draftId: fixture.draftId });
        }, { wrapper: ({ children }) => <PluginSurfaceFocusEligibilityProvider active={presented}>{children}</PluginSurfaceFocusEligibilityProvider> });
        try {
            await flushHookEffects();
            const settled = renders;
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected simple launcher');
            const options = model.simpleProps.agentPickerOptions;
            const settledPickerBuilds = pickerBuilds.mock.calls.length;
            const measureNow = performance.now.bind(performance);
            const started = measureNow();
            vi.useFakeTimers();
            const timerRenders: number[] = [];
            for (let tick = 0; tick < 5; tick += 1) {
                await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
                timerRenders.push(renders - settled);
            }
            const heartbeatRenders: number[] = [];
            for (let tick = 0; tick < 5; tick += 1) {
                const machine = storage.getState().machines['credential-devbox'];
                if (!machine) throw new Error('Expected fixture Machine');
                await act(async () => {
                    storage.getState().applyMachines([{ ...machine, activeAt: Date.now() + tick + 1 }], false,
                        { sourceServerId: fixture.scope.serverId });
                });
                heartbeatRenders.push(renders - settled);
            }
            const resourceRenders: number[] = [];
            for (let tick = 0; tick < 5; tick += 1) {
                const machine = storage.getState().machines['credential-devbox'];
                if (!machine) throw new Error('Expected fixture Machine');
                await act(async () => storage.getState().applyMachines([{ ...machine,
                    daemonStateVersion: 11 + tick,
                    daemonState: { ...machine.daemonState, resources: resourceSummary(tick + 1) },
                }], false, { sourceServerId: fixture.scope.serverId }));
                resourceRenders.push(renders - settled);
            }
            const current = hook.getCurrent();
            const changedPickerInputs = pickerBuilds.mock.calls.slice(settledPickerBuilds).map(([next], index) => {
                const previous = pickerBuilds.mock.calls[settledPickerBuilds + index - 1]![0];
                return Object.keys(next).filter(key => next[key as keyof typeof next] !== previous[key as keyof typeof previous]);
            });
            console.info('FX86 launcher counts', { presented, settled, timerRenders, heartbeatRenders, resourceRenders,
                pickerBuilds: pickerBuilds.mock.calls.length - settledPickerBuilds, changedPickerInputs, elapsedMs: measureNow() - started,
                pickerStable: current.variant === 'simple' && current.simpleProps.agentPickerOptions === options });
            expect(timerRenders).toEqual([0, 0, 0, 0, 0]);
            expect(heartbeatRenders).toEqual([0, 0, 0, 0, 0]);
            expect(resourceRenders).toEqual([0, 0, 0, 0, 0]);
            expect(pickerBuilds.mock.calls.length - settledPickerBuilds).toBe(0);
            expect(current.variant === 'simple' && current.simpleProps.agentPickerOptions).toBe(options);
            if (!presented) {
                expect(pickerBuilds.mock.calls.length - settledPickerBuilds).toBe(0);
                presented = true;
                await hook.rerender();
                const resumed = hook.getCurrent();
                if (resumed.variant !== 'simple') throw new Error('Expected resumed simple launcher');
                expect(resumed.simpleProps.agentPickerSelectedOptionId).toBe(model.simpleProps.agentPickerSelectedOptionId);
                expect(resumed.simpleProps.modelMode).toBe(model.simpleProps.modelMode);
            }
        } finally { vi.useRealTimers(); await hook.unmount(); pickerBuilds.mockRestore(); }
    });

    it.each([
        { made: 'by the Home for this person', by: {}, blocks: false },
        { made: "through a person's own computer", by: { controller: { machineId: 'host', installationId: 'host-installation' } }, blocks: true },
        { made: 'for somebody else', by: { custodianAccountId: 'somebody-else' }, blocks: true },
    ])('lets the start install a missing Agent on a computer made $made: $blocks', async ({ by, blocks }) => {
        const { managedMachineActionEndpointPathV1 } = await import('@happier-dev/protocol/machines/managed/actionsV1');
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const homeId = 'srv_missing_agent';
        const managed = ManagedMachineV1Schema.parse({ id: 'cloud-computer', homeId, custodianAccountId: 'catalog-authoring-missing-agent',
            launch: { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Cloud', choices: {} },
            enrolledMachineId: 'credential-devbox', allocation: 'bound', bootstrapInstalled: true,
            resource: { contributionRef: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            observation: { availability: 'present', power: 'running', storage: 'retained', observedAt: 1 },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false, ...by });
        const fixture = await restoreCatalogAuthoringFixture({ name: 'missing-agent', target: bundledTarget, serverIdentityId: homeId,
            cloudComputerWithoutAgent: { homeId, managedId: managed.id },
            externalActionRequest: async request => request.pathname === managedMachineActionEndpointPathV1('machines.managed.list')
                ? Response.json({ machines: [managed] }) : null });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected the compact launcher');
                expect(model.simpleProps.canCreate).toBe(!blocks);
                if (blocks) expect(model.simpleProps.connectionStatus?.action?.label).toBe(t('machineAgents.setUp'));
                else expect(model.simpleProps.connectionStatus?.text).toBeFalsy();
            });
        } finally { await hook.unmount(); }
    });

    it('keeps configured definition status and recovery attached to selection across inventory refresh and reorder', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'definition-identity', target: configuredTarget, definitionInventory: true });
        const reviewKey = resolveBackendTargetKeyV2({ ...configuredTarget, definitionId: 'review' });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const assertSelection = (key: string, blockedTitle?: string, actionLabel?: string) => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            expect(model.simpleProps.agentPickerSelectedOptionId).toBe(key);
            // Configured targets retain catalog admission, independently of native setup facts.
            expect(model.simpleProps.canCreate).toBe(true);
            if (blockedTitle) {
                expect(model.simpleProps.connectionStatus?.text).toContain(blockedTitle);
                expect(model.simpleProps.connectionStatus?.action?.label).toBe(actionLabel);
            } else {
                expect(model.simpleProps.connectionStatus?.text).toBeFalsy();
                expect(model.simpleProps.connectionStatus?.action).toBeUndefined();
            }
            return model.simpleProps;
        };
        try {
            await vi.waitFor(() => assertSelection(configuredKey));
            await act(async () => { assertSelection(configuredKey).onAgentPickerSelect?.(reviewKey); });
            await vi.waitFor(() => assertSelection(reviewKey, 'Configured Review', t('machineAgents.setUp')));
            await act(async () => { await fixture.refreshDefinitions('kiro', 'signedOut'); });
            await vi.waitFor(() => assertSelection(reviewKey));
            await act(async () => { assertSelection(reviewKey).onAgentPickerSelect?.(configuredKey); });
            await vi.waitFor(() => assertSelection(configuredKey, 'Configured Kiro', t('machineAgents.actionSignIn')));
            await act(async () => { await fixture.refreshDefinitions('review', 'missing'); });
            await vi.waitFor(() => assertSelection(configuredKey));
            await act(async () => { assertSelection(configuredKey).onAgentPickerSelect?.(reviewKey); });
            await vi.waitFor(() => assertSelection(reviewKey, 'Configured Review', t('machineAgents.setUp')));
        } finally { await hook.unmount(); }
    });

    it.each(['fresh', 'retained'] as const)('settles cold Home and New Session with a missing remembered Profile on %s drafts before Agent selection', async phase => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `cold-profile-depth-${phase}`, target: bundledTarget,
            seedDraft: false, rememberedProfile: 'missing' });
        const { NewSessionEmbeddedHostProvider } = await import('../navigation/newSessionHost');
        const host = { params: { machineId: 'credential-devbox', directory: '/repo' }, targetServerId: fixture.scope.serverId,
            setParams: () => {}, openDraft: () => {}, onHandedOff: () => {}, demanded: false };
        const renders = { home: 0, drawer: 0 };
        if (phase === 'retained') {
            for (const surface of ['home', 'drawer'] as const) writeNewSessionDraftToRepository({ scope: fixture.scope,
                draftId: `${fixture.draftId}-${surface}`, draft: {
                    input: 'retained prompt', selectedMachineId: 'credential-devbox', selectedPath: '/repo',
                    targetServerId: fixture.scope.serverId, backendTarget: bundledTarget,
                    selectedProfileId: null, selectedSecretId: null, agentType: 'claude', acpSessionModeId: null,
                    permissionMode: 'default', modelSelection: { v: 1, updatedAt: 1,
                        ref: { agentTargetKey: bundledKey, providerConnectionId: null, modelId: 'haiku' } }, updatedAt: 1,
                } });
        }
        const models: Partial<Record<keyof typeof renders, ReturnType<typeof useNewSessionScreenModel>>> = {};
        function Surface({ surface }: { surface: keyof typeof renders }) {
            if (++renders[surface] > 100) throw new Error(`Cold ${surface} profile selection did not settle within 100 renders`);
            models[surface] = useNewSessionScreenModel({ draftId: `${fixture.draftId}-${surface}` });
            return null;
        }
        const screen = await renderScreen(<>
            <NewSessionEmbeddedHostProvider host={host}><Surface surface="home" /></NewSessionEmbeddedHostProvider>
            <Surface surface="drawer" />
        </>);
        try {
            await flushHookEffects();
            for (const surface of ['home', 'drawer'] as const) {
                const model = models[surface];
                if (model?.variant !== 'simple') throw new Error('Expected simple launcher');
                expect(model.simpleProps.selectedProfileId).toBeNull();
                expect(model.simpleProps.agentType).toBe('claude');
                if (phase === 'retained') expect(model.simpleProps.modelMode).toBe('haiku');
                expect(renders[surface]).toBeLessThan(30);
            }
            expect(storage.getState().authoringMemory.lastUsedProfile).toBe('deleted-profile');
        } finally { await screen.unmount(); }
    });

    async function chooseStartAsPreset(
        current: () => Extract<ReturnType<typeof useNewSessionScreenModel>, { variant: 'simple' }>,
        presetId: string,
    ) {
        await act(async () => { current().simpleProps.profilePopover?.onRequestOpen?.(); });
        const popover = current().simpleProps.profilePopover;
        const renderContent = popover?.renderContent;
        if (typeof renderContent !== 'function') throw new Error('Expected Start as picker');
        const content = renderContent({ maxHeight: 560, requestClose: () => popover?.onRequestClose?.() });
        if (!React.isValidElement(content)) throw new Error('Expected Start as picker content');
        const screen = await renderScreen(content);
        try {
            await screen.pressByTestIdAsync(`start-as-row:preset:${presetId}`);
        } finally { await screen.unmount(); }
    }

    it.each([
        { surface: 'seeded-profile', seedDraft: true, seedProfile: true, configuredAction: false },
        { surface: 'configured-action', seedDraft: true, seedProfile: false, configuredAction: true },
        { surface: 'ordinary-remembered', seedDraft: false, seedProfile: false, configuredAction: false },
        { surface: 'explicit-clear', seedDraft: true, seedProfile: false, configuredAction: false },
    ])('lets a Preset be picked under Start as without a switch to turn on: $surface', async (scenario) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `presentation-${scenario.surface}`, target: bundledTarget,
            profile: 'bundled-only', rememberedProfile: 'available',
            seedDraft: scenario.seedDraft, seedProfile: scenario.seedProfile,
            ...(scenario.configuredAction ? { actionDefault: { pluginId: TRIAGE_SOURCES_TARGET_PLUGIN_ID_V1, configuredActionId: 'fix-check',
                label: 'Fix check', launchMode: 'review' as const } } : {}),
        });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const current = () => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected simple launcher');
            return model;
        };
        try {
            // A remembered Preset can appear in the picker. A fresh composer starts with sparse Code.
            expect(current().simpleProps.selectedProfileId).toBe(scenario.seedProfile ? fixture.profileId : null);
            await chooseStartAsPreset(current, fixture.profileId);
            expect(current().simpleProps.selectedProfileId).toBe(fixture.profileId);
            if (scenario.seedDraft) {
                await vi.waitFor(() => expect(readNewSessionDraftFromRepository(fixture)?.selectedProfileId).toBe(fixture.profileId));
            }
            expect(fixture.accountSettingsWrites()).toBe(0);
        } finally { await hook.unmount(); }
    });

    it('keeps sparse Code and explicit Preset selections through remembered-choice refreshes', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'explicit-profile-depth', target: bundledTarget,
            profile: 'bundled-only', seedDraft: false, rememberedProfile: 'available' });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const current = () => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected simple launcher');
            return model;
        };
        try {
            expect(current().simpleProps.selectedProfileId).toBeNull();
            await chooseStartAsPreset(current, fixture.profileId);
            expect(current().simpleProps.selectedProfileId).toBe(fixture.profileId);
            await chooseStartAsPreset(current, DEFAULT_SESSION_PRESET_ID);
            await act(async () => { storage.getState().applyAuthoringMemory({ lastUsedProfile: 'deleted-profile' }); });
            await act(async () => { storage.getState().applyAuthoringMemory({ lastUsedProfile: fixture.profileId }); });
            expect(current().simpleProps.selectedProfileId).toBeNull();
            await chooseStartAsPreset(current, fixture.profileId);
            await act(async () => { storage.getState().applyAuthoringMemory({ lastUsedProfile: 'deleted-profile' }); });
            expect(current().simpleProps.selectedProfileId).toBe(fixture.profileId);
        } finally { await hook.unmount(); }
    });

    it.each(['fresh', 'late'] as const)('settles Agent picker updates on a %s scoped draft', async (phase) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `picker-depth-${phase}`, target: bundledTarget, seedDraft: false, definitionInventory: true });
        const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
        const { NewSessionEngineOptionDetail } = await import('../components/NewSessionEngineOptionDetail');
        let renders = 0;
        let current!: ReturnType<typeof useNewSessionScreenModel>;
        const close = () => {};
        function PickerHarness() {
            // Stop a regression before React's asynchronous loop floods the runner.
            if (++renders > 100) throw new Error('New Session Agent selection did not settle within 100 renders');
            current = useNewSessionScreenModel({ draftId: fixture.draftId });
            if (current.variant !== 'simple') throw new Error('Expected simple launcher');
            const onSelect = current.simpleProps.onAgentPickerSelect;
            if (!onSelect) throw new Error('Expected Agent picker selection');
            return <InjectedAuthProvider credentials={fixture.credentials}><AgentInputChipPickerPanel title="Agent" options={current.simpleProps.agentPickerOptions ?? []}
                selectedOptionId={current.simpleProps.agentPickerSelectedOptionId}
                onSelect={onSelect} onRequestClose={close} /></InjectedAuthProvider>;
        }
        const screen = await renderScreen(<PickerHarness />);
        const hook = { getCurrent: () => current, unmount: () => screen.unmount() };
        try {
            const opening = hook.getCurrent();
            if (opening.variant !== 'simple') throw new Error('Expected simple launcher');
            await act(async () => { opening.simpleProps.onAgentPickerVisibilityChange?.(true); });
            await vi.waitFor(() => expect(screen.findAllByType(NewSessionEngineOptionDetail)).toHaveLength(1));
            if (phase === 'late') {
                await act(async () => { writeNewSessionDraftToRepository({ ...fixture, draft: {
                    input: 'restored prompt', selectedMachineId: 'credential-devbox', selectedPath: '/repo/late',
                    targetServerId: fixture.scope.serverId, backendTarget: bundledTarget,
                    selectedProfileId: null, selectedSecretId: null, agentType: 'claude', acpSessionModeId: null,
                    permissionMode: 'default', modelSelection: { v: 1, updatedAt: 1,
                        ref: { agentTargetKey: bundledKey, providerConnectionId: null, modelId: 'haiku' } },
                    backendNewSessionOptionStateByTargetKey: { [pluginKey]: { reasoningEffort: 'low' } }, updatedAt: 1,
                } }); });
                await flushHookEffects();
                const hydrated = hook.getCurrent();
                if (hydrated.variant !== 'simple') throw new Error('Expected simple launcher');
                expect(hydrated.simpleProps.modelMode).toBe('haiku');
            }
            for (const key of [configuredKey, pluginKey, bundledKey]) {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected simple launcher');
                expect(model.simpleProps.agentPickerOptions?.some(option => option.id === key)).toBe(true);
                const before = renders;
                await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${key}`);
                await flushHookEffects();
                const selected = hook.getCurrent();
                if (selected.variant !== 'simple') throw new Error('Expected selected simple launcher');
                expect(selected.simpleProps.agentPickerSelectedOptionId).toBe(key);
                expect(renders - before).toBeLessThan(30);
            }
            await vi.waitFor(() => expect(screen.findAllByType(NewSessionEngineOptionDetail)).toHaveLength(1));
            // The save was armed in real time, so it is awaited there.
            if (phase === 'late') await vi.waitFor(async () => {
                await flushHookEffects();
                expect(readNewSessionDraftFromRepository(fixture)?.backendTarget).toMatchObject(bundledTarget);
            }, { timeout: 5_000 });
            if (phase === 'late') expect(readNewSessionDraftFromRepository(fixture)?.backendNewSessionOptionStateByTargetKey)
                .toMatchObject({ [pluginKey]: { reasoningEffort: 'low' } });
        } finally { await hook.unmount(); }
    });

    it.each(['deferred', 'missed'] as const)('updates the rendered Agent picker after a %s Machine answer and browses Codex', async (outcome) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `machine-answer-${outcome}`,
            target: bundledTarget, includeCodex: true });
        const original = rpc.getMockImplementation();
        if (!original) throw new Error('Expected Machine RPC fixture');
        const readyAnswer = await original({ method: RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE });
        let answer = createDeferred<unknown>();
        rpc.mockImplementation((request: { method: string }) => request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE
            ? answer.promise : original(request));
        rpc.mockClear();
        const { publishMachineContributionRegistryProjectionInvalidation } = await import('@/sync/ops/machineContributionRegistryProjectionRevision');
        await act(async () => { publishMachineContributionRegistryProjectionInvalidation({
            serverId: fixture.scope.serverId, machineId: 'credential-devbox',
        }, 'authority'); });
        const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
        const { SessionModelPicker } = await import('@/components/sessions/modelPicker/SessionModelPicker');
        let current!: ReturnType<typeof useNewSessionScreenModel>;
        const close = () => {};
        function PickerHarness() {
            current = useNewSessionScreenModel({ draftId: fixture.draftId });
            if (current.variant !== 'simple') throw new Error('Expected simple launcher');
            return <InjectedAuthProvider credentials={fixture.credentials}><AgentInputChipPickerPanel title="Agent" options={current.simpleProps.agentPickerOptions ?? []}
                selectedOptionId={current.simpleProps.agentPickerSelectedOptionId}
                onSelect={current.simpleProps.onAgentPickerSelect ?? close} onRequestClose={close} /></InjectedAuthProvider>;
        }
        const screen = await renderScreen(<PickerHarness />);
        try {
            if (current.variant !== 'simple') throw new Error('Expected simple launcher');
            await act(async () => { current.variant === 'simple' && current.simpleProps.onAgentPickerVisibilityChange?.(true); });
            await vi.waitFor(() => expect(rpc.mock.calls.some(([request]) =>
                request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)).toBe(true));
            const codexKey = 'agent:happier.agent.codex/codex';
            await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${codexKey}`);
            await vi.waitFor(() => expect(screen.findByType(SessionModelPicker).props.agentTargetKey).toBe(codexKey));
            if (outcome === 'missed') {
                await act(async () => { answer.reject(new RpcError('Machine transport unavailable', RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE)); });
                await flushHookEffects();
                answer = createDeferred<unknown>();
                rpc.mockClear();
                await vi.waitFor(() => {
                    expect(screen.findByTestId('model-picker-overlay-refresh')).not.toBeNull();
                    expect(screen.findByTestId('model-picker-overlay-refresh')?.props.disabled).not.toBe(true);
                });
                await screen.pressByTestIdAsync('model-picker-overlay-refresh');
                await vi.waitFor(() => expect(rpc.mock.calls.some(([request]) =>
                    request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)).toBe(true));
            }
            await act(async () => { answer.resolve(readyAnswer); });
            await vi.waitFor(() => {
                if (current.variant !== 'simple') throw new Error('Expected simple launcher');
                expect(current.simpleProps.agentPickerOptions?.find(option => option.id === codexKey)?.disabled).toBe(false);
            });
            await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${codexKey}`);
            await vi.waitFor(() => expect(screen.findByType(SessionModelPicker).props.agentTargetKey).toBe(codexKey));
            expect(screen.findAll(node => typeof node.props.testID === 'string'
                && node.props.testID.startsWith('model-picker-overlay-option:')
                && node.props.testID.includes('agent:happier.agent.claude/claude'))).toEqual([]);
        } finally { answer.resolve(readyAnswer); await screen.unmount(); }
    });

    it.each(['loading', 'unavailable'] as const)('retains the configured target and configured-only Profile while ACP is %s', async (phase) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `configured-${phase}`, target: configuredTarget, profile: 'configured-only' });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        const assertAuthoredSelection = () => {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            expect(model.simpleProps.agentPickerSelectedOptionId).toBe(configuredKey);
            expect(model.simpleProps.selectedProfileId).toBe(fixture.profileId);
            const draft = readNewSessionDraftFromRepository(fixture);
            expect(draft?.selectedProfileId).toBe(fixture.profileId);
            return model;
        };
        try {
            await vi.waitFor(() => { expect(assertAuthoredSelection().simpleProps.canCreate).toBe(true); });
            await fixture.withdraw(phase);
            await flushHookEffects();
            expect(assertAuthoredSelection().simpleProps.canCreate).toBe(false);
            await act(async () => { await fixture.restoreReady(); });
            await vi.waitFor(() => { expect(assertAuthoredSelection().simpleProps.canCreate).toBe(true); });
            const draft = readNewSessionDraftFromRepository(fixture);
            expect(draft?.backendTarget && resolveBackendTargetKeyV2(draft.backendTarget)).toBe(configuredKey);
        } finally { await fixture.restoreReady(); await hook.unmount(); }
    });

    it.each(['loading', 'unavailable'] as const)('reopens the configured draft and Profile while ACP starts %s', async (phase) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: `reopened-${phase}`, target: configuredTarget, profile: 'configured-only' });
        await fixture.withdraw(phase);
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            const assertRetainedDraft = () => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(model.simpleProps.agentPickerSelectedOptionId, JSON.stringify({
                    remembered: readLastUsedBackendSelection(storage.getState().settingsScope).lastUsedBackendTarget,
                    draft: readNewSessionDraftFromRepository(fixture)?.agentTarget,
                    picker: model.simpleProps.agentPickerOptions?.map(option => option.id),
                })).toBe(configuredKey);
                expect(model.simpleProps.selectedProfileId).toBe(fixture.profileId);
                const draft = readNewSessionDraftFromRepository(fixture);
                expect(draft?.input).toBe('hello');
                expect(draft?.selectedProfileId).toBe(fixture.profileId);
                return model;
            };
            await vi.waitFor(() => expect(assertRetainedDraft().simpleProps.canCreate).toBe(false));
            await act(async () => { await fixture.restoreReady(); });
            await vi.waitFor(() => expect(assertRetainedDraft().simpleProps.canCreate).toBe(true));
            const draft = readNewSessionDraftFromRepository(fixture);
            expect(draft?.backendTarget && resolveBackendTargetKeyV2(draft.backendTarget)).toBe(configuredKey);
        } finally { await fixture.restoreReady(); await hook.unmount(); }
    });

    it('honors an explicit bundled route over a remembered configured target while ACP is loading', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'bundled-route', target: configuredTarget });
        await fixture.withdraw('loading');
        // A route with a prompt is a link: it proposes its Agent for review instead of choosing it.
        authoringRoute.prompt = undefined;
        authoringRoute.backendTargetKey = bundledKey;
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(model.simpleProps.agentPickerSelectedOptionId, JSON.stringify({
                    remembered: readLastUsedBackendSelection(storage.getState().settingsScope).lastUsedBackendTarget,
                    picker: model.simpleProps.agentPickerOptions?.map(option => option.id),
                })).toBe(bundledKey);
                expect(model.simpleProps.canCreate).toBe(true);
            });
        } finally { await fixture.restoreReady(); await hook.unmount(); }
    });

    it.each([
        { name: 'bundled-loading', target: bundledTarget, key: bundledKey, agentId: 'claude', phase: 'loading' as const },
        { name: 'bundled-unavailable', target: bundledTarget, key: bundledKey, agentId: 'claude', phase: 'unavailable' as const },
        { name: 'plugin-loading', target: pluginTarget, key: pluginKey, agentId: 'acme.review/provider', phase: 'loading' as const },
        { name: 'plugin-unavailable', target: pluginTarget, key: pluginKey, agentId: 'acme.review/provider', phase: 'unavailable' as const },
    ])('keeps $name Start and authored draft independent of ACP authority', async (scenario) => {
        const fixture = await restoreCatalogAuthoringFixture({ name: scenario.name, target: scenario.target });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            await fixture.withdraw(scenario.phase);
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
                expect(model.simpleProps.agentPickerSelectedOptionId).toBe(scenario.key);
                expect(model.simpleProps.agentType).toBe(scenario.agentId);
                expect(model.simpleProps.canCreate, JSON.stringify({
                    connectionStatus: model.simpleProps.connectionStatus,
                    selectedMachineId: model.simpleProps.selectedMachineId,
                    selectedPath: model.simpleProps.selectedPath,
                    statusBadges: model.simpleProps.statusBadges,
                })).toBe(true);
                const draft = readNewSessionDraftFromRepository(fixture);
                expect(draft?.input).toBe('hello');
                const target = draft?.agentTarget ?? draft?.backendTarget;
                expect(target && resolveBackendTargetKeyV2(target)).toBe(scenario.key);
            });
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            const { NewSessionSimplePanel } = await import('../components/NewSessionSimplePanel');
            const screen = await renderScreen(<NewSessionSimplePanel {...model.simpleProps} />);
            try { expect(screen.findByTestId('new-session-composer-send')?.props.accessibilityState).toMatchObject({ disabled: false }); }
            finally { await screen.unmount(); }
        } finally { await fixture.restoreReady(); await hook.unmount(); }
    });

    it('keeps the authored Agent and Preset in a restored draft when their targets disagree', async () => {
        const fixture = await restoreCatalogAuthoringFixture({ name: 'ready-incompatible', target: configuredTarget, profile: 'bundled-only' });
        const hook = await renderHook(() => useNewSessionScreenModel({ draftId: fixture.draftId }));
        try {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected real simple launcher');
            expect(model.simpleProps.selectedProfileId).toBe(fixture.profileId);
            expect(model.simpleProps.agentPickerSelectedOptionId).toBe(configuredKey);
            const draft = readNewSessionDraftFromRepository(fixture);
            expect(draft?.selectedProfileId).toBe(fixture.profileId);
            const target = draft?.agentTarget ?? draft?.backendTarget;
            expect(target && resolveBackendTargetKeyV2(target)).toBe(configuredKey);
        } finally { await hook.unmount(); }
    });
});
