import * as React from 'react';
import { View } from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { invokeTestInstanceHandler, reportPopoverContentLayout, withPopoverWebGlobals } from '@/dev/testkit';
import { t } from '@/text';
import { ConnectedServiceSetupPanel, type ConnectedServiceSetupCatalogEntry } from '../setup/ConnectedServiceSetupPanel';
import { ConnectSheetContent } from '../setup/ConnectSheetContent';
import type { ConnectSheetAccountRequest } from '../setup/ConnectedServiceSetupModal';
import type { CustomModalChromeConfig } from '@/modal/types';
import { mergeChromeConfig } from '@/modal/components/customModalChrome';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { configureConnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createAccountEncryptionCurrentnessFixtureForCredentials, createE2eeAccountScopedStorageFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { encodeBase64 } from '@/encryption/base64';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createProviderSettingsHarness, installBundledProviderDeclarationsRpcBoundary, type ProviderSettingsHarness } from '@/dev/testkit/harness/providerSettingsHarness';
import { createMachineFixture, createPlainMachineRowFixture, createMachineReadBatchResponseFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { QualifiedConnectedAccountCredentialMutationV4Schema, QualifiedConnectedAccountCredentialHealthPatchV4Schema, QualifiedConnectedAccountCredentialSnapshotV4Schema, QualifiedConnectedAccountConfigurationPatchV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import type { ConnectedAccountAttemptTransactionRecord } from '@happier-dev/cli-common/connectedAccounts';
import { SharedSavedSecretPromoteInputV1Schema, SharedSavedSecretPromoteOutputV1Schema, SHARED_SAVED_SECRET_ACTION_PATHS_V1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import type { ConnectedServiceRegistrySnapshot } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { PluginUiArtifactsManifestEntryV2Schema } from '@happier-dev/protocol/plugins/ui';
import { AccountProfileSchema } from '@happier-dev/protocol/account/profile';
import { QualifiedConnectedAccountProfileV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { CONNECTED_PRESENTATION_ROWS_ROUTE_V1, CONNECTED_ACKNOWLEDGEMENTS_ROWS_ROUTE_V1,
    ConnectedPresentationRowMutationV1Schema } from '@happier-dev/protocol/connect/connectedAccountPresentationRowsV1';
import { CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD, CONNECTED_ACCOUNT_CONTROL_COMMAND_RPC_METHOD } from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { DaemonContributionRegistryProjectionDescribeRequestSchema, DaemonContributionRegistryProjectionDescribeResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { ManagedListInputV1Schema, ManagedListOutputV1Schema, managedMachineActionEndpointPathV1 } from '@happier-dev/protocol/machines/managed/actionsV1';

const managedListPath = managedMachineActionEndpointPathV1('machines.managed.list');

const platform = vi.hoisted(() => ({ os: 'web' as 'web' | 'ios' }));
const route = vi.hoisted(() => ({ params: {} as Record<string, string>, push: vi.fn() }));
const packaged = vi.hoisted(() => ({ artifacts: [] as unknown[], declarations: [] as unknown[],
    files: new Map<number, Uint8Array>(), reads: 0 }));
// Native HTTP is a platform boundary. Home/vendor HTTP below uses the installed
// fixture transport; host classification must not issue an Expo request.
vi.mock('expo/fetch', () => ({ fetch: () => { throw new Error('Unexpected native HTTP request'); } }));
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
    Platform: { get OS() { return platform.os; } },
}));
// The Machine picker's rows are a virtualized list; the canonical recycler seam renders them.
vi.mock('@legendapp/list/react-native', async () => {
    const { createLegendListModuleMock } = await import('@/dev/testkit/mocks/legendList');
    return createLegendListModuleMock({ renderItems: true });
});
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('react-native-reanimated', async () => (await import('@/dev/testkit/mocks/reanimated')).createReanimatedModuleMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ params: () => route.params, router: { push: route.push } }).module);
vi.mock('expo-router/build/react-navigation/native/index', async () => (await import('@/dev/testkit/mocks/reactNavigation')).createReactNavigationNativeMock());
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock());
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ renderCustomModals: true }).module);
vi.mock('socket.io-client', async original =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(original));
vi.mock('@/sync/domains/plugins/availability/generatedBundledPluginUiArtifacts', () => ({
    get BUNDLED_PLUGIN_UI_APP_ARTIFACTS() { return packaged.artifacts; },
    get BUNDLED_PLUGIN_UI_APP_DECLARATIONS() { return packaged.declarations; },
    BUNDLED_PLUGIN_BRAND_MARKS: [], BUNDLED_PLUGIN_PACKAGED_RESOURCES: [],
}));
vi.mock('expo-asset', () => ({ Asset: { fromModule: (asset: number) => ({
    localUri: `file:///public-auth-fixture/${asset}`, downloadAsync: async () => {},
}) } }));
vi.mock('expo-file-system', () => ({ File: class {
    exists = true;
    constructor(private readonly uri: string) {}
    async bytes() {
        packaged.reads += 1;
        const bytes = packaged.files.get(Number(this.uri.split('/').at(-1)));
        if (!bytes) throw new Error('Missing packaged authentication fixture asset');
        return bytes;
    }
} }));
vi.mock('expo-crypto', async original => ({ ...await original<typeof import('expo-crypto')>(),
    randomUUID: (await import('node:crypto')).randomUUID }));
// This journey renders no Markdown; retain the same external-package boundary as the controller suite.
vi.mock('react-native-enriched-markdown/lib/module/web/streamingReveal.js', () => ({
    splitStreamingRevealTextParts: () => { throw new Error('Unexpected Markdown in authentication setup'); },
}));

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const [{ preparePublicAuthorInventory, prepareAuthenticationInventory, answerAttemptTransaction }, { ConnectedAccountServiceView, ConnectedAccountSetupController },
    { useMachineAdministrationTargetSelection }, { MACHINE_ADMINISTRATION_SELECTION_KEYS_V1 },
    { InjectedAuthProvider }, { AppShellPluginUiProjectionProvider },
    { PluginAccountAvailabilityMaterializationsReadResponseV1Schema, PluginAccountAvailabilityIntentsListResponseV1Schema,
        PluginAvailabilityActionHttpPathsV1, PluginPortableReleaseManifestV1Schema }] = await Promise.all([
    import('@/dev/testkit/fixtures/connectedAccountAuthentication'),
    import('./ConnectedAccountServiceView'),
    import('@/sync/domains/machines/administration/useTargetSelection'),
    import('@/sync/domains/machines/administration/selectionPreferences'),
    import('@/auth/context/AuthContext'),
    import('@/components/appShell/plugins/AppShellPluginUiProjection'),
    import('@happier-dev/protocol/plugins/availability'),
]);
const service = await preparePublicAuthorInventory(packaged);

const { PLUGIN_MANIFEST: VERCEL_MANIFEST } = await import('../../../../../../../packages/plugins/machine-vercel/src/manifest');
const PLUGIN_MANIFEST = PluginPortableReleaseManifestV1Schema.parse(VERCEL_MANIFEST);
const vercel = { pluginId: 'happier.machine.vercel', localId: 'vercel-account' };
const descriptor = PLUGIN_MANIFEST.contributes.connectedAccountDescriptors?.find(row => row.id === vercel.localId);
if (!descriptor?.authentication.account) throw new Error('Vercel Account authentication declaration missing');
await prepareAuthenticationInventory(packaged, { manifest: PLUGIN_MANIFEST,
    target: descriptor.authentication.account,
    projectPath: 'packages/plugins/machine-vercel', entryPath: 'packages/plugins/machine-vercel/src/account.ts',
    packageName: '@happier-dev/plugins-machine-vercel' });
const declaration = packaged.declarations.at(-1);
if (!declaration || typeof declaration !== 'object' || !('artifactGraphs' in declaration)
    || !Array.isArray(declaration.artifactGraphs)) throw new Error('Missing actual Vercel compiled declaration');
const { projectBundledPluginUiDeclaration, projectBundledPluginUiFirstPaintDeclaration } = await import('../../../../../../cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs');
const compiledDeclaration = await projectBundledPluginUiDeclaration({ packageName: '@happier-dev/plugins-machine-vercel',
    packageVersion: PLUGIN_MANIFEST.version, manifest: PLUGIN_MANIFEST,
    artifactGraphs: declaration.artifactGraphs.map(graph => PluginUiArtifactsManifestEntryV2Schema.parse(graph)),
});
packaged.declarations[packaged.declarations.length - 1] = {
    ...await projectBundledPluginUiFirstPaintDeclaration(compiledDeclaration), loadDeclaration: async () => declaration,
};
const { PLUGIN_MANIFEST: CLOUDFLARE_MANIFEST_SOURCE } = await import('../../../../../../../packages/plugins/deploy-cloudflare/src/manifest');
const CLOUDFLARE_MANIFEST = PluginPortableReleaseManifestV1Schema.parse(CLOUDFLARE_MANIFEST_SOURCE);
const cloudflare = { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' };
const cloudflareDescriptor = CLOUDFLARE_MANIFEST.contributes.connectedAccountDescriptors?.find(row => row.id === cloudflare.localId);
if (!cloudflareDescriptor?.authentication.account) throw new Error('Cloudflare Account authentication declaration missing');
await prepareAuthenticationInventory(packaged, { manifest: CLOUDFLARE_MANIFEST,
    target: cloudflareDescriptor.authentication.account,
    projectPath: 'packages/plugins/deploy-cloudflare',
    entryPath: 'packages/plugins/deploy-cloudflare/src/connectedAccounts/portableAuthentication.ts',
    packageName: '@happier-dev/plugins-deploy-cloudflare' });
const { PLUGIN_MANIFEST: CLAUDE_MANIFEST_SOURCE } = await import('../../../../../../../packages/plugins/claude/src/manifest');
const CLAUDE_MANIFEST = PluginPortableReleaseManifestV1Schema.parse(CLAUDE_MANIFEST_SOURCE);
const claude = { pluginId: CLAUDE_MANIFEST.id, localId: 'claude-subscription' };
const claudeDescriptor = CLAUDE_MANIFEST.contributes.connectedAccountDescriptors?.find(row => row.id === claude.localId);
if (!claudeDescriptor?.authentication.account) throw new Error('Claude Account authentication declaration missing');
await prepareAuthenticationInventory(packaged, { manifest: CLAUDE_MANIFEST,
    target: claudeDescriptor.authentication.account,
    projectPath: 'packages/plugins/claude', entryPath: 'packages/plugins/claude/src/connectedAccounts/account.ts',
    packageName: '@happier-dev/plugins-claude' });
const claudeFixtureDeclaration = packaged.declarations.at(-1);
if (!claudeFixtureDeclaration || typeof claudeFixtureDeclaration !== 'object' || !('artifactGraphs' in claudeFixtureDeclaration)
    || !Array.isArray(claudeFixtureDeclaration.artifactGraphs)) throw new Error('Missing compiled Claude declaration');
const claudeDeclaration = await projectBundledPluginUiDeclaration({ packageName: '@happier-dev/plugins-claude',
    packageVersion: CLAUDE_MANIFEST.version, manifest: CLAUDE_MANIFEST,
    artifactGraphs: claudeFixtureDeclaration.artifactGraphs.map(graph => PluginUiArtifactsManifestEntryV2Schema.parse(graph)),
});
packaged.declarations[packaged.declarations.length - 1] = {
    ...await projectBundledPluginUiFirstPaintDeclaration(claudeDeclaration), loadDeclaration: async () => claudeDeclaration,
};
const { PLUGIN_MANIFEST: CODER_MANIFEST } = await import('../../../../../../../packages/plugins/machine-coder/src/manifest');
const coder = { pluginId: CODER_MANIFEST.id, localId: 'coder-account' };
const coderDescriptor = PluginPortableReleaseManifestV1Schema.parse(CODER_MANIFEST).contributes.connectedAccountDescriptors?.find(row => row.id === coder.localId);
if (!coderDescriptor?.authentication.account) throw new Error('Missing Coder Account authentication declaration');
await prepareAuthenticationInventory(packaged, { manifest: CODER_MANIFEST, target: coderDescriptor.authentication.account,
    projectPath: 'packages/plugins/machine-coder', entryPath: 'packages/plugins/machine-coder/src/account.ts',
    packageName: '@happier-dev/plugins-machine-coder' });
const { plugin: vercelDeploymentPlugin } = await import('../../../../../../../packages/plugins/deploy-vercel/src/manifest');
const { PLUGIN_MANIFEST: GATEWAY_MANIFEST } = await import('../../../../../../../packages/plugins/vercel-ai-gateway/src/manifest');
await prepareAuthenticationInventory(packaged, { manifest: GATEWAY_MANIFEST,
    target: { artifactId: 'provider-parsers', exportName: 'activate' },
    projectPath: 'packages/plugins/vercel-ai-gateway', entryPath: 'packages/plugins/vercel-ai-gateway/src/accountProviderParsers.ts',
    packageName: '@happier-dev/plugins-vercel-ai-gateway' });
await prepareAuthenticationInventory(packaged, { manifest: vercelDeploymentPlugin.manifest,
    target: { artifactId: 'account-runtime', exportName: 'activateAccount' },
    projectPath: 'packages/plugins/deploy-vercel', entryPath: 'packages/plugins/deploy-vercel/src/account.ts',
    packageName: '@happier-dev/plugins-deploy-vercel' });
// A plugin whose sign-in code did not make it into the App: declared, but without its artifact.
const { PLUGIN_MANIFEST: DISCORD_MANIFEST } = await import('../../../../../../../packages/plugins/channel-discord/src/manifest');
const undeliveredDiscord = { pluginId: DISCORD_MANIFEST.id, localId: 'discord-bot' };
const undeliveredDeclaration = await projectBundledPluginUiDeclaration({ packageName: '@happier-dev/plugins-channel-discord',
    packageVersion: DISCORD_MANIFEST.version, manifest: DISCORD_MANIFEST, artifactGraphs: [] });
packaged.declarations.push({ ...await projectBundledPluginUiFirstPaintDeclaration(undeliveredDeclaration),
    loadDeclaration: async () => undeliveredDeclaration });

let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
afterEach(async () => {
    route.params = {};
    route.push.mockClear();
    const { getInstalledPluginUiClientExecutableComposition } = await import('@/components/plugins/reactNative/clientExecutableContributions');
    await getInstalledPluginUiClientExecutableComposition().unload();
    await connection?.dispose();
    await homes.reset();
    vi.restoreAllMocks();
    platform.os = 'web';
});

function PortableSetup(props: Readonly<{ credentials: NonNullable<Awaited<ReturnType<typeof restoreServerAccountForTest>>['credentials']>;
    onCancel: () => void; onConnected?: () => void; controllerKey?: number; controllerMounted?: boolean; service?: typeof service; modeId?: string; sheet?: boolean; registry?: ConnectedServiceRegistrySnapshot;
    initialTarget?: Readonly<{ serverIdentityId: string; machineId: string }> | null; reconnectAccountId?: string; connectSheet?: boolean; linkExistingAccount?: boolean }>) {
    const [machineRequired, setMachineRequired] = React.useState(false);
    const selection = useMachineAdministrationTargetSelection(MACHINE_ADMINISTRATION_SELECTION_KEYS_V1.connectedAccounts,
        { enabled: machineRequired, ...(props.initialTarget !== undefined ? { initialTarget: props.initialTarget } : {}) });
    const selectedService = props.service ?? service;
    const serviceKey = `${selectedService.pluginId}/${selectedService.localId}`;
    // Render the real sheet's footer (where the sign-in's Machine stands) at the modal presentation boundary.
    const [chrome, setChromeState] = React.useState<CustomModalChromeConfig | null>(null);
    const setChrome = React.useCallback((next: CustomModalChromeConfig | null) =>
        setChromeState(current => mergeChromeConfig(current, next)), []);
    const onSheetResult = React.useCallback(() => {}, []);
    const sheetRequest = React.useMemo<ConnectSheetAccountRequest>(() => ({ service: selectedService,
        intent: props.reconnectAccountId ? 'reconnect' : props.linkExistingAccount ? 'link' : 'add',
        ...(props.reconnectAccountId ? { account: { service: selectedService, accountId: props.reconnectAccountId } } : {}),
        ...(props.initialTarget !== undefined ? { initialMachineTarget: props.initialTarget } : {}),
    }), [selectedService, props.reconnectAccountId, props.linkExistingAccount, props.initialTarget]);
    // As in CustomModal: publishing chrome redraws the frame without re-entering the content that published it.
    const { onCancel } = props;
    const sheetContent = React.useMemo(() => <ConnectSheetContent request={sheetRequest} onClose={onCancel} onResult={onSheetResult}
        setChrome={setChrome} />, [sheetRequest, onCancel, onSheetResult, setChrome]);
    return <InjectedAuthProvider credentials={props.credentials}>
        <AppShellPluginUiProjectionProvider>
        {props.controllerMounted === false ? null : props.connectSheet ? <>
            <View testID="portable-connect-sheet-header">{chrome?.kind === 'card' ? chrome.footer : null}</View>
            {sheetContent}
        </> : props.sheet ? <ConnectedServiceSetupPanel chrome="sheet" target={props.reconnectAccountId
            ? { kind: 'reconnect', serviceKey, accountId: props.reconnectAccountId } : { kind: 'service', serviceKey }}
            catalog={[{ serviceKey, service: selectedService, entry: null, legacyServiceId: null, label: 'Vercel',
                usedBy: [], usedByAgentIds: [], connectedCount: 0, section: 'tools', canAdd: true }]}
            targetSelection={selection} onTargetChange={() => {}} onClose={props.onCancel} onConnected={props.onConnected}
            onMachineRequirementChange={setMachineRequired} registry={props.registry} /> : <ConnectedAccountSetupController key={props.controllerKey} service={props.service ?? service} targetSelection={selection}
            panel={{ intent: props.reconnectAccountId ? { kind: 'reconnect', accountId: props.reconnectAccountId } : { kind: 'add' }, modeId: props.modeId, onConnected: props.onConnected ?? (() => {}), onCancel: props.onCancel,
                onMachineRequirementChange: setMachineRequired }} />}
        </AppShellPluginUiProjectionProvider>
    </InjectedAuthProvider>;
}

async function restorePortableFixture(requestedService = service, homeClient = false, vendorResponseReady?: Promise<void>, machinePresence: boolean | 'online' | 'legacy' | 'reconnecting' | 'guests' | 'mixed' | 'restricted' | 'restricted_mixed' = false, offlineMachineId?: string, vendorStatus = 503,
    accountsReady?: Promise<void>, rejectVercelToken?: string, machineInventoryReady?: Promise<void>,
    providerRpc?: ProviderSettingsHarness, vercelProjects = false, vercelTeamStatus = 200, accountId = 'portable-controller',
    accountMode: 'plain' | 'e2ee' = 'plain') {
    const token = createAccountTokenForTests(accountId);
    const credentials = accountMode === 'e2ee' ? { token, secret: encodeBase64(new Uint8Array(32).fill(7), 'base64url') } : { token };
    const serverUrl = 'https://portable-controller.test';
    const serverIdentityId = 'srv_portable_controller';
    const serverId = await homes.addHome({ name: 'Portable controller', serverUrl, serverIdentityId, accountId, credentials,
        accountEncryptionMode: accountMode });
    const features = createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId }, connectedServices: {
        ...createRootLayoutFeaturesResponse().capabilities.connectedServices,
        // Match the current Home API exercised by these authentication flows.
        qualifiedAccounts: { protocolVersion: 4 },
        ...(homeClient ? { publicOAuthClients: [{ service: requestedService, clientId: 'home-oauth-client',
            scopesByMode: { oauth: requestedService === vercel ? ['openid', 'offline_access'] : ['account:read'] } }] } : {}),
    } }, features: {
        plugins: { enabled: true, ui: { enabled: true, hostedWeb: { enabled: true }, reactNativeBundles: { enabled: true } } },
        ...(providerRpc ? { providers: { enabled: true } } : {}),
    } });
    homes.answer(serverId, '/v4/connect/qualified/accounts', { body: { service: requestedService, accounts: [] } });
    homes.answer(serverId, '/v1/features', { body: features });
    homes.answer(serverId, '/v1/features/authenticated', { body: features });
    homes.answer(serverId, '/v1/account/encryption/currentness', {
        body: createAccountEncryptionCurrentnessFixtureForCredentials(credentials),
    });
    homes.answer(serverId, PluginAvailabilityActionHttpPathsV1['account.plugins.availability.materializations.read'], {
        body: PluginAccountAvailabilityMaterializationsReadResponseV1Schema.parse({
            availabilityCursor: 1, snapshots: [], inventoryComplete: true, releases: [],
        }),
    });
    homes.answer(serverId, PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list'], {
        body: PluginAccountAvailabilityIntentsListResponseV1Schema.parse({
            availabilityCursor: 1, pluginIds: [], intentReads: [], failedPluginIds: [],
        }),
    });
    const transactions = new Map<string, ConnectedAccountAttemptTransactionRecord>();
    const promotions: Array<ReturnType<typeof SharedSavedSecretPromoteInputV1Schema.parse>> = [];
    let creates = 0;
    let forgetDiscoveredAttempt = false;
    let promotionsFromHome = false;
    let vendorResults: Readonly<Record<string, unknown>> | undefined;
    let machineReads = 0;
    let machineRpcs = 0;
    const machineRpcMethods: string[] = [];
    const paths: string[] = [];
    const vendorRequests: string[] = [];
    const vendorCredentialMatches: boolean[] = [];
    let finishBootstrap!: () => void;
    const bootstrapped = new Promise<void>(resolve => { finishBootstrap = resolve; });
    const machines = typeof machinePresence === 'string' ? ['online-controller-a', 'online-controller-b'].map((id, index) =>
        createPlainMachineRowFixture({ id, accountId, machine: createMachineFixture({ id, active: id !== offlineMachineId, activeAt: id === offlineMachineId ? 0 : Date.now(),
            operationProtocolCapabilitiesRevision: 111,
            ...(machinePresence === 'reconnecting' ? { operationProtocolCapabilities: {},
                metadata: { ...createMachineFixture().metadata!, host: 'reconnecting-controller', happyCliVersion: '0.3.0' } }
                : machinePresence !== 'legacy' ? { operationProtocolCapabilities: { connectedAccountAuthentication: { protocolVersions: [1] } } }
                : { metadata: { ...createMachineFixture().metadata!, host: 'legacy-controller', happyCliVersion: '0.2.10' } }),
            ...(machinePresence === 'restricted' || machinePresence === 'restricted_mixed' && index === 1 ? { accessClass: 'restricted' as const } : {}),
            ...(machinePresence === 'guests' || machinePresence === 'mixed' && index === 1 ? {
                access: { custodian: { accountId: 'other-custodian', displayName: 'Other custodian' },
                    role: index === 0 ? 'use' : 'manage', resourceMode: 'plain', accessState: 'ready' },
            } : {}),
        }) }))
        : machinePresence ? [createPlainMachineRowFixture({ id: 'offline-controller', accountId,
            machine: createMachineFixture({ id: 'offline-controller', active: false, activeAt: 0 }) })] : [];
    connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId, accountId, credentials,
        additionalRequestOrigins: ['https://dash.cloudflare.com', 'https://api.cloudflare.com', 'https://console.neon.tech', 'https://api.supabase.com', 'https://api.vercel.com', 'https://ai-gateway.vercel.sh'],
        configureSocket: socket => {
            configureConnectedServerSocketBoundary(socket);
            vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event: string, payload: SocketRpcRequestPayload) => {
                if (event.includes('rpc')) {
                    machineRpcs += 1;
                    machineRpcMethods.push(payload.method);
                    const providerMethod = [RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE,
                        RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH].find(method => payload.method.endsWith(method));
                    if (providerRpc && providerMethod) {
                        const machineId = payload.method.slice(0, -providerMethod.length - 1);
                        return { ok: true, result: await providerRpc.machineRpc({ machineId, serverId,
                            method: providerMethod, payload: payload.params }) };
                    }
                    // The existing selector acquires the selected Machine's Agent/plugin catalog.
                    if (payload.method.endsWith(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)) {
                        DaemonContributionRegistryProjectionDescribeRequestSchema.parse(payload.params);
                        return { ok: true, result: DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
                            protocolVersion: 1, projection: { v: 2, generation: 1 },
                        }) };
                    }
                    throw new Error('Account setup must not invoke Machine RPC');
                }
                return { ok: true };
            });
        },
        request: async (input, init) => {
            const request = new URL(String(input));
            if (request.origin !== serverUrl) {
                vendorRequests.push(request.href);
                vendorCredentialMatches.push(new Headers(init?.headers).get('authorization') === 'Bearer portable-cloudflare-token-fixture');
                if (request.origin === 'https://ai-gateway.vercel.sh') {
                    expect(request.pathname).toBe('/v1/credits');
                    expect(request.searchParams.get('teamId')).toBe('team_fixture');
                    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-vercel-oauth');
                    return Response.json({ balance: '12.34', total_used: '5.67' });
                }
                if (request.origin === 'https://api.vercel.com') {
                    if (rejectVercelToken && new Headers(init?.headers).get('authorization') === `Bearer ${rejectVercelToken}`) {
                        return Response.json({ error: { code: 'invalid_token' } }, { status: 401 });
                    }
                    if (request.pathname === '/v2/teams') return Response.json({
                        teams: [{ id: 'team_fixture', name: 'Fixture team' }], pagination: { next: null },
                    });
                    if (request.pathname === '/v10/projects') return Response.json({
                        projects: vercelProjects ? [{ id: 'prj_fixture', accountId: 'team_fixture', name: 'Fixture project' }] : [],
                        pagination: { next: null },
                    });
                    if (vercelProjects && request.pathname === '/v9/projects/prj_fixture') return Response.json({
                        id: 'prj_fixture', accountId: 'team_fixture', name: 'Fixture project',
                    });
                    expect(request.pathname).toBe('/v2/teams/team_fixture');
                    return vercelTeamStatus === 200 ? Response.json({ id: 'team_fixture', name: 'Fixture team' })
                        : Response.json({ error: { code: 'forbidden' } }, { status: vercelTeamStatus });
                }
                await vendorResponseReady;
                if (vendorResults) return Response.json({ success: true, result: vendorResults[request.pathname] });
                return new Response(null, { status: vendorStatus });
            }
            paths.push(request.pathname);
            if (request.pathname.startsWith('/v1/machines')) {
                // The selector's shared managed-resource inventory is a Home read,
                // separate from native Machine lookup or authentication placement.
                if (request.pathname === managedListPath) {
                    expect(ManagedListInputV1Schema.parse(await new Response(init?.body).json()).homeId).toBe(serverIdentityId);
                    return Response.json(ManagedListOutputV1Schema.parse({ machines: [] }));
                }
                machineReads += 1;
                finishBootstrap();
                await machineInventoryReady;
                if (request.pathname === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body,
                    id => machines.find(machine => machine.id === id) ?? null);
                if (request.pathname === '/v1/machines') return Response.json(machines);
                const machine = machines.find(row => row.id === decodeURIComponent(request.pathname.split('/').at(-1) ?? ''));
                return machine ? Response.json({ machine }) : Response.json({ error: 'machine_not_found' }, { status: 404 });
            }
            if (request.pathname.startsWith('/v2/connect/connected-account-attempt-transactions/') && init?.method === 'POST') creates += 1;
            const transaction = await answerAttemptTransaction(request, init, transactions);
            if (transaction) {
                // Model a real expiry/removal after discovery, before the addressed read.
                if (forgetDiscoveredAttempt && request.pathname.endsWith('/pending') && transactions.size > 0) {
                    transactions.clear();
                    forgetDiscoveredAttempt = false;
                }
                return transaction;
            }
            if (request.pathname === SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.promote'] && !promotionsFromHome) {
                const promotion = SharedSavedSecretPromoteInputV1Schema.parse(await new Response(init?.body).json());
                promotions.push(promotion);
                return Response.json(SharedSavedSecretPromoteOutputV1Schema.parse({ resourceId: promotion.resourceId, settingsVersion: 0,
                    connectedAccountCredential: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: 'configured-account-1' } }));
            }
            if (request.pathname === '/v4/connect/qualified/accounts') await accountsReady;
            return homes.request(input, init);
        },
    });
    await bootstrapped;
    // Complete the real app inventory owner before measuring authentication demand.
    if (!machineInventoryReady) await (await import('@/sync/sync')).sync.refreshMachines();
    // The Account's declarations load for a mounted presenter (the app shell's). This harness has no shell, so it presents.
    const [{ sync }, { captureActiveServerAccountScopeLifetime }, { readPluginAccountAvailability }] = await Promise.all([
        import('@/sync/sync'), import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/sync/domains/plugins/availability/projection'),
    ]);
    const presenting = captureActiveServerAccountScopeLifetime();
    if (!presenting) throw new Error('Portable fixture requires a restored Account');
    sync.acquirePluginAccountAvailability(presenting);
    await vi.waitFor(() => {
        const read = readPluginAccountAvailability(presenting.scope).readCurrentAccountExecution(requestedService.pluginId);
        expect(read.kind === 'unavailable' && read.code === 'account_availability_not_loaded').toBe(false);
    });
    // addHome primes its ordinary capabilities; consume this fixture's current
    // HTTP response through the same client the authentication host reads.
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const snapshot = await getServerFeaturesSnapshot({ serverId, force: true });
    expect(snapshot.status).toBe('ready');
    if (homeClient && snapshot.status === 'ready') {
        expect(snapshot.features.capabilities.connectedServices.publicOAuthClients).toEqual(features.capabilities.connectedServices.publicOAuthClients);
    }
    machineReads = 0;
    return { accountId, credentials, serverId, serverIdentityId, transactions, paths, promotions, vendorRequests, vendorCredentialMatches, machineRpcMethods, forgetOnNextDiscovery() { forgetDiscoveredAttempt = true; },
        answerPromotionsFromHome() { promotionsFromHome = true; },
        answerVendor(results: Readonly<Record<string, unknown>>) { vendorResults = results; },
        get creates() { return creates; },
        get machineReads() { return machineReads; }, get machineRpcs() { return machineRpcs; } };
}

it('keeps browser sign-in preparing until the Home returns its Machine inventory', () => withPortableSheetBrowser(async () => {
    let releaseMachines!: () => void;
    const machinesReady = new Promise<void>(resolve => { releaseMachines = resolve; });
    const fixture = await restorePortableFixture(claude, false, undefined, 'online', undefined, 503, undefined, undefined, machinesReady);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} sheet onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
        await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
        await vi.waitFor(() => expect(fixture.paths).toContain('/v4/connect/qualified/accounts'));
        await flushHookEffects();
        expect(screen.findHostByTestId('connected-service-setup:preparing')).not.toBeNull();
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        releaseMachines();
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('connectedServicesSettings.setupChooseMachine')));
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
    } finally {
        releaseMachines();
        await screen.unmount();
    }
}));

it.each([false, true])('explains Claude browser OAuth needs an available Machine (retained offline selection: %s)', async retainedSelection => {
    const fixture = await restorePortableFixture(claude, false, undefined, true);
    const { storage } = await import('@/sync/domains/state/storageStore');
    await vi.waitFor(() => expect(storage.getState().machineListByServerId[fixture.serverIdentityId]
        ?.map(machine => ({ id: machine.id, active: machine.active })))
        .toEqual([{ id: 'offline-controller', active: false }]));
    const { getServerProfileById, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
    const profile = getServerProfileById(fixture.serverId);
    if (!profile) throw new Error('Missing fixture Home');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} sheet
        {...(retainedSelection ? { initialTarget: { serverIdentityId: resolveServerProfileScopeId(profile), machineId: 'offline-controller' } } : {})}
        onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
        await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.findHostByTestId('connected-account-browser-machine-unavailable')).not.toBeNull();
        }, { timeout: 10_000 });
        expect(screen.getTextContent()).toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        expect(screen.findHostByTestId('connected-service-setup:method-continue')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.vendorRequests.length).toBe(0);
    } finally { await screen.unmount(); }
});

async function restoreClaudeBrowserMachineFixture(machinePresence: 'online' | 'legacy' | 'reconnecting' | 'guests' | 'mixed' | 'restricted' | 'restricted_mixed', intent: 'add' | 'reconnect') {
    const offlineMachineId = machinePresence === 'guests' && intent === 'reconnect' ? 'online-controller-b' : undefined;
    const fixture = await restorePortableFixture(claude, false, undefined, machinePresence, offlineMachineId);
    const { storage } = await import('@/sync/domains/state/storageStore');
    await vi.waitFor(() => expect(storage.getState().machineListByServerId[fixture.serverIdentityId]
        ?.map(machine => ({ id: machine.id, active: machine.active })))
        .toEqual([{ id: 'online-controller-a', active: true }, { id: 'online-controller-b', active: offlineMachineId === undefined }]));
    if (intent === 'reconnect') storage.getState().applyProfile({ ...storage.getState().profile,
        connectedAccountsV4: [QualifiedConnectedAccountProfileV4Schema.parse({ ref: { service: claude, accountId: 'existing-controller-account' },
            status: 'needs_reauth', authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null })] });
    return fixture;
}

async function publishPortableProfile(serverId: string, accounts: readonly ReturnType<typeof QualifiedConnectedAccountProfileV4Schema.parse>[], accountId = 'portable-controller') {
    // A Home profile read can arrive after the initial render and must carry the same inventory.
    homes.answer(serverId, '/v1/account/profile', {
        body: AccountProfileSchema.parse({ id: accountId, connectedAccountsV4: accounts }),
    });
    const { sync } = await import('@/sync/sync');
    await sync.refreshProfile();
}

/** The chip's Machine list is a lazily loaded chunk: it mounts once that import settles, after the popover opens. */
async function openMachineChoices(screen: Awaited<ReturnType<typeof renderScreen>>) {
    await screen.pressByTestIdAsync('connected-service-setup-target.chip');
    await act(async () => { reportPopoverContentLayout(screen.tree, { width: 320, height: 400 }); });
    await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup-target.picker-list')).not.toBeNull(), { timeout: 10_000 });
}

async function choosePortableTokenMethod(screen: Awaited<ReturnType<typeof renderScreen>>) {
    // With a client on the Home the browser sign-in leads; without one the token is the only or the leading method.
    const tokenMethod = 'connected-service-setup:method:token';
    await vi.waitFor(() => expect(screen.findHostByTestId(tokenMethod) ?? screen.findHostByTestId('connected-account-manual:token')
        ?? screen.findHostByTestId('connected-account-browser-machine-unavailable'), screen.getTextContent()).not.toBeNull());
    if (screen.findHostByTestId(tokenMethod)) await screen.pressByTestIdAsync(tokenMethod);
}

function withPortableSheetBrowser(run: () => Promise<void>) {
    return withPopoverWebGlobals(run, { window: {
        location: new URL('https://portable-ui.test/settings/connected-services'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } });
}

it.each(['Reconnect sheet', 'account detail'] as const)('offers Vercel OAuth before key repair from %s', (entryPoint) => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel, true);
    const account = { service: vercel, accountId: 'old-vercel-key' };
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({
        ref: account, status: 'connected', authenticationModeId: 'token', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null,
    });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { body: { service: vercel, accounts: [profile] } });
    const { storage } = await import('@/sync/domains/state/storageStore');
    await publishPortableProfile(fixture.serverId, [profile]);
    const { sync } = await import('@/sync/sync');
    await sync.ensurePluginAccountAvailability();
    const { ModalProvider } = await import('@/modal');
    route.params = { ...vercel, accountId: account.accountId };
    const screen = await renderScreen(entryPoint === 'account detail'
        ? <InjectedAuthProvider credentials={fixture.credentials}><AppShellPluginUiProjectionProvider><ModalProvider><ConnectedAccountServiceView /></ModalProvider></AppShellPluginUiProjectionProvider></InjectedAuthProvider>
        : <PortableSetup credentials={fixture.credentials} service={vercel} reconnectAccountId={account.accountId} onCancel={() => {}} />);
    try {
        if (entryPoint === 'account detail') {
            const reconnect = 'qualified-account-detail:action:reconnect';
            await vi.waitFor(() => expect(screen.findHostByTestId(reconnect), screen.getTextContent()).not.toBeNull());
            await screen.pressByTestIdAsync(reconnect);
        }
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-oauth:start')?.props.disabled).toBe(false));
        expect(screen.findHostByTestId('connected-service-setup:method:token')).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-manual:token')).toBeNull();
        expect(fixture.creates).toBe(0);
        await screen.pressByTestIdAsync('connected-account-oauth:start');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-oauth:open')).not.toBeNull());
        expect([...fixture.transactions.values()].map(record => ({
            kind: record.kind, intent: record.scope.intent, modeId: record.scope.modeId,
        }))).toEqual([{ kind: 'oauth', intent: 'connect', modeId: 'oauth' }]);
        expect(storage.getState().profile.connectedAccountsV4).toContainEqual(profile);
    } finally { await screen.unmount(); }
}));

it('starts adding a Vercel account with its token when the Home has no client for the browser sign-in', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-oauth:start')).toBeNull();
        expect(screen.findHostByTestId('connected-service-setup:method:oauth')).toBeNull();
        expect(fixture.creates).toBe(0);
    } finally { await screen.unmount(); }
}));

it('leads with the browser sign-in when the Home has a client for it', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel, true);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-oauth:start'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-service-setup:method:token')).not.toBeNull();
    } finally { await screen.unmount(); }
}));

/** A catalog row as the live registry builds it: the declared descriptor and its sign-in methods. */
function listedService(listed: typeof vercel, label: string, declared: Pick<NonNullable<typeof descriptor>, 'authentication' | 'capabilities'>): ConnectedServiceSetupCatalogEntry {
    return { serviceKey: `${listed.pluginId}/${listed.localId}`, service: listed, legacyServiceId: null, label,
        entry: { serviceId: listed.localId, service: listed, connectCommand: '', supportsOauth: true,
            authenticationModes: declared.authentication.modes, projectedDescriptor: declared,
        } as unknown as ConnectedServiceSetupCatalogEntry['entry'],
        usedBy: [], usedByAgentIds: [], connectedCount: 0, section: 'tools', canAdd: true };
}

it('names in the service list only the sign-ins that start on this Home', () => withPortableSheetBrowser(async () => {
    const services = [listedService(vercel, 'Vercel', descriptor), listedService(cloudflare, 'Cloudflare', cloudflareDescriptor),
        listedService({ pluginId: 'example.browser-only', localId: 'account' }, 'Example', { ...descriptor, authentication: {
            ...descriptor.authentication, modes: descriptor.authentication.modes.filter(mode => mode.kind === 'oauthAuthorizationCode') } })];
    const readList = async (credentials: Parameters<typeof PortableSetup>[0]['credentials'], chrome: 'sheet' | 'page', expected: readonly string[]) => {
        const screen = await renderScreen(<InjectedAuthProvider credentials={credentials}><AppShellPluginUiProjectionProvider>
            <ConnectedServiceSetupPanel chrome={chrome} target={{ kind: 'catalog' }} catalog={services} onTargetChange={() => {}} onClose={() => {}} />
        </AppShellPluginUiProjectionProvider></InjectedAuthProvider>);
        try {
            await vi.waitFor(() => { for (const text of expected) expect(screen.getTextContent()).toContain(text); });
            return screen.getTextContent();
        } finally { await screen.unmount(); }
    };
    const browserOrKey = t('connectedServicesSettings.catalogSignInBrowserOrKey');
    const without = await restorePortableFixture(vercel);
    for (const chrome of ['sheet', 'page'] as const) {
        const text = await readList(without.credentials, chrome, [t('connectedServicesSettings.catalogPasteKey'),
            t('connectedServicesSettings.setupHomeSignInUnavailable', { service: 'Example' })]);
        // Cloudflare keeps its browser way: the person can bring their own client.
        expect(text.split(browserOrKey)).toHaveLength(2);
    }
}));

it('names the browser sign-in in the service list when the Home has a client for it', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel, true);
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}><AppShellPluginUiProjectionProvider>
        <ConnectedServiceSetupPanel chrome="sheet" target={{ kind: 'catalog' }} onTargetChange={() => {}} onClose={() => {}}
            catalog={[listedService(vercel, 'Vercel', descriptor)]} />
    </AppShellPluginUiProjectionProvider></InjectedAuthProvider>);
    try {
        await flushHookEffects();
        expect(screen.getTextContent()).toContain(t('connectedServicesSettings.catalogSignInBrowserOrKey'));
    } finally { await screen.unmount(); }
}));

it('says plainly that the Home is not set up when a browser-signed account reconnects without its client', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel);
    const account = { service: vercel, accountId: 'browser-vercel' };
    await publishPortableProfile(fixture.serverId, [QualifiedConnectedAccountProfileV4Schema.parse({
        ref: account, status: 'needs_reauth', authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null,
    })]);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} reconnectAccountId={account.accountId} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-home-sign-in-unavailable'), screen.getTextContent()).not.toBeNull());
        await flushHookEffects();
        expect(screen.getTextContent()).toContain(t('connectedServicesSettings.setupHomeSignInUnavailable', { service: 'Vercel' }));
        expect(screen.getTextContent()).not.toContain(t('common.retry'));
        expect(fixture.creates).toBe(0);
    } finally { await screen.unmount(); }
}));

it('offers the declared Cloudflare OAuth default before repairing a saved manual account', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(cloudflare, true);
    const ref = { service: cloudflare, accountId: 'old-cloudflare-token' };
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({
        ref, status: 'needs_reauth', authenticationModeId: 'token', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null,
    });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { body: { service: cloudflare, accounts: [profile] } });
    const { storage } = await import('@/sync/domains/state/storageStore');
    storage.getState().applyProfile({ ...storage.getState().profile, connectedAccountsV4: [profile] });
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare}
        reconnectAccountId={ref.accountId} onCancel={() => {}} />);
    try {
        // Cloudflare can require a Machine on web. The sheet still leads with OAuth; the token is its one quiet alternative.
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:token')).not.toBeNull());
        expect(screen.findHostByTestId('connected-service-setup:method:oauth')).toBeNull();
        expect(fixture.creates).toBe(0);
    } finally { await screen.unmount(); }
}));

it('clears the Connect sheet Machine chip when the selected mode is Account placed', () => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture('online', 'add');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { createUiConnectedAccountAuthenticationHost } = await import('@/sync/ops/connectedAccounts/connectedAccountAuthenticationHost');
    const host = createUiConnectedAccountAuthenticationHost(await captureLazyActionAccountContext(fixture.serverId));
    const placement = await host.readAccountAuthenticationModes(claude);
    expect(placement.status).toBe('available');
    if (placement.status !== 'available') throw new Error(placement.code);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet initialTarget={null} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
        // Start with a Machine mode so omission of a later actions patch cannot pass.
        const modeIds = [...(placement.machineRequiredModeIds ?? []), ...placement.modeIds, ...(placement.machineRequiredModeIds ?? [])];
        for (const modeId of modeIds) {
            await screen.pressByTestIdAsync(`connected-service-setup:method:${modeId}`);
            await vi.waitFor(() => {
                const chip = screen.findHostByTestId('connected-service-setup-target.chip');
                expect(chip !== null).toBe(!placement.modeIds.includes(modeId));
                // LABPARITY-ACCEPT-F fix 4: a method with no chip holds no empty place for one, so its
                // subtitle takes the band's width instead of wrapping beside a hidden chip.
                expect(screen.findHostByTestId('connected-service-setup-target-reserved.chip')).toBeNull();
            });
        }
    } finally { await screen.unmount(); }
}));

// JOURNEYS-A-ACCEPT-1204 fixes 4 and 5: the sign-in's Machine is a body field under its steps, never the footer's
// lead, and the sheet's footer keeps Cancel while the sign-in waits for a Machine.
it('names the sign-in Machine as a body field and keeps Cancel in the footer while none is chosen', () => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture('online', 'add');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet initialTarget={null} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
        await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup-target.chip')).not.toBeNull());
        const footer = screen.findHostByTestId('portable-connect-sheet-header')!;
        const inFooter = (id: string) => footer.findAll(node => node.props?.testID === id).length > 0;
        expect(inFooter('connected-service-setup-target.chip')).toBe(false);
        expect(inFooter('connect-sheet:cancel') || inFooter('connected-account-setup:cancel')).toBe(true);
        expect(screen.findHostByTestId('connected-service-setup-target.chip')?.props.accessibilityLabel)
            .toContain(t('connectedServicesSetup.signInOn'));
    } finally { await screen.unmount(); }
}));

it.each(['add', 'reconnect'] as const)('invites choosing an online Machine before Claude browser %s', intent => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture('online', intent);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet initialTarget={null}
        {...(intent === 'reconnect' ? { reconnectAccountId: 'existing-controller-account' } : {})} onCancel={() => {}} />);
    try {
        await flushHookEffects({ cycles: 10 });
        if (intent === 'add') {
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
            await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
            expect(screen.findHostByTestId('connected-service-setup:method:oauth')?.props.accessibilityState?.checked).toBe(true);
        }
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.getTextContent()).toContain(t('connectedServicesSettings.setupChooseMachine'));
        }, { timeout: 10_000 });
        expect(screen.findHostByTestId('connected-account-browser-machine-unavailable')).not.toBeNull();
        expect(screen.findHostByTestId('connected-service-setup-target.chip')).not.toBeNull();
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        expect(screen.findHostByTestId('connected-service-setup:method-continue')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.creates).toBe(0);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcMethods).toEqual([]);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.vendorRequests.length).toBe(0);
        await openMachineChoices(screen);
        for (const id of ['online-controller-a', 'online-controller-b']) {
            const option = screen.findHostByTestId(`connected-service-setup-target.picker-option:${id}`);
            expect(option).not.toBeNull();
            expect(option?.props.disabled ?? option?.props.accessibilityState?.disabled ?? option?.props['aria-disabled']).not.toBe(true);
        }
    } finally { await screen.unmount(); }
}));

it.each([
    { intent: 'add', selected: false }, { intent: 'reconnect', selected: false },
    { intent: 'add', selected: true }, { intent: 'reconnect', selected: true },
] as const)('explains Machine update before Claude browser $intent (selected: $selected)', ({ intent, selected }) => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture('legacy', intent);
    const { getServerProfileById, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
    const profile = getServerProfileById(fixture.serverId);
    if (!profile) throw new Error('Missing fixture Home');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet
        initialTarget={selected ? { serverIdentityId: resolveServerProfileScopeId(profile), machineId: 'online-controller-a' } : null}
        {...(intent === 'reconnect' ? { reconnectAccountId: 'existing-controller-account' } : {})} onCancel={() => {}} />);
    try {
        await flushHookEffects({ cycles: 10 });
        if (intent === 'add') {
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
            await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
            expect(screen.findHostByTestId('connected-service-setup:method:oauth')?.props.accessibilityState?.checked).toBe(true);
        }
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.getTextContent()).toContain(t('connectedServices.errors.browserSignInMachineUpdateRequired'));
        }, { timeout: 10_000 });
        expect(screen.findHostByTestId('connected-service-setup-target.chip')).not.toBeNull();
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        expect(screen.findHostByTestId('connected-service-setup:method-continue')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.creates).toBe(0);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcMethods.filter(method => method.endsWith(CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD)
            || method.endsWith(CONNECTED_ACCOUNT_CONTROL_COMMAND_RPC_METHOD))).toEqual([]);
        if (!selected) expect(fixture.machineRpcs).toBe(0);
        expect(fixture.vendorRequests.length).toBe(0);
        await openMachineChoices(screen);
        await vi.waitFor(() => {
            for (const id of ['online-controller-a', 'online-controller-b']) {
                const option = screen.findHostByTestId(`connected-service-setup-target.picker-option:${id}`);
                expect(option).not.toBeNull();
                expect(option?.props.disabled ?? option?.props.accessibilityState?.disabled ?? option?.props['aria-disabled']).toBe(true);
            }
        });
        expect(screen.getTextContent()).toContain(t('sessionInfo.cliVersionOutdated'));
    } finally { await screen.unmount(); }
}));

it.each([false, true])('waits for a reconnecting Machine and goes on by itself once it is back (selected: %s)', selected => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture('reconnecting', 'add');
    const { getServerProfileById, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
    const profile = getServerProfileById(fixture.serverId);
    if (!profile) throw new Error('Missing fixture Home');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet
        initialTarget={selected ? { serverIdentityId: resolveServerProfileScopeId(profile), machineId: 'online-controller-a' } : null} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
        await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
        const reconnecting = t('connectedServices.errors.browserSignInMachineReconnecting');
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.getTextContent()).toContain(reconnecting);
        }, { timeout: 10_000 });
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUpdateRequired'));
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        await act(async () => publishMachineInventoryForTest(captureActiveServerAccountScopeLifetime()!.scope, ['online-controller-a', 'online-controller-b'].map(id =>
            createMachineFixture({ id, active: true, activeAt: Date.now(), operationProtocolCapabilitiesRevision: 112,
                metadata: { ...createMachineFixture().metadata!, host: 'reconnecting-controller', happyCliVersion: '0.3.0' },
                operationProtocolCapabilities: { connectedAccountAuthentication: { protocolVersions: [1] } } }))));
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.getTextContent()).not.toContain(reconnecting);
            if (selected) expect(screen.findHostByTestId('connected-account-browser-machine-unavailable')).toBeNull();
            else expect(screen.getTextContent()).toContain(t('connectedServicesSettings.setupChooseMachine'));
        }, { timeout: 10_000 });
    } finally { await screen.unmount(); }
}));

it.each([
    { intent: 'add', supply: 'guests' }, { intent: 'reconnect', supply: 'guests' },
    { intent: 'add', supply: 'mixed' }, { intent: 'reconnect', supply: 'mixed' },
] as const)('requires an own Machine for Claude browser $intent ($supply)', ({ intent, supply }) => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture(supply, intent);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet
        initialTarget={supply === 'guests' ? { serverIdentityId: fixture.serverIdentityId,
            machineId: intent === 'add' ? 'online-controller-a' : 'online-controller-b' } : null}
        {...(intent === 'reconnect' ? { reconnectAccountId: 'existing-controller-account' } : {})} onCancel={() => {}} />);
    try {
        if (intent === 'add') {
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-service-setup:method:oauth')).not.toBeNull());
            await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
        }
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.findHostByTestId('connected-service-setup-target.chip')).not.toBeNull();
            expect(screen.getTextContent()).toContain(t(supply === 'guests'
                ? 'connectedServices.errors.browserSignInMachineUnavailable' : 'connectedServicesSettings.setupChooseMachine'));
        }, { timeout: 10_000 });
        expect(screen.findHostByTestId('connected-service-setup:method-continue')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.creates).toBe(0);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcMethods.filter(method => method.endsWith(CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD)
            || method.endsWith(CONNECTED_ACCOUNT_CONTROL_COMMAND_RPC_METHOD))).toEqual([]);
        expect(fixture.vendorRequests.length).toBe(0);
        if (supply === 'mixed') {
            await openMachineChoices(screen);
        }
        await vi.waitFor(() => {
            for (const id of supply === 'guests' ? ['online-controller-a', 'online-controller-b'] : ['online-controller-b']) {
                const option = screen.findHostByTestId(`connected-service-setup-target.picker-option:${id}`);
                expect(option).toBeNull();
            }
        });
        expect(screen.getTextContent()).not.toContain(t('machines.destinations.shared', { team: 'Other custodian' }));
        expect(screen.getTextContent()).toContain(t(supply === 'guests'
            ? 'connectedServices.errors.browserSignInMachineUnavailable' : 'connectedServicesSettings.setupChooseMachine'));
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUpdateRequired'));
        if (supply === 'mixed') {
            const own = screen.findHostByTestId('connected-service-setup-target.picker-option:online-controller-a');
            expect(own).not.toBeNull();
            expect(own?.props.disabled ?? own?.props.accessibilityState?.disabled ?? own?.props['aria-disabled']).not.toBe(true);
        }
    } finally { await screen.unmount(); }
}));

// Home answers none of a sign-in's requests from a Restricted Machine, so every method that runs on a Machine would end there.
it.each([
    { method: 'oauth', supply: 'restricted', selected: false }, { method: 'oauth', supply: 'restricted', selected: true },
    { method: 'oauth', supply: 'restricted_mixed', selected: false }, { method: 'oauth', supply: 'restricted_mixed', selected: true },
    { method: 'native-import', supply: 'restricted', selected: false }, { method: 'native-import', supply: 'restricted', selected: true },
    { method: 'native-import', supply: 'restricted_mixed', selected: false }, { method: 'native-import', supply: 'restricted_mixed', selected: true },
] as const)('offers no Restricted Machine for $method ($supply, selected: $selected)', ({ method, supply, selected }) => withPortableSheetBrowser(async () => {
    const fixture = await restoreClaudeBrowserMachineFixture(supply, 'add');
    const { getServerProfileById, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
    const profile = getServerProfileById(fixture.serverId);
    if (!profile) throw new Error('Missing fixture Home');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={claude} connectSheet
        initialTarget={selected ? { serverIdentityId: resolveServerProfileScopeId(profile), machineId: 'online-controller-b' } : null} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId(`connected-service-setup:method:${method}`)).not.toBeNull());
        await screen.pressByTestIdAsync(`connected-service-setup:method:${method}`);
        const restricted = t('connectedServices.errors.signInMachineRestricted');
        // With a usable Machine still to choose, the step asks for it; a Restricted one that is all there is, or chosen, explains itself.
        const explains = supply === 'restricted' || selected;
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.findHostByTestId('connected-service-setup-target.chip')).not.toBeNull();
            if (explains) expect(screen.getTextContent()).toContain(restricted);
            else expect(screen.getTextContent()).not.toContain(restricted);
        }, { timeout: 10_000 });
        expect(screen.findHostByTestId('connected-account-add-machine') !== null).toBe(supply === 'restricted');
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUpdateRequired'));
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.machineRpcMethods.filter(rpc => rpc.endsWith(CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD)
            || rpc.endsWith(CONNECTED_ACCOUNT_CONTROL_COMMAND_RPC_METHOD))).toEqual([]);
        await openMachineChoices(screen);
        const disabled = (id: string) => {
            const option = screen.findHostByTestId(`connected-service-setup-target.picker-option:${id}`);
            expect(option).not.toBeNull();
            return (option?.props.disabled ?? option?.props.accessibilityState?.disabled ?? option?.props['aria-disabled']) === true;
        };
        await vi.waitFor(() => {
            expect(disabled('online-controller-b')).toBe(true);
            expect(disabled('online-controller-a')).toBe(supply === 'restricted');
        });
        expect(screen.getTextContent()).toContain(t('errors.restrictedMachineOperationUnsupported'));
    } finally { await screen.unmount(); }
}));

it('opens and restores an actual Account manual attempt without a Machine or a second begin', async () => {
    const fixture = await restorePortableFixture();
    const { sync } = await import('@/sync/sync');
    await sync.ensurePluginAccountAvailability();
    const { credentials, transactions } = fixture;
    const onCancel = vi.fn();
    const screen = await renderScreen(<PortableSetup credentials={credentials} onCancel={onCancel} controllerMounted={false} />);
    try {
        await flushHookEffects({ cycles: 10 });
        const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const started = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service, modeId: 'manual' } });
        expect(started).toMatchObject({ status: 'awaitingManual' });
        await screen.update(<PortableSetup credentials={credentials} modeId="manual" onCancel={onCancel} controllerKey={0} />);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(fixture.creates).toBe(1);
        expect([...transactions.values()]).toMatchObject([{ kind: 'manual', scope: { phase: 'awaitingManual' } }]);
        const attemptIds = [...transactions.keys()];
        const artifactReads = packaged.reads;
        expect(artifactReads).toBeGreaterThan(0);
        // Retire only the controller, not the AppShell/registration lifetime that owns its runtime.
        await screen.update(<PortableSetup credentials={credentials} modeId="manual" onCancel={onCancel} controllerKey={1} />);
        expect(fixture.machineRpcs).toBe(0);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(fixture.creates).toBe(1);
        expect([...transactions.keys()]).toEqual(attemptIds);
        await screen.pressByTestIdAsync('connected-account-setup:cancel');
        expect(onCancel).toHaveBeenCalledOnce();
        // The containing panel closes on Cancel; the retained test controller
        // may show a fresh local form, but cannot restart the abandoned attempt.
        expect(fixture.creates).toBe(1);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
        expect(packaged.reads).toBe(artifactReads);
    } finally { await screen.unmount(); }
});

it.each(['typed', 'Saved Secret'] as const)('retries a restored manual attempt removed before submission with its submitted draft (%s)', async inputKind => {
    const fixture = await restorePortableFixture();
    const [{ ModalProvider }, { SavedSecretCatalogEntryV1Schema }, { formatSharedSavedSecretRefV1 }] = await Promise.all([
        import('@/modal'), import('@happier-dev/protocol/account/settings/savedSecretCatalogV1'),
        import('@happier-dev/protocol/account/settings/savedSecretReferenceV1'),
    ]);
    const ref = formatSharedSavedSecretRefV1('missing-attempt-recovery');
    homes.answer(fixture.serverId, '/v1/account/saved-secrets/resources', { body: { resources: [SavedSecretCatalogEntryV1Schema.parse({
        ref, source: 'shared_resource', relationship: 'owner', name: 'Recovery fixture', kind: 'apiKey',
        encryptionMode: 'plain', ownerAccountId: 'portable-controller', revision: 1, materialStatus: 'ready',
        capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true },
        audience: { accounts: [], teams: [], groups: [] },
    })] } });
    const { sync } = await import('@/sync/sync');
    await sync.ensurePluginAccountAvailability();
    const setup = (mounted: boolean) => <ModalProvider><PortableSetup credentials={fixture.credentials} modeId="manual"
        onCancel={() => {}} controllerMounted={mounted} /></ModalProvider>;
    const screen = await renderScreen(setup(false));
    try {
        await flushHookEffects({ cycles: 10 });
        const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const started = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service, modeId: 'manual' } });
        expect(started).toMatchObject({ status: 'awaitingManual' });
        const originalAttemptIds = [...fixture.transactions.keys()];
        await screen.update(setup(true));
        await vi.waitFor(() => expect(fixture.paths).toContain(`/v2/connect/connected-account-attempt-transactions/${originalAttemptIds[0]}`));
        await flushHookEffects({ cycles: 10 });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token')).not.toBeNull());
        if (inputKind === 'Saved Secret') {
            const [{ captureActiveServerAccountScopeLifetime }, { refreshSavedSecretCatalog }] = await Promise.all([
                import('@/sync/domains/scope/activeServerAccountScope'), import('@/sync/engine/settings/savedSecretCatalogEngine'),
            ]);
            const lifetime = captureActiveServerAccountScopeLifetime();
            if (!lifetime) throw new Error('Expected active recovery fixture Account');
            await act(async () => { await refreshSavedSecretCatalog(lifetime.scope, { includeMaterial: false }); });
            await screen.pressByTestIdAsync('connected-account-manual:mode:saved');
            await screen.pressByTestIdAsync('connected-account-manual:token:choose');
            await vi.waitFor(() => expect(screen.findAllByTestId(`saved-secret-picker:saved:${ref}`)
                .find(node => typeof node.props.title === 'string')?.props.disabled).toBe(false));
            await screen.pressByTestIdAsync(`saved-secret-picker:saved:${ref}`);
        } else {
            await act(async () => screen.changeTextByTestId('connected-account-manual:token', 'synthetic-recovery-input'));
        }
        // Only the persistence boundary is withdrawn; the view and authentication owner stay real.
        fixture.transactions.clear();
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error:retry'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('connected-account:error:retry');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error'), screen.getTextContent()).toBeNull());
        if (inputKind === 'Saved Secret') {
            expect(screen.findHostByTestId('connected-account-manual:token:clear')).not.toBeNull();
            expect(screen.getTextContent()).toContain('Recovery fixture');
        } else {
            expect(screen.findHostByTestId('connected-account-manual:token')?.props.value).toBe('synthetic-recovery-input');
        }
        expect(screen.findHostByTestId('connected-account-manual:submit')?.props.disabled).toBe(false);
        expect([...fixture.transactions.keys()]).not.toEqual(originalAttemptIds);
        expect([...fixture.transactions.values()]).toMatchObject([{ kind: 'manual', scope: { phase: 'awaitingManual' } }]);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
    } finally { await screen.unmount(); }
});

it('says again why a sign-in cannot start when Retry meets the same refusal', async () => {
    const fixture = await restorePortableFixture(undeliveredDiscord);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={undeliveredDiscord} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => screen.changeTextByTestId('connected-account-manual:token', 'synthetic-refused-token'));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error:retry'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('connected-account:error:retry');
        await flushHookEffects({ cycles: 10 });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error:retry'), screen.getTextContent()).not.toBeNull());
        expect(screen.getTextContent()).toContain(t('connectedServices.errors.accountAppServiceUnavailable'));
    } finally { await screen.unmount(); }
});

it('says that an account added a second time is already connected, and uses it', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel);
    let accountId: string | undefined;
    homes.answer(fixture.serverId, `POST ${SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.promote']}`, { select: input => {
        accountId = SharedSavedSecretPromoteInputV1Schema.parse(input).connectedAccountCredentialMutation!.ref.accountId;
        return { status: 409, body: { error: 'revision_conflict' } };
    } });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/credential', { select: () => ({
        body: QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
            ref: { service: vercel, accountId }, authenticationModeId: 'token', revisionSemantics: 'revisioned',
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: 'configured-account-1',
            content: { t: 'plain', v: { v: 1, values: { token: 'first-token' } } },
            metadata: { kind: 'token', displayName: 'Fixture team', scopes: [] },
            health: { v: 1, status: 'connected', reconnectRequired: false },
        }) }) });
    fixture.answerPromotionsFromHome();
    const onConnected = vi.fn();
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet onCancel={() => {}} onConnected={onConnected} />);
    try {
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => { screen.changeTextByTestId('connected-account-manual:token', 'second-token'); });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('connectedServices.errors.accountAlreadyConnected')), { timeout: 10_000 });
        expect(screen.findHostByTestId('connected-account:error:retry')).toBeNull();
        expect(onConnected).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('connected-account:error:use-existing');
        await vi.waitFor(() => expect(onConnected).toHaveBeenCalledOnce());
        expect(onConnected.mock.calls[0]![0]).toEqual({ service: vercel, accountId });
    } finally { await screen.unmount(); }
}));

it('leaves a native-addressed attempt alone when choosing an Account method', async () => {
    const fixture = await restorePortableFixture();
    const [{ captureLazyActionAccountContext }, { createNativeAttemptAddressBoundary }, { apiSocket },
        { ConnectedAccountAuthenticationCommandRequestSchema, ConnectedAccountAttemptResponseSchema,
            CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD }] = await Promise.all([
        import('@/sync/ops/actions/actionAccountContext'),
        import('@/dev/testkit/fixtures/connectedAccountAuthentication'),
        import('@/sync/api/session/apiSocket'),
        import('@happier-dev/protocol/connect/connectedAccountDaemonRpcV1'),
    ]);
    const captured = await captureLazyActionAccountContext(fixture.serverId);
    const nativeMachineId = 'earlier-native-host';
    const attemptId = 'earlier-native-attempt';
    const nativeReads: Array<Readonly<{ machineId: string; operation: string; attemptId: string }>> = [];
    const address = await createNativeAttemptAddressBoundary(captured, nativeMachineId);
    await address.acknowledge({ attemptId, kind: 'manual', phase: 'awaitingManual', createdAtMs: Date.now(),
        intent: 'connect', service, modeId: 'manual' });
    expect([...fixture.transactions.values()]).toMatchObject([{ kind: 'manual', scope: {
        machineId: nativeMachineId, service, modeId: 'manual', phase: 'awaitingManual',
    } }]);
    vi.spyOn(apiSocket, 'machineRPC').mockImplementation(async <R, A>(machineId: string, method: string, payload: A): Promise<R> => {
        expect(method).toBe(CONNECTED_ACCOUNT_AUTHENTICATION_COMMAND_RPC_METHOD);
        const request = ConnectedAccountAuthenticationCommandRequestSchema.parse(payload);
        if (request.command.operation !== 'read') throw new Error('Only the addressed native read is expected');
        nativeReads.push({ machineId, operation: request.command.operation, attemptId: request.command.attemptId });
        // Native RPC is the external boundary; the real caller parses this response.
        return ConnectedAccountAttemptResponseSchema.parse({ status: 'awaitingManual', attemptId }) as R;
    });
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} onCancel={() => {}} />);
    try {
        await flushHookEffects({ cycles: 10 });
        expect(nativeReads).toEqual([]);
        expect(fixture.paths).not.toContain('/v2/connect/connected-account-attempt-transactions/pending');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => screen.changeTextByTestId('connected-account-manual:token', 'portable-fixture-token'));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(fixture.creates).toBe(2));
        expect(nativeReads).toEqual([]);
        expect(fixture.creates).toBe(2);
        expect(fixture.transactions.get(attemptId)?.scope).toMatchObject({ machineId: nativeMachineId, phase: 'awaitingManual' });
        expect(fixture.machineReads).toBe(0);
    } finally { await screen.unmount(); captured.dispose(); }
});


async function useNativeAccountHttpHost() {
    // Runtime HTTP uses the mocked platform and classifies placement itself.
    platform.os = 'ios';
    expect(await (await import('@/utils/system/runtimeFetch')).readRuntimeFetchHost('https://portable-controller.test')).toBe('native');
}

it('explains the typed Cloudflare web placement refusal after describing a fresh Account without a Machine', async () => {
    expect(await (await import('@/utils/system/runtimeFetch')).readRuntimeFetchHost('https://portable-controller.test')).toBe('browser');
    const fixture = await restorePortableFixture(cloudflare);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare} onCancel={() => {}} />);
    try {
        // Sign in with Cloudflare runs in the browser; its API token is the method a browser cannot check.
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-browser-machine-unavailable'), screen.getTextContent()).not.toBeNull());
        expect(fixture.paths).toContain('/v4/connect/qualified/accounts');
        expect(screen.getTextContent()).toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        // REREVIEW-H P1-1: with no Machine online for this method, the notice and "Add a machine" are the whole step.
        expect(screen.findHostByTestId('connected-account-add-machine')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('settings.addMachine'));
        const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const refused = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service: cloudflare, modeId: 'token' } });
        expect(refused).toMatchObject({ status: 'unavailable', code: 'connected_account_browser_sign_in_machine_unavailable' });
        expect(screen.findHostByTestId('connected-account-configuration:save')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        // The sheet may already have begun the browser sign-in it offers first; the refused method begins nothing.
        expect([...fixture.transactions.values()].filter(record => record.scope.modeId === 'token')).toEqual([]);
        expect(fixture.creates).toBeLessThanOrEqual(1);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.vendorRequests).toEqual([]);
    } finally { await screen.unmount(); }
});

// Audit 12-13 finding 2: the first Connect on a fresh Account with no Machine, through the sheet's real footer.
it('leads a fresh zero-Machine Connect sheet to Add a machine from its footer, then lets the joined Machine take over the sign-in', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(cloudflare);
    const { Modal } = await import('@/modal');
    const modalShow = vi.spyOn(Modal, 'show').mockReturnValue('machine-add-sheet-id');
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare} connectSheet initialTarget={null} onCancel={() => {}} />);
    try {
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-browser-machine-unavailable'), screen.getTextContent()).not.toBeNull());
        expect(fixture.paths).toContain('/v4/connect/qualified/accounts');
        const footer = screen.findHostByTestId('portable-connect-sheet-header')!;
        expect(footer.findAll(node => node.props?.testID === 'connected-account-add-machine').length).toBeGreaterThan(0);
        await screen.pressByTestIdAsync('connected-account-add-machine');
        expect(modalShow).toHaveBeenCalledTimes(1);
        const shown = modalShow.mock.calls[0]![0] as { chrome?: { testID?: string }; props?: { purpose?: string; serverId?: string; onCreate?: unknown } };
        expect(shown.chrome?.testID).toBe('machine-add-sheet');
        expect(shown.props).toMatchObject({ purpose: 'machine', serverId: 'srv_portable_controller' });
        expect(shown.props?.onCreate).toBeUndefined();
        // The Machine that joins takes over: the notice and the footer's Add a machine give way to the sign-in.
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        await act(async () => publishMachineInventoryForTest(captureActiveServerAccountScopeLifetime()!.scope, [createMachineFixture({
            id: 'joined-machine', active: true, activeAt: Date.now(), operationProtocolCapabilitiesRevision: 111,
            operationProtocolCapabilities: { connectedAccountAuthentication: { protocolVersions: [1] } },
        })]));
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('connectedServicesSettings.setupChooseMachine')));
        expect(screen.getTextContent()).not.toContain(t('connectedServices.errors.browserSignInMachineUnavailable'));
        expect(footer.findAll(node => node.props?.testID === 'connected-account-add-machine').length).toBe(0);
    } finally { modalShow.mockRestore(); await screen.unmount(); }
}));

it('opens a browser-restricted account detail without a React state-update warning', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(cloudflare);
    const ref = { service: cloudflare, accountId: 'browser-restricted-cloudflare' };
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({
        ref, authenticationModeId: 'oauth', revisionSemantics: 'revisioned', status: 'connected',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null,
    });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { body: { service: cloudflare, accounts: [profile] } });
    await publishPortableProfile(fixture.serverId, [profile]);
    route.params = { ...cloudflare, accountId: ref.accountId };
    const consoleError = vi.spyOn(console, 'error');
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}>
        <AppShellPluginUiProjectionProvider><ConnectedAccountServiceView /></AppShellPluginUiProjectionProvider>
    </InjectedAuthProvider>);
    try {
        await vi.waitFor(() => expect(fixture.paths).toContain('/v4/connect/qualified/accounts'));
        await vi.waitFor(() => expect(screen.findHostByTestId('qualified-account-detail'), screen.getTextContent()).not.toBeNull());
        expect(consoleError.mock.calls.flat()).not.toContainEqual(expect.stringContaining('second callback argument'));
    } finally { await screen.unmount(); consoleError.mockRestore(); }
}));

it.each([false, true])('configures Cloudflare browser OAuth on a native HTTP host before continuing without a Machine (Home client: %s)', async homeClient => {
    // Native HTTP keeps this flow Account-local.
    await useNativeAccountHttpHost();
    const fixture = await restorePortableFixture(cloudflare, homeClient);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare} onCancel={() => {}} />);
    try {
        if (!homeClient) {
            // Without the Home's client this sign-in first needs the person's own, so the token leads and the choice stays.
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
            expect(fixture.transactions.size).toBe(0);
            await screen.pressByTestIdAsync('connected-service-setup:method:oauth');
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-oauth:start')?.props.disabled).toBe(false));
            await screen.pressByTestIdAsync('connected-account-oauth:start');
        }
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:save')).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-configuration:clientId') === null).toBe(homeClient);
        if (homeClient) {
            await screen.pressByTestIdAsync('connected-account-advanced:header');
            expect(screen.findHostByTestId('connected-account-configuration:clientId')).not.toBeNull();
        }
        expect(screen.findHostByTestId('connected-account-browser-machine-unavailable')).toBeNull();
        expect(screen.findHostByTestId('connected-account-oauth:open')).toBeNull();
        expect([...fixture.transactions.values()].map(value => value.scope.phase)).toEqual(['configurationRequired']);
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.vendorRequests).toEqual([]);
    } finally { await screen.unmount(); }
});

it('collects Cloudflare token, Account configuration and guide in one draft and preserves it after a configuration validation error', async () => {
    await useNativeAccountHttpHost();
    let releaseVendorResponse!: () => void;
    const vendorResponseReady = new Promise<void>(resolve => { releaseVendorResponse = resolve; });
    const fixture = await restorePortableFixture(cloudflare, false, vendorResponseReady);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare}
        modeId="token" onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:accountId'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-configuration:tokenOwner')).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-manual:guide')).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-configuration:save')).toBeNull();
        expect(fixture.transactions.size).toBe(0);
        expect(fixture.vendorRequests).toEqual([]);
        await act(async () => {
            screen.changeTextByTestId('connected-account-configuration:accountId', '');
            screen.changeTextByTestId('connected-account-manual:token', 'portable-cloudflare-token-fixture');
            screen.changeTextByTestId('connected-account-manual:name', 'Deploy account');
        });
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        expect(screen.findHostByTestId('connected-account-configuration:accountId.error')!.props.accessibilityRole).toBe('alert');
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.value).toBe('portable-cloudflare-token-fixture');
        expect(screen.findHostByTestId('connected-account-manual:name')!.props.value).toBe('Deploy account');
        expect(fixture.vendorRequests).toEqual([]);
        await act(async () => screen.changeTextByTestId('connected-account-configuration:accountId', 'a'.repeat(32)));
        expect(screen.findHostByTestId('connected-account-configuration:accountId')!.props.value).toBe('a'.repeat(32));
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.value).toBe('portable-cloudflare-token-fixture');
        expect(screen.findHostByTestId('connected-account-manual:name')!.props.value).toBe('Deploy account');
        expect(screen.findHostByTestId('connected-account-manual:guide')).not.toBeNull();
        expect(fixture.vendorRequests).toEqual([]);
        const { getActiveUnsavedChangesGuard } = await import('@/utils/navigation/runGuardedNavigation');
        const guard = getActiveUnsavedChangesGuard();
        expect(guard?.isDirtyRef.current).toBe(true);
        let mayLeave: boolean | undefined;
        await act(async () => { mayLeave = await guard?.onSave?.(); });
        // Beginning the submitted draft has not saved its credential yet.
        // Keep navigation here while the real completion owner finishes it.
        expect(mayLeave).toBe(false);
        expect(guard?.isDirtyRef.current).toBe(true);
        await vi.waitFor(() => expect(fixture.vendorRequests).toEqual(['https://api.cloudflare.com/client/v4/user/tokens/verify']));
        expect(fixture.vendorCredentialMatches).toEqual([true]);
        expect(screen.findHostByTestId('connected-account-manual:name')!.props.value).toBe('Deploy account');
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.value).toBe('portable-cloudflare-token-fixture');
        expect(fixture.machineReads).toBe(0);
        expect(fixture.machineRpcs).toBe(0);
    } finally { releaseVendorResponse(); await screen.unmount(); }
});

it('says that a reconnect with another account\'s key belongs to a different account, and saves nothing', async () => {
    await useNativeAccountHttpHost();
    const fixture = await restorePortableFixture(cloudflare);
    const typedAccount = 'b'.repeat(32);
    fixture.answerVendor({ '/client/v4/user/tokens/verify': { id: 'c'.repeat(32), status: 'active' },
        [`/client/v4/accounts/${typedAccount}`]: { id: typedAccount, name: 'Another account' } });
    const ref = { service: cloudflare, accountId: 'work-cloudflare' };
    const revisions = { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: 'configured-cloudflare' };
    const providerIdentity = { accountId: 'a'.repeat(32), email: null, organizationId: null };
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({ ref, status: 'needs_reauth', authenticationModeId: 'token',
        revisionSemantics: 'revisioned', ...revisions, configurationReady: true, providerIdentity });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { body: { service: cloudflare, accounts: [profile] } });
    // This account still holds its key itself, so a new key is first made a Saved Secret.
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/credential', { body: QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
        ref, authenticationModeId: 'token', revisionSemantics: 'revisioned', ...revisions,
        content: { t: 'plain', v: { v: 1, values: { token: 'first-token' } } },
        metadata: { kind: 'token', displayName: 'Work', scopes: [], providerIdentity },
        health: { v: 1, status: 'needs_reauth', reconnectRequired: true },
    }) });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/configuration', { body: {
        target: { kind: 'account', ref }, authenticationModeId: 'token', revisionSemantics: 'revisioned', ...revisions,
        configurationContent: sealQualifiedConnectedAccountContentEnvelope({ kind: 'configuration', accountMode: 'plain',
            payload: { values: { accountId: typedAccount, tokenOwner: 'user' }, secretRefs: {} }, randomBytes: size => new Uint8Array(size) }),
    } });
    // What the Home answers when it is asked to save this key: it refuses, without saying why.
    homes.answer(fixture.serverId, `POST ${SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.promote']}`,
        { status: 400, body: { error: 'references_invalid' } });
    fixture.answerPromotionsFromHome();
    await publishPortableProfile(fixture.serverId, [profile]);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={cloudflare} modeId="token"
        reconnectAccountId={ref.accountId} onCancel={() => {}} />);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => { screen.changeTextByTestId('connected-account-manual:token', 'other-account-token'); });
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('connectedServices.errors.accountIdentityMismatch')), { timeout: 10_000 });
        expect(fixture.vendorRequests).toContain('https://api.cloudflare.com/client/v4/user/tokens/verify');
        expect(fixture.paths).not.toContain(SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.promote']);
    } finally { await screen.unmount(); }
});

it('retries a draft removed after discovery with the chosen Cloudflare token form', async () => {
    await useNativeAccountHttpHost();
    const fixture = await restorePortableFixture(cloudflare);
    // The containing setup panel passes the person's chosen method into restored setup.
    const setup = (controllerMounted: boolean) => <PortableSetup credentials={fixture.credentials} service={cloudflare}
        modeId="token" onCancel={() => {}} controllerMounted={controllerMounted} />;
    const screen = await renderScreen(setup(false));
    try {
        await flushHookEffects({ cycles: 10 });
        const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const started = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service: cloudflare, modeId: 'token' } });
        expect(started.status).toBe('configurationRequired');
        expect([...fixture.transactions.values()]).toMatchObject([{ kind: 'manual', scope: {
            service: cloudflare, intent: 'connect', modeId: 'token', phase: 'configurationRequired',
        } }]);
        const originalAttemptIds = [...fixture.transactions.keys()];
        fixture.forgetOnNextDiscovery();
        await screen.update(setup(true));
        // The record disappears after the owner has listed its live draft.
        // This concurrent withdrawal uses the existing visible recovery action.
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error:retry'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('connected-account:error:retry');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:accountId'), screen.getTextContent()).not.toBeNull());
        expect([...fixture.transactions.keys()]).not.toEqual(originalAttemptIds);
        expect([...fixture.transactions.values()]).toMatchObject([{ kind: 'manual', scope: {
            service: cloudflare, intent: 'connect', modeId: 'token', phase: 'configurationRequired',
        } }]);
        expect(screen.findHostByTestId('connected-account-manual:guide')).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-manual:token')).not.toBeNull();
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.secureTextEntry).toBe(true);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.machineReads).toBe(0);
    } finally { await screen.unmount(); }
});

it.each(['configurationRequired', 'awaitingManual'] as const)('recovers Vercel fields after a previous browser left a %s attempt', async phase => {
    const fixture = await restorePortableFixture(vercel, true);
    const setup = (controllerMounted: boolean) => <PortableSetup credentials={fixture.credentials} service={vercel}
        modeId="token" controllerMounted={controllerMounted} onCancel={() => {}} />;
    const previousBrowser = await renderScreen(setup(false));
    await flushHookEffects({ cycles: 10 });
    const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
    const started = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
        expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service: vercel, modeId: 'token' } });
    expect(started.status).toBe('configurationRequired');
    if (phase === 'awaitingManual') {
        if (started.status !== 'configurationRequired' || !started.attemptId) throw new Error('Missing Vercel draft');
        const [{ createDefaultActionExecutor }, { CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1 }] = await Promise.all([
            import('@/sync/ops/actions/defaultActionExecutor'), import('@happier-dev/protocol/connect/configurationActionsV1'),
        ]);
        const executor = createDefaultActionExecutor();
        const context = { surface: 'ui' as const, authority: 'present_user' as const,
            serverId: fixture.serverId, expectedAccountId: 'portable-controller' };
        const target = { kind: 'attempt' as const, attemptId: started.attemptId };
        const read = await executor.execute('connectedServices.configuration.get', { target }, context);
        if (!read.ok) throw new Error('Vercel draft cannot be read');
        const configuration = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.get'].parse(read.result);
        const replacement = await executor.execute('connectedServices.configuration.replace', { target,
            expectedRevision: configuration.configuration.revision, values: { teamId: 'team_fixture' }, secretValues: {} }, context);
        if (!replacement.ok) throw new Error('Vercel draft cannot be saved');
        const committed = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1['connectedServices.configuration.replace'].parse(replacement.result);
        const continued = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'continueConnect', attemptId: started.attemptId,
                ...(committed.revision ? { expectedConfigurationRevision: committed.revision } : {}) } });
        expect(continued.status).toBe('awaitingManual');
        // #40 listed an older awaitingManual address before a configuration draft.
        const second = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service: vercel, modeId: 'token' } });
        expect(second.status).toBe('configurationRequired');
    }
    const retained = new Map(fixture.transactions);
    expect([...retained.values()]).toMatchObject(phase === 'awaitingManual'
        ? [{ kind: 'manual', scope: { phase } }, { kind: 'manual', scope: { phase: 'configurationRequired' } }]
        : [{ kind: 'manual', scope: { phase } }]);
    await previousBrowser.unmount();
    const { getInstalledPluginUiClientExecutableComposition } = await import('@/components/plugins/reactNative/clientExecutableContributions');
    await getInstalledPluginUiClientExecutableComposition().unload();
    // A lost browser does not run unload cleanup against the server. Keep its
    // actual HTTP records while starting a new registration/attempt owner.
    fixture.transactions.clear();
    for (const [id, record] of retained) fixture.transactions.set(id, record);
    const beginsBeforeReopen = fixture.creates;
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet onCancel={() => {}} />);
    try {
        await choosePortableTokenMethod(screen);
        // Release the key-only wait so the full settings-and-key form can reopen for correction.
        // Keep the configuration draft and do not begin another attempt before submission.
        const retainedDraftIds = [...retained.entries()]
            .filter(([, record]) => record.scope.phase === 'configurationRequired').map(([id]) => id);
        await vi.waitFor(() => expect([...fixture.transactions.keys()]).toEqual(retainedDraftIds));
        const { listPendingConnectedAccountAuthenticationActions } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const pending = await listPendingConnectedAccountAuthenticationActions({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', service: vercel });
        expect(pending.status).toBe('pendingAttempts');
        if (pending.status !== 'pendingAttempts') throw new Error('Expected restored Vercel attempts');
        expect(pending.attempts.map(attempt => attempt.attemptId)).toEqual(retainedDraftIds);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:teamId'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-configuration:projectId')).not.toBeNull();
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.secureTextEntry).toBe(true);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.creates).toBe(beginsBeforeReopen);
        expect(fixture.machineReads).toBe(0);
    } finally { await screen.unmount(); }
});

it('explains why a pasted Vercel token cannot show Gateway Usage without idle Machine reads', () => withPortableSheetBrowser(async () => {
    const kind = 'token';
    const providerRpc = createProviderSettingsHarness();
    installBundledProviderDeclarationsRpcBoundary(providerRpc);
    const fixture = await restorePortableFixture(vercel, false, undefined, 'online', 'online-controller-b',
        undefined, undefined, undefined, undefined, providerRpc);
    const { storage } = await import('@/sync/domains/state/storageStore');
    const account = { service: vercel, accountId: 'work-vercel' };
    const row = QualifiedConnectedAccountProfileV4Schema.parse({
        ref: account, authenticationModeId: kind, kind, revisionSemantics: 'revisioned', status: 'connected',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
        configurationRevision: 'configured-vercel',
    });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { body: { service: vercel, accounts: [row] } });
    storage.getState().applyProfile({ ...storage.getState().profile, connectedAccountsV4: [row] });
    route.params = { ...vercel, accountId: account.accountId };
    vi.useFakeTimers();
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}>
        <AppShellPluginUiProjectionProvider><ConnectedAccountServiceView /></AppShellPluginUiProjectionProvider>
    </InjectedAuthProvider>);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('qualified-account-detail:configuration')).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-provider-usage')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('connectedServices.diagnostics.body.signInWithOAuthForProvider', {
            service: 'Vercel account', provider: 'Vercel AI Gateway',
        }));
        expect(fixture.machineRpcs).toBe(0);
        await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
        const detail = screen.findHostByTestId('qualified-account-detail');
        const pathsBeforeIdle = fixture.paths.length;
        const rpcsBeforeIdle = fixture.machineRpcs;
        for (let minute = 1; minute <= 3; minute += 1) {
            await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
            expect(screen.findHostByTestId('qualified-account-detail')).toBe(detail);
        }
        // Machine presence can age visibly in Works on without refreshing the Account.
        expect(fixture.paths.slice(pathsBeforeIdle)).toEqual([]);
        expect(fixture.machineRpcs - rpcsBeforeIdle).toBe(0);
    } finally {
        await screen.unmount();
        vi.useRealTimers();
    }
}));

it.each([['owner', 'plain'], ['owner', 'e2ee'], ['team-member', 'plain']] as const)(
    'reads or clears Gateway credits without a Machine for %s on a %s Account', (requester, accountMode) => withPortableSheetBrowser(async () => {
    const providerRpc = createProviderSettingsHarness();
    installBundledProviderDeclarationsRpcBoundary(providerRpc);
    const fixture = await restorePortableFixture(vercel, false, undefined, false,
        undefined, undefined, undefined, undefined, undefined, providerRpc, false, 200, requester, accountMode);
    const account = { service: vercel, accountId: 'credits-vercel' };
    const credentialRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
    const configurationRevision = 'configured-vercel';
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({
        ref: account, authenticationModeId: 'oauth', kind: 'oauth', revisionSemantics: 'revisioned', status: 'connected',
        credentialRevision, configurationReady: true, configurationRevision,
    });
    const storage = accountMode === 'e2ee' ? createE2eeAccountScopedStorageFixture(fixture.credentials) : null;
    const seal = (kind: 'credential' | 'configuration', payload: unknown) => {
        const content = { kind, payload, randomBytes: (size: number) => new Uint8Array(size) };
        return storage
            ? sealQualifiedConnectedAccountContentEnvelope({ ...content, accountMode: 'e2ee', material: storage.material, writePolicy: storage.writePolicy })
            : sealQualifiedConnectedAccountContentEnvelope({ ...content, accountMode: 'plain' });
    };
    // Both requesters address the identical ref. Only the owner holds it in their personal Home storage.
    await publishPortableProfile(fixture.serverId, [profile], fixture.accountId);
    const ownerAuthorization = `Bearer ${createAccountTokenForTests('owner')}`;
    const credentialRequests: string[] = [];
    const credential = QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
        ref: account, authenticationModeId: 'oauth', revisionSemantics: 'revisioned', credentialRevision, configurationRevision,
        metadata: { kind: 'oauth', scopes: [] }, health: { v: 1, status: 'connected', reconnectRequired: false },
        content: seal('credential', { v: 1, values: { token: 'fixture-vercel-oauth', expiresAtMs: String(Date.now() + 60_000) }, secretRefs: {} }),
    });
    const notFound = { status: 404, body: { error: 'connect_credential_not_found' } };
    let credentialAvailable = true;
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/credential', { select: (_input, request) => {
        const authorization = new Headers(request.init?.headers).get('authorization') ?? '';
        credentialRequests.push(authorization);
        return authorization === ownerAuthorization && credentialAvailable ? { body: credential } : notFound;
    } });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/configuration', { select: (_input, request) =>
        new Headers(request.init?.headers).get('authorization') === ownerAuthorization ? { body: {
            target: { kind: 'account', ref: account }, authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
            credentialRevision, configurationRevision,
            configurationContent: seal('configuration', { values: { teamId: 'team_fixture' }, secretRefs: {} }),
        } } : notFound,
    });
    route.params = { ...vercel, accountId: account.accountId };
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}>
        <AppShellPluginUiProjectionProvider><ConnectedAccountServiceView /></AppShellPluginUiProjectionProvider>
    </InjectedAuthProvider>);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-provider-usage')).not.toBeNull());
        expect(fixture.vendorRequests).toEqual([]);
        await screen.pressByTestIdAsync('connected-account-provider-usage');
        if (requester === 'owner') {
            await vi.waitFor(() => expect(screen.findHostByTestId('provider-connection-usage:meter:balance')).not.toBeNull());
            expect(screen.getTextContent()).toContain('12.34');
            expect(fixture.vendorRequests).toEqual(['https://ai-gateway.vercel.sh/v1/credits?teamId=team_fixture']);
            credentialAvailable = false;
            await screen.pressByTestIdAsync('provider-connection-usage:refresh');
        }
        await vi.waitFor(() => expect(screen.findHostByTestId('provider-connection-usage:error:credits')).not.toBeNull());
        expect(screen.findHostByTestId('provider-connection-usage:meter:balance')).toBeNull();
        expect(fixture.vendorRequests).toHaveLength(requester === 'owner' ? 1 : 0);
        expect(screen.getTextContent()).toContain(t('connectedServices.errors.profileNotFound'));
        expect(new Set(credentialRequests)).toEqual(new Set([`Bearer ${fixture.credentials.token}`]));
        expect(fixture.machineRpcs).toBe(0);
    } finally { await screen.unmount(); }
}));

it('explains why Kilo credits need a Machine in a browser', () => withPortableSheetBrowser(async () => {
    const { providerConnectionUsageAuthority } = await import('@/providers/hooks/useProviderConnectionUsage');
    const { ProviderConnectionUsageSection } = await import('@/components/settings/providers/ProviderConnectionUsageSection');
    const { ProviderConnectionsCatalogV1Schema, DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1 } =
        await import('@happier-dev/protocol/providers/connections/connectionRowsV1');
    const { ProviderContributionV1Schema } = await import('@happier-dev/protocol/providers/contributions');
    const { KILO_GATEWAY_PROVIDER_CONTRIBUTION } = await import('../../../../../../../packages/plugins/kilo/src/provider/contribution');
    const { accountParsers } = await import('../../../../../../../packages/plugins/kilo/src/accountProviderParsers');
    const fixture = await restorePortableFixture(vercel, false);
    const contributionKey = 'happier.agent.kilo/kilo-gateway';
    const definition = ProviderContributionV1Schema.parse({ ...KILO_GATEWAY_PROVIDER_CONTRIBUTION, accountParsers });
    const [connection] = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
        connections: [{ v: 1, id: 'pc_kilo', source: { kind: 'contribution', contributionKey }, role: 'named', displayName: 'Kilo',
            displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 }],
    }).connections;
    const sources = definition.usageSources ?? [];
    const input = { sources, connection, declaration: { contributionKey, definition, provenance: 'first_party' as const } };
    const authority = providerConnectionUsageAuthority({ ...input, machineId: null });
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}>
        <ProviderConnectionUsageSection {...authority} connectionId={connection!.id} sources={sources}
            providerName={definition.name} serverId={fixture.serverId} scope={{ serverId: fixture.serverId, accountId: fixture.accountId }}
            active onChooseBillingKey={null} onChooseApiKey={null} />
    </InjectedAuthProvider>);
    try {
        expect(screen.findHostByTestId('provider-connection-usage:browser-machine-required')).not.toBeNull();
        const [credits] = sources;
        if (!credits) throw new Error('Expected the Kilo credits source');
        expect(providerConnectionUsageAuthority({ ...input, machineId: null,
            sources: [{ ...credits, requiresMachineInBrowser: undefined }] }).browserMachineRequired).toBe(false);
        expect(providerConnectionUsageAuthority({ ...input, machineId: 'machine-a' }).machineId).toBe('machine-a');
        platform.os = 'ios';
        expect(providerConnectionUsageAuthority({ ...input, machineId: 'machine-a' }).machineId).toBeNull();
    } finally { await screen.unmount(); }
}));

it('verifies Replace before rotating the held Vercel token and clearing needs sign-in', () => withPortableSheetBrowser(async () => {
    const invalidToken = 'fixture-vercel-invalid';
    const replacement = 'fixture-vercel-replacement';
    const original = 'fixture-vercel-original';
    const fixture = await restorePortableFixture(vercel, true, undefined, false, undefined, 503, undefined, invalidToken);
    const resourceId = 'held-vercel-token';
    const ref = formatSharedSavedSecretRefV1(resourceId);
    const heldRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
    const nextRevision = 'csr_123456789ABCDEFGHJKMNPQRST';
    const configurationRevision = 'configured-vercel';
    const account = { service: vercel, accountId: 'work-vercel' };
    const seal = (kind: 'credential' | 'configuration', payload: unknown) => sealQualifiedConnectedAccountContentEnvelope({
        kind, accountMode: 'plain', payload, randomBytes: size => new Uint8Array(size),
    });
    const initialProfile = QualifiedConnectedAccountProfileV4Schema.parse({
        ref: account, authenticationModeId: 'token', revisionSemantics: 'revisioned', status: 'needs_reauth',
        credentialRevision: heldRevision, configurationReady: true, configurationRevision, savedSecretResourceIds: [resourceId],
    });
    if (initialProfile.revisionSemantics !== 'revisioned') throw new Error('Expected a revisioned Account profile');
    let profile = initialProfile;
    let health: ReturnType<typeof QualifiedConnectedAccountCredentialHealthPatchV4Schema.parse>['health'] = { v: 1, status: 'needs_reauth', reconnectRequired: true };
    let content = seal('credential', { v: 1, values: {}, secretRefs: { token: ref } });
    let metadata: Record<string, unknown> = { kind: 'token', displayName: 'Fixture team', scopes: [] };
    let material = { v: 1, name: 'Work token', kind: 'token', value: original };
    let secretRevision = 1;
    let listUnavailable = true;
    const publishProfile = () => publishPortableProfile(fixture.serverId, [profile]);
    const entry = () => ({
        ref, source: 'shared_resource', relationship: 'owner', name: material.name, kind: material.kind,
        encryptionMode: 'plain', ownerAccountId: 'portable-controller', revision: secretRevision, materialStatus: 'ready',
        capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true },
        audience: { accounts: [], teams: [], groups: [] },
    });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { select: () => listUnavailable
        ? { status: 503, body: { error: 'fixture_list_unavailable' } }
        : { body: { service: vercel, accounts: [profile] } } });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/credential', { select: () => ({
        body: { ref: account, authenticationModeId: 'token', revisionSemantics: 'revisioned',
            credentialRevision: profile.credentialRevision, configurationRevision, metadata, content, health },
    }) });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/configuration', { body: {
        target: { kind: 'account', ref: account }, authenticationModeId: 'token',
        revisionSemantics: 'revisioned', credentialRevision: heldRevision, configurationRevision,
        configurationContent: seal('configuration', { values: { teamId: 'team_fixture' }, secretRefs: {} }),
    } });
    homes.answer(fixture.serverId, '/v1/account/saved-secrets/resources', { select: () => ({ body: { resources: [entry()] } }) });
    homes.answer(fixture.serverId, '/v1/account/saved-secrets/resources/materials', { select: () => ({ body: {
        resources: [{ resourceId, encryptionMode: 'plain', entry: entry(),
            storedContent: { t: 'plain', v: material }, recipientEnvelope: null }],
    } }) });
    homes.answer(fixture.serverId, 'POST /v4/connect/qualified/credential', { select: input => {
        const mutation = QualifiedConnectedAccountCredentialMutationV4Schema.parse(input);
        expect(mutation).toMatchObject({ ref: account, expectedCredentialRevision: heldRevision,
            expectedConfigurationRevision: configurationRevision, savedSecretResourceIds: [resourceId] });
        // The held key changes in the credential's own write, so neither can land without the other.
        if (!('savedSecretResourceUpdates' in mutation) || mutation.savedSecretResourceUpdates?.length !== 1) throw new Error('Expected the held key update');
        const update = mutation.savedSecretResourceUpdates[0]!;
        expect(update).toMatchObject({ resourceId, expectedRevision: secretRevision });
        if (update.storedContent.t !== 'plain' || update.storedContent.v.v !== 1) throw new Error('Expected a plain token');
        material = update.storedContent.v;
        secretRevision += 1;
        content = mutation.content;
        metadata = mutation.metadata;
        profile = { ...profile, credentialRevision: nextRevision };
        return { body: { success: true, credentialRevision: nextRevision, configurationRevision } };
    } });
    homes.answer(fixture.serverId, 'PATCH /v4/connect/qualified/credential/health', { select: async input => {
        const patch = QualifiedConnectedAccountCredentialHealthPatchV4Schema.parse(input);
        expect(patch).toMatchObject({ ref: account, expectedCredentialRevision: nextRevision, expectedConfigurationRevision: configurationRevision,
            health: { status: 'connected', reconnectRequired: false } });
        health = patch.health;
        profile = { ...profile, status: 'connected' };
        await publishProfile();
        return { body: { success: true, credentialRevision: nextRevision, configurationRevision } };
    } });
    await publishProfile();
    const { sync } = await import('@/sync/sync');
    await sync.ensurePluginAccountAvailability();
    const [{ captureActiveServerAccountScopeLifetime }, { refreshSavedSecretCatalog }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'), import('@/sync/engine/settings/savedSecretCatalogEngine'),
    ]);
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('Expected active Vercel fixture Account');
    await refreshSavedSecretCatalog(lifetime.scope, { includeMaterial: false });
    route.params = { ...vercel, accountId: account.accountId };
    const { ModalProvider } = await import('@/modal');
    const screen = await renderScreen(<InjectedAuthProvider credentials={fixture.credentials}>
        <AppShellPluginUiProjectionProvider><ModalProvider><ConnectedAccountServiceView /></ModalProvider></AppShellPluginUiProjectionProvider>
    </InjectedAuthProvider>);
    try {
        const replace = 'qualified-account-detail:key:replace';
        await vi.waitFor(() => expect(screen.findHostByTestId(replace), screen.getTextContent()).not.toBeNull());
        await vi.waitFor(() => expect(fixture.paths).toContain('/v4/connect/qualified/accounts'));
        expect(screen.findHostByTestId('qualified-account-detail:signed-out-banner:sign-in-again')).not.toBeNull();
        expect(screen.findHostByTestId('qualified-account-detail:live-unavailable')).toBeNull();
        await screen.pressByTestIdAsync(replace);
        expect(route.push).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => screen.changeTextByTestId('connected-account-manual:token', invalidToken));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('connected-account:error-details-toggle');
        expect(screen.findHostByTestId('connected-account:error-details-code')?.props.children).toContain('vercel_invalid_token');
        expect(fixture.vendorRequests).toContain('https://api.vercel.com/v2/teams/team_fixture');
        expect({ value: material.value, secretRevision, status: profile.status, credentialRevision: profile.credentialRevision })
            .toEqual({ value: original, secretRevision: 1, status: 'needs_reauth', credentialRevision: heldRevision });

        listUnavailable = false;
        await screen.pressByTestIdAsync('connected-account:error:primary');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-manual:token')?.props.value).toBe(invalidToken);
        expect(screen.findHostByTestId('connected-account-manual:submit')?.props.disabled).toBe(false);
        await act(async () => screen.changeTextByTestId('connected-account-manual:token', replacement));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(profile).toMatchObject({ status: 'connected', credentialRevision: nextRevision }));
        await vi.waitFor(() => expect(screen.findHostByTestId('qualified-account-detail:signed-out-banner')).toBeNull());
        expect({ value: material.value, secretRevision }).toEqual({ value: replacement, secretRevision: 2 });
    } finally { await screen.unmount(); }
}));

it('renders Vercel configuration and secret token fields with a stale registry after effect replay', async () => {
    const fixture = await restorePortableFixture(vercel);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet
        initialTarget={{ serverIdentityId: fixture.serverId, machineId: 'selected-qa-machine' }} onCancel={() => {}} />, { wrapper: React.StrictMode });
    try {
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:teamId'), screen.getTextContent()).not.toBeNull());
        const { getConnectedServiceRegistrySnapshot } = await import('@/sync/domains/connectedServices/connectedServiceRegistry');
        const registry: ConnectedServiceRegistrySnapshot = { ...getConnectedServiceRegistrySnapshot(), status: 'stale' };
        await screen.update(<PortableSetup credentials={fixture.credentials} service={vercel} sheet registry={registry}
            initialTarget={{ serverIdentityId: fixture.serverId, machineId: 'selected-qa-machine' }} onCancel={() => {}} />);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:teamId'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-configuration:projectId')).not.toBeNull();
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.secureTextEntry).toBe(true);
        expect(fixture.machineRpcs).toBe(0);
        expect(fixture.machineReads).toBe(0);
    } finally { await screen.unmount(); }
});

it.each([
    { label: 'token + Team ID, project chosen', teamId: 'team_fixture', projectId: 'prj_fixture' },
    { label: 'token + Team ID, no project', teamId: 'team_fixture', projectId: null },
    { label: 'token only, discovered team, no project', teamId: null, projectId: null },
])('connects Vercel when projects are offered ($label) and shows the typed account name', ({ teamId, projectId }) => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel, false, undefined, false, undefined, 503,
        undefined, undefined, undefined, undefined, true);
    const { sync } = await import('@/sync/sync');
    await sync.ensurePluginAccountAvailability();
    const accountName = 'Sandbox work account';
    let presentation: unknown = { v: 1, entries: [] };
    let presentationRevision = 1;
    homes.answer(fixture.serverId, CONNECTED_PRESENTATION_ROWS_ROUTE_V1, {
        select: () => ({ body: { status: 'present', revision: presentationRevision, content: { t: 'plain', v: presentation } } }),
    });
    homes.answer(fixture.serverId, `POST ${CONNECTED_PRESENTATION_ROWS_ROUTE_V1}`, {
        select: body => {
            const mutation = ConnectedPresentationRowMutationV1Schema.parse(body);
            if (mutation.content?.t !== 'plain') throw new Error('Expected the plain fixture envelope');
            presentation = mutation.content.v;
            presentationRevision += 1;
            return { body: { status: 'updated', revision: presentationRevision, cursor: presentationRevision } };
        },
    });
    homes.answer(fixture.serverId, CONNECTED_ACKNOWLEDGEMENTS_ROWS_ROUTE_V1, {
        body: { status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, entries: [] } } },
    });
    // The label writer reads the Home profile as soon as the credential promotion is acknowledged.
    homes.answer(fixture.serverId, '/v1/account/profile', { select: () => {
        const credential = fixture.promotions[0]?.connectedAccountCredentialMutation;
        const accounts = credential ? [QualifiedConnectedAccountProfileV4Schema.parse({
            ref: credential.ref, authenticationModeId: 'token', revisionSemantics: 'revisioned', status: 'connected',
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
            configurationRevision: 'configured-account-1', displayName: 'Fixture project',
        })] : [];
        return { body: AccountProfileSchema.parse({ id: 'portable-controller', connectedAccountsV4: accounts }) };
    } });
    const onConnected = vi.fn();
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel}
        sheet onCancel={() => {}} onConnected={onConnected} />);
    try {
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token')).not.toBeNull());
        await act(async () => {
            if (teamId) screen.changeTextByTestId('connected-account-configuration:teamId', teamId);
            screen.changeTextByTestId('connected-account-manual:token', 'synthetic-inline-token');
            screen.changeTextByTestId('connected-account-manual:name', accountName);
        });
        const submitEnabled = () => vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
        await submitEnabled();
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Vercel project Sandboxes'), { timeout: 10_000 });
        if (projectId) {
            await screen.pressByTestIdAsync('connected-account-configuration:projectId.trigger');
            const choice = () => screen.findAll(node => typeof node.type === 'string'
                && (node.props.accessibilityRole ?? node.props.role) === 'radio'
                && String(node.props.accessibilityLabel ?? node.props['aria-label']).startsWith('Fixture project'))[0];
            await vi.waitFor(() => expect(choice()).toBeDefined());
            await act(async () => invokeTestInstanceHandler(choice(), 'onPress'));
            await vi.waitFor(() => expect(screen.getTextContent()).toContain('Fixture project'));
        }
        await submitEnabled();
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => {
            expect(fixture.promotions.length > 0 || screen.findHostByTestId('connected-account:error-details-toggle') !== null).toBe(true);
        }, { timeout: 10_000 });
        if (screen.findHostByTestId('connected-account:error-details-toggle')) {
            await screen.pressByTestIdAsync('connected-account:error-details-toggle');
        }
        expect(fixture.promotions, screen.getTextContent()).toHaveLength(1);
        expect(fixture.promotions[0]!.connectedAccountCredentialMutation).toMatchObject({
            initialConfiguration: { replacementContentEnvelope: { t: 'plain', v: {
                values: { teamId: 'team_fixture', ...(projectId ? { projectId } : {}) },
            } } },
        });
        if (teamId === null) {
            expect(fixture.promotions[0]!.connectedAccountCredentialMutation?.metadata.scopeSelection).toEqual({
                scopes: [{ id: 'team_fixture', label: 'Fixture team' }],
                selectedScopeId: 'team_fixture',
            });
            expect(fixture.vendorRequests.filter(url => new URL(url).pathname === '/v2/teams')).toHaveLength(1);
        }
        // The project stays optional: skipping it saves no empty choice.
        if (!projectId) expect(JSON.stringify(fixture.promotions[0]!.connectedAccountCredentialMutation)).not.toContain('projectId');
        await vi.waitFor(() => expect(onConnected).toHaveBeenCalledOnce());
        expect(presentationRevision).toBe(2);
        await act(async () => sync.refreshProfile());
        await screen.update(<PortableSetup credentials={fixture.credentials} service={vercel}
            connectSheet linkExistingAccount onCancel={() => {}} />);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(accountName));
    } finally { await screen.unmount(); }
}));

// Owner-approved lab saved-* (12-04): the saved accounts are ONE choice list; the footer primary uses a connected account,
// or reconnects a signed-out one through the existing reconnect target. No separate reconnect rows or account picker.
it('lists saved accounts as one choice list whose primary uses a connected one or reconnects a signed-out one', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel);
    const account = (accountId: string, status: 'connected' | 'needs_reauth') => QualifiedConnectedAccountProfileV4Schema.parse({
        ref: { service: vercel, accountId }, status, authenticationModeId: 'token', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null });
    await publishPortableProfile(fixture.serverId, [account('work', 'connected'), account('old', 'needs_reauth')]);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} connectSheet linkExistingAccount onCancel={() => {}} />);
    try {
        const { HappierRadioChoiceList } = await import('@happier-dev/plugin-ui/presentation');
        const list = () => screen.root.findAll((node) => node.type === HappierRadioChoiceList && node.props.testIDPrefix === 'connect-sheet:saved');
        await vi.waitFor(() => expect(list(), screen.getTextContent()).toHaveLength(1));
        expect(list()[0]!.props.options.map((option: { id: string }) => option.id)).toEqual(['work', 'old']);
        expect(screen.root.findAll((node) => typeof node.props?.testID === 'string' && node.props.testID.startsWith('connected-account-purpose'))).toHaveLength(0);
        const footer = () => screen.findHostByTestId('portable-connect-sheet-header')!;
        const inFooter = (id: string) => footer().findAll((node) => node.props?.testID === id).length > 0;
        await screen.pressByTestIdAsync('connect-sheet:saved:work');
        await vi.waitFor(() => expect(inFooter('connect-sheet:use')).toBe(true));
        await screen.pressByTestIdAsync('connect-sheet:saved:old');
        await vi.waitFor(() => expect(inFooter('connect-sheet:reconnect')).toBe(true));
        expect(inFooter('connect-sheet:use')).toBe(false);
        await act(async () => { footer().findAll((node) => node.props?.testID === 'connect-sheet:reconnect')[0]!.props.onPress?.(); });
        // The existing reconnect target runs: the sheet leaves the list for the account's sign-in.
        await vi.waitFor(() => expect(list()).toHaveLength(0));
    } finally { await screen.unmount(); }
}));

// JOURNEYS-A-ACCEPT-4-1204 / CONNECT-PRODUCERS ad5334d6d6a: the chosen saved account names its Team when its credential
// reached several; an account without discovered Teams (or with one) has no Team field.
it('shows the chosen saved account\'s Team only when its credential reached several Teams', () => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel);
    const account = (accountId: string, scopeSelection?: { selectedScopeId: string; scopes: { id: string; label: string; detail?: string }[] }) =>
        QualifiedConnectedAccountProfileV4Schema.parse({
            ref: { service: vercel, accountId }, status: 'connected', authenticationModeId: 'token', revisionSemantics: 'revisioned',
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true, configurationRevision: null,
            ...(scopeSelection ? { scopeSelection } : {}) });
    await publishPortableProfile(fixture.serverId, [
        account('studio', { selectedScopeId: 'team_studio', scopes: [
            { id: 'team_personal', label: 'leeroy’s projects' }, { id: 'team_studio', label: 'Fathom Studio', detail: 'Pro' }] }),
        account('solo', { selectedScopeId: 'team_solo', scopes: [{ id: 'team_solo', label: 'Solo' }] }),
        account('older'),
    ]);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} connectSheet linkExistingAccount onCancel={() => {}} />);
    try {
        const team = () => screen.findHostByTestId('connect-sheet:saved-team');
        await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved:studio'), screen.getTextContent()).not.toBeNull());
        await screen.pressByTestIdAsync('connect-sheet:saved:studio');
        await vi.waitFor(() => expect(team()).not.toBeNull());
        expect(screen.getTextContent()).toContain('Fathom Studio');
        await screen.pressByTestIdAsync('connect-sheet:saved:solo');
        await vi.waitFor(() => expect(team()).toBeNull());
        await screen.pressByTestIdAsync('connect-sheet:saved:older');
        await vi.waitFor(() => expect(team()).toBeNull());
    } finally { await screen.unmount(); }
}));

it.each(['applied', 'refused', 'conflict'] as const)('settles the saved Team selector through configuration Actions: %s', outcome => withPortableSheetBrowser(async () => {
    const fixture = await restorePortableFixture(vercel, false, undefined, false, undefined, 503, undefined, undefined,
        undefined, undefined, false, outcome === 'refused' ? 403 : 200);
    const account = { service: vercel, accountId: 'scope-switch' };
    const credentialRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
    const configurationRevision = 'scope-before';
    const seal = (kind: 'credential' | 'configuration', payload: unknown) => sealQualifiedConnectedAccountContentEnvelope({
        kind, accountMode: 'plain', payload, randomBytes: size => new Uint8Array(size),
    });
    let profile = QualifiedConnectedAccountProfileV4Schema.parse({ ref: account, status: 'connected', authenticationModeId: 'token',
        revisionSemantics: 'revisioned', credentialRevision, configurationReady: true, configurationRevision,
        scopeSelection: { selectedScopeId: 'team_old', scopes: [
            { id: 'team_old', label: 'Original Team' }, { id: 'team_fixture', label: 'Fixture team' },
        ] } });
    homes.answer(fixture.serverId, '/v4/connect/qualified/accounts', { select: () => ({ body: { service: vercel, accounts: [profile] } }) });
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/credential', { select: () => ({ body: {
        ref: account, authenticationModeId: 'token', revisionSemantics: 'revisioned', credentialRevision, configurationRevision: profile.configurationRevision,
        metadata: { kind: 'token', scopes: [], scopeSelection: profile.scopeSelection },
        content: seal('credential', { v: 1, values: { token: 'fixture-scope-token' } }),
    } }) });
    let configurationReads = 0;
    homes.answer(fixture.serverId, 'GET /v4/connect/qualified/configuration', { select: () => { configurationReads += 1; return { body: {
        target: { kind: 'account', ref: account }, authenticationModeId: 'token', revisionSemantics: 'revisioned',
        credentialRevision, configurationRevision: profile.configurationRevision,
        configurationContent: seal('configuration', { values: { teamId: profile.scopeSelection!.selectedScopeId }, secretRefs: {} }),
    } }; } });
    let release!: () => void;
    const holdWrite = new Promise<void>(resolve => { release = resolve; });
    let writes = 0;
    homes.answer(fixture.serverId, 'PATCH /v4/connect/qualified/configuration', { select: async input => {
        const patch = QualifiedConnectedAccountConfigurationPatchV4Schema.parse(input);
        expect(patch).toMatchObject({ target: { kind: 'account', ref: account }, expectedConfigurationRevision: configurationRevision,
            scopeChange: { selectedScopeId: 'team_fixture' } });
        writes += 1;
        await holdWrite;
        if (outcome === 'conflict') return { status: 409, body: { error: 'connected_account_configuration_changed' } };
        profile = { ...profile, configurationRevision: 'scope-after', scopeSelection: { ...profile.scopeSelection!, selectedScopeId: 'team_fixture' } };
        await publishPortableProfile(fixture.serverId, [profile]);
        return { body: { success: true, credentialRevision, configurationRevision: 'scope-after' } };
    } });
    await publishPortableProfile(fixture.serverId, [profile]);
    // This plain Account enables hosted Workflow custody. The Home reads the current configuration directly.
    const [{ captureActiveServerAccountScopeLifetime }, { retainAccountSettingsRawSnapshot }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'), import('@/sync/engine/settings/accountSettingsRawSnapshot')]);
    retainAccountSettingsRawSnapshot(captureActiveServerAccountScopeLifetime()!.scope, 1, { hostedWorkflowCustodyAllowed: true });
    let triggerReads = 0;
    homes.answer(fixture.serverId, 'POST /v3/automations/query', { select: () => { triggerReads += 1; return { body: { automations: [], nextCursor: null } }; } });
    const { ModalProvider } = await import('@/modal');
    const screen = await renderScreen(<ModalProvider><PortableSetup credentials={fixture.credentials} service={vercel} connectSheet linkExistingAccount onCancel={() => {}} /></ModalProvider>);
    try {
        await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved:scope-switch')).not.toBeNull());
        await screen.pressByTestIdAsync('connect-sheet:saved:scope-switch');
        await screen.pressByTestIdAsync('connect-sheet:saved-team:select.trigger');
        await act(async () => { reportPopoverContentLayout(screen.tree, { width: 400, height: 140 }); });
        await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team:option:team_fixture')).not.toBeNull());
        await screen.pressByTestIdAsync('connect-sheet:saved-team:option:team_fixture');
        await vi.waitFor(() => expect(screen.findHostByTestId('actions.confirmation-review.decision-approve'), screen.getTextContent()).not.toBeNull(), { timeout: 10_000 });
        await screen.pressByTestIdAsync('actions.confirmation-review.decision-approve');
        if (outcome === 'refused') {
            await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team:reconnect'), screen.getTextContent()).not.toBeNull(), { timeout: 10_000 });
            expect(writes).toBe(0);
            expect(profile.scopeSelection?.selectedScopeId).toBe('team_old');
            await screen.pressByTestIdAsync('connect-sheet:saved-team:reconnect');
            await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team')).toBeNull());
            expect(screen.getTextContent()).not.toContain('Fixture team');
        } else {
            await vi.waitFor(() => expect(writes, screen.getTextContent()).toBe(1), { timeout: 10_000 });
            expect(screen.findHostByTestId('connect-sheet:saved-team:select.trigger')!.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
            expect(screen.findHostByTestId('connect-sheet:saved-team:select.trigger')!.props.accessibilityLabel).toContain('Original Team');
            release();
            if (outcome === 'conflict') {
                await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team:failure-details-toggle'), screen.getTextContent()).not.toBeNull());
                await screen.pressByTestIdAsync('connect-sheet:saved-team:failure-details-toggle');
                expect(screen.getTextContent()).toContain('connected_account_configuration_changed');
                expect(screen.findHostByTestId('connect-sheet:saved-team:select.trigger')!.props.accessibilityLabel).toContain('Original Team');
                const readsBeforeRefresh = configurationReads;
                await screen.pressByTestIdAsync('connect-sheet:saved-team:refresh');
                await vi.waitFor(() => expect(configurationReads).toBe(readsBeforeRefresh + 1));
                await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team:failure')).toBeNull());
                expect(writes).toBe(1);
            } else {
                await vi.waitFor(() => expect(screen.findHostByTestId('connect-sheet:saved-team:select.trigger')!.props.accessibilityLabel).toContain('Fixture team'));
                expect(screen.findHostByTestId('connect-sheet:saved-team:failure'), screen.getTextContent()).toBeNull();
            }
        }
        expect(triggerReads).toBe(0);
    } finally { release(); await screen.unmount(); }
}));

it('shows a fresh Connect as in progress while the Account description loads, then connects once', () => withPortableSheetBrowser(async () => {
    let releaseAccounts!: () => void;
    const accountsReady = new Promise<void>(resolve => { releaseAccounts = resolve; });
    const fixture = await restorePortableFixture(vercel, false, undefined, false, undefined, 503, accountsReady);
    const screen = await renderScreen(<PortableSetup credentials={fixture.credentials} service={vercel} sheet onCancel={() => {}} />);
    try {
        await choosePortableTokenMethod(screen);
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:token'), screen.getTextContent()).not.toBeNull());
        await act(async () => { screen.changeTextByTestId('connected-account-manual:token', 'synthetic-inline-token'); });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await flushHookEffects({ cycles: 10 });
        // The same mounted draft is still on screen: pressing Connect does not remount the sign-in.
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.value).toBe('synthetic-inline-token');
        // The submitted draft waits for the Account description; the person sees it in progress, not an idle form.
        // A busy web control stays focusable, so the pending state is its busy accessibility state.
        expect(screen.findHostByTestId('connected-account-manual:submit')!.props.accessibilityState).toMatchObject({ busy: true });
        expect(fixture.promotions).toHaveLength(0);
        releaseAccounts();
        await vi.waitFor(() => expect(fixture.promotions, screen.getTextContent()).toHaveLength(1), { timeout: 10_000 });
        expect(fixture.vendorRequests).toContain('https://api.vercel.com/v2/teams');
    } finally { releaseAccounts(); await screen.unmount(); }
}));

it.each([
    { service: coder, fieldId: 'endpoint', value: 'https://coder-fixture.test', fromDeployment: false, result: 'connected' },
    { service: vercel, fieldId: 'teamId', value: 'team_fixture', fromDeployment: true, result: 'connected' },
    { service: vercel, fieldId: 'teamId', value: 'team_fixture', fromDeployment: true, result: 'project offer' },
    { service: vercel, fieldId: 'teamId', value: 'team_fixture', fromDeployment: true, result: 'invalid token' },
])('submits $service.pluginId from a fresh inline draft ($result)', async ({ service, fieldId, value, fromDeployment, result }) => {
    const token = 'synthetic-inline-token';
    const fixture = await restorePortableFixture(service, false, undefined, false, undefined, 503,
        undefined, result === 'invalid token' ? token : undefined, undefined, undefined, result === 'project offer');
    const onConnected = vi.fn();
    const { ModalProvider } = await import('@/modal');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(fixture.serverId);
    const { sync } = await import('@/sync/sync');
    // The first-connection offer waits for this Account's inventory to load.
    await publishPortableProfile(fixture.serverId, []);
    // The full app shell owns this availability demand. Keep it alive while the harness presents the sheet.
    const releaseAvailability = sync.acquirePluginAccountAvailability(account.accountLifetime);
    const screen = await renderScreen(fromDeployment
        ? <InjectedAuthProvider credentials={fixture.credentials}><AppShellPluginUiProjectionProvider><ModalProvider>{null}</ModalProvider></AppShellPluginUiProjectionProvider></InjectedAuthProvider>
        : <PortableSetup credentials={fixture.credentials} service={service} sheet onCancel={() => {}} onConnected={onConnected} />);
    try {
        await sync.ensurePluginAccountAvailability();
        if (fromDeployment) {
            const { showDeploymentPlatformTargetSheet } = await import('@/components/projects/deployments/DeploymentPlatformTargetSheet');
            const { createDeploymentActions } = await import('@/components/projects/deployments/deploymentActions');
            await act(async () => showDeploymentPlatformTargetSheet({ name: 'First Vercel app',
                environment: { id: 'fresh-environment', revision: 1, projectSourceId: '', definition: { kind: 'repository' } },
                ownerAccountId: 'portable-controller', lifetime: account.accountLifetime,
                actions: createDeploymentActions(account.accountLifetime, ''), onApproval: () => {},
                initialTargetKey: 'happier.deploy.vercel/runtime' }));
            await vi.waitFor(() => expect(screen.findHostByTestId('project-deployments.platform.connect.add'), screen.getTextContent()).not.toBeNull());
            await screen.pressByTestIdAsync('project-deployments.platform.connect.add');
            await choosePortableTokenMethod(screen);
        }
        await vi.waitFor(() => expect(screen.findHostByTestId(`connected-account-configuration:${fieldId}`), screen.getTextContent()).not.toBeNull());
        await act(async () => {
            if (result === 'connected') screen.changeTextByTestId(`connected-account-configuration:${fieldId}`, value);
            screen.changeTextByTestId('connected-account-manual:token', token);
        });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        if (result === 'invalid token') {
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error'), screen.getTextContent()).not.toBeNull());
            await screen.pressByTestIdAsync('connected-account:error-details-toggle');
            expect(screen.findHostByTestId('connected-account:error-details-code')?.props.children).toContain('vercel_invalid_token');
            expect(fixture.promotions).toHaveLength(0);
            expect(screen.findHostByTestId('project-deployments.platform.check')).toBeNull();
            return;
        }
        if (result === 'project offer') {
            await vi.waitFor(() => expect(screen.getTextContent().includes('Vercel project Sandboxes')
                || screen.findHostByTestId('connected-account:error') !== null, screen.getTextContent()).toBe(true), { timeout: 10_000 });
            if (screen.findHostByTestId('connected-account:error-details-toggle')) await screen.pressByTestIdAsync('connected-account:error-details-toggle');
            expect(screen.getTextContent()).toContain('Vercel project Sandboxes');
            // The provider asks for one more settings decision. The first press keeps custody in the attempt.
            expect(fixture.promotions).toHaveLength(0);
            expect(screen.findHostByTestId('connected-account:error')).toBeNull();
            expect(screen.getTextContent()).toContain(t('common.continue'));
            await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
            await screen.pressByTestIdAsync('connected-account-manual:submit');
        }
        await vi.waitFor(() => expect(fixture.promotions, screen.getTextContent()).toHaveLength(1), { timeout: 10_000 });
        const credential = fixture.promotions[0]!.connectedAccountCredentialMutation;
        if (!credential || !('initialConfiguration' in credential)) throw new Error('Missing initial Account configuration');
        expect(credential.initialConfiguration).toMatchObject({ expectedConfigurationRevision: null,
            replacementContentEnvelope: { t: 'plain', v: { values: { [fieldId]: value } } } });
        expect(fixture.creates).toBe(1);
        expect(fixture.machineRpcs).toBe(0);
        if (fromDeployment) {
            const { ConnectedAccountPurposeTargetChooser } = await import('./ConnectedAccountPurposeTargetChooser');
            await act(async () => publishPortableProfile(fixture.serverId, [QualifiedConnectedAccountProfileV4Schema.parse({
                ref: credential.ref, authenticationModeId: 'token', revisionSemantics: 'revisioned', status: 'connected',
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
                configurationRevision: 'configured-account-1',
            })]));
            await vi.waitFor(() => expect(screen.findAllByType(ConnectedAccountPurposeTargetChooser)
                .map(node => node.props.value), screen.getTextContent()).toContainEqual({ kind: 'account', account: credential.ref }));
            expect(screen.findHostByTestId('project-deployments.platform.connect')).toBeNull();
            expect(screen.findHostByTestId('project-deployments.platform.check')).not.toBeNull();
            expect(fixture.vendorRequests).toContain('https://api.vercel.com/v2/teams/team_fixture');
        } else {
            await vi.waitFor(() => expect(onConnected, screen.getTextContent()).toHaveBeenCalledOnce());
        }
    } finally { await screen.unmount(); releaseAvailability?.(); account.dispose(); }
});


it('refuses a genuinely changed Coder draft and offers recovery before credential promotion', async () => {
    const fixture = await restorePortableFixture(coder);
    const onCancel = vi.fn();
    const setup = (mounted: boolean) => <PortableSetup credentials={fixture.credentials} service={coder}
        modeId="token" controllerMounted={mounted} onCancel={onCancel} />;
    const screen = await renderScreen(setup(false));
    try {
        await flushHookEffects({ cycles: 10 });
        const { runConnectedAccountAuthenticationAction } = await import('@/sync/ops/connectedAccounts/connectedAccountDaemon');
        const started = await runConnectedAccountAuthenticationAction({ serverId: fixture.serverId,
            expectedAccountId: 'portable-controller', command: { operation: 'beginConnect', service: coder, modeId: 'token' } });
        if (started.status !== 'configurationRequired' || !started.attemptId) throw new Error('Missing Coder configuration draft');
        await screen.update(setup(true));
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-configuration:endpoint')).not.toBeNull());
        await flushHookEffects({ cycles: 10 });
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const changed = await createDefaultActionExecutor().execute('connectedServices.configuration.replace', {
            target: { kind: 'attempt', attemptId: started.attemptId }, expectedRevision: null,
            values: { endpoint: 'https://coder-changed.test' }, secretValues: {},
        }, { surface: 'ui', authority: 'present_user', serverId: fixture.serverId, expectedAccountId: 'portable-controller' });
        expect(changed.ok).toBe(true);
        await act(async () => {
            screen.changeTextByTestId('connected-account-configuration:endpoint', 'https://coder-fixture.test');
            screen.changeTextByTestId('connected-account-manual:token', 'synthetic-conflict-token');
        });
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('connected-account-manual:submit');
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account:error:retry'), screen.getTextContent()).not.toBeNull());
        expect(screen.getTextContent()).toContain(t('connectedServices.errors.accountConfigurationChanged'));
        expect(fixture.promotions).toHaveLength(0);
        const attemptReads = () => fixture.paths.filter(path => path === `/v2/connect/connected-account-attempt-transactions/${started.attemptId}`).length;
        const readsBeforeRetry = attemptReads();
        await screen.pressByTestIdAsync('connected-account:error:retry');
        // Retry resubmits the same draft; it cannot overwrite a newer configuration revision.
        // The real configuration owner reads the addressed transaction before checking its revision.
        await vi.waitFor(() => expect(attemptReads()).toBeGreaterThan(readsBeforeRetry));
        await vi.waitFor(() => expect(screen.findHostByTestId('connected-account-manual:submit')!.props.accessibilityState?.busy).not.toBe(true));
        expect(screen.findHostByTestId('connected-account:error')).not.toBeNull();
        await screen.pressByTestIdAsync('connected-account:error-details-toggle');
        expect(screen.findByTestId('connected-account:error-details-code')?.props.children).toContain('connected_account_configuration_changed');
        expect(screen.findHostByTestId('connected-account-manual:token')!.props.editable).not.toBe(false);
        expect(fixture.promotions).toHaveLength(0);
        await screen.pressByTestIdAsync('connected-account-setup:cancel');
        expect(onCancel).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(fixture.transactions.has(started.attemptId!)).toBe(false));
        expect(fixture.promotions).toHaveLength(0);
    } finally { await screen.unmount(); }
});
