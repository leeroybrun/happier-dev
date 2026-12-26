import * as React from 'react';
import { HappierLink } from '@happier-dev/plugin-ui/presentation';
import { act } from 'react-test-renderer';
import { NavigationContext, useNavigation } from 'expo-router/build/react-navigation/native/index';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { ProviderProbeObservationIdentityV1Schema } from '@happier-dev/protocol/providers/fingerprints';
import { SavedSecretCatalogEntryV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpc/errors';
import { DaemonProviderConnectionViewV1Schema, DaemonProviderUsageRefreshResponseV1Schema, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { ProviderConnectionV1Schema } from '@happier-dev/protocol/providers/connections/v1';
import { serializeModelVisibilityRefV1 } from '@happier-dev/protocol/providers/model-selection';
import { createAccountProviderActionExecuteV1 } from '@happier-dev/protocol/providers/connections/accountProviderActionV1';
import { parseProviderActionRequestV1 } from '@happier-dev/protocol/providers/providerActionsV1';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import {
    DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
    PROVIDER_CONNECTIONS_ROWS_ROUTE_V1,
    ProviderConnectionsCatalogV1Schema,
    ProviderConnectionsRowMutationV1Schema,
} from '@happier-dev/protocol/providers/connections/connectionRowsV1';

import {
    createProviderConnectionViewFixture,
    createProviderConnectionsDescribeFixture,
    createProviderModelsFixture,
    createProviderSettingsHarness,
    createProviderSettingsAccountHarness,
    installProviderSettingsRpcBoundary,
    installBundledProviderDeclarationsRpcBoundary,
    installProviderConnectionsCatalogHttpBoundary,
} from '@/dev/testkit/harness/providerSettingsHarness';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { installSavedSecretCatalogHttpBoundary } from '@/dev/testkit/harness/savedSecretEditorHttpHarness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { ConnectedAccountUiProjectionEntryV1Schema } from '@happier-dev/protocol/connect/connectedAccountUiProjectionV1';
import {
    CONNECTED_PRESENTATION_ACCOUNT_KV_KEY_V1,
    CONNECTED_PRESENTATION_ROWS_ROUTE_V1,
    ConnectedPresentationRowReadResponseV1Schema,
} from '@happier-dev/protocol/connect/connectedAccountPresentationRowsV1';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { AccountProfileSchema } from '@happier-dev/protocol/account/profile';
import { resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { recordMachineRequestFailed } from '@/sync/domains/machines/reachability/machineReachability';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { resolvePluginLocalizedStringV2Text } from '@happier-dev/protocol/plugins/contributions/public-types';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { withPopoverWebGlobals } from '@/dev/testkit/harness/popoverHarness';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { renderReadyProviderDetail, pressAndFlush, openAdvanced } from './detailScreenTestHelpers';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { presentProviderCompatibilityReasons } from '@/providers/connection/compatibilityReasonPresentation';
import { buildCustomProviderTemplate, createCustomProviderDraft } from '@/providers/authoring/state';
import { en } from '@/text/translations/en';
import { installSettingsViewCommonModuleMocks } from '../settingsViewTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function DetailNavigationBoundary(props: React.PropsWithChildren) {
    const navigation = useNavigation<NonNullable<React.ContextType<typeof NavigationContext>>>();
    // Focus belongs to navigation context, which must notify even a memoized screen.
    const focusedNavigation = React.useMemo(() => ({ ...navigation, isFocused: () => state.focused }), [navigation, state.focused]);
    return <NavigationContext.Provider value={focusedNavigation}>{props.children}</NavigationContext.Provider>;
}

const state = vi.hoisted(() => ({
    focused: true,
    connection: null as Record<string, unknown> | null,
    discoveryCandidates: [] as Record<string, unknown>[],
    localInstallations: [] as Record<string, unknown>[],
    error: null as Record<string, unknown> | null,
}));
const run = vi.hoisted(() => vi.fn());
const prompt = vi.hoisted(
    () => vi.fn(async (): Promise<string | null> => 'Custom copy'),
);
const confirm = vi.hoisted(() => vi.fn(async () => true));
const alert = vi.hoisted(() => vi.fn());
const alertAsync = vi.hoisted(() => vi.fn(async () => undefined));
const openUrl = vi.hoisted(() => vi.fn(async () => undefined));
const probeProviderConnection = vi.hoisted(() => vi.fn());
const connectedAccountProfileState = vi.hoisted(() => ({
    accounts: [] as Array<Record<string, unknown>>,
    groups: [] as Array<Record<string, unknown>>,
}));
const connectedServiceRegistryState = vi.hoisted(() => ({
    entries: [] as Array<Record<string, unknown>>,
}));
const router = vi.hoisted(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
}));
const navigationDispatch = vi.hoisted(() => vi.fn());
const navigationPreventRemove = vi.hoisted(() => ({
    enabled: false,
    callback: null as null | ((event: { data: { action: unknown } }) => void),
}));
const providerHarness = createProviderSettingsHarness();
installProviderSettingsRpcBoundary(providerHarness);
const account = createProviderSettingsAccountHarness();
let foreignServerId = '';
let restorePopoverGlobals: (() => void) | null = null;
let machines = [createMachineFixture({ id: 'machine-a', kind: 'persistent', activeAt: Date.now(), metadata: {
    host: 'mac.local', platform: 'darwin', displayName: 'Mac', happyCliVersion: 'test',
    happyHomeDir: '/Users/tester/.happy', homeDir: '/Users/tester',
} }), createMachineFixture({ id: 'machine-b', kind: 'persistent', activeAt: Date.now(), metadata: {
    host: 'linux.local', platform: 'linux', displayName: 'Linux box', happyCliVersion: 'test',
    happyHomeDir: '/home/tester/.happy', homeDir: '/home/tester',
} })];
const administrationTarget = {
    controller: {
        async setMachines(entries: ReadonlyArray<Readonly<{ machineId: string; displayName?: string; serverId?: string; serverIdentityId?: string; serverLabel?: string }>>) {
            const byServer = new Map<string, ReturnType<typeof createMachineFixture>[]>();
            byServer.set(account.serverId, []);
            if (foreignServerId) byServer.set(foreignServerId, []);
            for (const entry of entries) {
                const serverId = entry.serverId === 'server-b' ? foreignServerId : account.serverId;
                const group = byServer.get(serverId) ?? [];
                group.push(createMachineFixture({ ...machines[0], id: entry.machineId, activeAt: Date.now(),
                    metadata: { ...machines[0]!.metadata!, displayName: entry.displayName ?? entry.machineId } }));
                byServer.set(serverId, group);
            }
            for (const [serverId, rows] of byServer) await account.publishMachines(serverId, rows);
        },
        async select(machineId: string, serverIdentityId?: string) {
            await account.selectMachine(serverIdentityId === 'srv_b' ? foreignServerId : account.serverId, machineId);
        },
    },
};

installSettingsViewCommonModuleMocks({
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({
            pathname: '/settings/providers/cpx-moving', router,
            navigation: { dispatch: navigationDispatch, addListener: () => () => undefined, isFocused: () => true },
        }).module;
    },
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            Linking: { openURL: openUrl },
        });
    },
    storage: 'real',
    modal: async () => {
        const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
        return createModalModuleMock({
            spies: { prompt, confirm, alert, alertAsync },
        }).module;
    },
});

vi.mock('expo-router/build/react-navigation/native/index', async () => {
    const { createReactNavigationNativeMock } = await import('@/dev/testkit/mocks/reactNavigation');
    return { ...createReactNavigationNativeMock({
        usePreventRemove: (enabled, callback) => {
            navigationPreventRemove.enabled = enabled;
            navigationPreventRemove.callback = callback;
        },
    }), useIsFocused: () => state.focused };
});

// Legend's third-party native recycler requires platform layout/scroll geometry.
// The canonical native adapter supplies that boundary and invokes the real header/row renderers.
vi.mock('@legendapp/list/react-native', async (importOriginal) => {
    const { createCapturingLegendListMock } = await import('@/dev/testkit/mocks/legendList');
    return createCapturingLegendListMock({ original: await importOriginal<Record<string, unknown>>() }).module;
});

function connection(overrides: Record<string, unknown> = {}) {
    const base = {
        connectionId: 'pc_a', contributionKey: 'acme.plugin/acme',
        provenance: 'first_party',
        displayName: 'Acme', providerName: 'Acme', role: 'default', displayNameMode: 'automatic',
        sourceStatus: 'available', probeCapability: 'none', manualModelPolicy: 'catalog-only', icon: null,
        compatibility: [],
        grants: {
            accountEnabled: false,
            enabledMachineIds: [],
            accountState: 'absent',
            machineState: 'absent',
            effectiveState: 'absent',
        }, credential: null,
        endpoints: [], scope: 'account', authorized: false, authorizationError: null, revision: 0,
        probeObservationIdentity: null,
        runtime: { health: 'not_checked', modelCount: null, checkedAt: null, endpoints: [] },
        ...overrides,
    };
    return {
        ...base,
        grants: {
            accountEnabled: false,
            enabledMachineIds: [],
            accountState: 'absent',
            machineState: 'absent',
            effectiveState: 'absent',
            ...((overrides.grants as Record<string, unknown> | undefined) ?? {}),
        },
    };
}

/** Opens a purpose chooser's menu and chooses its one Refresh through the menu's own select contract. */
async function refreshPurposeTargets(
    screen: Awaited<ReturnType<typeof renderScreen>>,
    chooserTestID: string,
    assertRefreshed?: () => void,
): Promise<void> {
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    const menu = () => screen.findAllByType(DropdownMenu).find((node) => node.props.testID === `${chooserTestID}:menu` && node.props.open === true);
    const reloadItem = () => (menu()?.props.items as ReadonlyArray<{ id: string; loading?: boolean; testID?: string }> | undefined)
        ?.find((item) => item.testID === `${chooserTestID}:reload`);
    await withPopoverWebGlobals(async () => {
        await pressAndFlush(screen.findAllByType(Item).find((item) => item.props.testID === chooserTestID));
        await waitForHomeGovernance(() => expect(reloadItem()).toBeDefined());
        await act(async () => { menu()!.props.onSelect(reloadItem()!.id); });
        await waitForHomeGovernance(() => {
            expect(reloadItem()?.loading).toBe(false);
            assertRefreshed?.();
        });
        await act(async () => { menu()?.props.onOpenChange(false); });
    });
}

type RenderedScreen = Awaited<ReturnType<typeof renderScreen>>;

/** The header's Test action with its result line, read as one control (null result = nothing shown). */
function findTestRow(screen: RenderedScreen) {
    const button = screen.findByTestId('provider-connection-test');
    if (!button) return undefined;
    const result = findComposite(screen, 'provider-connection-probe-result', 'text');
    return {
        props: {
            onPress: button.props.onPress as (() => void) | undefined,
            loading: Boolean(button.props.loading),
            subtitle: (result?.props.text ?? null) as string | null,
        },
    };
}

/** One entry of the entity header's `⋯` menu, as a pressable row. */
function findMenuAction(screen: RenderedScreen, id: string) {
    const actions = findComposite(screen, 'provider-connection-menu', 'actions')?.props.actions as
        | Array<{ id: string; disabled?: boolean; onSelect: () => unknown }>
        | undefined;
    const action = actions?.find((entry) => entry.id === id);
    return action ? { props: { onPress: action.onSelect, disabled: Boolean(action.disabled) } } : undefined;
}

function findProviderExternalLink(
    screen: Awaited<ReturnType<typeof renderScreen>>,
    label: string,
) {
    return screen.findAllByType(HappierLink).find((node) => (
        node.props.label === label
        && typeof node.props.onPress === 'function'
    ));
}


/** The rendered component that carries `prop` for a test id (the host view under it carries none). */
function findComposite(screen: Awaited<ReturnType<typeof renderScreen>>, testID: string, prop: string) {
    return screen.findAllByTestId(testID).find((node) => node.props[prop] !== undefined) ?? null;
}

await loadSyncSingletonForTests();
// Import the actual target only after installing its genuine RPC transport boundary.
const { useProviderSettingsTarget } = await import('@/providers/hooks/targetMachine');
const [{ Item }, { ItemGroup }] = await Promise.all([
    import('@/components/ui/lists/Item'), import('@/components/ui/lists/ItemGroup'),
]);
const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');

/** Populate the genuine Account HTTP leaf for tests that write saved configuration. */
function installDetailCatalog(input: { serverId?: string; saved?: ReturnType<typeof ProviderConnectionV1Schema.parse>; machineGrants?: ReturnType<typeof ProviderConnectionsCatalogV1Schema.parse>['machineGrants'];
    catalogSource?: 'manual' | 'probe'; accountApiKeyRef?: string;
    siblingId?: string; writeReceipt?: PromiseLike<void> } = {}) {
    const view = state.connection!;
    const saved = input.saved ?? ProviderConnectionV1Schema.parse({ v: 1,
        id: view.connectionId, source: { kind: 'custom', template: buildCustomProviderTemplate({
            ...createCustomProviderDraft('openai-chat'), name: 'Acme', baseUrl: 'https://acme.test/v1',
            requiresApiKey: false, catalog: input.catalogSource ?? 'manual',
        }) }, role: 'named', displayName: view.displayName, displayNameMode: 'custom',
        revision: view.revision, createdAt: 1, updatedAt: 1 });
    state.connection = { ...view, role: saved.role, displayNameMode: saved.displayNameMode,
        contributionKey: saved.source.kind === 'contribution' ? saved.source.contributionKey : null };
    const connections = input.siblingId
        ? [saved, { ...saved, id: input.siblingId, displayName: 'Sibling' }]
        : [saved];
    return installProviderConnectionsCatalogHttpBoundary({ home: account.home,
        serverId: input.serverId ?? account.serverId,
        ...(input.writeReceipt ? { reply: mutation => {
            if (mutation.expectedRevision === 'absent') throw new Error('Expected to update the existing catalog');
            const revision = mutation.expectedRevision + 1;
            return { respondAfter: input.writeReceipt, body: { status: 'updated', revision, cursor: revision } };
        } } : {}),
        catalog: ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections,
            machineGrants: input.machineGrants ?? [],
            ...(input.accountApiKeyRef ? { secretBindingsByConnectionId: { [saved.id]: { account: { apiKey: input.accountApiKeyRef } } } } : {}),
        }) });
}

function accountCatalogWrites() {
    return account.home.requests.filter(request => request.path === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 && request.input != null);
}

async function enableDetailAccountConnection(stored: ReturnType<typeof installDetailCatalog>) {
    const [{ mutateProviderConnection }, { buildProviderConnectionEnableMutation }] = await Promise.all([
        import('@/providers/actions/client'), import('@/providers/connection/enableMutation'),
    ]);
    const result = await mutateProviderConnection({ serverId: account.serverId,
        request: buildProviderConnectionEnableMutation({ connectionId: stored.catalog.connections[0]!.id,
            enabled: true, access: 'account' }),
    });
    expect(result.status).toBe('success');
}

/** The daemon commits endpoint health before its successful probe response. */
async function publishSuccessfulProbe() {
    const observedAt = Date.now();
    state.connection = connection({ ...state.connection,
        runtime: { health: 'available', modelCount: 0, checkedAt: observedAt, endpoints: [{
            endpointTemplateId: 'openai-chat', status: 'available', activity: 'idle',
            observedAt, errorCode: null, retryAt: null,
        }] },
    });
    return { status: 'success', models: [], requestFingerprint: 'probe-request:v1:detail' };
}

function installManagedDetailCatalog() {
    const view = createProviderConnectionViewFixture(state.connection as Parameters<typeof createProviderConnectionViewFixture>[0]);
    const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    connectedServiceRegistryState.entries = [{ serviceId: 'openai-codex', service, projectedTitle: 'ChatGPT' }];
    for (const field of ['accounts', 'groups'] as const) {
        connectedAccountProfileState[field] = connectedAccountProfileState[field].map(row => ({ ...row,
            ref: { ...(row.ref as Record<string, unknown>), service } }));
    }
    const defaults = view.deployment.kind === 'managedLocal'
        ? Object.fromEntries((view.deployment.effects?.connectedAccountPurposes ?? []).map(row => [
            row.purpose === 'upstream' ? 'openai-upstream' : row.purpose, { ...row.target, service },
        ])) : undefined;
    state.connection = { ...view, contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
        deployment: view.deployment.kind === 'managedLocal' ? { ...view.deployment,
            effects: view.deployment.effects ? { ...view.deployment.effects,
                implementationIdentity: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' },
                connectedAccountPurposes: view.deployment.effects.connectedAccountPurposes.map(row => ({ ...row,
                    purpose: row.purpose === 'upstream' ? 'openai-upstream' : row.purpose,
                    service, target: { ...row.target, service } })) } : null } : view.deployment,
        managedLocalOption: view.managedLocalOption ? { ...view.managedLocalOption,
            connectedAccountPurposes: view.managedLocalOption.connectedAccountPurposes.map(row => ({ ...row,
                service, purpose: row.purpose === 'upstream' ? 'openai-upstream' : row.purpose })) } : null };
    return installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: view.connectionId,
        source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
        role: view.role, displayName: view.displayName, displayNameMode: view.displayNameMode,
        deployment: { kind: view.deployment.kind }, ...(defaults ? { purposeBindingDefaults: defaults } : {}),
        revision: view.revision, createdAt: 1, updatedAt: 1 }) });
}

/** Error pages now use the real shared state card, not a pair of Item rows. */
function presentedTitles(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const errors = screen.findAll(node => typeof node.props.testID === 'string'
        && node.props.testID.startsWith('provider-error:') && typeof node.props.title === 'string');
    return [...screen.findAllByType(Item).map(item => item.props.title),
        ...errors.flatMap(node => [node.props.title, node.props.action?.label].filter(Boolean))];
}

function findProviderRecoveryAction(screen: Awaited<ReturnType<typeof renderScreen>>, label: string) {
    return screen.findAll(node => node.props.accessibilityRole === 'button'
        && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
}

describe('ProviderConnectionDetailScreen', () => {
    afterEach(async () => { standardCleanup(); restorePopoverGlobals?.(); restorePopoverGlobals = null; await account.reset(); });
    beforeEach(async () => {
        providerHarness.reset();
        machines = machines.map(machine => createMachineFixture({ ...machine, activeAt: Date.now() }));
        state.focused = true;

        state.connection = connection();
        state.discoveryCandidates = [];
        state.localInstallations = [];
        state.error = null;
        run.mockReset();
        alert.mockReset();
        alertAsync.mockReset();
        alertAsync.mockResolvedValue(undefined);
        openUrl.mockReset();
        openUrl.mockResolvedValue(undefined);
        prompt.mockReset();
        prompt.mockResolvedValue('Custom copy');
        confirm.mockReset();
        confirm.mockResolvedValue(true);
        router.push.mockReset();
        router.replace.mockReset();
        router.back.mockReset();
        navigationDispatch.mockReset();
        navigationPreventRemove.enabled = false;
        navigationPreventRemove.callback = null;
        probeProviderConnection.mockReset();
        probeProviderConnection.mockResolvedValue({
            status: 'success', models: [], requestFingerprint: 'probe-request:v1:detail',
        });
        await account.restore({ serverIdentityId: 'srv_provider_detail', machines, waivedActions: [
            'providers.connections.update', 'providers.connections.enabled.set', 'providers.connections.delete',
            'providers.connections.duplicate', 'providers.connections.start_local',
            'providers.probe', 'providers.usage.refresh',
        ] });
        await account.selectMachine(account.serverId, 'machine-a');
        foreignServerId = await account.addHome({ name: 'Other Provider Account', serverUrl: 'https://provider-detail-foreign.test',
            serverIdentityId: 'srv_b', accountId: 'account-foreign', active: false });
        const [{ storage }, registry, { captureActiveServerAccountScopeLifetime }] = await Promise.all([
            import('@/sync/domains/state/storage'), import('@/sync/domains/connectedServices/connectedServiceRegistry'),
            import('@/sync/domains/scope/activeServerAccountScope'),
        ]);
        for (const [field, key] of [['accounts', 'connectedAccountsV4'], ['groups', 'connectedAccountGroupsV4']] as const) {
            Object.defineProperty(connectedAccountProfileState, field, {
                configurable: true, get: () => storage.getState().profile[key],
                set: value => {
                    const profile = AccountProfileSchema.parse({ ...storage.getState().profile, [key]: value });
                    storage.getState().applyProfile(profile);
                    account.home.answer(account.serverId, '/v1/account/profile', { body: profile });
                },
            });
        }
        Object.defineProperty(connectedServiceRegistryState, 'entries', {
            configurable: true, get: () => registry.getConnectedServiceRegistrySnapshot().entries,
            set: (entries: ReadonlyArray<Readonly<Record<string, unknown>>>) => {
                const descriptors = entries.map(entry => {
                    const service = entry.service as { pluginId: string; localId: string };
                    return ConnectedAccountUiProjectionEntryV1Schema.parse({
                        id: service.localId, pluginId: service.pluginId, serviceId: entry.serviceId,
                        provenance: 'external', sourceKind: 'plugin', title: entry.projectedTitle ?? entry.serviceId,
                        authentication: { defaultModeId: 'oauth', modes: [{ id: 'oauth', kind: 'oauthAuthorizationCode',
                        callbackUrl: 'http://127.0.0.1:4000/auth/callback',
                            pkce: 'required', outcomeReconciliation: 'none' }] },
                        capabilities: [], availability: { state: 'available', reason: 'installed' }, diagnostics: [],
                    });
                });
                registry.installConnectedAccountDescriptorProjection({ scopeKey: account.serverId, status: 'ready',
                    descriptors, conflicts: [], errorReason: null }, captureActiveServerAccountScopeLifetime());
            },
        });
        connectedServiceRegistryState.entries = [{
            serviceId: 'openai', service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
            projectedTitle: 'OpenAI',
        }];
        account.home.answer(account.serverId, '/v1/account/saved-secrets/resources/materials', { body: { resources: [] } });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async () => {
            if (state.error) return { status: 'error', error: state.error };
            return createProviderConnectionsDescribeFixture({
                connections: state.connection ? [state.connection as ReturnType<typeof createProviderConnectionViewFixture>] : [],
                discoveryCandidates: state.discoveryCandidates as NonNullable<Parameters<typeof createProviderConnectionsDescribeFixture>[0]>['discoveryCandidates'],
                localInstallations: state.localInstallations as NonNullable<Parameters<typeof createProviderConnectionsDescribeFixture>[0]>['localInstallations'],
            });
        });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_PROBE, async (request) => {
            const response = await probeProviderConnection(request.payload);
            return response?.status === 'success'
                ? { models: [], requestFingerprint: 'probe-request:v1:detail', ...response }
                : response;
        });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE, async (request, next) => {
            const payload = request.payload as {
                action?: string; connectionId?: string; contributionKey?: string; mode?: string;
                scope?: string; machineId?: string; endpointTemplateId?: string;
            };
            const key = payload.action === 'duplicate'
                ? `duplicate:${payload.mode}`
                : payload.action === 'update'
                    && typeof (
                        request.payload as { deployment?: { kind?: string } }
                    ).deployment?.kind === 'string'
                    ? `deployment:${(
                        request.payload as { deployment: { kind: string } }
                    ).deployment.kind}`
                : payload.action === 'startLocal'
                    ? `start:${payload.contributionKey}`
                    : payload.action === 'delete'
                        ? 'delete'
                        : payload.action === 'setEndpointOverride'
                            ? `endpoint:${payload.scope}:${payload.endpointTemplateId}`
                            : payload.action === 'setEnabled' && payload.scope === 'account'
                                ? 'enable:account'
                                : payload.action === 'setEnabled' && payload.scope === 'machine'
                                    ? `machine:${payload.machineId}`
                                    : payload.connectionId;
            return await run(payload, key) ?? await next();
        });
    });

    it('does not rerender Provider detail for an unrelated Profile publication', async () => {
        installDetailCatalog();
        let commits = 0;
        const screen = await renderReadyProviderDetail(<React.Profiler id="provider-detail" onRender={() => { commits += 1; }}>
            <ProviderConnectionDetailScreen connectionId="pc_a" />
        </React.Profiler>);
        await act(async () => {});
        const before = commits;
        const { storage } = await import('@/sync/domains/state/storage');
        await act(async () => { storage.getState().applyProfile({ ...storage.getState().profile, firstName: 'Unrelated name' }); });
        expect(commits - before).toBe(0);
        await screen.unmount();
    });

    it('shares the Home credential lookup across the clients mounted by Provider detail', async () => {
        installDetailCatalog();
        const { sync } = await import('@/sync/sync');
        // Account activation can still be catching up after its data becomes ready.
        // Finish that independent transport request before measuring the screen.
        await sync.resumeSync('changes-catch-up');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const profile = getServerProfileById(account.serverId);
        expect(profile).not.toBeNull();
        const readCredentials = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl');
        let commits = 0;
        try {
            const screen = await renderReadyProviderDetail(<React.Profiler id="provider-detail" onRender={() => { commits += 1; }}>
                <ProviderConnectionDetailScreen connectionId="pc_a" />
            </React.Profiler>);
            await act(async () => {});
            const credentials = readCredentials.mock.calls.filter(([url]) => url === profile?.serverUrl).length;
            const describes = providerHarness.state.requests.filter(request =>
                request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE).length;
            expect(credentials).toBeLessThanOrEqual(4);
            expect(commits).toBeLessThanOrEqual(7);
            expect(describes).toBe(1);
            await screen.unmount();
        } finally {
            readCredentials.mockRestore();
        }
    });

    it('shows the saved name and deleted explanation on a connection deep link without a Machine', async () => {
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connectionTombstones: [{ v: 1, id: 'pc_deleted', contributionKey: null, lastDisplayName: 'Deleted Work', deletedAt: 2 }],
        });
        await account.restore({ accountId: 'account-deleted-detail', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);

        const screen = await renderScreen(<ProviderConnectionDetailScreen connectionId="pc_deleted" />);
        await waitForHomeGovernance(() => expect(findComposite(screen, 'provider-connection-not-found', 'title')?.props.title)
            .toBe('Deleted Work'));
        expect(findComposite(screen, 'provider-connection-not-found', 'description')?.props.description)
            .toBe('settingsProviders.detail.deletedDescription');
        expect(providerHarness.state.requests).toEqual([]);
    });

    it('uses Account shown and total catalog counts in the header and Models row without a machine', async () => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_count',
            source: { kind: 'custom', template: buildCustomProviderTemplate({
                ...createCustomProviderDraft('openai-responses'), name: 'Count source',
                baseUrl: 'https://count.example/v1', requiresApiKey: false, catalog: 'manual',
            }) }, role: 'named', displayName: 'Count source', displayNameMode: 'custom',
            revision: 1, createdAt: 1, updatedAt: 1 });
        const hiddenRef = serializeModelVisibilityRefV1({ scope: 'allAgents', providerConnectionId: saved.id, modelId: 'hidden' });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [saved], manualModelsByConnectionId: { [saved.id]: [
                { id: 'shown', name: 'Shown model', addedAt: 1 }, { id: 'hidden', name: 'Hidden model', addedAt: 1 },
            ] }, modelVisibilityByRef: { [hiddenRef]: 'hidden' },
        });
        await account.restore({ accountId: 'account-counts', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-models-row')).not.toBeNull());
        const header = findComposite(screen, 'provider-connection-header', 'meta');
        expect(header?.props.meta.find((entry: { key: string }) => entry.key === 'models')?.text)
            .toBe('settingsProvidersCollection.modelsShown(shown=1,total=2)');
        const row = findComposite(screen, 'provider-connection-models-row', 'detail');
        expect(row?.props.detail).toBe('settingsProvidersCollection.modelsShownCount(count=1)');
        expect(providerHarness.state.requests).toEqual([]);
    });

    it.each([
        ['every model is shown', false],
        ['a model is hidden', true],
    ] as const)('offers Show all models on the Models page only when %s', async (_state, offered) => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_show_all',
            source: { kind: 'custom', template: buildCustomProviderTemplate({
                ...createCustomProviderDraft('openai-responses'), name: 'Show all source',
                baseUrl: 'https://show-all.example/v1', requiresApiKey: false, catalog: 'manual',
            }) }, role: 'named', displayName: 'Show all source', displayNameMode: 'custom',
            revision: 1, createdAt: 1, updatedAt: 1 });
        const hiddenRef = serializeModelVisibilityRefV1({ scope: 'allAgents', providerConnectionId: saved.id, modelId: 'second' });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [saved], manualModelsByConnectionId: { [saved.id]: [
                { id: 'first', name: 'First model', addedAt: 1 }, { id: 'second', name: 'Second model', addedAt: 1 },
            ] }, modelVisibilityByRef: offered ? { [hiddenRef]: 'hidden' } : {},
        });
        await account.restore({ accountId: `account-show-all-${offered}`, catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const { ProviderConnectionModelsScreen } = await import('./models/ProviderConnectionModelsScreen');
        const screen = await renderScreen(<ProviderConnectionModelsScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-model-manager.summary')).not.toBeNull());
        expect(screen.findByTestId('provider-model-manager.show-all') !== null).toBe(offered);
    });

    it('offers Show in model picker for a connected built-in provider, which is no longer listed as available', async () => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_deepseek',
            source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
            role: 'default', displayName: 'DeepSeek', displayNameMode: 'automatic',
            revision: 1, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        await account.restore({ accountId: 'account-picker-kind', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-models-row')).not.toBeNull());
        // A direct (frontier) provider's models show by default (D8).
        expect(screen.findByTestId('provider-connection-picker-visibility')).not.toBeNull();
    });

    it('does not attach the Models editor catalog subscription on Detail open', async () => {
        installDetailCatalog();
        const catalog = await import('@/sync/store/settings/providerCatalogSnapshot');
        const subscribe = vi.spyOn(catalog, 'subscribeProviderCatalogSnapshots');
        try {
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await act(async () => {});
            expect(subscribe).toHaveBeenCalledTimes(3);
            await screen.unmount();
        } finally {
            subscribe.mockRestore();
        }
    });

    it('leaves out a model count nobody has read yet, instead of saying the Provider has none', async () => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_unread',
            source: { kind: 'custom', template: buildCustomProviderTemplate({
                ...createCustomProviderDraft('openai-chat'), name: 'Unread source', baseUrl: 'https://unread.example/v1', requiresApiKey: false,
            }) }, role: 'named', displayName: 'Unread source', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        await account.restore({ accountId: 'account-unread-models', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-models-row')).not.toBeNull());
        const header = findComposite(screen, 'provider-connection-header', 'meta');
        expect(header?.props.meta.map((entry: { key: string }) => entry.key)).not.toContain('models');
    });

    it('shows an Account-enabled, untested connection as unverified in the header without a machine', async () => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_on',
            source: { kind: 'custom', template: buildCustomProviderTemplate({
                ...createCustomProviderDraft('openai-responses'), name: 'On source',
                baseUrl: 'https://on.example/v1', requiresApiKey: false, catalog: 'manual',
            }) }, role: 'named', displayName: 'On source', displayNameMode: 'custom',
            revision: 0, createdAt: 1, updatedAt: 1 });
        let catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        // Switch it on through the Account action owner, the same write the Connect flow makes.
        const execute = createAccountProviderActionExecuteV1({
            assertCurrent() {}, now: () => 10,
            readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
            readDefinitions: async () => [],
            writeCatalog: async (input) => { catalog = input.catalog; return { status: 'updated' }; },
        });
        expect(await execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
            action: 'setEnabled', connectionId: saved.id, scope: 'account', enabled: true,
        }), {})).toMatchObject({ ok: true });
        await account.restore({ accountId: 'account-enabled-header', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')).not.toBeNull());
        expect(screen.findByTestId('provider-connection-enabled')?.props.value).toBe(true);
        // Enabled configuration does not attest credential health.
        const header = findComposite(screen, 'provider-connection-header', 'meta');
        expect(header?.props.meta.map((entry: { key: string }) => entry.key)).toContain('status');
    });

    it.each([
        ['running', 'success'], ['idle', 'not_supported'], ['not_checked', 'success'], ['running', 'error'],
    ] as const)('reads %s gateway custody and reports the hub Test %s outcome', async (status, outcome) => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'machine', machineId: 'machine-b' },
            ...(status === 'not_checked' ? { purposeBindingDefaults: { 'openai-upstream': {
                kind: 'account', account: { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'work' },
            } } } : {}),
            revision: 3, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        // A new Account lifetime admits this synthetic revision-1 fixture; replaying
        // version 1 in the prior Account correctly retains its already-loaded rows.
        await account.restore({ accountId: `account-gateway-${status}`, catalog, machines,
            waivedActions: ['providers.connections.update'] });
        // This detail belongs to one Home, not the foreign Home also saved by the suite.
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        const target = await renderHook(() => useProviderSettingsTarget());
        expect(target.getCurrent()).toMatchObject({
            machineId: 'machine-a', serverId: account.serverId, selectedTargetServerMatchesActiveAccount: true,
            machineRows: [expect.objectContaining({ online: true,
                target: expect.objectContaining({ machineId: 'machine-a' }) })],
        });
        expect(target.getCurrent().resolveCurrentTarget()).toEqual({ machineId: 'machine-a', serverId: account.serverId });
        await target.unmount();
        const view = createProviderConnectionViewFixture({ connectionId: saved.id, contributionKey: saved.source.kind === 'contribution' ? saved.source.contributionKey : null,
            revision: saved.revision,
            displayName: saved.displayName, displayNameMode: saved.displayNameMode, role: saved.role,
            probeObservationIdentity: ProviderProbeObservationIdentityV1Schema.parse('probe-observation:v1:gateway-custody'),
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null },
            gatewayPlacement: saved.gatewayPlacement,
            // On for the Account, so also on the machine inspected by this page; it runs on its hub.
            grants: { accountEnabled: true, enabledMachineIds: ['machine-b'], accountState: 'valid',
                machineState: 'absent', effectiveState: 'absent' },
            managedLocalOption: { targetMachineId: 'machine-a', connectedAccountPurposes: [{ purpose: 'upstream',
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' }, required: false }] },
            runtime: { health: 'not_checked', modelCount: 3, checkedAt: null, endpoints: [],
                gateway: { status: 'not_checked', reachability: 'not_checked' } },
        });
        state.connection = view;
        const stored = installDetailCatalog({ saved });
        let currentView = view;
        let hubStatus: 'running' | 'idle' | 'not_checked' = status;
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async request => createProviderConnectionsDescribeFixture({
            connections: [{ ...currentView, runtime: { ...currentView.runtime,
                ...(request.machineId === 'machine-b' && status !== 'not_checked'
                    ? { health: currentView.runtime.health === 'not_checked' ? 'available' : currentView.runtime.health,
                        checkedAt: currentView.runtime.checkedAt ?? 1 } : {}), gateway: {
                status: request.machineId === 'machine-b' ? hubStatus : 'not_checked', reachability: 'not_checked',
            } } }],
        }));
        const detail = () => <DetailNavigationBoundary>
            <ProviderConnectionDetailScreen connectionId={saved.id} />
        </DetailNavigationBoundary>;
        const screen = await renderReadyProviderDetail(detail());
        await waitForHomeGovernance(() => {
            const snapshot = {
                header: findComposite(screen, 'provider-connection-header', 'meta')?.props.meta,
                missing: screen.findByTestId('provider-connection-not-found') !== null,
                errors: presentedTitles(screen),
                rpc: providerHarness.state.requests.map(request => ({ method: request.method, machineId: request.machineId })),
            };
            expect(snapshot, JSON.stringify(snapshot)).toMatchObject({ header: expect.any(Array) });
        });
        // The header changes the selected scope. Placement and the ⋯ menu have separate jobs.
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')).not.toBeNull());
        expect(findMenuAction(screen, 'gatewayEnabled')).toBeUndefined();
        // The ⋯ menu speaks about a gateway: no Provider duplicate/custom-copy items, and removal names the gateway.
        // The menu settles once the gateway's declarations arrive; until then it is a Provider's menu.
        await waitForHomeGovernance(() => expect(((findComposite(screen, 'provider-connection-menu', 'actions')?.props.actions ?? []) as Array<{ id: string }>)
            .map(action => action.id)).not.toEqual(expect.arrayContaining(['duplicate'])));
        const gatewayMenu = (findComposite(screen, 'provider-connection-menu', 'actions')?.props.actions ?? []) as Array<{ id: string; title: string }>;
        expect(gatewayMenu.map(action => action.id)).not.toEqual(expect.arrayContaining(['duplicate']));
        expect(gatewayMenu.map(action => action.id)).not.toEqual(expect.arrayContaining(['duplicateAsCustom']));
        expect(gatewayMenu.find(action => action.id === 'delete')?.title).toBe('settingsProvidersCollection.gateway.removeGateway');
        // "Experimental" is said once, by the Details section's What to know row, not by a header pill.
        expect(screen.findByTestId('provider-connection-experimental')).toBeNull();
        expect(screen.findAll(node => typeof node.props.testID === 'string'
            && node.props.testID.startsWith('settings.providers.administration.target'))).toHaveLength(0);
        const controls = screen.findAll(node => typeof node.props.onChangePlacement === 'function'
            && typeof node.props.onChangeHelperModels === 'function')[0];
        expect(controls?.props.placement).toEqual(saved.gatewayPlacement);
        // Connecting an upstream keeps the managed gateway and its unfinished settings in place.
        const { Modal } = await import('@/modal');
        vi.mocked(Modal.show).mockClear();
        await act(async () => { controls!.props.onConnectService('happier.agent.codex/openai-codex'); });
        expect(Modal.show).toHaveBeenLastCalledWith(expect.objectContaining({ props: expect.objectContaining({
            request: { intent: 'link', scope: { serverId: resolveServerProfileScopeIdForIdentifier(account.serverId), accountId: `account-gateway-${status}` },
                service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } },
        }) }));
        vi.mocked(Modal.show).mock.calls.at(-1)?.[0].onRequestClose?.();
        await flushHookEffects();
        expect(screen.findByTestId('provider-connection-enabled')?.props).toMatchObject({
            value: true, accessibilityLabel: 'settings.account',
        });
        await waitForHomeGovernance(() => expect(providerHarness.state.requests.some(request =>
            request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE
            && request.machineId === 'machine-b')).toBe(true));
        await waitForHomeGovernance(() => {
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
            expect(meta?.find(row => row.key === 'gateway-status')?.text).toBe(status === 'running'
                ? 'settingsProvidersCollection.gateway.statusRunningOn(machine=Linux box)'
                : status === 'idle' ? 'settingsProvidersCollection.gateway.statusIdle'
                : 'connectedServicesCollection.railGatewayServes(services=ChatGPT)');
        });
        // A gateway's identity line is its live custody (lab GW1 "Running on <machine>", GW1p "Idle"):
        // no engine name, and its model count stays on the Models row.
        expect((findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string }>)
            .map(row => row.key)).toEqual(status === 'not_checked' ? ['gateway-status'] : ['gateway-status', 'gateway-probe']);
        if (status === 'running' && outcome === 'success') {
            restorePopoverGlobals = withPopoverWebGlobals();
            const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
            await screen.pressByTestIdAsync('provider-gateway-computer');
            const placementMenu = () => screen.findAllByType(DropdownMenu).find(node => node.props.itemTrigger?.itemProps?.testID
                === 'provider-gateway-computer');
            await waitForHomeGovernance(() => expect(placementMenu()?.props.items).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: 'machine-a', title: 'Mac' }),
                expect.objectContaining({ id: 'machine-b', title: 'Linux box' }),
            ])));
            await act(async () => { placementMenu()?.props.onOpenChange?.(false); });
        }
        // Test is a header action on a gateway and runs on its saved placement (machine-b), not on the
        // page's inspection machine (machine-a).
        const { useProviderConnections } = await import('@/providers/hooks/useProviderConnections');
        const hubReader = outcome === 'error' ? await renderHook(() => useProviderConnections({ enabled: true,
            machineId: 'machine-b', serverId: account.serverId, connectionId: saved.id })) : null;
        if (hubReader) await waitForHomeGovernance(() => expect(hubReader.getCurrent().data?.connections[0]?.runtime.health)
            .toBe('available'));
        const probesBefore = providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_PROBE).length;
        if (outcome === 'not_supported') probeProviderConnection.mockResolvedValueOnce({ status: 'not_supported' });
        if (outcome === 'error') probeProviderConnection.mockImplementationOnce(async () => {
            currentView = { ...currentView, runtime: { ...currentView.runtime, health: 'unreachable', checkedAt: 2 } };
            return { status: 'error', error: createProviderErrorV1('provider_endpoint_unreachable') };
        });
        await pressAndFlush(findTestRow(screen));
        const probes = providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_PROBE);
        expect(probes.slice(probesBefore).map(request => request.machineId)).toEqual(['machine-b']);
        await waitForHomeGovernance(() => {
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
            const result = meta.find(row => row.key === 'gateway-probe')?.text;
            expect(result).toContain(outcome === 'error' ? 'settingsProviders.errors.unreachableDescription'
                : outcome === 'not_supported' ? 'settingsProviders.detail.testNotSupported'
                : status === 'not_checked' ? 'settingsProviders.detail.testSucceeded' : 'settingsProviders.status.available');
            expect(findTestRow(screen)?.props.loading).toBe(false);
        });
        if (hubReader) await waitForHomeGovernance(() => expect(hubReader.getCurrent().data?.connections[0]?.runtime.health)
            .toBe('unreachable'));
        expect(screen.findAll(node => typeof node.props.onChangePlacement === 'function'
            && typeof node.props.onChangeHelperModels === 'function')[0]?.props.reachability).toBe('not_checked');
        if (status === 'running') {
            // A display-only Account write retains the Machine's checked facts
            // (df1130f827); the next presentation reacquires the chosen hub.
            account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
                select: input => {
                    const mutation = ProviderConnectionsRowMutationV1Schema.parse(input);
                    expect(mutation.expectedRevision).toBe(stored.revision);
                    if (mutation.content?.t !== 'plain') throw new Error('Expected Account gateway write');
                    const renamed = mutation.content.v.connections[0]!;
                    currentView = { ...view, displayName: renamed.displayName, revision: renamed.revision,
                        runtime: { ...view.runtime, checkedAt: 2 } };
                    hubStatus = 'idle';
                    account.home.answer(account.serverId, `GET ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
                        body: { status: 'present', revision: stored.revision + 1, content: mutation.content },
                    });
                    return { body: { status: 'updated', revision: stored.revision + 1, cursor: stored.revision + 1 } };
                },
            });
            const nameField = () => findComposite(screen, 'provider-connection-name', 'onChangeText');
            expect(nameField()?.props.value).toBe(saved.displayName);
            await act(async () => { nameField()?.props.onChangeText('Renamed subscriptions'); });
            await act(async () => { nameField()?.props.onSubmitEditing(); });
            await waitForHomeGovernance(() => {
                const snapshot = { title: findComposite(screen, 'provider-connection-header', 'title')?.props.title,
                    errors: presentedTitles(screen), name: nameField()?.props,
                    rpc: providerHarness.state.requests.map(request => ({ method: request.method, machineId: request.machineId })) };
                expect(snapshot, JSON.stringify(snapshot)).toMatchObject({ title: 'Renamed subscriptions' });
            });
            const retainedMeta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
            expect(retainedMeta.find(row => row.key === 'gateway-status')?.text)
                .toBe('settingsProvidersCollection.gateway.statusRunningOn(machine=Linux box)');
            state.focused = false;
            await screen.update(detail());
            state.focused = true;
            await screen.update(detail());
            await flushHookEffects();
            const warmMeta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
            expect(warmMeta.find(row => row.key === 'gateway-status')?.text)
                .toBe('settingsProvidersCollection.gateway.statusRunningOn(machine=Linux box)');
            await screen.unmount();
            const reopened = await renderReadyProviderDetail(detail());
            await waitForHomeGovernance(() => {
                const refreshedMeta = findComposite(reopened, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
                expect(refreshedMeta.find(row => row.key === 'gateway-status')?.text).toBe('settingsProvidersCollection.gateway.statusIdle');
            });
        }
    });

    it.each(['account', 'machine'] as const)('restores only the %s gateway grant when all grants are off', async scope => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'sessionMachine' },
            revision: 3, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        await account.restore({ accountId: `account-gateway-restore-${scope}`, catalog, machines,
            waivedActions: ['providers.connections.enabled.set'] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        state.connection = createProviderConnectionViewFixture({ connectionId: saved.id,
            contributionKey: saved.source.kind === 'contribution' ? saved.source.contributionKey : null,
            revision: saved.revision, displayName: saved.displayName, displayNameMode: saved.displayNameMode, role: saved.role,
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null },
            gatewayPlacement: saved.gatewayPlacement,
            grants: { accountEnabled: false, enabledMachineIds: [], accountState: 'absent',
                machineState: 'absent', effectiveState: 'absent' },
            managedLocalOption: { targetMachineId: 'machine-a', connectedAccountPurposes: [{ purpose: 'upstream',
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' }, required: false }] },
            authorizationError: createProviderErrorV1('provider_not_enabled_on_machine', { connectionId: saved.id, machineId: 'machine-a' }),
            runtime: { health: 'available', modelCount: 3, checkedAt: 1, endpoints: [],
                gateway: { status: 'idle', reachability: 'not_checked' } },
        });
        const stored = installDetailCatalog({ saved });
        const screen = await renderReadyProviderDetail(<DetailNavigationBoundary>
            <ProviderConnectionDetailScreen connectionId={saved.id} />
        </DetailNavigationBoundary>);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props.value).toBe(false));
        // Off is said once, in the header, beside its one switch; idle needs the gateway on.
        const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>;
        expect(meta.map(row => [row.key, row.text])).toEqual([['gateway-status', 'settingsProvidersCollection.gateway.statusOff']]);
        // No recovery banner for an intentionally absent grant. The individual grants are in Advanced.
        expect(screen.findAll(node => typeof node.props.enableOnMachine === 'function')).toHaveLength(0);
        expect(screen.findByTestId('provider-connection-account-access')).toBeNull();
        // Test is unavailable until the gateway is on.
        expect(screen.findByTestId('provider-connection-test')?.props.disabled).toBe(true);

        expect(screen.findByTestId('provider-connection-advanced')).not.toBeNull();
        await openAdvanced(screen);
        const grantTitle = scope === 'account' ? 'settings.account' : 'Mac';
        const grantSwitch = () => screen.findAllByType(Item)
            .find(item => item.props.title === grantTitle)?.props.rightElement?.props;
        await waitForHomeGovernance(() => expect(grantSwitch()).toMatchObject({ value: false, onValueChange: expect.any(Function) }));
        await act(async () => { grantSwitch()?.onValueChange(true); });

        if (scope === 'account') {
            await waitForHomeGovernance(() => expect(stored.catalog.accountGrants).toEqual([expect.objectContaining({ connectionId: saved.id })]));
            expect(stored.catalog.machineGrants).toEqual([]);
            expect(run).not.toHaveBeenCalled();
        } else {
            await waitForHomeGovernance(() => expect(run.mock.calls).toEqual([[
                expect.objectContaining({ action: 'setEnabled', scope: 'machine', machineId: 'machine-a', enabled: true }),
                'machine:machine-a',
            ]]));
            expect(stored.catalog.accountGrants).toEqual([]);
            expect(stored.writes).toBe(0);
        }
    });

    it.each(['acquiring', 'enrolled guest'] as const)('enables from the gateway header after Home can address the %s Machine', async availability => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'machine', machineId: 'machine-b' },
            revision: 3, createdAt: 1, updatedAt: 1 });
        let catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        expect(await createAccountProviderActionExecuteV1({ assertCurrent() {}, now: () => 10,
            readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
            readDefinitions: async () => readAccountProviderDeclarations({ kind: 'account' }),
            writeCatalog: async (input) => { catalog = input.catalog; return { status: 'updated' }; },
        })(parseProviderActionRequestV1('providers.connections.enabled.set', { action: 'setEnabled', connectionId: saved.id,
            scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
        catalog = { ...catalog, accountGrants: [], machineGrants: [{ ...catalog.accountGrants[0]!, machineId: 'machine-b',
            endpointSetFingerprint: 'gateway-endpoints' }] };
        const accountId = 'account-gateway-half-on';
        const serverIdentityId = 'srv_provider_detail';
        const guest = availability === 'enrolled guest';
        const initialMachines = machines.map(machine => machine.id !== 'machine-a' ? machine
            : guest ? { ...machine, installationId: 'guest-installation', managedMachineRef: { homeId: serverIdentityId, managedId: 'managed-guest' },
                metadata: { ...machine.metadata!, adminAccess: { version: 1, mode: 'none' } as const } }
                : { ...machine, presenceProtocolVersion: 1 as const, active: false, activeAt: 1 });
        await account.restore({ accountId, catalog, machines: initialMachines, serverIdentityId, currentAccount: true,
            waivedActions: ['providers.connections.enabled.set'] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        if (guest) recordMachineRequestFailed({ serverId: account.serverId, accountId, machineId: 'machine-a' });
        // On for another Machine alone: the header turns it on for the selected one alone.
        state.connection = createProviderConnectionViewFixture({ connectionId: saved.id,
            contributionKey: saved.source.kind === 'contribution' ? saved.source.contributionKey : null,
            revision: saved.revision, displayName: saved.displayName, displayNameMode: saved.displayNameMode, role: saved.role,
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null },
            gatewayPlacement: saved.gatewayPlacement,
            grants: { accountEnabled: false, enabledMachineIds: ['machine-b'], accountState: 'absent',
                machineState: 'absent', effectiveState: 'absent' },
            managedLocalOption: { targetMachineId: 'machine-a', connectedAccountPurposes: [{ purpose: 'upstream',
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' }, required: false }] },
            authorizationError: createProviderErrorV1('provider_not_enabled_on_machine', { connectionId: saved.id, machineId: 'machine-a' }),
            runtime: { health: 'available', modelCount: 3, checkedAt: 1, endpoints: [],
                gateway: { status: 'idle', reachability: 'not_checked' } },
        });
        installDetailCatalog({ saved, machineGrants: catalog.machineGrants });
        const actionId = 'providers.connections.enabled.set';
        const actionPath = `/v1/actions/${actionId}`;
        if (guest) {
            account.home.answer(account.serverId, `${actionPath}/execution-authorization`, { select: body => {
                const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'guest-grant-root', binding: {
                    accountId, authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId,
                    machineId: 'machine-a', installationId: 'guest-installation', custodianAccountId: accountId,
                    accountEncryptionMode: 'plain', actionId, requestId: envelope.requestId,
                    target: envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                } }) };
            } });
            account.home.answer(account.serverId, actionPath, { select: body => {
                const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true,
                    result: { status: 'success', action: 'setEnabled', connection: state.connection } } } };
            } });
        }
        const screen = await renderReadyProviderDetail(<DetailNavigationBoundary>
            <ProviderConnectionDetailScreen connectionId={saved.id} />
        </DetailNavigationBoundary>);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props.accessibilityLabel)
            .toBe('settingsProvidersCollection.onMachine(machine=Mac)'));
        if (!guest) {
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props).toMatchObject({
                value: false, disabled: true,
            }));
            expect(findComposite(screen, 'provider-connection-enabled', 'busy')?.props.busy).toBe(true);
            expect(run).not.toHaveBeenCalled();
            await act(async () => { await account.publishMachines(account.serverId, machines); });
        }
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props.disabled).toBe(false));
        expect(screen.findByTestId('provider-connection-enabled')?.props.value).toBe(false);
        expect(screen.findAll(node => typeof node.props.enableOnMachine === 'function')).toHaveLength(0);
        // The saved hub is machine-b. The header grants only the selected machine-a.
        await act(async () => { await screen.findByTestId('provider-connection-enabled')?.props.onValueChange(true); });
        const enable = { action: 'setEnabled', scope: 'machine', machineId: 'machine-a', enabled: true };
        if (guest) {
            await waitForHomeGovernance(() => expect(account.home.requestsFor(`${actionPath}/execution-authorization`)).toHaveLength(1));
            await waitForHomeGovernance(() => expect(account.home.requestsFor(actionPath)).toEqual([expect.objectContaining({
                input: expect.objectContaining({ envelope: expect.objectContaining({ input: expect.objectContaining(enable) }) }),
            })]));
            expect(run).not.toHaveBeenCalled();
        } else {
            await waitForHomeGovernance(() => expect(run).toHaveBeenCalledWith(expect.objectContaining(enable), 'machine:machine-a'));
        }
    });

    // The Account's yes holds on every one of the person's own Machines, so there its switch is the Account's.
    it.each([['machine-a', false, ['machine-a', 'machine-b']], ['machine-a', false, ['machine-a']],
        ['machine-a', true, ['machine-a', 'machine-b']], ['machine-a', true, []], [null, true, ['machine-a', 'machine-b']]] as const)(
        'turns a gateway off with the displayed scope and on again for the same (selected %s, on for the Account: %s, on %j)', async (selectedMachineId, accountOn, onMachines) => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const connectionId = 'pc_gateway';
        let catalog = ProviderConnectionsCatalogV1Schema.parse({
            ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [{
                v: 1, id: connectionId, source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
                role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
                deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'machine', machineId: 'machine-b' },
                revision: 3, createdAt: 1, updatedAt: 1,
            }],
            machineGrants: onMachines.map(machineId => ({
                v: 1, connectionId, machineId, endpointSetFingerprint: 'gateway-endpoints',
                connectionSecurityFingerprint: 'machine-security', confirmedAt: 1,
            })),
        });
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        const execute = createAccountProviderActionExecuteV1({
            assertCurrent() {}, now: () => 10,
            readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
            readDefinitions: async () => readAccountProviderDeclarations({ kind: 'account' }),
            writeCatalog: async (input) => { catalog = input.catalog; return { status: 'updated' }; },
        });
        if (accountOn) expect(await execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
            action: 'setEnabled', connectionId, scope: 'account', enabled: true,
        }), {})).toMatchObject({ ok: true });
        const accountId = `account-gateway-off-${selectedMachineId}-${accountOn}-${onMachines.length}`;
        await account.restore({ accountId, catalog, machines: selectedMachineId ? machines.map(machine => ({ ...machine, access: {
            custodian: { accountId, displayName: 'Owner' }, role: 'manage' as const, resourceMode: 'plain' as const, accessState: 'ready' as const } })) : [], waivedActions: ['providers.connections.enabled.set'] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, selectedMachineId);
        const stored = installProviderConnectionsCatalogHttpBoundary({ home: account.home, serverId: account.serverId, catalog });
        const saved = catalog.connections[0]!;
        state.connection = createProviderConnectionViewFixture({ connectionId, contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
            revision: saved.revision, displayName: saved.displayName, displayNameMode: saved.displayNameMode, role: saved.role,
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-b', effects: null },
            gatewayPlacement: saved.gatewayPlacement,
            grants: { accountEnabled: accountOn, enabledMachineIds: [...onMachines], accountState: accountOn ? 'valid' : 'absent',
                machineState: onMachines.length > 0 ? 'valid' : 'absent', effectiveState: 'valid' },
        });
        const status = () => (findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as Array<{ key: string; text: string }>)
            .find(row => row.key === 'gateway-status')?.text;
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={connectionId} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props.value).toBe(true));
        expect(screen.findByTestId('provider-connection-enabled')?.props.accessibilityLabel).toBe(accountOn
            ? 'settings.account' : 'settingsProvidersCollection.onMachine(machine=Mac)');
        expect(status()).not.toBe('settingsProvidersCollection.gateway.statusOff');
        if (accountOn && selectedMachineId) {
            await openAdvanced(screen);
            await waitForHomeGovernance(() => {
                const row = screen.findAllByType(Item).find(item => item.props.title === 'Mac');
                expect(row?.props).toMatchObject({ detail: 'settingsProviders.detail.onForAllMachines' });
                expect(row?.props.rightElement).toBeUndefined();
            });
        }
        const turnOff = async () => { await act(async () => { screen.findByTestId('provider-connection-enabled')?.props.onValueChange(false); }); };

        if (accountOn) {
            confirm.mockResolvedValueOnce(false);
            await turnOff();
            expect(confirm).toHaveBeenCalledExactlyOnceWith('settingsProvidersCollection.turnOffAccountScope(count=' + onMachines.length + ')', undefined,
                expect.objectContaining({ destructive: true }));
            expect(stored.writes).toBe(0);
            confirm.mockClear();
        }

        const left = accountOn ? [] : onMachines.filter(id => id !== selectedMachineId);
        state.connection = { ...state.connection!, grants: { accountEnabled: false, enabledMachineIds: left, accountState: 'absent',
            machineState: 'absent', effectiveState: 'absent' } };
        await turnOff();

        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.catalog.accountGrants).toEqual([]);
        expect(stored.catalog.machineGrants).toEqual(!accountOn
            ? catalog.machineGrants.filter(grant => grant.machineId !== selectedMachineId) : []);
        expect(confirm).toHaveBeenCalledTimes(accountOn ? 1 : 0);

        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')?.props).toMatchObject({ value: false, disabled: false }));
        await waitForHomeGovernance(() => expect(status() === 'settingsProvidersCollection.gateway.statusOff').toBe(left.length === 0));
        expect(screen.findByTestId('provider-connection-enabled')?.props.accessibilityLabel).toBe(accountOn
            ? 'settings.account' : 'settingsProvidersCollection.onMachine(machine=Mac)');
        await act(async () => { screen.findByTestId('provider-connection-enabled')?.props.onValueChange(true); });
        if (accountOn) {
            await waitForHomeGovernance(() => expect(stored.catalog.accountGrants).toEqual([expect.objectContaining({ connectionId })]));
            expect(run).not.toHaveBeenCalled();
        } else {
            await waitForHomeGovernance(() => expect(run).toHaveBeenCalledWith(
                expect.objectContaining({ action: 'setEnabled', scope: 'machine', machineId: 'machine-a', enabled: true }), 'machine:machine-a'));
            expect(stored.catalog.accountGrants).toEqual([]);
        }
    });

    it("says why a gateway can't run on somebody else's Machine and offers no switch there", async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, revision: 3, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        await account.restore({ accountId: 'account-gateway-elsewhere', catalog, machines });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        state.connection = createProviderConnectionViewFixture({ connectionId: saved.id,
            contributionKey: 'happier.provider.cliproxyapi/cliproxyapi', revision: saved.revision, displayName: saved.displayName,
            displayNameMode: saved.displayNameMode, role: saved.role,
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null },
            grants: { accountEnabled: false, enabledMachineIds: [], accountState: 'absent', machineState: 'absent', effectiveState: 'absent' },
            authorizationError: createProviderErrorV1('provider_own_machine_required', { connectionId: saved.id, machineId: 'machine-a' }) });
        installDetailCatalog({ saved });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        const reason = 'settingsProviders.errors.ownMachineRequiredDescription';
        await waitForHomeGovernance(() => {
            const row = screen.findAllByType(Item).find(item => item.props.title === 'Mac');
            expect(row?.props.subtitle).toBe(reason);
            expect(row?.props.rightElement).toBeUndefined();
        });
        expect(screen.findByTestId('provider-connection-enabled')).toBeNull();
        expect(screen.findAll(node => node.props.diagnosticCode === 'provider_own_machine_required')[0]?.props)
            .toMatchObject({ reason });
        expect(screen.findByTestId('provider-error-action:provider_own_machine_required')).toBeNull();
    });

    it('explains why a Restricted Machine cannot check the saved connection', async () => {
        const template = buildCustomProviderTemplate({
            ...createCustomProviderDraft('openai-chat'), name: 'Acme', baseUrl: 'https://acme.test/v1',
            requiresApiKey: false, catalog: 'manual',
        });
        const saved = ProviderConnectionV1Schema.parse({
            v: 1, id: 'pc_a', source: { kind: 'custom', template }, role: 'named',
            displayName: 'Acme', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
            endpointOverridesByMachineId: {
                'machine-b': [{ endpointTemplateId: template.endpointTemplates[0]!.id, baseUrl: 'http://127.0.0.1:8080/v1' }],
            },
        });
        const stored = installDetailCatalog({ saved });
        const refusal = refuseActionOnSessionWithoutRequesterSignInV1();
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async ({ machineId }) => (
            machineId === 'machine-b' ? {
                status: 'error',
                error: createProviderErrorV1('agent_error', {
                    connectionId: saved.id, machineId, failureCause: refusal.failureCause,
                }),
            } : createProviderConnectionsDescribeFixture({
                connections: [DaemonProviderConnectionViewV1Schema.parse(state.connection)],
            })
        ));
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await openAdvanced(screen);
        const machineRow = (title: string) => screen.findAllByType(Item).find(item => item.props.title === title);
        await waitForHomeGovernance(() => expect(machineRow('Linux box')?.props.onPress).toBeTypeOf('function'));
        await pressAndFlush(machineRow('Linux box'));

        const errorCard = () => screen.findAllByType(ItemGroup)
            .find(group => group.props.title === 'settingsProviders.detail.machinesTitle')
            ?.findAll(node => node.props.testID === 'provider-error:agent_error' && node.props.diagnosticCode)[0];
        await waitForHomeGovernance(() => expect(errorCard()?.props.diagnosticCode).toBe(refusal.errorCode));
        expect(errorCard()?.props.reason).toBe('settingsProviders.errors.restrictedMachineSavedConnectionDescription');

        await pressAndFlush(machineRow('Mac'));
        await waitForHomeGovernance(() => expect(machineRow('Mac')?.props.subtitle)
            .toBe('settingsProviders.detail.currentMachine'));
        expect(errorCard()).toBeUndefined();
        expect(stored.writes).toBe(0);
    });

    it('says a public address works on every machine, also where it was enabled for one machine', async () => {
        const template = buildCustomProviderTemplate({
            ...createCustomProviderDraft('openai-chat'), name: 'Acme', baseUrl: 'https://acme.test/v1',
            requiresApiKey: false, catalog: 'manual',
        });
        const saved = ProviderConnectionV1Schema.parse({
            v: 1, id: 'pc_a', source: { kind: 'custom', template }, role: 'named',
            displayName: 'Acme', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
        });
        // A computer somebody shares answers with its own scope: its consent counts there alone.
        state.connection = connection({ scope: 'machine', revision: saved.revision,
            endpoints: [{ endpointTemplateId: template.endpointTemplates[0]!.id, protocol: 'openai-chat',
                baseUrl: 'https://acme.test/v1', effectiveSource: 'template' }],
            grants: { enabledMachineIds: ['machine-a'], machineState: 'valid', effectiveState: 'valid' } });
        installDetailCatalog({ saved });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        const descriptions = screen.findAllByType(ItemGroup).map(group => group.props.description);
        expect(descriptions).toContain('settingsProvidersCollection.connectionDescription');
        expect(descriptions).not.toContain('settingsProvidersCollection.connectionLocalDescription');
    });

    it('can restore the Machine grant for a saved Machine endpoint after all grants are off', async () => {
        const template = buildCustomProviderTemplate({
            ...createCustomProviderDraft('openai-chat'), name: 'Acme', baseUrl: 'https://acme.test/v1',
            requiresApiKey: false, catalog: 'manual',
        });
        const saved = ProviderConnectionV1Schema.parse({
            v: 1, id: 'pc_a', source: { kind: 'custom', template }, role: 'named',
            displayName: 'Acme', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
            endpointOverridesByMachineId: {
                'machine-a': [{ endpointTemplateId: template.endpointTemplates[0]!.id, baseUrl: 'http://127.0.0.1:8080/v1' }],
            },
        });
        // A machine with its own address always answers with its own scope.
        state.connection = connection({ scope: 'machine', revision: saved.revision,
            endpoints: [{ endpointTemplateId: template.endpointTemplates[0]!.id, protocol: 'openai-chat',
                baseUrl: 'http://127.0.0.1:8080/v1', effectiveSource: 'machineOverride' }],
            grants: { accountEnabled: false, enabledMachineIds: [], accountState: 'absent',
                machineState: 'absent', effectiveState: 'absent' } });
        const stored = installDetailCatalog({ saved });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        // A local address answers only where it can be reached, so the page doesn't promise every machine.
        expect(screen.findAllByType(ItemGroup).map(group => group.props.description))
            .toContain('settingsProvidersCollection.connectionLocalDescription');
        await openAdvanced(screen);
        const machineSwitch = () => screen.findAllByType(Item)
            .find(item => item.props.title === 'Mac')?.props.rightElement?.props;
        await waitForHomeGovernance(() => expect(machineSwitch()).toMatchObject({ value: false, disabled: false }));
        await act(async () => { machineSwitch()?.onValueChange(true); });

        await waitForHomeGovernance(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({
            action: 'setEnabled', scope: 'machine', connectionId: saved.id, machineId: 'machine-a', enabled: true,
        }), 'machine:machine-a'));
        expect(stored.catalog.accountGrants).toEqual([]);
        expect(stored.writes).toBe(0);
    });

    it.each(['none', 'offline'] as const)('edits gateway placement and helper pins through the Account writer with %s machine availability', async availability => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'machine', machineId: 'machine-b' }, revision: 3, createdAt: 1, updatedAt: 1 });
        let catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] });
        // On for single computers only: the person's own and a friend's, each for the gateway's present place.
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        expect(await createAccountProviderActionExecuteV1({ assertCurrent() {}, now: () => 10,
            readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
            readDefinitions: async () => readAccountProviderDeclarations({ kind: 'account' }),
            writeCatalog: async (input) => { catalog = input.catalog; return { status: 'updated' }; },
        })(parseProviderActionRequestV1('providers.connections.enabled.set', { action: 'setEnabled', connectionId: saved.id,
            scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
        const formerGrant = catalog.accountGrants[0]!;
        catalog = { ...catalog, accountGrants: [], machineGrants: ['machine-a', 'friends-machine'].map(machineId => ({
            ...formerGrant, machineId, endpointSetFingerprint: 'gateway-endpoints' })) };
        let revision = 1;
        await account.restore({ accountId: `account-gateway-${availability}`, catalog, machines: availability === 'offline'
            ? [createMachineFixture({ id: 'machine-a', active: false, activeAt: 1, access: {
                custodian: { accountId: 'account-gateway-offline', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' } })] : [],
            waivedActions: ['providers.connections.update'] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, availability === 'offline' ? 'machine-a' : null);
        const target = await renderHook(() => useProviderSettingsTarget());
        expect(target.getCurrent().machineId).toBeNull();
        const targetServerId = target.getCurrent().serverId;
        if (!targetServerId) throw new Error('Expected the Provider Account Home');
        expect(resolveServerProfileScopeIdForIdentifier(targetServerId)).toBe(resolveServerProfileScopeIdForIdentifier(account.serverId));
        expect(target.getCurrent().machineRows).toHaveLength(availability === 'offline' ? 1 : 0);
        await target.unmount();
        state.connection = createProviderConnectionViewFixture({ connectionId: saved.id,
            contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
            deployment: { kind: 'managedLocal', targetMachineId: null, effects: null },
            managedLocalOption: null, sourceStatus: 'unavailable',
        });
        account.home.answer(account.serverId, `GET ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            select: () => ({ body: { status: 'present', revision, content: { t: 'plain', v: catalog } } }),
        });
        account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            select: input => {
                const request = ProviderConnectionsRowMutationV1Schema.parse(input);
                expect(request.expectedRevision).toBe(revision);
                if (request.content?.t !== 'plain') throw new Error('Expected Account gateway write');
                catalog = request.content.v;
                revision += 1;
                return { body: { status: 'updated', revision, cursor: revision } };
            },
        });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        // React's renderer unwraps memo components; inspect the real composed control interface.
        const controls = () => screen.findAll(node => typeof node.props.onChangePlacement === 'function'
            && typeof node.props.onChangeHelperModels === 'function')[0];
        await vi.waitFor(() => expect(controls(), JSON.stringify({
            title: findComposite(screen, 'provider-connection-header', 'title')?.props.title,
            missing: screen.findByTestId('provider-connection-not-found')?.props.title,
            errors: presentedTitles(screen),
            rpc: providerHarness.state.requests.map(request => ({ method: request.method, machineId: request.machineId })),
        })).toBeTruthy());
        expect(controls()!.props.disabled).toBe(false);
        await act(async () => { await controls()!.props.onChangePlacement({ kind: 'sessionMachine' }); });
        await waitForHomeGovernance(() => expect(catalog.connections[0]?.gatewayPlacement).toEqual({ kind: 'sessionMachine' }));
        await waitForHomeGovernance(() => expect(controls()!.props.placement).toEqual({ kind: 'sessionMachine' }));
        const renewed = (machineId: string) => catalog.machineGrants.find(grant => grant.machineId === machineId)
            ?.connectionSecurityFingerprint !== formerGrant.connectionSecurityFingerprint;
        expect([renewed('machine-a'), renewed('friends-machine')]).toEqual([availability === 'offline', false]);
        await act(async () => { await controls()!.props.onChangeHelperModels({ fast: 'private-fast' }); });
        await waitForHomeGovernance(() => expect(catalog.connections[0]?.roleModels).toEqual({ fast: 'private-fast' }));
        expect(providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE)).toEqual([]);
    });

    it.each(['all-absent', 'empty-and-absent', 'healthy-and-absent'] as const)(
        'preserves %s source observation in the real helper chooser', async catalogCase => {
            // The remote collect can outlive a fixture heartbeat; publish current Machine presence at this test's network boundary.
            await account.publishMachines(account.serverId, machines.map(machine => ({ ...machine, activeAt: Date.now() })));
            await account.selectMachine(account.serverId, 'machine-a');
            restorePopoverGlobals = withPopoverWebGlobals();
            installBundledProviderDeclarationsRpcBoundary(providerHarness, {}, {
                contributionKeys: ['happier.provider.cliproxyapi/cliproxyapi'],
            });
            const { readProviderGatewayModelRoles } = await import('@/providers/connection/gatewayConfiguration');
            const role = readProviderGatewayModelRoles({ kind: 'account' }, (_pluginId, value) => resolvePluginLocalizedStringV2Text(value))[0];
            if (!role) throw new Error('Expected the bundled Agent to declare a model role');
            const helperTestId = `provider-gateway-helper:${role.id}`;
            state.connection = connection({ deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
            installManagedDetailCatalog();
            const descriptor = { id: 'healthy', name: 'Healthy source model', capabilities: { toolRoundTrips: 'unsupported' as const } };
            const row = { id: descriptor.id, source: 'probe' as const, stale: false,
                loadState: 'unknown' as const, visibility: 'visible' as const, descriptor };
            const models = catalogCase === 'healthy-and-absent' ? [row] : [];
            const response = {
                status: 'success', connectionId: 'pc_a', connectionRevision: 0,
                manualModelPolicy: 'catalog-only', modelLoadAction: 'descriptor_absent', models,
                sourceCatalogs: [
                    { purpose: 'first', catalogObserved: catalogCase !== 'all-absent', models },
                    { purpose: 'second', catalogObserved: false, models: [] },
                ],
            };
            const pendingModels = createDeferred<typeof response>();
            providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => pendingModels.promise);
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await waitForHomeGovernance(() => expect(screen.findByTestId(helperTestId)).toBeTruthy());
            await pressAndFlush(screen.findByTestId(helperTestId) ?? undefined);
            await waitForHomeGovernance(() => expect(providerHarness.state.requests.some(
                request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODELS)).toBe(true));
            const controls = () => screen.findAll(node => typeof node.props.onChangeHelperModels === 'function')[0];
            await waitForHomeGovernance(() => expect(controls()?.props.modelsLoading).toBe(true));
            await act(async () => { pendingModels.resolve(response); });
            await waitForHomeGovernance(() => {
                expect(controls()?.props.modelsLoading).toBe(false);
                expect(controls()?.props.modelsError).toBeNull();
            });
            const unread = 'settingsProvidersCollection.gateway.helperCatalogUnread';
            if (catalogCase === 'healthy-and-absent') {
                expect(screen.getTextContent()).not.toContain(unread);
                expect(screen.getTextContent()).toContain(descriptor.name);
            } else {
                expect(screen.getTextContent()).toContain(unread);
            }
        },
    );

    it('renders only the declared family restriction from the real Provider projection', async () => {
        // The remote collect can outlive a fixture heartbeat; publish current Machine presence at this test's network boundary.
        await account.publishMachines(account.serverId, machines.map(machine => ({ ...machine, activeAt: Date.now() })));
        await account.selectMachine(account.serverId, 'machine-a');
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        const declaration = readAccountProviderDeclarations({ kind: 'account' }).find(entry =>
            entry.contributionKey === 'happier.provider.cliproxyapi/cliproxyapi');
        const managedRuntime = declaration?.definition.managedRuntime;
        const purposes = declaration?.definition.connectedAccounts;
        if (!declaration || !managedRuntime || !purposes?.length) throw new Error('Expected the admitted gateway declaration');
        const operationRestriction = { summary: 'Chat requests only', sentence: 'This family serves chat requests only.' };
        installBundledProviderDeclarationsRpcBoundary(providerHarness, { [declaration.contributionKey]: {
            connectedAccounts: purposes.map((purpose, index) =>
                index === 0 ? { ...purpose, operationRestriction } : purpose),
        } }, { contributionKeys: [declaration.contributionKey] });
        state.connection = connection({ deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
        installManagedDetailCatalog();
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(providerHarness.state.requests.some(request =>
            request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)).toBe(true));
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(operationRestriction.summary));
    });

    it('shows passive unavailable families without enabling their Connect or reading model inventory', async () => {
        await account.publishMachines(account.serverId, machines.map(machine => ({ ...machine, activeAt: Date.now() })));
        await account.selectMachine(account.serverId, 'machine-a');
        const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
        const declaration = readAccountProviderDeclarations({ kind: 'account' }).find(entry =>
            entry.contributionKey === 'happier.provider.cliproxyapi/cliproxyapi');
        const managedRuntime = declaration?.definition.managedRuntime;
        const purpose = declaration?.definition.connectedAccounts?.[0];
        if (!declaration || !managedRuntime || !purpose) throw new Error('Expected the admitted gateway declaration');
        const unavailableReason = 'The declared runtime prerequisite is unavailable.';
        installBundledProviderDeclarationsRpcBoundary(providerHarness, { [declaration.contributionKey]: {
            managedRuntime: { ...managedRuntime, unavailableConnectedAccounts: [{
                purpose: 'passive-upstream', service: purpose.service, title: 'Passive family', unavailableReason,
            }] },
        } }, { contributionKeys: [declaration.contributionKey] });
        state.connection = connection({ deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
        installManagedDetailCatalog();
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(unavailableReason));
        const button = screen.findByTestId('provider-gateway-slot:passive-upstream:connect');
        if (!button) throw new Error('Expected passive Provider connection control');
        expect(button.props.disabled).toBe(true);
        const availableButton = screen.findByTestId(`provider-gateway-slot:${purpose.purpose}:connect`);
        if (!availableButton) throw new Error('Expected available Provider connection control');
        expect(availableButton.props.disabled).not.toBe(true);
        expect(providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODELS)).toHaveLength(0);
    });

    it('offers source refresh for an unobserved Models page and settles observed empty without an error', async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        state.connection = connection({ deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
        installManagedDetailCatalog();
        const response = (catalogObserved: boolean) => ({
            status: 'success', connectionId: 'pc_a', connectionRevision: 0,
            manualModelPolicy: 'catalog-only', modelLoadAction: 'descriptor_absent', models: [],
            sourceCatalogs: [{ purpose: 'upstream', catalogObserved, models: [] }],
        });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => response(false));
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION, async request => {
            expect(request.payload).toEqual({ connectionId: 'pc_a', machineId: 'machine-a', forceRefresh: true });
            return response(true);
        });
        const { ProviderConnectionModelsScreen } = await import('./models/ProviderConnectionModelsScreen');
        const screen = await renderScreen(<ProviderConnectionModelsScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-error:provider_catalog_unavailable')).toBeTruthy());
        const retry = findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.retry');
        expect(retry).toBeDefined();
        await pressAndFlush(retry);
        await waitForHomeGovernance(() => expect(providerHarness.state.requests.some(
            request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toBe(true));
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-error:provider_catalog_unavailable')).toBeNull());
        expect(screen.findByTestId('provider-connection-models-loading')).toBeNull();
    });

    it('keeps model inventory idle on focused details while preserving selected-machine identity reads', async () => {
        state.focused = false;
        const detail = () => <DetailNavigationBoundary>
            <ProviderConnectionDetailScreen connectionId="pc_a" />
        </DetailNavigationBoundary>;
        const screen = await renderScreen(detail());
        await flushHookEffects();
        const describeRequests = () => providerHarness.state.requests.filter((request) => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE);
        const modelRequests = () => providerHarness.state.requests.filter((request) => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODELS);
        expect(describeRequests()).toHaveLength(0);
        expect(modelRequests()).toHaveLength(0);
        state.focused = true;
        await screen.update(detail());
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-detail')).toBeTruthy());
        await flushHookEffects();
        expect(describeRequests()).toHaveLength(1);
        expect(modelRequests()).toHaveLength(0);
        state.focused = false;
        await screen.update(detail());
        await flushHookEffects();
        const reads = account.home.requestsFor(PROVIDER_CONNECTIONS_ROWS_ROUTE_V1).length;
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        await act(async () => { publishHomeAccountChange(account.serverId, ['self']); });
        await flushHookEffects();
        expect(account.home.requestsFor(PROVIDER_CONNECTIONS_ROWS_ROUTE_V1)).toHaveLength(reads);
        expect(describeRequests()).toHaveLength(1);
        expect(modelRequests()).toHaveLength(0);
    });

    it('recovers a directly opened detail route when Provider availability finishes loading', async () => {
        const { deleteServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        let releaseFeatures!: () => void;
        const pending = new Promise<void>(resolve => { releaseFeatures = resolve; });
        const features = createRootLayoutFeaturesResponse({ features: { providers: { enabled: true } } });
        account.home.answer(account.serverId, '/v1/features', { body: features, respondAfter: pending });
        account.home.answer(account.serverId, '/v1/features/authenticated', { body: features, respondAfter: pending });
        deleteServerFeaturesSnapshot({ serverId: account.serverId });
        const screen = await renderScreen(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        expect(providerHarness.state.requests).toHaveLength(0);
        await act(async () => { releaseFeatures(); await account.publishFeatures(account.serverId, features); await flushHookEffects(); });
        expect(findComposite(screen, 'provider-connection-header', 'title')?.props.title).toBe('Acme');
    });

    it('renders connection identity supplied by the shared Provider RPC boundary', async () => {
        state.connection = createProviderConnectionViewFixture({
            displayName: 'Boundary detail', providerName: 'Boundary detail',
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        await waitForHomeGovernance(() => expect({
            title: findComposite(screen, 'provider-connection-header', 'title')?.props.title,
            titles: presentedTitles(screen), requests: providerHarness.state.requests,
        }).toMatchObject({ title: 'Boundary detail' }));
    });

    it('persists source visibility from the detail through Account CAS and reloads the stored choice', async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        let catalog = ProviderConnectionsCatalogV1Schema.parse({
            ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [{
                // A many-model catalog: its admitted declaration starts it hidden from the picker (D8).
                v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey: 'happier.provider.openrouter/openrouter' },
                role: 'named', displayName: 'Acme', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
            }],
            manualModelsByConnectionId: { pc_a: [{ id: 'saved-model', addedAt: 1 }] },
        });
        const original = catalog;
        let revision = 1;
        account.home.answer(account.serverId, `GET ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            select: () => ({ body: { status: 'present', revision, content: { t: 'plain', v: catalog } } }),
        });
        account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            select: input => {
                const mutation = ProviderConnectionsRowMutationV1Schema.parse(input);
                expect(mutation.expectedRevision).toBe(revision);
                if (mutation.content?.t !== 'plain') throw new Error('Expected a Plain Account catalog write');
                catalog = mutation.content.v;
                revision += 1;
                return { body: { status: 'updated', revision, cursor: revision } };
            },
        });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async () => (
            createProviderConnectionsDescribeFixture({
                // Like the real projection, a configured source is no longer listed as available.
                connections: [createProviderConnectionViewFixture()],
                available: [],
            })
        ));
        const { refreshProviderCatalog } = await import('@/sync/engine/settings/providerCatalogEngine');
        await refreshProviderCatalog({ serverId: account.serverId, accountId: 'account-a' });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-detail')).toBeTruthy());
        const visibilityControl = () => findComposite(screen, 'provider-connection-picker-visibility', 'rightElement')
            ?.props.rightElement as React.ReactElement<{ value: boolean; onValueChange: (shown: boolean) => void }> | undefined;
        await waitForHomeGovernance(() => expect(visibilityControl()?.props.value).toBe(false));
        for (const shown of [true, false]) {
            await act(async () => { visibilityControl()?.props.onValueChange(shown); });
            await waitForHomeGovernance(() => expect(visibilityControl()?.props.value).toBe(shown));
            expect(catalog.modelPickerVisibilityByConnectionId).toEqual({ pc_a: shown });
            expect(catalog.connections).toEqual(original.connections);
            expect(catalog.manualModelsByConnectionId).toEqual(original.manualModelsByConnectionId);
            expect(catalog.accountGrants).toEqual(original.accountGrants);
        }
        await screen.unmount();
        const reloaded = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findComposite(reloaded, 'provider-connection-picker-visibility', 'rightElement')
            ?.props.rightElement.props.value).toBe(false));
        const reloadedControl = findComposite(reloaded, 'provider-connection-picker-visibility', 'rightElement')
            ?.props.rightElement as React.ReactElement<{ value: boolean }>;
        expect(reloadedControl.props.value).toBe(false);
        expect(providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE
            || request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_SETTINGS_MUTATE)).toHaveLength(0);
    });

    it('keeps foreign-daemon inspection but disables active-Account Saved Secrets with colliding ids', async () => {
        await administrationTarget.controller.setMachines([
            { machineId: 'machine-a', displayName: 'Account A machine' },
            {
                machineId: 'machine-a',
                displayName: 'Account B machine',
                serverIdentityId: 'srv_b',
                serverId: 'server-b',
                serverLabel: 'Server B',
            },
        ]);
        await administrationTarget.controller.select('machine-a', 'srv_b');
        state.connection = connection({
            credential: {
                required: true,
                accountBound: true,
                boundMachineIds: ['machine-a'],
            },
        });
        installDetailCatalog({ serverId: foreignServerId });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await flushHookEffects();

        expect(providerHarness.state.requests.some((request) => (
            request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE
            && request.serverId === resolveServerProfileScopeIdForIdentifier(foreignServerId)
        ))).toBe(true);
        for (const testID of [
            'provider-connection-account-api-key',
            'provider-connection-machine-api-key',
        ]) {
            const row = screen.findAllByType(Item).find((item) => item.props.testID === testID);
            // The key's Replace stays visible but cannot open the other Account's Saved Secrets.
            expect(row?.props.rightElement.props.disabled).toBe(true);
            expect(row?.props.onPress).toBeUndefined();
            expect(row?.props.subtitle).toBe('settingsProviders.local.accountScopeMismatchDescription');
        }
        expect(run).not.toHaveBeenCalled();
    });

    it('offers an Account Provider credential to an exact Team through the canonical source picker', async () => {
        await account.publishFeatures(account.serverId, createRootLayoutFeaturesResponse({ features: {
            providers: { enabled: true }, teams: { enabled: true, credentialResources: { enabled: true, externalApi: { enabled: false } } },
        } }));
        state.connection = connection({
            credential: { required: true, accountBound: true, boundMachineIds: [] },
            teamCredentialSourceOffer: {
                connectionId: 'pc_a',
                connectionSecurityFingerprint: 'connection-security:v1:current',
                credentialSlotId: 'apiKey',
                label: 'Acme',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        const { CredentialShareButton } = await import('@/components/sharing/credentials/CredentialShareSheet');
        // Share is the header action for the connection as a whole, as on a connected account or a pool:
        // not a row in the Connection sheet and no longer a ⋯ item.
        expect(screen.findAllByType(Item)
            .find((item) => item.props.testID === 'provider-connection-share-with-team')).toBeUndefined();
        await waitForHomeGovernance(() => expect(screen.findAllByType(CredentialShareButton)).toHaveLength(1));
        expect(findMenuAction(screen, 'shareWithTeam')).toBeUndefined();
        expect(screen.findAllByType(CredentialShareButton)[0]?.props.source).toEqual({
            kind: 'provider_connection', serverId: account.serverId, machineId: 'machine-a', connectionId: 'pc_a',
            credentialSlotId: 'apiKey', connectionSecurityFingerprint: 'connection-security:v1:current',
        });
    });

    it.each(['available', 'unavailable'] as const)('opens the contributing plugin owner for a %s Provider source without starting an update', async sourceStatus => {
        state.connection = connection({ sourceStatus });
        const initialConnection = state.connection;
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        expect(findMenuAction(screen, 'plugin')).toBeDefined();
        await pressAndFlush(findMenuAction(screen, 'plugin'));

        expect(router.push).toHaveBeenCalledWith({ pathname: '/(app)/plugins/[pluginId]', params: { pluginId: 'acme.plugin' } });
        expect(run).not.toHaveBeenCalled();
        expect(state.connection).toBe(initialConnection);
    });

    it.each([null, 'opaque-provider-key'])('does not invent a contributing plugin for %s', async contributionKey => {
        state.connection = connection({ contributionKey, ...(contributionKey === null ? { provenance: 'custom' } : {}) });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        expect(findMenuAction(screen, 'plugin')).toBeUndefined();
    });

    it.each(['allowed', 'off'] as const)('honors %s when opening a website-only projected Provider destination', async (policy) => {
        await account.home.setActionPolicy(account.serverId, 'links.openExternal', 'ui', policy);
        state.connection = connection({
            websiteUrl: 'https://provider.example.test',
            probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:link-test',
        });
        const initialConnection = state.connection;
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const titles = presentedTitles(screen);
        const testStatusBefore = findTestRow(screen)?.props.subtitle;

        expect(findMenuAction(screen, 'website')).toBeDefined();
        expect(titles).not.toContain('settingsProviders.links.getApiKey');
        const website = findMenuAction(screen, 'website');
        await act(async () => { await website?.props.onPress(); });

        if (policy === 'off') {
            expect(openUrl).not.toHaveBeenCalled();
            expect(alert.mock.calls).toEqual([
                [expect.any(String), 'actionConfirmations.turnedOffMessage', expect.any(Array)],
            ]);
        } else {
            expect(openUrl.mock.calls).toEqual([['https://provider.example.test']]);
            expect(alert).not.toHaveBeenCalled();
        }
        expect(run).not.toHaveBeenCalled();
        expect(accountCatalogWrites()).toHaveLength(0);
        expect(state.connection).toBe(initialConnection);
        expect(findTestRow(screen)?.props.subtitle)
            .toBe(testStatusBefore);
    });

    it('opens a key-only projected Provider destination without mutating credentials', async () => {
        state.connection = connection({
            credential: {
                required: true,
                accountBound: false,
                boundMachineIds: [],
                keyUrl: 'https://provider.example.test/keys',
            },
        });
        const initialConnection = state.connection;
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const titles = presentedTitles(screen);
        const getKeyRow = screen.findAllByType(Item)
            .find((item) => item.props.accessibilityLabel === 'settingsProviders.links.getApiKey');

        expect(findMenuAction(screen, 'website')).toBeUndefined();
        expect(titles).not.toContain('settingsProviders.links.providerWebsite');
        expect(getKeyRow?.props.accessibilityLabel).toBe('settingsProviders.links.getApiKey');
        expect(getKeyRow?.props.onPress).toBeUndefined();
        await pressAndFlush(findProviderExternalLink(screen, 'settingsProviders.links.getApiKey'));

        expect(openUrl).toHaveBeenCalledWith('https://provider.example.test/keys');
        expect(run).not.toHaveBeenCalled();
        expect(state.connection).toBe(initialConnection);
    });

    it('keeps the lab detail anatomy: rare sections behind Advanced, models on their own page (P2-4)', async () => {
        state.connection = connection({
            scope: 'account',
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
            endpoints: [{
                endpointTemplateId: 'chat', protocol: 'openai-chat', baseUrl: 'https://acme.test/v1',
                defaultBaseUrl: 'https://acme.test/v1', accountOverrideBaseUrl: null,
                machineOverrideBaseUrl: null, effectiveSource: 'template',
            }],
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        // Healthy and rare: availability and endpoints wait behind one Advanced disclosure.
        expect(presentedTitles(screen)).not.toContain('settingsProviders.detail.accountAccess');
        expect(screen.findAllByTestId('provider-connection-endpoint.chat.account')).toHaveLength(0);
        await screen.pressByTestIdAsync('provider-connection-advanced');
        expect(presentedTitles(screen)).toContain('settingsProviders.detail.accountAccess');
        // The endpoint is its own sheet titled by its protocol, with no raw wire id as a title.
        expect(screen.findAllByTestId('provider-connection-endpoint.chat')
            .some((node) => node.props.title === 'settingsProviders.authoring.protocol.openai-chat.title')).toBe(true);
        expect(presentedTitles(screen)).not.toContain('openai-chat');
        expect(screen.findAllByTestId('provider-connection-endpoint.chat.account').length).toBeGreaterThan(0);

        // The Models row opens the connection's Models page instead of an inline manager.
        expect(screen.findAll((node) => typeof node.props.testID === 'string'
            && node.props.testID.startsWith('provider-model-manager.row:'))).toHaveLength(0);
        await screen.pressByTestIdAsync('provider-connection-models-row');
        // The Models page inherits the exact Home and Machine from Provider detail (571b8020683).
        expect(router.push).toHaveBeenCalledWith(
            '/(app)/settings/providers/pc_a/models?serverIdentityId=srv_provider_detail&machineId=machine-a',
        );
    });

    it.each(['provider_connection_disabled', 'provider_not_enabled_on_machine'] as const)(
        'keeps an intentionally Off provider collapsed for %s and permits manual opening and closing', async code => {
            state.connection = connection({ scope: code === 'provider_connection_disabled' ? 'account' : 'machine',
                authorizationError: createProviderErrorV1(code, { connectionId: 'pc_a', machineId: 'machine-a' }) });
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            const advanced = () => screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-advanced')!;
            expect(advanced().props.accessibilityExpanded).toBe(false);
            if (code === 'provider_not_enabled_on_machine') {
                await openAdvanced(screen);
                await waitForHomeGovernance(() => {
                    const rows = screen.findAllByType(Item);
                    expect(rows.find(item => item.props.title === 'Mac')?.props.rightElement.props.disabled).toBe(false);
                    expect(rows.find(item => item.props.title === 'Linux box')?.props.subtitle)
                        .toBe('settingsProviders.detail.selectMachineToManage');
                });
                await screen.pressByTestIdAsync('provider-connection-advanced');
            }
            await screen.pressByTestIdAsync('provider-connection-advanced');
            expect(advanced().props.accessibilityExpanded).toBe(true);
            await screen.pressByTestIdAsync('provider-connection-advanced');
            expect(advanced().props.accessibilityExpanded).toBe(false);
            expect(probeProviderConnection).not.toHaveBeenCalled();
            expect(providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODELS))
                .toHaveLength(0);
        },
    );

    it.each(['stale-grant', 'disabled-stale-grant', 'authorization-failure'] as const)('keeps genuine %s repair visible and explained in Advanced', async reason => {
        const staleGrant = reason !== 'authorization-failure';
        state.connection = connection({ scope: 'machine',
            grants: { accountEnabled: !staleGrant, enabledMachineIds: ['machine-a'],
                accountState: staleGrant ? 'stale' : 'valid', machineState: 'valid', effectiveState: 'valid' },
            authorizationError: createProviderErrorV1(reason === 'disabled-stale-grant' ? 'provider_connection_disabled'
                : staleGrant ? 'provider_account_grant_stale' : 'provider_endpoint_unauthorized',
                { connectionId: 'pc_a', machineId: 'machine-a' }),
        });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const advanced = screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-advanced');
        // An Account grant is repaired by Use on all machines: Availability stands on its own with the cause under
        // that switch, said once, and the rest of Advanced (Machines, endpoints) stays behind its toggle.
        expect(advanced?.props.accessibilityExpanded).toBe(!staleGrant);
        expect(advanced?.props.onPress === undefined).toBe(!staleGrant);
        expect(advanced?.props.subtitle).toBe(staleGrant ? 'settingsProvidersCollection.advancedSummary'
            : 'settingsProviders.errors.unauthorizedDescription');
        if (staleGrant) {
            const accountRow = screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-account-access');
            expect(accountRow?.props.subtitle).toBe('settingsProviders.accountAccessStale');
            expect(screen.getTextContent()).not.toContain('settingsProviders.errors.accessChangedDescription');
        }
        expect(probeProviderConnection).not.toHaveBeenCalled();
    });

    it('does not carry a forced Advanced repair into an Off connection after changing context', async () => {
        state.connection = connection({ authorizationError: createProviderErrorV1('provider_endpoint_unauthorized', { connectionId: 'pc_a' }),
            grants: { accountEnabled: true, accountState: 'valid', effectiveState: 'valid' } });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const advanced = () => screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-advanced');
        expect(advanced()?.props.accessibilityExpanded).toBe(true);
        state.connection = connection({ connectionId: 'pc_off', scope: 'account',
            authorizationError: createProviderErrorV1('provider_connection_disabled', { connectionId: 'pc_off' }) });
        await screen.update(<ProviderConnectionDetailScreen connectionId="pc_off" />);
        await vi.waitFor(() => expect(advanced()?.props.accessibilityExpanded).toBe(false));
        expect(probeProviderConnection).not.toHaveBeenCalled();
    });

    it('moves Get API key into the menu once a key is saved (P2-6)', async () => {
        state.connection = connection({
            credential: {
                required: true,
                accountBound: true,
                boundMachineIds: [],
                keyUrl: 'https://provider.example.test/keys',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const getKeyRow = screen.findAllByType(Item)
            .find((item) => item.props.accessibilityLabel === 'settingsProviders.links.getApiKey');

        expect(getKeyRow).toBeUndefined();
        await pressAndFlush(findMenuAction(screen, 'getApiKey'));
        expect(openUrl).toHaveBeenCalledWith('https://provider.example.test/keys');
        expect(run).not.toHaveBeenCalled();
    });

    it('preserves the detail screen and reports non-secret feedback when opening fails', async () => {
        state.connection = connection({
            websiteUrl: 'https://provider.example.test',
        });
        openUrl.mockRejectedValueOnce(new Error('platform opener unavailable'));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        const website = findMenuAction(screen, 'website');
        await act(async () => { await website?.props.onPress(); });

        expect(alert.mock.calls).toEqual([
            ['common.error', 'connectedServices.oauthPaste.alerts.failedToOpenUrl', expect.arrayContaining([
                expect.objectContaining({ text: 'approvals.technicalDetails' }),
            ])],
        ]);
        expect(findComposite(screen, 'provider-connection-header', 'title')?.props.title).toBe('Acme');
        expect(run).not.toHaveBeenCalled();
        expect(accountCatalogWrites()).toHaveLength(0);
    });

    it('omits contribution links for unavailable sources and custom connections without metadata', async () => {
        state.connection = connection({
            sourceStatus: 'unavailable',
            websiteUrl: 'https://stale.example.test',
            credential: {
                required: true,
                accountBound: false,
                boundMachineIds: [],
                keyUrl: 'https://stale.example.test/keys',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const unavailable = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const unavailableTitles = presentedTitles(unavailable);
        expect(findMenuAction(unavailable, 'website')).toBeUndefined();
        expect(unavailableTitles).not.toContain('settingsProviders.links.getApiKey');

        state.connection = connection({
            contributionKey: null,
            provenance: 'custom',
        });
        const custom = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const customTitles = presentedTitles(custom);
        expect(findMenuAction(custom, 'website')).toBeUndefined();
        expect(customTitles).not.toContain('settingsProviders.links.getApiKey');
    });

    it('omits Test connection and explains first-session checking when no safe probe exists', async () => {
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        expect(findTestRow(screen)).toBeUndefined();
        expect(findComposite(screen, 'provider-connection-probe-result', 'text')?.props.text)
            .toBe('settingsProviders.detail.testOnFirstSession');
    });

    it('offers Test connection only for a projected safe probe capability', async () => {
        state.connection = connection({
            probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:machine-a',
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        expect(findTestRow(screen)).toBeDefined();
    });

    it('tests a saved external Provider through Account execution with no Machine', async () => {
        await account.publishMachines(account.serverId, []);
        await account.selectMachine(account.serverId, null);
        state.connection = connection({ probeCapability: 'catalog' });
        const catalog = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(catalog);
        const { pushRuntimeFetchOverlay } = await import('@/utils/system/runtimeFetch');
        const requestedPaths: string[] = [];
        const removeFetchOverlay = pushRuntimeFetchOverlay(next => async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : String(input));
            if (url.origin !== 'https://acme.test') return next(input, init);
            requestedPaths.push(url.pathname);
            return Response.json({ object: 'list', data: [{ id: 'fixture-external-model' }] });
        });
        try {
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            expect(findTestRow(screen)).toBeDefined();
            await pressAndFlush(findTestRow(screen));
            await waitForHomeGovernance(() => {
                expect(findTestRow(screen)?.props.subtitle).toContain('settingsProviders.detail.testSucceeded');
            });
            expect(requestedPaths).toEqual(['/v1/models']);
            expect(probeProviderConnection).not.toHaveBeenCalled();
        } finally { removeFetchOverlay(); }
    });

    it('labels only an externally sourced Provider connection as experimental', async () => {
        state.connection = connection({ provenance: 'external' });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const external = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        expect(findComposite(external, 'provider-connection-experimental', 'label')?.props.label)
            .toBe('settingsProviders.compatibility.experimental');

        state.connection = connection({ provenance: 'first_party' });
        const bundled = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(bundled.findByTestId('provider-connection-experimental')).toBeNull());
        expect(bundled.findByTestId('provider-connection-experimental')).toBeNull();
    });

    it('shows an unavailable Account catalog cause and retries a purpose-bound Gateway with two Machine grants', async () => {
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_bound_gateway',
            source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom',
            deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'sessionMachine' },
            purposeBindingDefaults: { 'openai-upstream': {
                kind: 'account', account: { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'work' },
            } },
            revision: 3, createdAt: 1, updatedAt: 1 });
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [saved],
            accountGrants: [{ v: 1, connectionId: saved.id, connectionSecurityFingerprint: 'account-security', confirmedAt: 1 }],
            machineGrants: ['machine-a', 'machine-b'].map(machineId => ({
                v: 1, connectionId: saved.id, machineId, endpointSetFingerprint: 'endpoints',
                connectionSecurityFingerprint: 'machine-security', confirmedAt: 1,
            })),
        });
        await account.restore({ accountId: 'account-gateway-catalog-recovery', catalog, machines: [] });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const rowRead = `GET ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`;
        account.home.answer(account.serverId, rowRead, { body: { error: 'forbidden' }, status: 403 });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderScreen(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        const recoveryId = 'provider-error-action:provider_catalog_unavailable';
        await waitForHomeGovernance(() => expect(screen.findByTestId(recoveryId)).not.toBeNull());
        expect(screen.findByTestId('provider-connection-enabled')).toBeNull();
        expect(screen.findByTestId('provider-connection-not-found')).toBeNull();
        expect(findComposite(screen, 'provider-error:provider_catalog_unavailable', 'diagnosticCode')?.props.diagnosticCode)
            .toBe('forbidden');

        account.home.answer(account.serverId, rowRead, { body: { status: 'present', revision: 1, content: { t: 'plain', v: catalog } } });
        await screen.pressByTestIdAsync(recoveryId);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-enabled')).not.toBeNull());
        expect(screen.findByTestId(recoveryId)).toBeNull();
    });

    it('reports a failed probe beside the header Test action', async () => {
        state.connection = connection({ probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:failed-test',
            authorized: true, grants: { accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid' } });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        // A daemon endpoint probe commits the observation before returning its typed failure.
        probeProviderConnection.mockImplementationOnce(async () => {
            state.connection = connection({ ...state.connection, runtime: {
                health: 'unreachable', modelCount: null, checkedAt: 200, endpoints: [{
                    endpointTemplateId: 'openai-chat', status: 'unreachable', activity: 'idle',
                    observedAt: 200, errorCode: 'provider_endpoint_unreachable', retryAt: null,
                }],
            } });
            return { status: 'error', error: createProviderErrorV1('provider_endpoint_unreachable') };
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);
        await pressAndFlush(testRow);

        await waitForHomeGovernance(() => {
            const probeResult = findComposite(screen, 'provider-connection-probe-result', 'text')?.props.text;
            expect(probeResult).toContain('settingsProviders.errors.unreachableDescription');
            expect(probeResult).toContain('connectedServicesCollection.checkedAt');
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
                Array<{ key: string; text: string }> | undefined;
            expect(meta?.find(fact => fact.key === 'status')?.text).toBe('settingsProviders.status.unreachable');
        });
    });

    it.each([503, 403] as const)('reads the canonical %s Test result when the prior description has no observation identity', async status => {
        state.connection = connection({ probeCapability: 'catalog', probeObservationIdentity: 'probe-observation:v1:checked',
            authorized: true, grants: { accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid' },
            runtime: { health: 'not_checked', modelCount: null, checkedAt: null, endpoints: [] },
        });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        let checked = false;
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async () => checked
            ? createProviderConnectionsDescribeFixture({ connections: [DaemonProviderConnectionViewV1Schema.parse(state.connection)] })
            : { status: 'error', error: createProviderErrorV1('agent_timeout') });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => ({
            status: 'error', error: createProviderErrorV1('provider_endpoint_unreachable'),
        }));
        const errorCode = status === 503 ? 'provider_endpoint_unavailable' : 'provider_endpoint_unauthorized';
        probeProviderConnection.mockImplementationOnce(async () => {
            checked = true;
            state.connection = connection({ ...state.connection, probeObservationIdentity: 'probe-observation:v1:checked',
                runtime: { health: 'needs_attention', modelCount: 466, checkedAt: 200, endpoints: [{
                    endpointTemplateId: 'openai-chat', status: status === 503 ? 'temporarily_unavailable' : 'unauthorized',
                    activity: 'idle', observedAt: 200, errorCode, retryAt: null,
                }] },
            });
            return { status: 'error', error: createProviderErrorV1(errorCode) };
        });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => {
            expect(findTestRow(screen)?.props.onPress).toBeTypeOf('function');
            expect(findTestRow(screen)?.props.subtitle).toBeNull();
        });
        if (status === 403) {
            const [{ sync }, { storage }] = await Promise.all([import('@/sync/sync'), import('@/sync/domains/state/storage')]);
            const expectedSettingsScope = storage.getState().settingsScope;
            if (!expectedSettingsScope) throw new Error('Expected the restored Account scope');
            await act(async () => { sync.applySettings({ showLineNumbers: false }, { expectedSettingsScope }); });
        }
        await pressAndFlush(findTestRow(screen));
        expect(probeProviderConnection).toHaveBeenCalledOnce();
        await waitForHomeGovernance(() => {
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
                Array<{ key: string; text: string }> | undefined;
            expect(meta?.find(fact => fact.key === 'status')?.text).toBe('settingsProviders.status.needsAttention');
            expect(findTestRow(screen)?.props.subtitle).toContain('connectedServicesCollection.checkedAt');
            if (status === 403) expect(findTestRow(screen)?.props.subtitle).toContain('settingsProviders.errors.unauthorizedDescription');
        });
    });

    it('refreshes the header and row from the canonical Machine check after an explicit 503 Test', async () => {
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => ({
            status: 'error', error: createProviderErrorV1('provider_endpoint_unreachable'),
        }));
        state.connection = connection({ probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:stable',
            authorized: true, grants: { accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid' },
            runtime: { health: 'unreachable', modelCount: 466, checkedAt: 100, endpoints: [{
                endpointTemplateId: 'openai-chat', status: 'unreachable', activity: 'idle',
                observedAt: 100, errorCode: 'provider_endpoint_unreachable', retryAt: null,
            }] },
        });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        let finishProbe: ((value: unknown) => void) | undefined;
        probeProviderConnection.mockImplementationOnce(async () => {
            state.connection = connection({ ...state.connection,
                runtime: { health: 'needs_attention', modelCount: 466, checkedAt: 200, endpoints: [{
                    endpointTemplateId: 'openai-chat', status: 'temporarily_unavailable', activity: 'idle',
                    observedAt: 200, errorCode: 'provider_endpoint_unavailable', retryAt: null,
                }] },
            });
            return new Promise(resolve => { finishProbe = resolve; });
        });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.errors.unreachableDescription'));
        const headerMeta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
            Array<{ key: string; text: string }> | undefined;
        expect(headerMeta?.find(fact => fact.key === 'models')?.text)
            .toBe('settingsProvidersCollection.modelsShown(shown=466,total=466)');
        await pressAndFlush(findTestRow(screen));
        const { renderHook } = await import('@/dev/testkit/hooks/renderHook');
        const { useProviderConnections } = await import('@/providers/hooks/useProviderConnections');
        const sibling = await renderHook(() => useProviderConnections({ enabled: true,
            machineId: 'machine-a', serverId: account.serverId, connectionId: 'pc_a' }));
        try {
            await waitForHomeGovernance(() => expect(sibling.getCurrent().data?.connections[0]?.runtime.checkedAt).toBe(200));
            // A normal sibling Action has published the daemon's newer check;
            // the already-mounted header must consume it without remounting.
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
                Array<{ key: string; text: string }> | undefined;
            expect(meta?.find(fact => fact.key === 'status')?.text).toBe('settingsProviders.status.needsAttention');
        } finally {
            // The newer admitted observation survives a subsequent optional
            // Machine describe refusal; that refusal is not a health result.
            providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async () => ({
                status: 'error', error: createProviderErrorV1('provider_secret_missing'),
            }));
            await act(async () => {
                finishProbe?.({ status: 'error', error: createProviderErrorV1('provider_endpoint_unavailable') });
                await Promise.resolve();
            });
        }
        await waitForHomeGovernance(() => {
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
                Array<{ key: string; text: string }> | undefined;
            expect(meta?.find(fact => fact.key === 'status')?.text).toBe('settingsProviders.status.needsAttention');
            expect(findTestRow(screen)?.props.subtitle).toContain('connectedServicesCollection.checkedAt');
            expect(findTestRow(screen)?.props.subtitle).not.toContain('settingsProviders.errors.unreachableDescription');
        });
    });

    it('shows the latest canonical check after a successful Test instead of retaining a competing success', async () => {
        state.connection = connection({ probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:stable',
            authorized: true, grants: { accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid' },
            runtime: { health: 'unreachable', modelCount: 467, checkedAt: 100, endpoints: [{
                endpointTemplateId: 'openai-chat', status: 'unreachable', activity: 'idle',
                observedAt: 100, errorCode: 'provider_endpoint_unreachable', retryAt: null,
            }] },
        });
        probeProviderConnection.mockImplementationOnce(async () => {
            state.connection = connection({ ...state.connection,
                runtime: { health: 'available', modelCount: 467, checkedAt: 200, endpoints: [{
                    endpointTemplateId: 'openai-chat', status: 'available', activity: 'idle',
                    observedAt: 200, errorCode: null, retryAt: null,
                }] },
            });
            return { status: 'success', models: [], requestFingerprint: 'probe-request:v1:detail' };
        });
        const detail = () => <DetailNavigationBoundary>
            <ProviderConnectionDetailScreen connectionId="pc_a" />
        </DetailNavigationBoundary>;
        const screen = await renderScreen(detail());
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.errors.unreachableDescription'));
        await pressAndFlush(findTestRow(screen));
        await waitForHomeGovernance(() => {
            expect(findTestRow(screen)?.props.subtitle).toContain('connectedServicesCollection.checkedAt');
            expect(findTestRow(screen)?.props.subtitle).not.toContain('settingsProviders.errors.unreachableDescription');
        });

        state.connection = connection({ ...state.connection,
            runtime: { health: 'needs_attention', modelCount: 467, checkedAt: 300, endpoints: [{
                endpointTemplateId: 'openai-chat', status: 'unauthorized', activity: 'idle',
                observedAt: 300, errorCode: 'provider_endpoint_unauthorized', retryAt: null,
            }] },
        });
        state.focused = false;
        await screen.update(detail());
        state.focused = true;
        await screen.update(detail());
        await flushHookEffects();
        expect(findTestRow(screen)?.props.subtitle).toContain('connectedServicesCollection.checkedAt');
        expect(findTestRow(screen)?.props.subtitle).not.toContain('settingsProviders.errors.unauthorizedDescription');
        await screen.unmount();
        const reopened = await renderScreen(detail());
        await waitForHomeGovernance(() => expect(findTestRow(reopened)?.props.subtitle)
            .toContain('settingsProviders.errors.unauthorizedDescription'));
        const meta = findComposite(reopened, 'provider-connection-header', 'meta')?.props.meta as
            Array<{ key: string; text: string }> | undefined;
        expect(meta?.find(fact => fact.key === 'status')?.text).toBe('settingsProviders.status.needsAttention');
    });

    it('normalizes a thrown probe failure through the shared typed Provider boundary', async () => {
        state.connection = connection({ probeCapability: 'catalog' });
        probeProviderConnection.mockRejectedValueOnce(new Error('socket implementation detail'));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);

        await pressAndFlush(testRow);

        await waitForHomeGovernance(() => {
            const updatedTestRow = findTestRow(screen);
            expect(updatedTestRow?.props.subtitle).toBeTruthy();
            expect(updatedTestRow?.props.subtitle).not.toContain('socket implementation detail');
        });
    });

    it('clears the previous machine probe result when the target machine changes', async () => {
        state.connection = connection({
            probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:machine-a',
            authorized: true,
            grants: { accountEnabled: true, accountState: 'valid', effectiveState: 'valid' },
        });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        probeProviderConnection.mockImplementationOnce(publishSuccessfulProbe);
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findTestRow(screen)).toBeDefined());
        const testRow = findTestRow(screen);
        await pressAndFlush(testRow);
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.status.available'));

        state.connection = connection({ ...state.connection,
            runtime: { health: 'not_checked', modelCount: null, checkedAt: null, endpoints: [] },
        });
        await act(async () => {
            await administrationTarget.controller.select('machine-b');
        });
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle).toBeNull());
    });

    it('ignores a probe response that completes after the target machine changes', async () => {
        state.connection = connection({ probeCapability: 'catalog' });
        let resolveProbe: ((value: unknown) => void) | undefined;
        probeProviderConnection.mockReturnValueOnce(new Promise((resolve) => { resolveProbe = resolve; }));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);
        await act(async () => { testRow?.props.onPress?.(); });
        await act(async () => { await administrationTarget.controller.select('machine-b'); });
        await act(async () => {
            resolveProbe?.({ status: 'success', models: [], requestFingerprint: 'probe-request:v1:late' });
            await Promise.resolve();
        });
        await waitForHomeGovernance(() => expect(findTestRow(screen)).toBeDefined());
        const updated = findTestRow(screen);
        expect(updated?.props.subtitle).toBeNull();
        expect(updated?.props.loading).toBe(false);
    });

    it('retains successful Test connection truth across a display-only rename', async () => {
        state.connection = connection({
            displayName: 'Original name', displayNameMode: 'custom', revision: 1,
            probeCapability: 'catalog', authorized: true,
            probeObservationIdentity: 'probe-observation:v1:current-observation',
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
        });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        probeProviderConnection.mockImplementationOnce(publishSuccessfulProbe);
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findTestRow(screen)).toBeDefined());
        const testRow = findTestRow(screen);
        await pressAndFlush(testRow);
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.status.available'));

        state.connection = connection({
            ...state.connection,
            displayName: 'Renamed only', displayNameMode: 'custom', revision: 2,
            probeCapability: 'catalog', authorized: true,
            probeObservationIdentity: 'probe-observation:v1:current-observation',
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
        });
        const nameField = () => findComposite(screen, 'provider-connection-name', 'onChangeText');
        await act(async () => { nameField()?.props.onChangeText('Renamed only'); });
        await act(async () => { nameField()?.props.onSubmitEditing(); });
        await waitForHomeGovernance(() => expect(findComposite(screen, 'provider-connection-header', 'title')?.props.title)
            .toBe('Renamed only'));
        expect(stored.catalog.connections[0]?.displayName).toBe('Renamed only');

        expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.status.available');
    });

    it.each(['success', 'not_supported', 'error'] as const)('invalidates the %s Test result when the daemon observation identity changes', async outcome => {
        const facts = {
            revision: 1,
            probeCapability: 'catalog', authorized: true,
            credential: { required: true, accountBound: true, boundMachineIds: [] },
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
        };
        state.connection = connection({
            ...facts,
            probeObservationIdentity: 'probe-observation:v1:secret-record-one',
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const { renderHook } = await import('@/dev/testkit/hooks/renderHook');
        const { useProviderConnections } = await import('@/providers/hooks/useProviderConnections');
        const sibling = await renderHook(() => useProviderConnections({ enabled: true,
            machineId: 'machine-a', serverId: account.serverId, connectionId: 'pc_a' }));
        if (outcome === 'not_supported') probeProviderConnection.mockResolvedValueOnce({ status: 'not_supported' });
        if (outcome === 'error') probeProviderConnection.mockResolvedValueOnce({ status: 'error',
            error: createProviderErrorV1('provider_endpoint_unreachable') });
        await pressAndFlush(findTestRow(screen));
        expect(findTestRow(screen)?.props.subtitle).toContain(outcome === 'success'
            ? 'settingsProviders.detail.testSucceeded' : outcome === 'not_supported'
                ? 'settingsProviders.detail.testNotSupported' : 'settingsProviders.errors.unreachableDescription');
        state.connection = connection({
            ...facts,
            probeObservationIdentity: 'probe-observation:v1:secret-record-two',
        });
        await act(async () => { await sibling.getCurrent().refresh('machine'); });
        await waitForHomeGovernance(() => {
            expect(sibling.getCurrent().data?.connections[0]?.probeObservationIdentity)
                .toBe('probe-observation:v1:secret-record-two');
            expect(findTestRow(screen)?.props.subtitle).toBeNull();
        });
    });

    it('ignores a probe response that completes after the daemon observation identity changes', async () => {
        const facts = {
            revision: 1,
            probeCapability: 'catalog', authorized: true,
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
        };
        state.connection = connection({
            ...facts,
            probeObservationIdentity: 'probe-observation:v1:request-one',
        });
        let resolveProbe: ((value: unknown) => void) | undefined;
        probeProviderConnection.mockReturnValueOnce(new Promise((resolve) => { resolveProbe = resolve; }));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const { renderHook } = await import('@/dev/testkit/hooks/renderHook');
        const { useProviderConnections } = await import('@/providers/hooks/useProviderConnections');
        const sibling = await renderHook(() => useProviderConnections({ enabled: true,
            machineId: 'machine-a', serverId: account.serverId, connectionId: 'pc_a' }));
        const testRow = findTestRow(screen);
        await act(async () => { testRow?.props.onPress?.(); });

        state.connection = connection({
            ...facts,
            probeObservationIdentity: 'probe-observation:v1:request-two',
        });
        await act(async () => { await sibling.getCurrent().refresh('machine'); });
        await waitForHomeGovernance(() => expect(sibling.getCurrent().data?.connections[0]?.probeObservationIdentity)
            .toBe('probe-observation:v1:request-two'));
        await act(async () => {
            resolveProbe?.({ status: 'success', models: [], requestFingerprint: 'probe-request:v1:late' });
            await Promise.resolve();
        });

        const updated = findTestRow(screen);
        expect(updated?.props.subtitle).toBeNull();
        expect(updated?.props.loading).toBe(false);
    });

    it('fails closed when a null-identity daemon replaces an otherwise identical connection snapshot', async () => {
        state.connection = connection({
            probeCapability: 'catalog',
            probeObservationIdentity: null,
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);
        await pressAndFlush(testRow);
        expect(findTestRow(screen)?.props.subtitle)
            .toBeNull();
    });

    it('conservatively clears legacy-daemon probe truth when revision or projected security state changes', async () => {
        state.connection = connection({
            probeCapability: 'catalog',
            revision: 1,
            credential: { required: true, accountBound: false, boundMachineIds: [] },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);
        state.connection = connection({
            probeCapability: 'catalog',
            revision: 2,
            credential: { required: true, accountBound: true, boundMachineIds: [] },
        });
        await pressAndFlush(testRow);
        expect(findTestRow(screen)?.props.subtitle)
            .toBeNull();
    });

    it('ignores a probe response that completes after the connection security scope changes', async () => {
        state.connection = connection({
            probeCapability: 'catalog', revision: 1, scope: 'account',
            endpoints: [{
                endpointTemplateId: 'responses', protocol: 'openai-responses',
                baseUrl: 'https://account.example/v1', effectiveSource: 'accountOverride',
            }],
        });
        let resolveProbe: ((value: unknown) => void) | undefined;
        probeProviderConnection.mockReturnValueOnce(new Promise((resolve) => { resolveProbe = resolve; }));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const testRow = findTestRow(screen);
        await act(async () => { testRow?.props.onPress?.(); });

        state.connection = connection({
            probeCapability: 'catalog', revision: 1, scope: 'machine',
            endpoints: [{
                endpointTemplateId: 'responses', protocol: 'openai-responses',
                baseUrl: 'http://127.0.0.1:8080/v1', effectiveSource: 'machineOverride',
            }],
        });
        await screen.update(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await act(async () => {
            resolveProbe?.({ status: 'success', models: [], requestFingerprint: 'probe-request:v1:late' });
            await Promise.resolve();
        });

        const updated = findTestRow(screen);
        expect(updated?.props.subtitle).toBeNull();
        expect(updated?.props.loading).toBe(false);
    });

    it('keeps the canonical last check while an access mutation is pending', async () => {
        state.connection = connection({
            probeCapability: 'catalog',
            probeObservationIdentity: 'probe-observation:v1:access-before-mutation',
            scope: 'account',
            grants: {
                accountEnabled: true,
                enabledMachineIds: [],
                accountState: 'valid',
                machineState: 'absent',
                effectiveState: 'valid',
            },
        });
        const stored = installDetailCatalog({ catalogSource: 'probe' });
        await enableDetailAccountConnection(stored);
        probeProviderConnection.mockImplementationOnce(publishSuccessfulProbe);
        const write = createDeferred<void>();
        account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            respondAfter: write.promise, body: { status: 'updated', revision: stored.revision + 1, cursor: stored.revision + 1 },
        });
        const writesBeforeMutation = accountCatalogWrites().length;
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findTestRow(screen)).toBeDefined());
        await openAdvanced(screen);
        const testRow = findTestRow(screen);
        await pressAndFlush(testRow);
        await waitForHomeGovernance(() => expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.status.available'));

        const accountRow = screen.findAllByType(Item)
            .find((item) => item.props.title === 'settingsProviders.detail.accountAccess');
        await act(async () => { accountRow?.props.rightElement.props.onValueChange(false); });

        expect(findTestRow(screen)?.props.subtitle)
            .toContain('settingsProviders.status.available');
        await waitForHomeGovernance(() => expect(accountCatalogWrites()).toHaveLength(writesBeforeMutation + 1));
        await act(async () => { write.resolve(); await flushHookEffects(); });
    });

    it('retries the exact typed detail mutation instead of substituting a connection read', async () => {
        state.connection = connection({ endpoints: [{ endpointTemplateId: 'endpoint_main', protocol: 'openai-chat',
            baseUrl: 'https://acme.test/v1', defaultBaseUrl: 'https://acme.test/v1',
            accountOverrideBaseUrl: null, machineOverrideBaseUrl: null, effectiveSource: 'template' }] });
        run.mockResolvedValue({
            status: 'error',
            error: createProviderErrorV1('provider_endpoint_unavailable', {
                connectionId: 'pc_a', machineId: 'machine-a',
            }),
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const field = () => findComposite(screen, 'provider-connection-endpoint.endpoint_main.machine', 'onChangeText');
        expect(field()).toBeDefined();
        await act(async () => { field()?.props.onChangeText('https://machine.example/v1'); });
        await act(async () => { await field()?.props.onSubmitEditing(); });
        await waitForHomeGovernance(() => expect(findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.retry')).toBeDefined());
        const retry = findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.retry');
        expect(retry).toBeDefined();
        await act(async () => { await retry?.props.onPress?.(); });

        await waitForHomeGovernance(() => expect(run).toHaveBeenCalledTimes(2));
        expect(run.mock.calls[1]).toEqual(run.mock.calls[0]);
    });

    it('reviews an unknown detail mutation by refreshing the current connection without replay', async () => {
        installDetailCatalog();
        account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, { dispatchThenFail: true });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const accountRow = screen.findAllByType(Item)
            .find((item) => item.props.title === 'settingsProviders.detail.accountAccess');

        await act(async () => { await accountRow?.props.rightElement.props.onValueChange(true); });
        await waitForHomeGovernance(() => expect(findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.reviewCurrentState')).toBeDefined());
        const review = findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.reviewCurrentState');
        expect(review).toBeDefined();
        const readsBeforeReview = providerHarness.state.requests.filter(
            (request) => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE,
        ).length;
        await act(async () => { await review?.props.onPress?.(); });

        await waitForHomeGovernance(() => expect(providerHarness.state.requests.filter(
            request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE,
        )).toHaveLength(readsBeforeReview + 1));
        expect(accountCatalogWrites()).toHaveLength(1);
        expect(run).not.toHaveBeenCalled();
        expect(providerHarness.state.requests.filter(
            (request) => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE,
        )).toHaveLength(readsBeforeReview + 1);
        // The fresh read settled the question, so the "needs review" notice leaves with it.
        expect(findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.reviewCurrentState')).toBeUndefined();
    });

    it('shows account access and machine grants together for a mixed connection', async () => {
        state.connection = connection({
            scope: 'machine', authorized: true,
            grants: {
                accountEnabled: true, enabledMachineIds: ['machine-a'],
                accountState: 'valid', machineState: 'valid', effectiveState: 'valid',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const titles = presentedTitles(screen);
        expect(titles).toContain('settingsProviders.detail.accountAccess');
        // Machine rows are named by the canonical Administration candidate
        // projection, not by a second lookup in the active server's store.
        expect(titles).toContain('Mac');
        expect(titles).toContain('Linux box');
    });

    it('enables the exact selected machine from its not-enabled recovery action', async () => {
        state.connection = connection({
            scope: 'machine',
            authorized: false,
            grants: {
                accountEnabled: false, enabledMachineIds: [],
                accountState: 'absent', machineState: 'absent', effectiveState: 'absent',
            },
            authorizationError: createProviderErrorV1('provider_not_enabled_on_machine', {
                connectionId: 'pc_a',
                machineId: 'machine-a',
            }),
        });
        const stored = installDetailCatalog();

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const enable = findProviderRecoveryAction(screen, 'settingsProviders.errors.actions.enableOnMachine');
        expect(enable).toBeDefined();

        await pressAndFlush(enable);

        await waitForHomeGovernance(() => expect(run).toHaveBeenCalledOnce());
        expect(stored.writes).toBe(0);
        expect(run.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ action: 'setEnabled', machineId: 'machine-a',
            connectionId: 'pc_a', enabled: true, scope: 'machine' }));
    });

    it('returns a successfully deleted connection to the Provider index without requiring back history', async () => {
        const stored = installDetailCatalog();
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const remove = findMenuAction(screen, 'delete');

        await pressAndFlush(remove);

        await waitForHomeGovernance(() => expect(router.replace).toHaveBeenCalledWith('/(app)/settings/providers'));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.connections).toEqual([]);
        expect(run).not.toHaveBeenCalled();
        expect(router.replace).toHaveBeenCalledWith('/(app)/settings/providers');
        expect(router.back).not.toHaveBeenCalled();
    });

    it('keeps the duplicate draft pending native confirmation and preserves it after decline', async () => {
        await account.restore({ accountId: 'duplicate-approval-account', serverIdentityId: 'srv_provider_detail', machines: [] });
        await account.home.requireUiApproval(account.serverId, 'providers.connections.duplicate');
        const stored = installDetailCatalog();
        const decision = createDeferred<boolean>();
        confirm.mockImplementationOnce(() => decision.promise);
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, null);
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'duplicate')).toBeDefined());
        await pressAndFlush(findMenuAction(screen, 'duplicate'));
        await act(async () => { screen.changeTextByTestId('provider-connection-duplicate-name', 'Work copy'); });
        const button = () => findComposite(screen, 'provider-connection-duplicate-save', 'loading');
        await act(async () => { button()?.props.onPress(); });
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledOnce());
        await waitForHomeGovernance(() => expect(button()?.props.disabled).toBe(true));
        expect(button()?.props.loading).toBe(true);
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
        expect(stored.writes).toBe(0);
        expect(router.push).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(screen.findByTestId('provider-connection-duplicate-approval')).toBeNull();
        expect(findComposite(screen, 'provider-connection-duplicate-name', 'value')?.props.value).toBe('Work copy');
        await act(async () => { decision.resolve(false); });
        await waitForHomeGovernance(() => expect(button()?.props.disabled).toBe(false));
        expect(findComposite(screen, 'provider-connection-duplicate-name', 'value')?.props.value).toBe('Work copy');
        expect(stored.writes).toBe(0);
        expect(router.push).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
    });

    it('keeps explicit UI Ask in native confirmation and navigates only after its real terminal result', async () => {
        await account.restore({ accountId: 'default-approval-account', serverIdentityId: 'srv_provider_detail', machines });
        await account.home.requireUiApproval(account.serverId, 'providers.connections.delete');
        const stored = installDetailCatalog();
        const decision = createDeferred<boolean>();
        confirm.mockImplementationOnce(() => decision.promise);
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect({
            remove: findMenuAction(screen, 'delete'), titles: presentedTitles(screen),
            requests: providerHarness.state.requests,
        }).toMatchObject({ remove: expect.anything() }));
        await act(async () => {
            const remove = findMenuAction(screen, 'delete');
            expect(remove).toBeDefined();
            remove!.props.onPress();
            remove!.props.onPress();
            await flushHookEffects();
        });
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledOnce());
        expect(run).not.toHaveBeenCalled();
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
        expect(stored.writes).toBe(0);
        expect(router.replace).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(true);
        await act(async () => { decision.resolve(true); });
        await waitForHomeGovernance(() => expect(router.replace).toHaveBeenCalledWith('/(app)/settings/providers'));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.connections).toEqual([]);
        expect(run).not.toHaveBeenCalled();
        expect(accountCatalogWrites()).toEqual([expect.objectContaining({ serverId: account.serverId })]);
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
    });

    it('leaves the selected sibling open when a committed deletion receipt arrives', async () => {
        await account.restore({ accountId: 'delete-receipt-account', serverIdentityId: 'srv_provider_detail', machines });
        await account.home.requireUiApproval(account.serverId, 'providers.connections.delete');
        const receipt = createDeferred<void>();
        const stored = installDetailCatalog({ siblingId: 'pc_b', writeReceipt: receipt.promise });
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');

        await withPopoverWebGlobals(async () => {
            window.location.pathname = '/settings/providers/pc_a';
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')).toBeDefined());
            await pressAndFlush(findMenuAction(screen, 'delete'));
            await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
            expect(stored.catalog.connections.map(connection => connection.id)).toEqual(['pc_b']);
            expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(true);

            window.location.pathname = '/settings/providers/pc_b';
            await act(async () => { receipt.resolve(); await flushHookEffects(); });
            await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')?.props.disabled).not.toBe(true));

            expect(router.replace).not.toHaveBeenCalled();
            expect(stored.writes).toBe(1);
            expect(stored.catalog.connections.map(connection => connection.id)).toEqual(['pc_b']);
        });
    });

    it('keeps native confirmation on its captured Account catalog when machine selection moves', async () => {
        await account.restore({ accountId: 'captured-machine-approval-account', serverIdentityId: 'srv_provider_detail', machines });
        await account.home.requireUiApproval(account.serverId, 'providers.connections.delete');
        const stored = installDetailCatalog();
        const decision = createDeferred<boolean>();
        confirm.mockImplementationOnce(() => decision.promise);
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')).toBeDefined());
        await pressAndFlush(findMenuAction(screen, 'delete'));
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledOnce());
        expect(stored.writes).toBe(0);
        expect(router.replace).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
        await act(async () => { await account.selectMachine(account.serverId, 'machine-b'); await flushHookEffects(); });
        await act(async () => { decision.resolve(true); });
        await waitForHomeGovernance(() => expect(router.replace).toHaveBeenCalledWith('/(app)/settings/providers'));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.connections).toEqual([]);
        expect(run).not.toHaveBeenCalled();
        expect(router.replace).toHaveBeenCalledTimes(1);
        expect(accountCatalogWrites()).toEqual([expect.objectContaining({ serverId: account.serverId })]);
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
    });

    it('admits one native confirmation and re-enables deletion after cancellation without writing', async () => {
        await account.restore({ accountId: 'cancelled-approval-account', serverIdentityId: 'srv_provider_detail', machines });
        await account.home.requireUiApproval(account.serverId, 'providers.connections.delete');
        const stored = installDetailCatalog();
        const decision = createDeferred<boolean>();
        confirm.mockImplementationOnce(() => decision.promise);
        await account.home.selectHomes([account.serverId]);
        await account.selectMachine(account.serverId, 'machine-a');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')).toBeDefined());
        await act(async () => {
            const remove = findMenuAction(screen, 'delete');
            remove?.props.onPress();
            remove?.props.onPress();
            await flushHookEffects();
        });
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledOnce());
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
        expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(true);
        expect(stored.writes).toBe(0);
        expect(router.replace).not.toHaveBeenCalled();
        await act(async () => { decision.resolve(false); });
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(false));
        expect(run).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(stored.writes).toBe(0);
        confirm.mockResolvedValueOnce(false);
        await pressAndFlush(findMenuAction(screen, 'delete'));
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledTimes(2));
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(false));
        expect(run).not.toHaveBeenCalled();
        expect(stored.writes).toBe(0);
        expect(router.replace).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        expect(account.home.artifacts(account.serverId).list()).toEqual([]);
    });

    it('admits one waived delete mutation and re-enables the action after transport failure', async () => {
        installDetailCatalog();
        const deletion = createDeferred<void>();
        account.home.answer(account.serverId, `POST ${PROVIDER_CONNECTIONS_ROWS_ROUTE_V1}`, {
            respondAfter: deletion.promise, dispatchThenFail: true,
        });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')).toBeDefined());
        await act(async () => {
            const remove = findMenuAction(screen, 'delete');
            remove?.props.onPress();
            remove?.props.onPress();
            await flushHookEffects();
        });
        await waitForHomeGovernance(() => expect(accountCatalogWrites()).toHaveLength(1));
        expect(confirm).not.toHaveBeenCalled();
        expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(true);
        await act(async () => { deletion.resolve(); await flushHookEffects(); });
        await waitForHomeGovernance(() => expect(findMenuAction(screen, 'delete')?.props.disabled).toBe(false));
        expect(router.replace).not.toHaveBeenCalled();
        expect(accountCatalogWrites()).toHaveLength(1);
        expect(run).not.toHaveBeenCalled();
    });

    it('keeps peer Machine rows available and reads a peer only after selection', async () => {
        state.connection = connection({
            scope: 'machine', authorized: true,
            grants: { accountEnabled: true, enabledMachineIds: ['machine-a'],
                accountState: 'valid', machineState: 'valid', effectiveState: 'valid' },
        });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, async () =>
            createProviderConnectionsDescribeFixture({ connections: [createProviderConnectionViewFixture(state.connection!)] }));
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const reads = () => providerHarness.state.requests
            .filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE)
            .map(request => request.machineId);
        await openAdvanced(screen);
        const peer = screen.findAllByType(Item).find(item => item.props.title === machines[1]?.metadata?.displayName
            && typeof item.props.onPress === 'function');
        expect(peer).toBeDefined();
        expect(reads()).toEqual(['machine-a']);
        await act(async () => { peer!.props.onPress(); });
        await waitForHomeGovernance(() => expect(reads()).toEqual(['machine-a', 'machine-b']));
    });

    it.each([[true, 'settingsProviders.detail.onForAllMachines'], [false, 'common.off']] as const)(
        'shows a public address without a switch of its own on the machine row (on: %s)', async (on, says) => {
            state.connection = connection({
                scope: 'account', authorized: on,
                // A peer machine's own yes keeps the Machines section open.
                grants: { accountEnabled: on, enabledMachineIds: ['machine-b'],
                    accountState: on ? 'valid' : 'absent', machineState: 'absent', effectiveState: on ? 'valid' : 'absent' },
                authorizationError: on ? null : createProviderErrorV1('provider_connection_disabled', { connectionId: 'pc_a', machineId: 'machine-a' }),
            });
            const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await openAdvanced(screen);
            await waitForHomeGovernance(() => {
                const row = screen.findAllByType(Item).find(item => item.props.title === 'Mac');
                expect(row?.props).toMatchObject({ detail: says });
                expect(row?.props.rightElement).toBeUndefined();
            });
        });

    it('labels account and machine grant switches with their owning rows', async () => {
        state.connection = connection({
            scope: 'machine', authorized: true,
            grants: {
                accountEnabled: true, enabledMachineIds: ['machine-a'],
                accountState: 'valid', machineState: 'valid', effectiveState: 'valid',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const switchRows = screen.findAllByType(Item).filter((item) => (
            typeof item.props.rightElement?.props?.onValueChange === 'function'
        ));

        expect(switchRows.length).toBeGreaterThan(0);
        for (const row of switchRows) {
            expect(row.props.rightElement.props.accessibilityLabel).toBe(row.props.title);
        }
    });

    it('qualifies endpoint reset and machine-override actions with their protocol', async () => {
        state.connection = connection({
            endpoints: [
                {
                    endpointTemplateId: 'responses', protocol: 'openai-responses',
                    baseUrl: 'https://gateway.example/responses', effectiveSource: 'accountOverride',
                },
                {
                    endpointTemplateId: 'anthropic', protocol: 'anthropic',
                    baseUrl: 'https://gateway.example/anthropic', effectiveSource: 'template',
                },
            ],
        });
        expect(createProviderConnectionsDescribeFixture({
            connections: [state.connection as ReturnType<typeof createProviderConnectionViewFixture>],
        }).connections[0]?.endpoints).toHaveLength(2);
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const actionRows = screen.findAllByType(Item).filter((item) => (
            item.props.title === 'settingsProviders.detail.resetEndpoint'
            || item.props.title === 'settingsProviders.detail.endpointMachine'
        ));

        expect(actionRows.map((item) => item.props.accessibilityLabel)).toEqual([
            'settingsProviders.authoring.protocol.openai-responses.title, settingsProviders.detail.endpointDefault, settingsProviders.detail.resetEndpoint',
            'settingsProviders.authoring.protocol.openai-responses.title, settingsProviders.detail.endpointMachine',
            'settingsProviders.authoring.protocol.anthropic.title, settingsProviders.detail.endpointMachine',
        ]);
    });

    it('keeps account/default and machine endpoint controls visible under a machine override', async () => {
        state.connection = connection({
            endpoints: [{
                endpointTemplateId: 'responses', protocol: 'openai-responses',
                baseUrl: 'http://127.0.0.1:8080/v1', effectiveSource: 'machineOverride',
                defaultBaseUrl: 'https://provider.example/v1',
                accountOverrideBaseUrl: 'https://account.example/v1',
                machineOverrideBaseUrl: 'http://127.0.0.1:8080/v1',
            }],
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const rows = screen.findAllByType(Item);
        const fieldValue = (fieldTestID: string) => screen.findAllByTestId(fieldTestID)
            .find((node) => typeof node.props.value === 'string')?.props.value;

        // Each address is shown once, as its field's value (no repeated URL rows).
        expect(fieldValue('provider-connection-endpoint.responses.account')).toBe('https://account.example/v1');
        expect(fieldValue('provider-connection-endpoint.responses.machine')).toBe('http://127.0.0.1:8080/v1');
        expect(rows.filter((row) => row.props.title === 'settingsProviders.detail.resetEndpoint'))
            .toHaveLength(2);
    });

    it.each([
        ['provider_account_grant_stale', 'settingsProviders.errors.actions.reviewAccountGrant'],
        ['provider_machine_grant_stale', 'settingsProviders.errors.actions.reviewMachineGrant'],
    ] as const)('renders stale %s access as off with an actionable review', async (code, actionTitle) => {
        state.connection = connection({
            scope: 'machine',
            authorized: false,
            grants: {
                accountEnabled: true, enabledMachineIds: ['machine-a'],
                accountState: 'stale', machineState: 'stale', effectiveState: 'stale',
            },
            authorizationError: {
                v: 1, code, retryable: false,
                action: code === 'provider_account_grant_stale' ? 'review_account_grant' : 'review_machine_grant',
                connectionId: 'pc_a', machineId: 'machine-a',
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const account = screen.findAllByType(Item)
            .find((item) => item.props.title === 'settingsProviders.detail.accountAccess');
        const machine = screen.findAllByType(Item).find((item) => item.props.title === 'Mac');
        expect(account?.props.rightElement.props.value).toBe(false);
        await waitForHomeGovernance(() => expect(machine?.props.rightElement.props.value).toBe(false));
        expect(machine?.props.rightElement.props.value).toBe(false);
        if (code === 'provider_account_grant_stale') {
            // The page is where Review account access leads: the cause sits under the switch that repairs it.
            expect(account?.props.subtitle).toBe('settingsProviders.accountAccessStale');
            expect(presentedTitles(screen)).not.toContain(actionTitle);
        } else {
            expect(presentedTitles(screen)).toContain(actionTitle);
        }
    });

    it('presents account and current-machine grant validity independently', async () => {
        state.connection = connection({
            scope: 'machine', authorized: true,
            grants: {
                accountEnabled: false,
                enabledMachineIds: ['machine-a'],
                accountState: 'stale',
                machineState: 'valid',
                effectiveState: 'valid',
            },
            authorizationError: null,
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const account = screen.findAllByType(Item)
            .find((item) => item.props.title === 'settingsProviders.detail.accountAccess');
        const machine = screen.findAllByType(Item).find((item) => item.props.title === 'Mac');

        expect(account?.props.rightElement.props.value).toBe(false);
        await waitForHomeGovernance(() => expect(machine?.props.rightElement.props.value).toBe(true));
        expect(machine?.props.rightElement.props.value).toBe(true);
    });

    it('offers direct manual-model recovery when enumeration is unavailable', async () => {
        state.connection = connection({
            probeCapability: 'none', manualModelPolicy: 'allowed',
            runtime: { health: 'not_checked', modelCount: null, checkedAt: null, endpoints: [] },
        });
        // Manual models are added on the connection's Models page, behind the detail's Models row.
        const { ProviderConnectionModelsScreen } = await import('./models/ProviderConnectionModelsScreen');
        const screen = await renderScreen(<ProviderConnectionModelsScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(presentedTitles(screen))
            .toContain('settingsProviders.models.add'));
    });

    it('renders daemon-owned per-agent Works with summaries without inferring protocols', async () => {
        state.connection = connection({
            icon: 'sparkle',
            compatibility: [{
                agentTargetKey: 'backend:codex', agentName: 'Codex', status: 'experimental',
                reasons: ['compatibility_evidence_missing'],
            }],
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const codex = screen.findAllByType(Item).find((item) => item.props.title === 'Codex');
        expect(codex?.props.rightElement.props.label).toBe('settingsProviders.compatibility.experimental');
        expect(codex?.props.subtitle).toBe('settingsProviders.compatibility.reasons.evidenceMissing');
    });

    it('keeps unknown compatibility fallback coverage at the presentation boundary', () => {
        expect(presentProviderCompatibilityReasons(['future_reason_from_newer_daemon']))
            .toEqual([{ descriptionKey: 'settingsProviders.compatibility.reasons.unknown', known: false }]);
    });

    it('retains the typed DNS cause when reopening a checked connection', async () => {
        const checkedAt = Date.now() - 5 * 60_000;
        state.connection = connection({
            probeCapability: 'catalog',
            runtime: { health: 'unreachable', modelCount: 2, checkedAt, endpoints: [{
                endpointTemplateId: 'openai-chat', status: 'unreachable', activity: 'idle', observedAt: checkedAt,
                errorCode: 'provider_endpoint_unreachable', retryAt: null,
                failureCause: { phase: 'providers.probe.resolve_host', errorClass: 'Error', errorCode: 'ENOTFOUND', httpStatus: null },
            }] },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findTestRow(screen)).toBeDefined());
        const result = findTestRow(screen)?.props.subtitle;
        expect(result).toContain('settingsProviders.errors.hostNotFoundDescription');
        expect(result).toContain('connectedServicesCollection.checkedAt');
    });

    it('uses the canonical connection presentation status instead of treating authorization as health', async () => {
        state.connection = connection({
            authorized: true,
            grants: {
                accountEnabled: true, enabledMachineIds: [],
                accountState: 'valid', machineState: 'absent', effectiveState: 'valid',
            },
            runtime: { health: 'unreachable', modelCount: 4, checkedAt: 1, endpoints: [] },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => {
            const meta = findComposite(screen, 'provider-connection-header', 'meta')?.props.meta as
                Array<{ key: string; text: string }> | undefined;
            expect(meta?.find((fact) => fact.key === 'status')?.text).toBe('settingsProviders.status.unreachable');
        });
    });

    it('distinguishes adopted local service ownership and offers managed start when installed', async () => {
        state.discoveryCandidates = [{
            v: 1, machineId: 'machine-a', contributionKey: 'acme.plugin/acme',
            providerName: 'Acme', endpointTemplateId: 'native', normalizedEndpointUrl: 'http://127.0.0.1:11434/',
            evidence: { kind: 'attributed_listener' }, ownership: 'adopted',
            connection: { status: 'matched', connectionId: 'pc_a' },
        }];
        state.localInstallations = [{
            v: 1, machineId: 'machine-a', contributionKey: 'acme.plugin/acme',
            providerName: 'Acme', status: 'installed_not_running', managedStartAvailable: true,
        }];
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        // One "Local runtime" row on this computer: who runs the server, and Start where Happier can.
        expect(screen.findAllByType(Item).map((item) => item.props.subtitle))
            .toContain('settingsProviders.local.runningOutsideHappier');
        expect(screen.findByTestId('provider-connection-local-start-managed')).not.toBeNull();
        await screen.pressByTestIdAsync('provider-connection-local-start-managed');
        await waitForHomeGovernance(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({
            action: 'startLocal', machineId: 'machine-a', connectionId: 'pc_a',
            contributionKey: 'acme.plugin/acme',
        }), 'start:acme.plugin/acme'));
    });

    it('opens an ordinary Provider connection without reading unrelated Connected Account labels', async () => {
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        connectedAccountProfileState.accounts = [{
            ref: { service: { pluginId: 'external.connected-service', localId: 'account' }, accountId: 'work' },
            status: 'connected',
            authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned',
            credentialRevision: 'csr_1111111111111111111111',
            configurationReady: true,
            configurationRevision: null,
            displayName: 'Work account',
            scopes: [],
        }];
        const reads = () => account.home.requestsFor(CONNECTED_PRESENTATION_ROWS_ROUTE_V1).length;
        const before = reads();
        await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await flushHookEffects();
        expect(reads() - before).toBe(0);
    });

    it('reads Connected Account labels for visible managed effects and stops reading when retained hidden', async () => {
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        connectedServiceRegistryState.entries = [{
            serviceId: 'external-account-service',
            service: {
                pluginId: 'external.connected-service',
                localId: 'account',
            },
            connectCommand: 'happier connect external-account-service',
            supportsOauth: true,
            projectedTitle: 'External account service',
        }];
        connectedAccountProfileState.accounts = [{
            ref: {
                service: {
                    pluginId: 'external.connected-service',
                    localId: 'account',
                },
                accountId: 'work',
            },
            status: 'connected',
            authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned',
            credentialRevision: 'csr_1111111111111111111111',
            configurationReady: true,
            configurationRevision: null,
            displayName: 'Work account',
            scopes: [],
        }];
        state.connection = connection({
            providerName: 'External Gateway',
            scope: 'machine',
            deployment: {
                kind: 'managedLocal',
                targetMachineId: 'machine-a',
                effects: {
                    implementationIdentity: {
                        pluginId: 'external.managed.provider',
                        localId: 'gateway',
                    },
                    protocols: ['openai-chat', 'openai-responses'],
                    connectedAccountPurposes: [{
                        purpose: 'upstream-account',
                        service: {
                            pluginId: 'external.connected-service',
                            localId: 'account',
                        },
                        required: true,
                        target: {
                            kind: 'account',
                            account: {
                                service: {
                                    pluginId: 'external.connected-service',
                                    localId: 'account',
                                },
                                accountId: 'work',
                            },
                        },
                    }],
                },
            },
        });

        const route = CONNECTED_PRESENTATION_ROWS_ROUTE_V1;
        const respondWithLabel = (label: string, revision: number) => {
            account.home.answer(account.serverId, route, { body: ConnectedPresentationRowReadResponseV1Schema.parse({
                status: 'present', revision, content: {
                    t: 'plain', v: { v: 1, entries: [{
                        v: 1,
                        subject: { kind: 'account', account: { service: { pluginId: 'external.connected-service', localId: 'account' }, accountId: 'work' } },
                        label,
                    }] },
                },
            }) });
        };
        respondWithLabel('Named work account', 1);
        const reads = () => account.home.requestsFor(route).length;
        const detail = (presented: boolean) => <PluginSurfaceFocusEligibilityProvider active={presented} presentationActive={presented}>
            <ProviderConnectionDetailScreen connectionId="pc_a" />
        </PluginSurfaceFocusEligibilityProvider>;
        const before = reads();
        const screen = await renderReadyProviderDetail(detail(true));
        const purposeLabel = () => screen.findAllByType(Item).find(
            item => item.props.testID === 'provider-connection-managed-purpose:upstream-account',
        )?.props.subtitle;
        await waitForHomeGovernance(() => expect(purposeLabel()).toBe('Named work account'));
        expect(reads() - before).toBe(1);
        const rows = screen.findAllByType(Item);
        const implementation = rows.find(
            (item) => item.props.testID === 'provider-connection-managed-implementation',
        );
        const titles = rows.map((item) => item.props.title);

        expect(titles).toEqual(expect.arrayContaining([
            'External Gateway',
            'External account service',
            'settingsProviders.authoring.protocolTitle',
            'settingsProviders.local.subscriptionPolicyTitle',
        ]));
        expect(titles).not.toContain('external.managed.provider/gateway');
        expect(titles).not.toContain('upstream-account');
        expect(titles).not.toContain('external.connected-service/account');
        expect(titles.some((title) => typeof title === 'string' && /(?:account|group):/.test(title))).toBe(false);
        expect(implementation?.props.subtitle).toEqual(expect.stringContaining(
            'settingsProviders.local.startedByHappier',
        ));
        expect(rows.map((item) => item.props.subtitle)).toEqual(expect.arrayContaining([
            'openai-chat · openai-responses',
            'settingsProviders.local.subscriptionPolicyDescription',
            'Named work account',
        ]));
        expect(rows.map((item) => item.props.testID)).toEqual(expect.arrayContaining([
            'provider-connection-managed-subscription-policy',
            'provider-connection-managed-implementation',
            'provider-connection-managed-protocols',
            'provider-connection-managed-purpose:upstream-account',
        ]));
        expect(rows.some(
            (item) => item.props.testID === 'provider-connection-managed-dependency',
        )).toBe(false);
        expect(rows.map((item) => item.props.title)).not.toContain('cliproxyapi');

        await screen.update(detail(false));
        const beforeWake = reads();
        respondWithLabel('Updated work account', 2);
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        await act(async () => publishHomeAccountChange(account.serverId, [CONNECTED_PRESENTATION_ACCOUNT_KV_KEY_V1]));
        await flushHookEffects();
        expect(reads() - beforeWake).toBe(0);

        await screen.update(detail(true));
        await waitForHomeGovernance(() => expect(purposeLabel()).toBe('Updated work account'));
        expect(reads() - beforeWake).toBe(1);
    });

    it('shows localized unavailable copy when the managed target machine is missing', async () => {
        state.connection = connection({
            providerName: 'Managed Gateway',
            scope: 'machine',
            deployment: {
                kind: 'managedLocal',
                targetMachineId: 'machine-missing',
                effects: {
                    implementationIdentity: {
                        pluginId: 'external.managed.provider',
                        localId: 'gateway',
                    },
                    protocols: ['openai-responses'],
                    connectedAccountPurposes: [],
                },
            },
        });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const implementation = screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-implementation',
        );

        expect(implementation?.props.subtitle).toBe(
            'settingsProviders.local.startedByHappier · common.unavailable',
        );
        expect(implementation?.props.subtitle).not.toContain('machine-missing');
    });

    it('renders a null managed effect as unavailable without hiding the external escape action', async () => {
        state.connection = connection({
            sourceStatus: 'unavailable',
            scope: 'machine',
            deployment: {
                kind: 'managedLocal',
                targetMachineId: 'machine-a',
                effects: null,
            },
        });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const rows = screen.findAllByType(Item);
        const unavailable = rows.find(
            (item) => item.props.testID === 'provider-connection-managed-unavailable',
        );

        expect(unavailable?.props.subtitle).toBe('settingsProviders.status.sourceUnavailable');
        expect(rows.some(
            (item) => item.props.testID === 'provider-connection-managed-use-external',
        )).toBe(true);
        expect(rows.some(
            (item) => item.props.testID === 'provider-connection-managed-implementation',
        )).toBe(false);
    });

    it('activates managed deployment with a structured group choice through the existing connection CAS', async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        connectedAccountProfileState.accounts = [{
            ref: {
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                accountId: 'work',
            },
            status: 'connected',
            authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned',
            credentialRevision: 'csr_2222222222222222222222',
            configurationReady: true,
            configurationRevision: null,
            displayName: 'Work account',
            scopes: [],
        }];
        connectedAccountProfileState.groups = [{
            v: 1,
            ref: {
                service: {
                    pluginId: 'happier.connected-account.openai',
                    localId: 'openai',
                },
                groupId: 'team',
            },
            incarnation: 'qualified-group-row-team',
            displayName: 'Team pool',
            policy: { v: 1, strategy: 'least_limited', autoSwitch: true },
            activeConnectedAccountId: 'work',
            generation: 1,
            runtimeStateRevision: 1,
            state: { status: 'ready' },
            createdAt: 1,
            updatedAt: 1,
            members: [{
                v: 1,
                connectedAccountId: 'work',
                priority: 1,
                enabled: true,
                state: {},
                createdAt: 1,
                updatedAt: 1,
            }],
        }];
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'upstream',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: true,
                }],
            },
        });
        const stored = installManagedDetailCatalog();

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-managed-configure')).toBeTruthy());
        const activate = screen.findAllByType(Item).find(
            (item) => item.props.title === 'settingsProviders.local.configureManaged',
        );

        expect(activate).toBeDefined();
        expect(presentedTitles(screen))
            .toContain('settingsProviders.local.subscriptionPolicyTitle');
        await pressAndFlush(activate);
        expect(run).not.toHaveBeenCalled();
        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        const chooser = screen.findAllByType(ConnectedAccountPurposeTargetChooser).find(
            (item) => item.props.testID === 'provider-connection-managed-purpose-chooser:openai-upstream',
        );
        expect(chooser?.props.localizedTextPluginId).toBe('happier.provider.cliproxyapi');
        await act(async () => {
            chooser?.props.onChange({
                kind: 'group',
                service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
                groupId: 'team',
            });
            for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
        });
        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-save') ?? undefined);
        await waitForHomeGovernance(() => expect({ writes: stored.writes, alerts: alert.mock.calls,
            errors: presentedTitles(screen), requests: accountCatalogWrites() }).toMatchObject({ writes: 1 }));
        expect(stored.catalog.connections[0]).toMatchObject({ revision: 1,
            deployment: { kind: 'managedLocal' },
            purposeBindingDefaults: {
                    'openai-upstream': {
                        kind: 'group',
                        service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
                        groupId: 'team',
                    },
            },
        });
        expect(run).not.toHaveBeenCalled();
    });

    it('keeps an unbound managed draft free of label reads and refuses a target the Account removed', async () => {
        // The draft survives a profile refresh, so a group removed after it was
        // chosen would otherwise be written to the daemon as a reference that
        // only fails later.
        connectedAccountProfileState.groups = [{
            v: 1,
            ref: {
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                groupId: 'team',
            },
            incarnation: 'qualified-group-row-team',
            displayName: 'Team pool',
            policy: { v: 1, strategy: 'least_limited', autoSwitch: true },
            activeConnectedAccountId: null,
            generation: 1,
            runtimeStateRevision: 1,
            state: { status: 'ready' },
            createdAt: 1,
            updatedAt: 1,
            members: [],
        }];
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'upstream',
                    service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                    required: true,
                }],
            },
        });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const route = CONNECTED_PRESENTATION_ROWS_ROUTE_V1;
        account.home.answer(account.serverId, route, { body: { status: 'absent' } });
        const before = account.home.requestsFor(route).length;
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await pressAndFlush(screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        ));
        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        expect(screen.findByType(ConnectedAccountPurposeTargetChooser).props.value).toBeNull();
        await flushHookEffects();
        expect(account.home.requestsFor(route).length - before).toBe(0);
        await act(async () => {
            screen.findAllByType(ConnectedAccountPurposeTargetChooser).find(
                (item) => item.props.testID === 'provider-connection-managed-purpose-chooser:upstream',
            )?.props.onChange({
                kind: 'group',
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                groupId: 'team',
            });
            for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
        });

        // The Account drops the group while the editor is still open, and the
        // user reloads the chooser's targets through its own refresh action.
        connectedAccountProfileState.groups = [];
        await refreshPurposeTargets(screen, 'provider-connection-managed-purpose-chooser:upstream');
        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-save') ?? undefined);

        expect(alert).toHaveBeenCalledWith(
            'settingsProviders.local.invalidPurposeTargetTitle',
            'settingsProviders.local.invalidPurposeTargetDescription',
        );
        expect(run).not.toHaveBeenCalled();
    });

    it('refuses managed connected-account configuration when the target belongs to another server Account', async () => {
        // Connected accounts, their labels, and the qualified-account transport
        // all come from the ACTIVE server's Account. Offering this Account's
        // choices for a target on another server would store a foreign
        // reference that only fails later on that server.
        await administrationTarget.controller.setMachines([
            { machineId: 'machine-a', displayName: 'Mac' },
            {
                machineId: 'machine-remote',
                displayName: 'Remote box',
                serverIdentityId: 'srv_b',
                serverId: 'server-b',
            },
        ]);
        await administrationTarget.controller.select('machine-remote', 'srv_b');
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-remote',
                connectedAccountPurposes: [{
                    purpose: 'telemetry',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: false,
                }],
            },
        });
        installDetailCatalog({ serverId: foreignServerId, saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'acme.plugin/acme' }, role: 'default', displayName: 'Acme',
            displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }) });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-managed-account-scope')).not.toBeNull());
        const testIDs = screen.findAllByType(Item).map((item) => item.props.testID);
        expect(testIDs).toContain('provider-connection-managed-account-scope');
        expect(testIDs).not.toContain('provider-connection-managed-configure');
        expect(run).not.toHaveBeenCalled();
    });

    it('synchronously retires an open Account purpose editor when the target switches to another server', async () => {
        await administrationTarget.controller.setMachines([
            { machineId: 'machine-a', displayName: 'Account A machine' },
            {
                machineId: 'machine-a',
                displayName: 'Account B machine',
                serverIdentityId: 'srv_b',
                serverId: 'server-b',
            },
        ]);
        connectedAccountProfileState.groups = [{
            v: 1,
            ref: {
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                groupId: 'account-a-team',
            },
            incarnation: 'qualified-group-row-account-a-team',
            displayName: 'Account A team',
            policy: { v: 1, strategy: 'least_limited', autoSwitch: true },
            activeConnectedAccountId: null,
            generation: 1,
            runtimeStateRevision: 1,
            state: { status: 'ready' },
            createdAt: 1,
            updatedAt: 1,
            members: [],
        }];
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'upstream',
                    service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                    required: true,
                }],
            },
        });
        installDetailCatalog({ serverId: foreignServerId, saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'acme.plugin/acme' }, role: 'default', displayName: 'Acme',
            displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }) });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await pressAndFlush(screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        ));
        expect(screen.findAllByType(ConnectedAccountPurposeTargetChooser)).toHaveLength(1);

        await act(async () => {
            await administrationTarget.controller.select('machine-a', 'srv_b');
            await Promise.resolve();
        });

        expect(screen.findAllByType(ConnectedAccountPurposeTargetChooser)).toHaveLength(0);
        expect(presentedTitles(screen))
            .not.toContain('Account A team');
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-managed-account-scope')).not.toBeNull());
        expect(screen.findAllByType(Item).map((item) => item.props.testID))
            .toContain('provider-connection-managed-account-scope');
        expect(run).not.toHaveBeenCalled();
    });

    it('submits optional unbound managed defaults without a local required-binding alert, but refuses an undeclared contribution', async () => {
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'telemetry',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: false,
                }],
            },
        });
        const stored = installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'acme.plugin/acme' }, role: 'default',
            displayName: 'Acme', displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }) });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const activate = screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        );

        await pressAndFlush(activate);
        expect(run).not.toHaveBeenCalled();
        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-save') ?? undefined);
        await waitForHomeGovernance(() => expect(presentedTitles(screen)).toContain('settingsProviders.errors.connectionConfigurationInvalidTitle'));
        expect(alert).not.toHaveBeenCalled();
        expect(stored.writes).toBe(0);
        expect(stored.catalog.connections[0]?.deployment.kind).toBe('external');
        expect(presentedTitles(screen)).toContain('settingsProviders.errors.connectionConfigurationInvalidTitle');
        expect(run).not.toHaveBeenCalled();
    });

    it('refuses an empty managed-purpose save only when the producer explicitly requires one binding', async () => {
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposeBindingPolicy: { minimumBound: 1 },
                connectedAccountPurposes: [{
                    purpose: 'telemetry',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: false,
                }],
            },
        });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await pressAndFlush(screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        ));
        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-save') ?? undefined);

        expect(alert).toHaveBeenCalledWith(
            'settingsProviders.local.invalidPurposeTargetTitle',
            'settingsProviders.local.invalidPurposeTargetDescription',
        );
        expect(run).not.toHaveBeenCalled();
    });

    it('reloads Connected Accounts through the canonical profile owner while the chooser is open', async () => {
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'telemetry',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: false,
                }],
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await pressAndFlush(screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        ));

        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        const chooser = screen.findAllByType(ConnectedAccountPurposeTargetChooser).find(
            (item) => item.props.testID === 'provider-connection-managed-purpose-chooser:telemetry',
        );
        expect(chooser?.props.reloadSubtitle).toBe('settingsProviders.status.disabled');

        const profileReads = () => account.home.requests.filter(request => request.serverId === account.serverId
            && request.path.split('?')[0] === '/v1/account/profile').length;
        const before = profileReads();
        await refreshPurposeTargets(screen, 'provider-connection-managed-purpose-chooser:telemetry', () => {
            expect(profileReads()).toBeGreaterThan(before);
        });
    });

    it('requires a structured target for required purposes and cancellation performs no write', async () => {
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'upstream',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: true,
                }],
            },
        });

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const activate = screen.findAllByType(Item).find(
            (item) => item.props.title === 'settingsProviders.local.configureManaged',
        );

        await pressAndFlush(activate);
        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-save') ?? undefined);
        expect(alert).toHaveBeenCalledWith(
            'settingsProviders.local.invalidPurposeTargetTitle',
            'settingsProviders.local.invalidPurposeTargetDescription',
        );
        expect(run).not.toHaveBeenCalled();

        // The English copy for the body this screen just raised must name an
        // action this screen offers. The only editor rendered for a managed
        // purpose is ConnectedAccountPurposeTargetChooser — there is no text
        // field — so instructing an `account:<id>` / `group:<id>` syntax would
        // send the user looking for an input that does not exist.
        const raisedBody = en.settingsProviders.local.invalidPurposeTargetDescription;
        expect(raisedBody).not.toMatch(/\b(account|group)\s*:\s*<?id>?/iu);
        // (The page's own Name field and model filter sit in other sections.)
        const managedSection = screen.findAllByType(ItemGroup)
            .find((group) => group.props.title === 'settingsProvidersCollection.managedTitle');
        expect(managedSection).toBeDefined();
        expect(managedSection?.findAllByType('TextInput')).toHaveLength(0);
        expect(managedSection?.findAllByType(ConnectedAccountPurposeTargetChooser).length).toBeGreaterThan(0);

        await pressAndFlush(screen.findByTestId('provider-connection-managed-purpose-cancel') ?? undefined);
        expect(run).not.toHaveBeenCalled();
        expect(screen.findAllByType(Item).some(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        )).toBe(true);
    });

    it('joins an edited managed-purpose draft to the existing unsaved-changes navigation guard', async () => {
        state.connection = connection({
            deployment: { kind: 'external' },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'telemetry',
                    service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                    required: false,
                }],
            },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const { ConnectedAccountPurposeTargetChooser } = await import(
            '@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser'
        );
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await pressAndFlush(screen.findAllByType(Item).find(
            (item) => item.props.testID === 'provider-connection-managed-configure',
        ));
        expect(navigationPreventRemove.enabled).toBe(false);

        await act(async () => {
            screen.findByType(ConnectedAccountPurposeTargetChooser).props.onChange({
                kind: 'account',
                account: {
                    service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                    accountId: 'work',
                },
            });
            await Promise.resolve();
        });

        expect(navigationPreventRemove.enabled).toBe(true);
        navigationPreventRemove.callback?.({ data: { action: { type: 'GO_BACK' } } });
        await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(
            'common.discardChanges',
            'common.unsavedChangesWarning',
            expect.any(Array),
        ));
        const buttons = alert.mock.calls.at(-1)?.[2] as Array<{ text: string; onPress?: () => void }>;
        await act(async () => { buttons.find((button) => button.text === 'common.keepEditing')?.onPress?.(); });

        expect(navigationDispatch).not.toHaveBeenCalled();
        expect(screen.findByTestId('provider-connection-managed-purpose-save')).not.toBeNull();
    });

    it('joins a typed manual-model draft to the same unsaved-changes guard and discards it on a machine change', async () => {
        state.connection = connection({ manualModelPolicy: 'allowed' });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => createProviderModelsFixture({
            connectionId: 'pc_a', connectionRevision: 0, manualModelPolicy: 'allowed', modelLoadAction: 'descriptor_absent',
            models: [{ id: 'model-one', name: 'Model one', source: 'static', stale: false, loadState: 'unknown', visibility: 'visible' }],
        }));
        // The manual-model editor lives on the connection's Models page, behind the detail's Models row.
        const { ProviderConnectionModelsScreen } = await import('./models/ProviderConnectionModelsScreen');
        const { getActiveUnsavedChangesGuard, runGuardedNavigation } = await import('@/utils/navigation/runGuardedNavigation');
        const screen = await renderScreen(<ProviderConnectionModelsScreen connectionId="pc_a" startAdding />);
        await flushHookEffects();
        const manualField = () => findComposite(screen, 'provider-manual-model-ids', 'onChangeText');
        expect(navigationPreventRemove.enabled).toBe(false);

        await act(async () => {
            manualField()?.props.onChangeText('draft-model');
            await flushHookEffects({ cycles: 1, turns: 2 });
        });

        // Leaving with the draft asks first; keeping it editing leaves everything in place.
        expect(navigationPreventRemove.enabled).toBe(true);
        navigationPreventRemove.callback?.({ data: { action: { type: 'GO_BACK' } } });
        await vi.waitFor(() => expect(alert).toHaveBeenCalled());
        const keepButtons = alert.mock.calls.at(-1)?.[2] as Array<{ text: string; onPress?: () => void }>;
        await act(async () => { keepButtons.find((button) => button.text === 'common.keepEditing')?.onPress?.(); });
        expect(navigationDispatch).not.toHaveBeenCalled();
        expect(manualField()?.props.value).toBe('draft-model');

        // Moving to another machine goes through the same guard; discarding clears the draft.
        let navigationResult: true | Promise<boolean> = true;
        await act(async () => {
            navigationResult = runGuardedNavigation(async () => { await administrationTarget.controller.select('machine-b'); });
            await flushHookEffects({ cycles: 1, turns: 2 });
        });
        const discardButtons = alert.mock.calls.at(-1)?.[2] as Array<{ style?: string; onPress?: () => void }>;
        await act(async () => {
            discardButtons.find((button) => button.style === 'destructive')?.onPress?.();
            await navigationResult;
        });
        expect(getActiveUnsavedChangesGuard()?.isDirtyRef.current).toBe(false);
        expect(run).not.toHaveBeenCalled();
    });

    it('edits future gateway defaults without rebinding the machine-applied purpose', async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        connectedAccountProfileState.accounts = [{
            ref: {
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                accountId: 'work',
            },
            status: 'connected',
            authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned',
            credentialRevision: 'csr_2222222222222222222222',
            configurationReady: true,
            configurationRevision: null,
            displayName: 'Work account',
            scopes: [],
        }];
        connectedAccountProfileState.groups = [{
            v: 1,
            ref: {
                service: { pluginId: 'happier.connected-account.openai', localId: 'openai' },
                groupId: 'future-team',
            },
            incarnation: 'qualified-group-row-future-team',
            displayName: 'Future team pool',
            policy: { v: 1, strategy: 'least_limited', autoSwitch: true },
            activeConnectedAccountId: 'work',
            generation: 1,
            runtimeStateRevision: 1,
            state: { status: 'ready' },
            createdAt: 1,
            updatedAt: 1,
            members: [{
                v: 1,
                connectedAccountId: 'work',
                priority: 1,
                enabled: true,
                state: {},
                createdAt: 1,
                updatedAt: 1,
            }],
        }];
        state.connection = connection({
            revision: 4,
            scope: 'machine',
            deployment: {
                kind: 'managedLocal',
                targetMachineId: 'machine-a',
                effects: {
                    implementationIdentity: {
                        pluginId: 'happier.provider.gateway',
                        localId: 'gateway',
                    },
                    protocols: ['openai-responses'],
                    connectedAccountPurposes: [{
                        purpose: 'upstream',
                        service: {
                            pluginId: 'happier.connected-account.openai',
                            localId: 'openai',
                        },
                        required: true,
                        target: {
                            kind: 'group',
                            service: {
                                pluginId: 'happier.connected-account.openai',
                                localId: 'openai',
                            },
                            groupId: 'team',
                        },
                    }],
                },
            },
            managedLocalOption: {
                targetMachineId: 'machine-a',
                connectedAccountPurposes: [{
                    purpose: 'upstream',
                    service: {
                        pluginId: 'happier.connected-account.openai',
                        localId: 'openai',
                    },
                    required: true,
                }],
            },
        });
        const stored = installManagedDetailCatalog();

        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const gateway = () => screen.findAll(node => typeof node.props.onChangeSlot === 'function'
            && typeof node.props.onChangePlacement === 'function')[0];
        await waitForHomeGovernance(() => expect(gateway()).toBeDefined());
        await act(async () => {
            gateway()?.props.onChangeSlot('openai-upstream', {
                kind: 'group',
                service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
                groupId: 'future-team',
            });
            for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
        });
        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        // The purpose keeps the page's whole scope once a slot is set; it never narrows to one family.
        expect(String(findComposite(screen, 'provider-connection-header', 'description')
            ?.props.description)).toBe('settingsProvidersCollection.gateway.description');
        expect(stored.catalog.connections[0]).toMatchObject({ revision: 5,
            deployment: { kind: 'managedLocal' },
            purposeBindingDefaults: {
                    'openai-upstream': expect.objectContaining({
                        kind: 'group',
                        groupId: 'future-team',
                    }),
            },
        });

        expect(state.connection?.deployment).toMatchObject({ kind: 'managedLocal', effects: {
            connectedAccountPurposes: [expect.objectContaining({ target: expect.objectContaining({ groupId: 'team' }) })],
        } });
        expect(run).not.toHaveBeenCalled();
    });

    it('loads the label of a saved Gateway slot without opening its chooser', async () => {
        await account.restore({
            accountId: 'account-provider-detail-gateway-labels', serverIdentityId: 'srv_provider_detail', machines,
            features: createRootLayoutFeaturesResponse({
                features: { providers: { enabled: true, localDiscovery: { enabled: true }, localModelManagement: { enabled: true } } },
                capabilities: {
                    serverIdentity: { serverIdentityId: 'srv_provider_detail' },
                    connectedServices: {
                        ...createRootLayoutFeaturesResponse().capabilities.connectedServices,
                        qualifiedAccounts: { protocolVersion: 4 },
                    },
                },
            }),
        });
        await account.selectMachine(account.serverId, 'machine-a');
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
        const upstream = { service, accountId: 'work' };
        connectedAccountProfileState.accounts = [{
            ref: upstream, status: 'connected', authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
            credentialRevision: 'csr_2222222222222222222222', configurationReady: true,
            configurationRevision: null, displayName: 'Work account', scopes: [],
        }];
        connectedServiceRegistryState.entries = [{ serviceId: 'openai-codex', service, projectedTitle: 'ChatGPT' }];
        state.connection = connection({ revision: 3, deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
        installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({
            v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
            role: 'named', displayName: 'Subscriptions', displayNameMode: 'custom', deployment: { kind: 'managedLocal' },
            purposeBindingDefaults: { 'openai-upstream': { kind: 'account', account: upstream } },
            revision: 3, createdAt: 1, updatedAt: 1,
        }) });
        const route = CONNECTED_PRESENTATION_ROWS_ROUTE_V1;
        account.home.answer(account.serverId, route, { body: ConnectedPresentationRowReadResponseV1Schema.parse({
            status: 'present', revision: 1, content: {
                t: 'plain', v: { v: 1, entries: [{
                    v: 1, subject: { kind: 'account', account: upstream }, label: 'Named Gateway account',
                }] },
            },
        }) });
        const before = account.home.requestsFor(route).length;
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect({
            reads: account.home.requestsFor(route).length - before,
            showsSavedLabel: screen.getTextContent().includes('Named Gateway account'),
        }).toEqual({ reads: 1, showsSavedLabel: true }));
        expect(findComposite(screen, 'provider-gateway-slot:openai-upstream', 'accessibilityExpanded')?.props.accessibilityExpanded).toBe(false);
    });

    it('explicitly contracts a declared managed local service back to external through the Account writer', async () => {
        state.connection = connection({ contributionKey: 'happier.provider.ollama/ollama', revision: 4,
            deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null } });
        const stored = installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'happier.provider.ollama/ollama' },
            role: 'default', displayName: 'Ollama', displayNameMode: 'automatic',
            deployment: { kind: 'managedLocal' }, revision: 4, createdAt: 1, updatedAt: 1 }) });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-managed-use-external')).toBeTruthy());
        await pressAndFlush(screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-managed-use-external'));
        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.catalog.connections[0]).toMatchObject({ revision: 5, deployment: { kind: 'external' } });
        expect(stored.catalog.connections[0]?.purposeBindingDefaults).toBeUndefined();
        expect(confirm).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });

    it('turns the whole connection off from the header with one connection-scope disable', async () => {
        state.connection = connection({
            authorized: true,
            grants: { accountEnabled: true, enabledMachineIds: ['machine-a'], effectiveState: 'valid' },
        });
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'acme.plugin/acme' }, role: 'default',
            displayName: 'Acme', displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 });
        // Removal must clear retained grants too, including stale ones from a previous source revision.
        const stored = installProviderConnectionsCatalogHttpBoundary({ home: account.home, serverId: account.serverId,
            catalog: ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
                connections: [saved], accountGrants: [{ v: 1, connectionId: 'pc_a',
                    connectionSecurityFingerprint: 'retained-account-security', confirmedAt: 1 }],
                machineGrants: [{ v: 1, connectionId: 'pc_a', machineId: 'machine-a',
                    endpointSetFingerprint: 'retained-endpoints', connectionSecurityFingerprint: 'retained-machine-security', confirmedAt: 1 }],
            }) });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const enabled = screen.findByTestId('provider-connection-enabled');
        expect(enabled?.props.value).toBe(true);

        await act(async () => { await enabled?.props.onValueChange(false); });

        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.accountGrants).toEqual([]);
        expect(stored.catalog.machineGrants).toEqual([]);
        expect(run).not.toHaveBeenCalled();
    });

    it('shows a saved key as Saved with Replace and never its value', async () => {
        state.connection = connection({
            credential: { required: true, accountBound: true, boundMachineIds: [] },
        });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);

        expect(findComposite(screen, 'provider-connection-account-api-key.saved', 'children')?.props.children)
            .toBe('settingsProvidersCollection.saved');
        expect(findComposite(screen, 'provider-connection-account-api-key.choose', 'title')?.props.title)
            .toBe('settingsProvidersCollection.replace');
        // No key on this machine yet: it offers to choose one, with no Saved claim.
        expect(screen.findByTestId('provider-connection-machine-api-key.saved')).toBeNull();
        expect(findComposite(screen, 'provider-connection-machine-api-key.choose', 'title')?.props.title)
            .toBe('settingsProvidersCollection.addKey');
    });

    it('links a Connect key result to the existing Provider credential slot', async () => {
        const contributionKey = 'happier.provider.openrouter/openrouter';
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        state.connection = connection({ credential: { required: true, accountBound: false, boundMachineIds: [] } });
        const stored = installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey }, role: 'default',
            displayName: 'OpenRouter', displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }) });
        const ref = 'happier:shared-secret:v1:provider-key';
        installSavedSecretCatalogHttpBoundary({ home: account.home, serverId: account.serverId, resources: [{
            resourceId: 'provider-key', encryptionMode: 'plain', recipientEnvelope: null,
            storedContent: { t: 'plain', v: { v: 1, name: 'Provider key', kind: 'apiKey', value: 'private-key' } },
            entry: SavedSecretCatalogEntryV1Schema.parse({ ref, source: 'shared_resource', relationship: 'owner', name: 'Provider key', kind: 'apiKey',
                revision: 1, materialStatus: 'ready',
                capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } }),
        }] });
        const { Modal } = await import('@/modal');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(findComposite(screen, 'provider-connection-account-api-key.choose', 'disabled')?.props.disabled).toBe(false));
        const trigger = { measureInWindow: (_callback: unknown) => undefined };
        await act(async () => {
            const button = findComposite(screen, 'provider-connection-account-api-key.choose', 'onPress');
            button?.props.onPress({ currentTarget: trigger });
        });
        const sheet = vi.mocked(Modal.show).mock.calls.at(-1)?.[0].props;
        if (!sheet || typeof sheet !== 'object' || !('request' in sheet) || !('onResult' in sheet) || typeof sheet.onResult !== 'function')
            throw new Error('Expected Provider Connect presentation');
        expect(sheet.request).toMatchObject({ service: { kind: 'key', keyKind: 'apiKey' },
            bindingTarget: { kind: 'provider', contributionKey, slot: 'apiKey' } });
        const onResult = sheet.onResult;
        await act(async () => { onResult({ kind: 'selected', secretRef: ref }); });
        await waitForHomeGovernance(() => expect(stored.catalog.secretBindingsByConnectionId[stored.catalog.connections[0]!.id]?.account?.apiKey).toBe(ref));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.secretBindingsByConnectionId[stored.catalog.connections[0]!.id]?.byMachineId ?? {}).toEqual({});
    });

    it('offers separate same-source and custom duplication actions', async () => {
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const stored = installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey: 'happier.provider.openrouter/openrouter' },
            role: 'default', displayName: 'Acme', displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }) });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        expect(findMenuAction(screen, 'duplicate')).toBeDefined();
        await act(async () => {
            await findMenuAction(screen, 'duplicateAsCustom')?.props.onPress?.();
        });
        expect(run).not.toHaveBeenCalled();
        await act(async () => { screen.changeTextByTestId('provider-connection-duplicate-name', 'Custom copy'); });
        await screen.pressByTestIdAsync('provider-connection-duplicate-save');
        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.catalog.connections).toHaveLength(2);
        expect(stored.catalog.connections.find(row => row.id !== 'pc_a')).toMatchObject({
            role: 'named', displayName: 'Custom copy', source: { kind: 'custom' }, revision: 0,
        });
        expect(run).not.toHaveBeenCalled();
        expect(prompt).not.toHaveBeenCalled();
    });

    it('commits endpoint overrides from the inline field to the same revisioned writer', async () => {
        const template = buildCustomProviderTemplate({ ...createCustomProviderDraft('openai-chat'),
            name: 'Acme', baseUrl: 'https://acme.test/v1', requiresApiKey: false, catalog: 'manual' });
        const endpointId = template.endpointTemplates[0]!.id;
        state.connection = connection({ revision: 3, endpoints: [{
            endpointTemplateId: endpointId, protocol: 'openai-chat', baseUrl: 'https://acme.test/v1',
            defaultBaseUrl: 'https://acme.test/v1', accountOverrideBaseUrl: null,
            machineOverrideBaseUrl: null, effectiveSource: 'template',
        }] });
        const stored = installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'custom', template }, role: 'named', displayName: 'Acme', displayNameMode: 'custom',
            revision: 3, createdAt: 1, updatedAt: 1 }) });
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await openAdvanced(screen);
        const fieldId = `provider-connection-endpoint.${endpointId}.account`;
        const field = () => screen.findAllByTestId(fieldId).find((node) => typeof node.props.onChangeText === 'function');
        expect(field()).toBeDefined();
        await act(async () => { field()?.props.onChangeText('https://edited.example/v1'); });
        // Leaving the field keeps the typed address; only its button or Enter saves it.
        await act(async () => { field()?.props.onBlur?.(); });
        expect(stored.writes).toBe(0);
        await screen.pressByTestIdAsync(`${fieldId}.save`);
        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        // What they saved is their yes: no question on top.
        expect(confirm).not.toHaveBeenCalled();
        expect(stored.writes).toBe(1);
        expect(stored.catalog.connections[0]).toMatchObject({ revision: 4,
            endpointOverrides: [{ endpointTemplateId: endpointId, baseUrl: 'https://edited.example/v1' }],
        });
        expect(stored.catalog.connections[0]?.endpointOverridesByMachineId).toBeUndefined();
        expect(run).not.toHaveBeenCalled();
        expect(prompt).not.toHaveBeenCalled();
    });
    it('renames the connection through its update write, with the owner validation inline', async () => {
        state.connection = connection({ displayName: 'Acme', revision: 3 });
        const stored = installDetailCatalog();
        const { ProviderConnectionDetailScreen } = await import('./ProviderConnectionDetailScreen');
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        const nameField = () => findComposite(screen, 'provider-connection-name', 'onChangeText');
        expect(nameField()?.props.value).toBe('Acme');

        // Leaving the field unchanged writes nothing.
        await act(async () => { await nameField()?.props.onBlur?.(); });
        expect(run).not.toHaveBeenCalled();
        expect(stored.writes).toBe(0);

        // A name the connection schema refuses is reported under the field, before any write.
        await act(async () => { nameField()?.props.onChangeText('   '); });
        await act(async () => { await nameField()?.props.onSubmitEditing?.(); });
        expect(run).not.toHaveBeenCalled();
        expect(nameField()?.props.error).toBe('settingsProvidersCollection.nameRequired');

        await act(async () => { nameField()?.props.onChangeText('x'.repeat(129)); });
        await act(async () => { await nameField()?.props.onBlur?.(); });
        expect(run).not.toHaveBeenCalled();
        // The limit comes from the connection schema, not from this page.
        expect(nameField()?.props.error).toBe('settingsProvidersCollection.nameTooLong(max=128)');

        await act(async () => { nameField()?.props.onChangeText('  Work  '); });
        expect(nameField()?.props.error).toBeFalsy();
        await act(async () => { await nameField()?.props.onSubmitEditing?.(); });
        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.writes).toBe(1);
        expect(stored.catalog.connections[0]).toMatchObject({ id: 'pc_a', revision: 4,
            displayName: 'Work', displayNameMode: 'custom' });
        expect(ProviderConnectionsRowMutationV1Schema.parse(accountCatalogWrites()[0]?.input).expectedRevision).toBe(1);
        expect(run).not.toHaveBeenCalled();
    });

    it('shows cancellation from the Batch status and preserves the vendor refusal beside the refreshed state', async () => {
        const contributionKey = 'happier.provider.openrouter/openrouter';
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey },
            role: 'default', displayName: 'OpenRouter', displayNameMode: 'automatic', revision: 1, createdAt: 1, updatedAt: 1 });
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        state.connection = connection({ contributionKey, providerName: 'OpenRouter', displayName: 'OpenRouter' });
        installProviderConnectionsCatalogHttpBoundary({ home: account.home, serverId: account.serverId,
            catalog: ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [saved] }) });
        const running = { id: 'batch_123', model: 'openai/gpt-oss-20b', endpoint: '/v1/responses', state: 'in_progress',
            provider: 'OpenAI', cancelAvailable: true as const, requestCounts: { total: 1, completed: 0, failed: 0 } };
        providerHarness.enqueueResponse(RPC_METHODS.DAEMON_PROVIDERS_BATCH, { status: 'success', batch: running });
        providerHarness.enqueueResponse(RPC_METHODS.DAEMON_PROVIDERS_BATCH, { status: 'vendor_refused', httpStatus: 409,
            error: { message: 'This batch has already finished' }, refreshedBatch: {
                id: running.id, model: running.model, endpoint: running.endpoint, state: 'completed',
                provider: 'OpenAI', requestCounts: { total: 1, completed: 1, failed: 0 },
            } });

        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-batch-status')).not.toBeNull());
        expect(screen.findByTestId('provider-batch-cancel')).toBeNull();
        const { Modal } = await import('@/modal');
        vi.mocked(Modal.show).mockClear();
        await screen.pressByTestIdAsync('provider-batch-status');
        expect(Modal.show).toHaveBeenCalledOnce();
        const form = (vi.mocked(Modal.show).mock.calls.at(-1)?.[0].props as {
            form: import('@/components/plugins/actions/actionInputForm').ActionInputForm;
        }).form;
        await act(async () => {
            form.replaceInput({ ...form.getInput(), batch: { operation: 'status', batchId: running.id } });
            await form.submit();
        });
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-batch-cancel')).not.toBeNull());
        await screen.pressByTestIdAsync('provider-batch-cancel');
        await waitForHomeGovernance(() => {
            expect(screen.findByTestId('provider-batch-cancel')).toBeNull();
            expect(screen.getTextContent()).toContain('This batch has already finished');
        });
        const requests = providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_BATCH);
        expect(requests.map(request => request.payload)).toEqual((['status', 'cancel'] as const).map(operation => ({
            connectionId: saved.id, machineId: 'machine-a', batch: { operation, batchId: running.id },
        })));
    });

    it('restores a default connection to the automatic Provider name without changing its catalog state', async () => {
        const contributionKey = 'happier.provider.openrouter/openrouter';
        const apiKey = 'happier:shared-secret:v1:openrouter-key';
        const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
            source: { kind: 'contribution', contributionKey }, role: 'default',
            displayName: 'OpenRouter for work', displayNameMode: 'custom', revision: 3, createdAt: 1, updatedAt: 1 });
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        state.connection = connection({ contributionKey, providerName: 'OpenRouter',
            displayName: saved.displayName, displayNameMode: 'custom', revision: saved.revision });
        const original = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [saved],
            accountGrants: [{ v: 1, connectionId: saved.id, connectionSecurityFingerprint: 'retained-grant', confirmedAt: 1 }],
            secretBindingsByConnectionId: { [saved.id]: { account: { apiKey } } },
            manualModelsByConnectionId: { [saved.id]: [{ id: 'retained-model', addedAt: 1 }] },
        });
        const stored = installProviderConnectionsCatalogHttpBoundary({ home: account.home, serverId: account.serverId, catalog: original });
        installSavedSecretCatalogHttpBoundary({ home: account.home, serverId: account.serverId, resources: [{
            resourceId: 'openrouter-key', encryptionMode: 'plain', recipientEnvelope: null,
            storedContent: { t: 'plain', v: { v: 1, name: 'OpenRouter key', kind: 'apiKey', value: 'synthetic-key' } },
            entry: SavedSecretCatalogEntryV1Schema.parse({ ref: apiKey, source: 'shared_resource', relationship: 'owner',
                name: 'OpenRouter key', kind: 'apiKey', revision: 1, materialStatus: 'ready',
                capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } }),
        }] });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
        const displayedName = () => findComposite(screen, 'provider-connection-name', 'value')?.props.value;
        expect(displayedName()).toBe(saved.displayName);
        const automaticName = () => findMenuAction(screen, 'useAutomaticName');

        expect(automaticName()).toBeDefined();
        expect(stored.writes).toBe(0);
        await pressAndFlush(automaticName());

        await waitForHomeGovernance(() => expect(stored.writes).toBe(1));
        expect(stored.writes).toBe(1);
        expect(stored.catalog).toEqual({ ...original, connections: [{ ...saved,
            displayNameMode: 'automatic', displayName: 'OpenRouter', revision: 4, updatedAt: expect.any(Number),
        }] });
        await waitForHomeGovernance(() => expect(displayedName()).toBe('OpenRouter'));
        expect(automaticName()).toBeUndefined();
        expect(run).not.toHaveBeenCalled();
    });

    it('shows the live automatic Provider name and offers no automatic name reset for a named connection', async () => {
        const contributionKey = 'happier.provider.openrouter/openrouter';
        installBundledProviderDeclarationsRpcBoundary(providerHarness);
        const automatic = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey },
            role: 'default', displayName: 'Old Provider name', displayNameMode: 'automatic', revision: 1, createdAt: 1, updatedAt: 1 });
        state.connection = connection({ contributionKey, providerName: 'OpenRouter',
            displayName: automatic.displayName, revision: automatic.revision });
        const stored = installDetailCatalog({ saved: automatic });
        const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={automatic.id} />);
        expect(findComposite(screen, 'provider-connection-header', 'title')?.props.title).toBe('OpenRouter');
        expect(findComposite(screen, 'provider-connection-name', 'value')?.props.value).toBe('OpenRouter');
        expect(findMenuAction(screen, 'useAutomaticName')).toBeUndefined();
        expect(stored.writes).toBe(0);
        await screen.unmount();

        const named = ProviderConnectionV1Schema.parse({ ...automatic, id: 'pc_named',
            role: 'named', displayName: 'OpenRouter for work', displayNameMode: 'custom' });
        state.connection = connection({ connectionId: named.id, contributionKey, providerName: 'OpenRouter',
            displayName: named.displayName, displayNameMode: 'custom', role: 'named', revision: named.revision });
        const namedCatalog = installDetailCatalog({ saved: named });
        const namedScreen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={named.id} />);
        expect(findComposite(namedScreen, 'provider-connection-name', 'value')?.props.value).toBe(named.displayName);
        expect(findMenuAction(namedScreen, 'useAutomaticName')).toBeUndefined();
        expect(namedCatalog.writes).toBe(0);
    });

    it('lists the connection models on its Models page, with no second scroll owner', async () => {
        state.connection = connection({ manualModelPolicy: 'allowed', probeCapability: 'catalog', authorized: true });
        providerHarness.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODELS, async () => createProviderModelsFixture({
            connectionId: 'pc_a',
            connectionRevision: 0,
            manualModelPolicy: 'allowed',
            modelLoadAction: 'descriptor_absent',
            models: [
                { id: 'model-one', name: 'Model one', source: 'static', stale: false, loadState: 'unknown', visibility: 'visible' },
                { id: 'model-two', name: 'Model two', source: 'static', stale: false, loadState: 'unknown', visibility: 'hidden_all_agents' },
            ],
        }));
        const detail = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
        await waitForHomeGovernance(() => expect(
            findComposite(detail, 'provider-connection-header', 'meta')?.props.meta
                .find((entry: { key: string }) => entry.key === 'models')?.text,
        ).toBe('settingsProvidersCollection.modelsShown(shown=1,total=2)'));
        await detail.unmount();
        const { ProviderModelManager } = await import('@/providers/models/ProviderModelManager');
        const { SelectionListScreen } = await import('@/components/ui/selectionList');
        const { ProviderConnectionModelsScreen } = await import('./models/ProviderConnectionModelsScreen');
        const screen = await renderScreen(<ProviderConnectionModelsScreen connectionId="pc_a" />);
        await flushHookEffects();

        const manager = screen.findByType(ProviderModelManager);
        expect(manager.props.page).toBeDefined();
        expect(manager.props.groups[0].rows.map((row: { descriptor: { name: string } }) => row.descriptor.name))
            .toEqual(['Model one', 'Model two']);
        // The page header scrolls with the list: it is part of the same list.
        expect(findComposite(screen, 'provider-connection-models-header', 'title')?.props.title)
            .toBe('settingsProviders.detail.modelsTitle');
        // Hidden models stay out of the list until asked for; the visible one is a row with its switch.
        const { providerModelRowKey } = await import('@/providers/models/modelRowKey');
        expect(screen.findByTestId(`provider-model-manager.row:${providerModelRowKey('pc_a', 'model-one')}`)).not.toBeNull();
        expect(screen.findByTestId(`provider-model-manager.row:${providerModelRowKey('pc_a', 'model-two')}`)).toBeNull();
        expect(screen.findAllByType(SelectionListScreen)).toHaveLength(0);
        expect(screen.findByTestId('provider-connection-manage-models')).toBeNull();
    });
    describe('Usage (declared usage sources)', () => {
        const OPENROUTER = 'happier.provider.openrouter/openrouter';
        const usageSources = [
            { id: 'key-usage', endpointTemplateId: 'openrouter-openai-chat', path: '/api/v1/key', parser: 'openrouter-key-usage' },
            { id: 'account-credits', endpointTemplateId: 'openrouter-openai-chat', path: '/api/v1/credits', parser: 'openrouter-account-credits',
                billingCredential: { slotId: 'managementKey', title: 'Management key', keyUrl: 'https://openrouter.ai/settings/management-keys',
                    destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } } },
        ];
        const usd = { unit: 'usd', utilizationPct: null, resetsAt: null, status: 'ok', source: 'provider_api', confidence: 'exact', details: {} };
        function installUsageConnection(billingSlotId = 'managementKey', accountApiKeyRef?: string) {
            installBundledProviderDeclarationsRpcBoundary(providerHarness, { [OPENROUTER]: { usageSources: usageSources.map(source =>
                source.billingCredential ? { ...source, billingCredential: { ...source.billingCredential, slotId: billingSlotId } } : source) } });
            return installDetailCatalog({ saved: ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_a',
                source: { kind: 'contribution', contributionKey: OPENROUTER },
                // These cases exercise Machine demand and responses. A loopback endpoint
                // is reachable only through the Machine that owns the connection.
                endpointOverrides: [{ endpointTemplateId: 'openrouter-openai-chat', baseUrl: 'http://127.0.0.1:8080/api/v1' }],
                role: 'default', displayName: 'OpenRouter', displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 }), accountApiKeyRef });
        }
        const usageRequests = () => providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH);

        it('offers to add an inherited-name billing slot without preselecting a nonexistent key', async () => {
            installUsageConnection('valueOf', 'happier:shared-secret:v1:inference-key');
            const { Modal } = await import('@/modal');
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            const billingRow = 'provider-connection-usage:billing-key:valueOf';
            await waitForHomeGovernance(() => expect(screen.findByTestId(billingRow)).not.toBeNull());

            expect(Boolean(screen.findByTestId(`${billingRow}.saved`))).toBe(false);
            await screen.pressByTestIdAsync(`${billingRow}.choose`);
            const picker = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            expect(picker?.props?.request).toMatchObject({ intent: 'link' });
            expect(picker?.props?.request).not.toHaveProperty('current');
        });

        it('shows the declared balance and lifetime spend on a managed Gateway detail', async () => {
            const gateway = 'happier.provider.cliproxyapi/cliproxyapi';
            installBundledProviderDeclarationsRpcBoundary(providerHarness, { [gateway]: { usageSources: [
                { id: 'credits', endpointTemplateId: 'cliproxyapi-openai-chat', path: '/v1/credits', parser: 'fixture-credits' },
            ] } });
            const saved = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway_usage',
                source: { kind: 'contribution', contributionKey: gateway },
                role: 'named', displayName: 'Usage Gateway', displayNameMode: 'custom',
                deployment: { kind: 'managedLocal' }, gatewayPlacement: { kind: 'sessionMachine' },
                revision: 1, createdAt: 1, updatedAt: 1 });
            state.connection = createProviderConnectionViewFixture({
                connectionId: saved.id, contributionKey: gateway,
                displayName: saved.displayName, revision: saved.revision,
                deployment: { kind: 'managedLocal', targetMachineId: 'machine-a', effects: null },
                gatewayPlacement: saved.gatewayPlacement,
            });
            installDetailCatalog({ saved });

            const { buildProviderAccountUsageRecordId } = await import('@happier-dev/protocol/connect/account-usage-primitives');
            const recordKey = { providerId: 'cliproxyapi', accountSubjectId: 'fixture', subjectKind: 'unknown', quotaScope: 'provider' } as const;
            const now = Date.now();
            providerHarness.setResponse(RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH, DaemonProviderUsageRefreshResponseV1Schema.parse({
                status: 'success', sources: [{ sourceId: 'credits', status: 'ok', snapshot: {
                    v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
                    providerId: recordKey.providerId, accountSubject: { kind: 'provisionalLocalSubject', id: 'fixture' },
                    observedAtMs: now, fetchedAtMs: now, staleAfterMs: 60_000,
                    source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
                    meters: [
                        { ...usd, meterId: 'balance', label: 'Balance', remaining: 4.96, used: null, limit: null },
                        { ...usd, meterId: 'spend-lifetime', label: 'Lifetime spend', used: 0.039, limit: null },
                    ],
                } }],
            }));

            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId={saved.id} />);
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-gateway-placement')).not.toBeNull());
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId('provider-connection-usage:meter:balance')?.props.accessibilityLabel)
                    .toEqual(expect.stringContaining('$4.96'));
                expect(screen.findByTestId('provider-connection-usage:meter:spend-lifetime')?.props.accessibilityLabel)
                    .toBe('Lifetime spend, $0.039');
            });
            expect(usageRequests().map(request => request.payload)).toEqual([{ connectionId: saved.id, machineId: 'machine-a' }]);
        });

        it('shares presented usage demand and reacquires after binding the billing key without touching the API key', async () => {
            const stored = installUsageConnection();
            // No Machine can acquire usage yet, so the unchecked state is stable
            // rather than a race against the first presented-demand request.
            await account.publishMachines(account.serverId, []);
            await account.selectMachine(account.serverId, null);
            // The Account's Saved Secret catalog is the genuine HTTP leaf the bind writer admits against.
            const ref = 'happier:shared-secret:v1:billing-key';
            installSavedSecretCatalogHttpBoundary({ home: account.home, serverId: account.serverId, resources: [{
                resourceId: 'billing-key', encryptionMode: 'plain', recipientEnvelope: null,
                storedContent: { t: 'plain', v: { v: 1, name: 'OpenRouter management', kind: 'token', value: 'private-key' } },
                entry: SavedSecretCatalogEntryV1Schema.parse({ ref, source: 'shared_resource', relationship: 'owner', name: 'OpenRouter management', kind: 'token',
                    revision: 1, materialStatus: 'ready',
                    capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } }),
            }] });
            const { Modal } = await import('@/modal');
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:billing-key:managementKey')).not.toBeNull());
            // The machine section says a machine is missing; Usage does not say it again.
            expect(screen.findByTestId('provider-connection-usage:not-checked')).toBeNull();
            expect(screen.findByTestId('provider-connection-usage:account')).toBeNull();
            const row = screen.findAllByType(Item).find(item => item.props.testID === 'provider-connection-usage:billing-key:managementKey');
            expect(row?.props.title).toBe('Management key');
            expect(findProviderExternalLink(screen, 'settingsProvidersCollection.usage.getBillingKey')).toBeDefined();
            expect(usageRequests()).toHaveLength(0);
            await account.publishMachines(account.serverId, machines);
            await account.selectMachine(account.serverId, 'machine-a');
            await waitForHomeGovernance(() => expect(usageRequests()).toHaveLength(1));

            await screen.pressByTestIdAsync('provider-connection-usage:billing-key:managementKey.choose');
            expect(vi.mocked(Modal.show)).toHaveBeenCalled();
            const picker = vi.mocked(Modal.show).mock.calls.at(-1)?.[0] as { props?: { onResult?: (result: { kind: 'selected'; secretRef: string }) => void } } | undefined;
            const [{ refreshSavedSecretCatalog }, { storage }] = await Promise.all([
                import('@/sync/engine/settings/savedSecretCatalogEngine'), import('@/sync/domains/state/storage')]);
            const settingsScope = storage.getState().settingsScope;
            if (!settingsScope) throw new Error('Expected the restored Account settings scope');
            await act(async () => { await refreshSavedSecretCatalog(settingsScope); });
            await act(async () => { picker?.props?.onResult?.({ kind: 'selected', secretRef: ref }); });
            const binds = () => providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE
                && (request.payload as { action?: string }).action === 'bindSecret');
            const bound = () => [...binds().map(request => request.payload),
                ...(stored.writes > 0 ? [(stored.catalog.secretBindingsByConnectionId as Readonly<Record<string, unknown>>).pc_a] : [])];
            await waitForHomeGovernance(() => expect(bound()).toHaveLength(1));
            // One write, to the billing slot only: the inference key's slot is never named or replaced.
            expect(JSON.stringify(bound())).toContain('managementKey');
            expect(JSON.stringify(bound())).toContain(ref);
            expect(JSON.stringify(bound())).not.toContain('apiKey');
            // Choosing the key is their yes: no question on top.
            expect(confirm).not.toHaveBeenCalled();
            await waitForHomeGovernance(() => expect(usageRequests()).toHaveLength(2));
        });

        it('shows what one explicit Refresh reported: amounts as reported, unknown as unknown, and no account credits without a billing key', async () => {
            const keyUrl = 'https://vendor.example.test/keys';
            state.connection = connection({ credential: { required: true, accountBound: true, boundMachineIds: [], keyUrl } });
            installUsageConnection();
            const { buildProviderAccountUsageRecordId } = await import('@happier-dev/protocol/connect/account-usage-primitives');
            const recordKey = { providerId: 'openrouter', accountSubjectId: 'subject', subjectKind: 'unknown', quotaScope: 'provider' } as const;
            providerHarness.setResponse(RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH, DaemonProviderUsageRefreshResponseV1Schema.parse({ status: 'success', sources: [
                { sourceId: 'key-usage', status: 'ok', snapshot: { v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
                    providerId: 'openrouter', accountSubject: { kind: 'provisionalLocalSubject', id: 'subject' },
                    observedAtMs: 1000, fetchedAtMs: 1000, staleAfterMs: 60_000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
                    meters: [
                        { ...usd, meterId: 'key-spend-daily', label: 'Today', used: 1.25, limit: null },
                        { ...usd, meterId: 'key-allowance', label: 'Allowance', used: null, limit: null, remaining: null },
                        { ...usd, meterId: 'key-cap', label: 'Cap', used: 5, limit: 5, remaining: 0, details: { resetsNever: true } },
                    ] } },
                { sourceId: 'account-credits', status: 'not_configured' },
            ] }));
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:refresh')).not.toBeNull());
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:key')).not.toBeNull());
            expect(usageRequests()).toHaveLength(1);
            await screen.pressByTestIdAsync('provider-connection-usage:refresh');
            await waitForHomeGovernance(() => expect(usageRequests()).toHaveLength(2));
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:key')).not.toBeNull());
            const spend = screen.findByTestId('provider-connection-usage:meter:key-spend-daily');
            expect(spend?.props.accessibilityLabel).toBe('Today, $1.25');
            expect(screen.findByTestId('provider-connection-usage:meter:key-spend-daily:bar')).toBeNull();
            expect(screen.findByTestId('provider-connection-usage:meter:key-allowance')?.props.accessibilityLabel).toBe('Allowance, common.unavailable');
            expect(screen.findByTestId('provider-connection-usage:meter:key-allowance:bar')).toBeNull();
            expect(screen.findByTestId('provider-connection-usage:meter:key-cap')?.props.accessibilityLabel)
                .toContain('settingsProvidersCollection.usage.resetNever');
            await screen.pressByTestIdAsync('provider-connection-usage:key-cap:action');
            expect(openUrl).toHaveBeenCalledWith(keyUrl);
            expect(screen.findByTestId('provider-connection-usage:account')).toBeNull();
            expect(screen.findByTestId('provider-connection-usage:not-checked')).toBeNull();
        });

        it('takes a refresh that needs the API key to the same Saved Secret picker and writer as the API key row, with no Retry', async () => {
            state.connection = connection({ credential: { required: true, accountBound: false, boundMachineIds: [] } });
            const stored = installUsageConnection();
            const ref = 'happier:shared-secret:v1:api-key';
            installSavedSecretCatalogHttpBoundary({ home: account.home, serverId: account.serverId, resources: [{
                resourceId: 'api-key', encryptionMode: 'plain', recipientEnvelope: null,
                storedContent: { t: 'plain', v: { v: 1, name: 'OpenRouter key', kind: 'token', value: 'private-key' } },
                entry: SavedSecretCatalogEntryV1Schema.parse({ ref, source: 'shared_resource', relationship: 'owner', name: 'OpenRouter key', kind: 'token',
                    revision: 1, materialStatus: 'ready',
                    capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } }),
            }] });
            providerHarness.setResponse(RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH, DaemonProviderUsageRefreshResponseV1Schema.parse({ status: 'success', sources: [
                { sourceId: 'key-usage', status: 'error', error: createProviderErrorV1('provider_secret_missing', {}) },
                { sourceId: 'account-credits', status: 'not_configured' },
            ] }));
            const { Modal } = await import('@/modal');
            const screen = await renderReadyProviderDetail(<ProviderConnectionDetailScreen connectionId="pc_a" />);
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:refresh')).not.toBeNull());
            // Presented demand acquires once before the person's explicit Refresh.
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:error:key-usage')).not.toBeNull());
            expect(usageRequests()).toHaveLength(1);
            await screen.pressByTestIdAsync('provider-connection-usage:refresh');
            await waitForHomeGovernance(() => expect(usageRequests()).toHaveLength(2));
            await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:error:key-usage')).not.toBeNull());
            expect(usageRequests()).toHaveLength(2);
            expect(screen.findByTestId('provider-connection-usage:error:key-usage:action')?.props.accessibilityLabel).toBe('settingsProvidersCollection.addKey');

            vi.mocked(Modal.show).mockClear();
            await screen.pressByTestIdAsync('provider-connection-usage:error:key-usage:action');
            expect(vi.mocked(Modal.show)).toHaveBeenCalledOnce();
            expect(usageRequests()).toHaveLength(2);
            const picker = vi.mocked(Modal.show).mock.calls.at(-1)?.[0] as { props?: { onResult?: (result: { kind: 'selected'; secretRef: string }) => void } } | undefined;
            const [{ refreshSavedSecretCatalog }, { storage }] = await Promise.all([
                import('@/sync/engine/settings/savedSecretCatalogEngine'), import('@/sync/domains/state/storage')]);
            const settingsScope = storage.getState().settingsScope;
            if (!settingsScope) throw new Error('Expected the restored Account settings scope');
            await act(async () => { await refreshSavedSecretCatalog(settingsScope); });
            await act(async () => { picker?.props?.onResult?.({ kind: 'selected', secretRef: ref }); });
            const binds = () => providerHarness.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_CONNECTION_MUTATE
                && (request.payload as { action?: string }).action === 'bindSecret');
            const bound = () => [...binds().map(request => request.payload),
                ...(stored.writes > 0 ? [(stored.catalog.secretBindingsByConnectionId as Readonly<Record<string, unknown>>).pc_a] : [])];
            await waitForHomeGovernance(() => expect(bound()).toHaveLength(1));
            // The inference key's own slot, never the billing slot.
            expect(JSON.stringify(bound())).toContain(ref);
            expect(JSON.stringify(bound())).toContain('apiKey');
            expect(JSON.stringify(bound())).not.toContain('managementKey');
        });
    });
});
