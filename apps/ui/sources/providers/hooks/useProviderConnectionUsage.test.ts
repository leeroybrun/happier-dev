import * as React from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { buildProviderAccountUsageRecordId } from '@happier-dev/protocol/connect/account-usage-primitives';
import { QualifiedConnectedAccountProfileV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { createProviderSettingsAccountHarness, createProviderSettingsHarness,
    installBundledProviderDeclarationsRpcBoundary, installProviderSettingsRpcBoundary } from '@/dev/testkit/harness/providerSettingsHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { renderHook, act } from '@/dev/testkit/hooks/renderHook';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { createDeferred, flushHookEffects } from '@/dev/testkit';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { installSettingsViewCommonModuleMocks } from '@/components/settings/settingsViewTestHelpers';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, ProviderConnectionsCatalogV1Schema } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { ProviderContributionV1Schema } from '@happier-dev/protocol/providers/contributions';
import { VERCEL_AI_GATEWAY_PROVIDER_CONTRIBUTION } from '../../../../../packages/plugins/vercel-ai-gateway/src/provider/contribution';

vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
installSettingsViewCommonModuleMocks({ storage: 'real' });
const account = createProviderSettingsAccountHarness();
const rpc = createProviderSettingsHarness();
installProviderSettingsRpcBoundary(rpc);
await loadSyncSingletonForTests();
const restoreActionExecutorLoader = await (await import('@/dev/testkit/harness/actionHomesHttpHarness')).installRealActionExecutorModuleLoader();
await import('@/components/approvals/ActionConfirmationReview');
afterAll(restoreActionExecutorLoader);
afterEach(async () => { vi.useRealTimers(); standardCleanup(); await account.reset(); rpc.reset(); });

describe('Provider usage presentation demand', () => {
    it('acquires shared Account usage and observes a fresh external catalog with no Machines', async () => {
        const { prepareAuthenticationInventory } = await import('@/dev/testkit/fixtures/connectedAccountAuthentication');
        const { installBundledPluginUiDeclarationsForTests, installBundledPluginUiArtifactsForTests } = await import('@/dev/testkit/mocks/bundledPluginUiAssets');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { readPluginAccountAvailability, replacePluginAccountAvailabilityProjection } =
            await import('@/sync/domains/plugins/availability/projection');
        const { reconcileProjectedPluginUiClientExecutables } = await import('@/components/plugins/reactNative/clientExecutableActivation');
        const { createPluginUiCommonJsLoaderBackend } = await import('@/components/plugins/reactNative/commonJsLoaderBackend');
        const { getInstalledPluginUiClientExecutableComposition } = await import('@/components/plugins/reactNative/clientExecutableContributions');
        const { PLUGIN_MANIFEST } = await import('../../../../../packages/plugins/deepseek/src/manifest');
        const { formatSharedSavedSecretRefV1 } = await import('@happier-dev/protocol/account/settings/savedSecretReferenceV1');
        const { sealSavedSecretResourceStoredContentV1 } = await import('@happier-dev/protocol/account/settings/savedSecretResourceContentV1');
        const { pushRuntimeFetchOverlay } = await import('@/utils/system/runtimeFetch');
        const { useProviderConnectionUsageForSource } = await import('./useProviderConnectionUsageForSource');
        const { useProviderConnectionModels } = await import('./useProviderConnectionModels');
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { PROVIDER_ACTION_OUTPUT_SCHEMAS_V1 } = await import('@happier-dev/protocol/providers/providerActionsV1');
        const resourceId = 'deepseek-usage-fixture';
        const ref = formatSharedSavedSecretRefV1(resourceId);
        const contributionKey = 'happier.provider.deepseek/deepseek';
        const value = 'synthetic-selected-deepseek-token';
        const content = { v: 1, name: 'DeepSeek fixture', kind: 'apiKey', value } as const;
        const entry = { ref, source: 'shared_resource', relationship: 'owner', name: content.name, kind: content.kind,
            revision: 1, materialStatus: 'ready', encryptionMode: 'plain', capabilities: {
                use: true, rename: true, rotate: true, manageAccess: true, delete: true,
            } };
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: {
            providers: { enabled: true },
            plugins: { enabled: true, ui: { enabled: true, hostedWeb: { enabled: false }, reactNativeBundles: { enabled: true } } },
        } });
        const materialSelections: string[] = [];
        const { serverId, accountId } = await account.restore({ catalog: DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, machines: [], features,
            waivedActions: ['providers.connections.create_contribution', 'providers.usage.refresh',
                'providers.models.list', 'providers.models.refresh'], httpAnswers: {
            'GET /v1/account/saved-secrets/resources': { body: { resources: [entry] } },
            'GET /v1/account/saved-secrets/resources/materials': { select: (_input, request) => {
                const selected = new URL(request.url).searchParams.get('resourceId');
                if (selected !== resourceId) throw new Error('Expected only the selected DeepSeek secret');
                materialSelections.push(selected);
                return { body: { resources: [{ resourceId, entry, encryptionMode: 'plain', recipientEnvelope: null,
                    storedContent: sealSavedSecretResourceStoredContentV1({ resourceId, mode: 'plain', content }) }] } };
            } },
        } });
        const executor = createDefaultActionExecutor();
        const context = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
            serverId, expectedAccountId: accountId } as const;
        const connectionId = 'pc_deepseek';
        const preview = await executor.execute('providers.connections.describe', { authoringPreview: {
            contributionKey, connectionId, displayName: null, selectedCandidateId: null, endpointOverrides: [],
        } }, context);
        const description = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.connections.describe'].parse(preview.ok ? preview.result : null);
        const review = description.status === 'success' ? description.authoringPreview : null;
        if (review?.status !== 'resolved') throw new Error('Expected the Account authoring preview');
        const { candidateId, fingerprint, revision } = review;
        await expect(executor.execute('providers.connections.create_contribution', {
            action: 'createContribution', contributionKey, connectionId, displayName: null, savedSecretId: ref, enable: true,
            authoringReview: { candidateId, fingerprint, revision, endpointOverrides: [] },
        }, context)).resolves.toMatchObject({ ok: true, result: { status: 'success', connection: { connectionId } } });
        let balance = '2.25';
        const authorizations: (string | null)[] = [];
        const modelAuthorizations: (string | null)[] = [];
        const discoveredModel = 'deepseek-fixture-model';
        const catalogResponse = createDeferred<void>();
        let refuseCatalog = false;
        const removeFetchOverlay = pushRuntimeFetchOverlay(next => async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : String(input));
            if (url.origin !== 'https://api.deepseek.com') return next(input, init);
            if (url.pathname === '/models') {
                modelAuthorizations.push(new Headers(init?.headers).get('authorization'));
                await catalogResponse.promise;
                if (refuseCatalog) return Response.json({ error: { message: 'Invalid key' } }, { status: 401 });
                return Response.json({ object: 'list', data: [{ id: discoveredModel, object: 'model', context_window: 64000 }] });
            }
            expect(url.pathname).toBe('/user/balance');
            authorizations.push(new Headers(init?.headers).get('authorization'));
            return Response.json({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: balance }] });
        });
        const target = { artifactId: 'provider-parsers', exportName: 'activate' };
        const packaged = {
            artifacts: [] as Parameters<typeof installBundledPluginUiArtifactsForTests>[0][number][],
            declarations: [] as Parameters<typeof installBundledPluginUiDeclarationsForTests>[0][number][],
            files: new Map<number, Uint8Array>(), reads: 0,
        };
        await prepareAuthenticationInventory(packaged, { manifest: PLUGIN_MANIFEST, target,
            packageName: '@happier-dev/plugins-deepseek', projectPath: 'packages/plugins/deepseek',
            entryPath: 'packages/plugins/deepseek/src/accountProviderParsers.ts' });
        const restoreDeclarations = installBundledPluginUiDeclarationsForTests(packaged.declarations);
        const restoreArtifacts = installBundledPluginUiArtifactsForTests(packaged.artifacts);
        // Only Expo's asset boundary is simulated. The App reads the real compiled file set.
        const [{ Asset }, { File }] = await Promise.all([import('expo-asset'), import('expo-file-system')]);
        const uriFor = (id: number) => `file:///provider-usage-deepseek-${id}.js`;
        const files = [...packaged.files].map(([id, bytes]) => {
            const file = new File(uriFor(id));
            file.writeSync(bytes);
            return file;
        });
        const fromModule = Asset.fromModule;
        const assets = vi.spyOn(Asset, 'fromModule').mockImplementation(id => {
            if (typeof id !== 'number' || !packaged.files.has(id)) return fromModule(id);
            const uri = uriFor(id);
            const asset = Asset.fromURI(uri);
            asset.localUri = uri;
            asset.downloaded = true;
            return asset;
        });
        try {
            const accountLifetime = captureActiveServerAccountScopeLifetime();
            if (!accountLifetime) throw new Error('Missing fixture Account lifetime');
            replacePluginAccountAvailabilityProjection({ scope: accountLifetime.scope,
                snapshot: { availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [] } });
            const reader = readPluginAccountAvailability(accountLifetime.scope);
            expect(await reader.ensureCurrentAccountExecution(PLUGIN_MANIFEST.id)).toMatchObject({ kind: 'available' });
            const projection = reader.readAccountUiProjection();
            if (!projection?.accountProviderParsersById?.[contributionKey]) throw new Error('DeepSeek Account parser declaration was unavailable');
            await reconcileProjectedPluginUiClientExecutables({ actionProjection: { projection },
                reader, accountLifetime, platform: 'web', loaderBackend: createPluginUiCommonJsLoaderBackend() });
            const input = { serverId, machineId: null, connectionId: 'pc_deepseek', active: true };
            const hook = await renderHook(() => ({
                detail: useProviderConnectionUsageForSource(input),
                picker: useProviderConnectionUsageForSource(input),
            }));
            const amount = (consumer: ReturnType<typeof useProviderConnectionUsageForSource>) =>
                consumer.view?.snapshotsBySourceId.balance?.meters.find(meter => meter.meterId === 'balance-USD')?.remaining;
            await waitForHomeGovernance(() => expect(hook.getCurrent().detail.supported).toBe(true));
            await waitForHomeGovernance(() => expect(hook.getCurrent().detail.refresh).toEqual(expect.any(Function)));
            await waitForHomeGovernance(() => {
                const { detail, picker } = hook.getCurrent();
                const result = detail.view?.result;
                expect({ failed: detail.failed, result: result?.status, sources: result?.status === 'success'
                    ? result.sources.map(source => source.status === 'error' ? source.error.code : source.status) : [],
                    materialSelections, vendorReads: authorizations.length, amounts: [amount(detail), amount(picker)] }).toEqual({
                    failed: false, result: 'success', sources: ['ok'], materialSelections: [resourceId],
                    vendorReads: 1, amounts: [2.25, 2.25],
                });
            });
            expect(authorizations).toEqual([`Bearer ${value}`]);
            balance = '4.50';
            await act(async () => { await hook.getCurrent().detail.refresh?.(); });
            await waitForHomeGovernance(() => expect([amount(hook.getCurrent().detail), amount(hook.getCurrent().picker)]).toEqual([4.50, 4.50]));
            expect(authorizations).toEqual([`Bearer ${value}`, `Bearer ${value}`]);
            expect(modelAuthorizations).toEqual([]);
            const models = await renderHook((open: boolean) => useProviderConnectionModels({ ...input, enabled: true, open }),
                { initialProps: false });
            expect(modelAuthorizations).toEqual([]);
            await models.rerender(true);
            await waitForHomeGovernance(() => expect(modelAuthorizations).toEqual([`Bearer ${value}`]));
            expect(models.getCurrent()).toMatchObject({ loading: true, error: null });
            catalogResponse.resolve();
            await waitForHomeGovernance(() => expect(models.getCurrent().models).toContainEqual(expect.objectContaining({
                id: discoveredModel, descriptor: expect.objectContaining({ contextWindowTokens: 64000 }),
            })));
            await models.rerender(false);
            expect(modelAuthorizations).toEqual([`Bearer ${value}`]);
            refuseCatalog = true;
            await models.rerender(true);
            await waitForHomeGovernance(() => expect(models.getCurrent().error).toMatchObject({
                code: 'provider_endpoint_unauthorized', action: 'replace_secret', failureCause: { httpStatus: 401 },
            }));
            expect(rpc.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH)).toEqual([]);
            expect(rpc.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toEqual([]);
        } finally {
            removeFetchOverlay();
            await getInstalledPluginUiClientExecutableComposition().invalidatePlugin(PLUGIN_MANIFEST.id);
            assets.mockRestore();
            for (const file of files) file.delete();
            restoreArtifacts();
            restoreDeclarations();
        }
    });

    it.each(['Pro', 'Enterprise'] as const)('shows each available Gateway credit meter once for the selected %s Account', async planLabel => {
        const { serverId } = await account.restore({ waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const gateway = 'happier.provider.vercel-ai-gateway/vercel-ai-gateway';
        installBundledProviderDeclarationsRpcBoundary(rpc, { [gateway]: VERCEL_AI_GATEWAY_PROVIDER_CONTRIBUTION },
            { contributionKeys: [gateway] });
        const { QualifiedAccountProviderUsage } = await import('@/components/settings/connectedServices/account/QualifiedAccountProviderUsage');
        const { ItemList } = await import('@/components/ui/lists/ItemList');
        const { loadDaemonMergedProjectionCacheEntry } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
        const machineId = 'machine-a';
        const projection = await loadDaemonMergedProjectionCacheEntry({ machineId, serverId, sections: ['familiesById.providers'] });
        expect(projection?.kind).toBe('ready');
        const profile = QualifiedConnectedAccountProfileV4Schema.parse({
            ref: { service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: 'signed-in' },
            status: 'connected', authenticationModeId: 'oauth', kind: 'oauth', configurationReady: true, configurationRevision: 'cfg-1',
            revisionSemantics: 'revisioned', credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', scopes: [],
        });
        const recordKey = { providerId: 'vercel-ai-gateway', accountSubjectId: 'credential-fingerprint', subjectKind: 'account', quotaScope: 'account' } as const;
        const amountFacts = { unit: 'usd', currency: 'USD', utilizationPct: null, resetsAt: null, limit: null,
            status: 'ok', confidence: 'exact', limitScope: 'account', details: {} } as const;
        const now = Date.now();
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        rpc.setResponse(method, { status: 'success', sources: [{ status: 'ok', sourceId: 'credits', snapshot: {
            v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey, providerId: recordKey.providerId,
            accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId }, observedAtMs: now, fetchedAtMs: now,
            staleAfterMs: 60_000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
            meters: [
                { ...amountFacts, meterId: 'balance', label: 'Balance', used: null, remaining: 2.25 },
                { ...amountFacts, meterId: 'spend-lifetime', label: 'Lifetime spend', used: 1.75 },
            ],
        } }] });
        const requests = () => rpc.state.requests.filter(request => request.method === method);
        const screen = await renderScreen(React.createElement(ItemList, null,
            React.createElement(QualifiedAccountProviderUsage, { profile, machineId, serverId, planLabel, serviceLabel: 'Vercel' })));
        expect(requests()).toHaveLength(0);
        await screen.pressByTestIdAsync('connected-account-provider-usage');
        await waitForHomeGovernance(() => expect(screen.findByTestId('provider-connection-usage:meter:spend-lifetime')).not.toBeNull());
        expect(screen.findAllHostsByTestId('provider-connection-usage:meter:spend-lifetime')).toHaveLength(1);
        expect(screen.findAllHostsByTestId('provider-connection-usage:meter:balance')).toHaveLength(planLabel === 'Pro' ? 1 : 0);
        expect(requests().map(request => request.payload)).toEqual([{ machineId, connectedAccountSource: {
            account: profile.ref, purpose: { consumer: { pluginId: 'happier.provider.vercel-ai-gateway', localId: 'vercel-ai-gateway' },
                purpose: 'model-inference' }, endpointTemplateId: 'vercel-chat', usageSourceId: 'credits',
        } }]);
        await screen.pressByTestIdAsync('connected-account-provider-usage');
        expect(screen.findByTestId('provider-connection-usage:meter:spend-lifetime')).toBeNull();
        expect(requests()).toHaveLength(1);
    });

    it('shows sign-in recovery in Connected Accounts for a Vercel token without reading Gateway credits', async () => {
        const { serverId } = await account.restore({ waivedActions: ['providers.usage.refresh'] });
        const gateway = 'happier.provider.vercel-ai-gateway/vercel-ai-gateway';
        installBundledProviderDeclarationsRpcBoundary(rpc, { [gateway]: VERCEL_AI_GATEWAY_PROVIDER_CONTRIBUTION },
            { contributionKeys: [gateway] });
        const { QualifiedAccountProviderUsage } = await import('@/components/settings/connectedServices/account/QualifiedAccountProviderUsage');
        const { ItemList } = await import('@/components/ui/lists/ItemList');
        const { loadDaemonMergedProjectionCacheEntry } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
        const machineId = 'machine-a';
        const projection = await loadDaemonMergedProjectionCacheEntry({ machineId, serverId, sections: ['familiesById.providers'] });
        expect(projection?.kind).toBe('ready');
        const profile = QualifiedConnectedAccountProfileV4Schema.parse({
            ref: { service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: 'pasted-token' },
            status: 'connected', authenticationModeId: 'token', kind: 'token', configurationReady: true, configurationRevision: 'cfg-1',
            revisionSemantics: 'revisioned', credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', scopes: [],
        });
        const screen = await renderScreen(React.createElement(ItemList, null,
            React.createElement(QualifiedAccountProviderUsage, { profile, machineId, serverId, planLabel: null, serviceLabel: 'Vercel' })));
        await waitForHomeGovernance(() => expect(screen.findByTestId('connected-account-provider-usage')).not.toBeNull());
        expect(screen.getTextContent()).toContain(
            'connectedServices.diagnostics.body.signInWithOAuthForProvider(service=Vercel,provider=Vercel AI Gateway)',
        );
        expect(rpc.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH)).toHaveLength(0);
    });

    it('shares the existing settings meter and expanded picker loader and starts no usage requests after both close', async () => {
        const contributionKey = 'happier.provider.vercel-ai-gateway/vercel-ai-gateway';
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [{ v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey }, role: 'named', displayName: 'Gateway',
                displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
                endpointOverridesByMachineId: { 'machine-a': [{ endpointTemplateId: 'vercel-chat',
                    publicHeaders: { 'x-fixture-machine': 'machine-a' } }] } }] });
        const { serverId } = await account.restore({ catalog, waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const { ProviderConnectionUsageSection } = await import('@/components/settings/providers/ProviderConnectionUsageSection');
        const { useProviderConnectionUsageForSource } = await import('./useProviderConnectionUsageForSource');
        const { providerConnectionUsageAuthority } = await import('./useProviderConnectionUsage');
        const { readAccountProviderDeclaration } = await import('@/providers/catalog/accountProviderDeclarations');
        const { invalidateProviderConnectionUsage } = await import('@/sync/domains/connectedServices/accountUsage/providerConnectionUsageRefreshResource');
        const { applyProviderCatalogSnapshot } = await import('@/sync/store/settings/providerCatalogSnapshot');
        const declaration = readAccountProviderDeclaration(contributionKey, { kind: 'account' });
        let displayedDeclaration = declaration;
        let connectionRevision = 1;
        expect(declaration?.definition.usageSources?.length).toBeGreaterThan(0);
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        const requests = () => rpc.state.requests.filter(request => request.method === method);
        let finish!: (value: unknown) => void;
        rpc.intercept(method, () => new Promise(resolve => { finish = resolve; }));
        let picker!: ReturnType<typeof useProviderConnectionUsageForSource>;
        function Picker() {
            picker = useProviderConnectionUsageForSource({ serverId, machineId: 'machine-a', connectionId: 'pc_a',
                declarationContext: { kind: 'account' }, active: true });
            return null;
        }
        const page = (active: boolean, expanded = false) => React.createElement(React.Fragment, null,
            React.createElement(ProviderConnectionUsageSection, { serverId, scope: { serverId, accountId: 'account-a' },
                connectionId: 'pc_a', ...providerConnectionUsageAuthority({
                    sources: displayedDeclaration!.definition.usageSources!, declaration: displayedDeclaration,
                    connection: { ...catalog.connections[0]!, revision: connectionRevision }, machineId: 'machine-a' }),
                providerName: 'Gateway', sources: declaration!.definition.usageSources!, active,
                onChooseBillingKey: null, onChooseApiKey: null }), expanded ? React.createElement(Picker) : null);
        const screen = await renderScreen(page(false));
        expect(requests()).toHaveLength(0);
        await screen.update(page(true));
        await waitForHomeGovernance(() => expect(requests()).toHaveLength(1));
        await screen.update(page(true, true));
        await waitForHomeGovernance(() => expect(picker.supported).toBe(true));
        await flushHookEffects({ cycles: 8, turns: 8 });
        expect(requests()).toHaveLength(1);
        await act(async () => { finish({ status: 'success', sources: [] }); });
        await waitForHomeGovernance(() => expect(picker.view?.result.status).toBe('success'));
        expect(screen.findByTestId('provider-connection-usage')).not.toBeNull();
        // The optional Machine projection parses the same bundled declaration
        // through its wire schema, which can reorder nested object properties.
        displayedDeclaration = { ...declaration!, definition: ProviderContributionV1Schema.parse(declaration!.definition) };
        expect(displayedDeclaration.definition).toEqual(declaration!.definition);
        await screen.update(page(true, true));
        await flushHookEffects({ cycles: 8, turns: 8 });
        expect(requests()).toHaveLength(1);
        const beforeRename = picker.view;
        connectionRevision = 2;
        displayedDeclaration = { ...declaration!, definition: { ...declaration!.definition, name: 'Renamed Gateway',
            websiteUrl: 'https://example.com/new-docs' } };
        await act(async () => {
            applyProviderCatalogSnapshot({ serverId, accountId: 'account-a' }, { status: 'ready', revision: 2,
                catalog: { ...catalog, connections: catalog.connections.map(row => ({ ...row, revision: 2,
                    displayName: 'Renamed Gateway', updatedAt: 2 })) } }, true);
        });
        await screen.update(page(true, true));
        await flushHookEffects({ cycles: 8, turns: 8 });
        expect(requests()).toHaveLength(1);
        expect(picker.view).toBe(beforeRename);
        vi.useFakeTimers();
        await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
        expect(requests()).toHaveLength(1);
        await screen.update(page(false));
        rpc.state.requests.length = 0;
        invalidateProviderConnectionUsage({ serverId, accountId: 'account-a', connectionId: 'pc_a', machineId: 'machine-a' });
        await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
        expect(requests()).toHaveLength(0);
        await screen.unmount();
    });

    it.each(['machine grant', 'endpoint', 'parser', 'key', 'key revision', 'billing origin', 'billing headers'] as const)('retires and cancels the shared read for a real %s change, then reads the new authority once', async change => {
        const contributionKey = 'happier.provider.vercel-ai-gateway/vercel-ai-gateway';
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [{ v: 1, id: 'pc_a', source: { kind: 'contribution', contributionKey }, role: 'named', displayName: 'Gateway',
                displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
                endpointOverridesByMachineId: { 'machine-a': [{ endpointTemplateId: 'vercel-chat',
                    publicHeaders: { 'x-fixture-machine': 'machine-a' } }] } }] });
        const { serverId } = await account.restore({ catalog, waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const { useProviderConnectionUsage, providerConnectionUsageAuthority } = await import('./useProviderConnectionUsage');
        const { useProviderActionClient } = await import('@/providers/actions/useProviderActionClient');
        const { readAccountProviderDeclaration } = await import('@/providers/catalog/accountProviderDeclarations');
        const { applySavedSecretCatalogPage, applyAcknowledgedSavedSecretCatalogEntry } = await import('@/sync/store/settings/savedSecretCatalogSnapshot');
        const { SavedSecretCatalogEntryV1Schema } = await import('@happier-dev/protocol/account/settings/savedSecretCatalogV1');
        const scope = { serverId, accountId: 'account-a' };
        account.home.answer(serverId, 'GET /v1/account/saved-secrets/resources', { body: { resources: [] } });
        // The metadata read is a genuine Home boundary. Missing key metadata is
        // not materialization authority; the daemon still admits every refresh.
        applySavedSecretCatalogPage({ scope, entries: [], observedAt: 1 });
        const declaration = readAccountProviderDeclaration(contributionKey, { kind: 'account' })!;
        type IdentityInput = Parameters<typeof providerConnectionUsageAuthority>[0];
        const billingCredential = { slotId: 'apiKey', origin: 'https://billing.example', forwardPublicHeaders: ['x-organization'],
            destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } } as const;
        const allSources = declaration.definition.usageSources!;
        const initialSources = change === 'billing origin' || change === 'billing headers'
            ? allSources.map(({ connectedAccount: _connectedAccount, ...source }) => ({ ...source, billingCredential: { ...billingCredential,
                forwardPublicHeaders: [...billingCredential.forwardPublicHeaders] } })) : allSources;
        const initial: IdentityInput = { sources: initialSources, declaration,
            connection: catalog.connections[0], machineId: 'machine-a', secretBindings: { account: { apiKey: 'secret-a', unused: 'unused-a' } } };
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        const finishes: Array<(value: unknown) => void> = [];
        const signals: AbortSignal[] = [];
        rpc.intercept(method, () => new Promise(resolve => { finishes.push(resolve); }));
        const hook = await renderHook((authority: IdentityInput) => {
            const client = useProviderActionClient(serverId);
            return useProviderConnectionUsage({ scope, connectionId: 'pc_a',
                ...providerConnectionUsageAuthority(authority), active: client.ready,
                invoke: (request, options) => {
                    signals.push(options.signal);
                    return client.refreshProviderConnectionUsage(request, options);
                } });
        }, { initialProps: initial });
        await waitForHomeGovernance(() => expect(finishes).toHaveLength(1));
        await act(async () => { finishes[0]!({ status: 'success', sources: [] }); });
        await waitForHomeGovernance(() => expect(hook.getCurrent().view?.result.status).toBe('success'));
        const beforeUnrelatedChange = hook.getCurrent().view;
        const machineGrant = (machineId: string) => ProviderConnectionsCatalogV1Schema.parse({ ...catalog, machineGrants: [
            { v: 1, machineId, connectionId: 'pc_a', endpointSetFingerprint: 'endpoints', connectionSecurityFingerprint: 'connection', confirmedAt: 1 }] });
        await hook.rerender({ ...initial, grants: machineGrant('machine-b'),
            secretBindings: { account: { apiKey: 'secret-a', unused: 'unused-b' } } });
        await flushHookEffects({ cycles: 8, turns: 8 });
        expect(finishes).toHaveLength(1);
        expect(hook.getCurrent().view).toBe(beforeUnrelatedChange);
        await act(async () => { hook.getCurrent().refresh!(); });
        await waitForHomeGovernance(() => expect(finishes).toHaveLength(2));
        const sources = initial.sources.map(source => {
            if (change === 'parser') return { ...source, parser: 'updated-credits' };
            if (change === 'billing origin') return { ...source, billingCredential: { ...source.billingCredential!, origin: 'https://next-billing.example' } };
            if (change === 'billing headers') return { ...source, billingCredential: { ...source.billingCredential!, forwardPublicHeaders: ['x-region'] } };
            return source;
        });
        const next: IdentityInput = { ...initial, sources,
            ...(change === 'machine grant' ? { grants: machineGrant('machine-a') } : {}),
            declaration: { ...declaration, definition: { ...declaration.definition, usageSources: [...sources] } },
            connection: change === 'endpoint' ? { ...initial.connection!, endpointOverrides: [{
                endpointTemplateId: sources[0]!.endpointTemplateId, baseUrl: 'https://alternate.example/v1',
            }] } : initial.connection,
            secretBindings: change === 'key' ? { account: { apiKey: 'secret-b' } } : initial.secretBindings };
        await hook.rerender(next);
        if (change === 'key revision') await act(async () => {
            applyAcknowledgedSavedSecretCatalogEntry(scope, SavedSecretCatalogEntryV1Schema.parse({
                ref: 'secret-a', source: 'personal', relationship: 'owner', name: 'API key', kind: 'apiKey',
                revision: 2, materialStatus: 'ready', capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true },
            }), true);
        });
        await waitForHomeGovernance(() => expect(finishes).toHaveLength(3));
        expect(signals[1]!.aborted).toBe(true);
        expect(hook.getCurrent().view).toBeNull();
        await act(async () => { finishes[1]!({ status: 'success', sources: [] }); });
        expect(hook.getCurrent().view).toBeNull();
        await act(async () => { finishes[2]!({ status: 'success', sources: [] }); });
        await waitForHomeGovernance(() => expect(hook.getCurrent().view?.result.status,
            JSON.stringify({ requests: finishes.length, aborted: signals.map(signal => signal.aborted),
                refreshing: hook.getCurrent().refreshing, failed: hook.getCurrent().failed })).toBe('success'));
        expect(rpc.state.requests.filter(request => request.method === method)).toHaveLength(3);
        await hook.unmount();
    });

    it('acquires only the expanded supported source through the shared usage owner', async () => {
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: ['pc_a', 'pc_b'].map(id => ({ v: 1, id, source: { kind: 'contribution',
                contributionKey: 'happier.provider.vercel-ai-gateway/vercel-ai-gateway' }, role: 'named', displayName: id,
                displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
                endpointOverridesByMachineId: { 'machine-a': [{ endpointTemplateId: 'vercel-chat',
                    publicHeaders: { 'x-fixture-machine': 'machine-a' } }] } })) });
        const { serverId } = await account.restore({ catalog, waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const { useProviderConnectionUsageForSource } = await import('./useProviderConnectionUsageForSource');
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        rpc.setResponse(method, { status: 'success', sources: [] });
        const hook = await renderHook((active: boolean) => useProviderConnectionUsageForSource({ serverId,
            machineId: 'machine-a', connectionId: 'pc_a', active, declarationContext: { kind: 'account' } }), { initialProps: false });
        expect(rpc.state.requests.filter(request => request.method === method)).toHaveLength(0);
        await hook.rerender(true);
        await waitForHomeGovernance(() => expect(hook.getCurrent().presentation.checked).toBe(true));
        expect(rpc.state.requests.filter(request => request.method === method)).toEqual([
            expect.objectContaining({ payload: expect.objectContaining({ connectionId: 'pc_a', machineId: 'machine-a' }) }),
        ]);
    });
    it('does no hidden work and shares visible settings/picker demand beyond the first caller unmount', async () => {
        const { serverId } = await account.restore({ waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const { useProviderConnectionUsage } = await import('./useProviderConnectionUsage');
        const { useProviderActionClient } = await import('@/providers/actions/useProviderActionClient');
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        const requests = () => rpc.state.requests.filter(request => request.method === method);
        let finish!: (value: unknown) => void;
        rpc.intercept(method, () => new Promise(resolve => { finish = resolve; }));
        const mount = (active: boolean) => renderHook((shown: boolean) => {
            const client = useProviderActionClient(serverId);
            return useProviderConnectionUsage({ scope: { serverId, accountId: 'account-a' }, connectionId: 'pc_a',
                machineId: 'machine-a', identity: 'same-key', active: shown && client.ready,
                invoke: client.refreshProviderConnectionUsage });
        }, { initialProps: active });
        const settings = await mount(false);
        expect(requests()).toHaveLength(0);
        await settings.rerender(true);
        await waitForHomeGovernance(() => expect(requests()).toHaveLength(1));
        const picker = await mount(true);
        expect(requests()).toHaveLength(1);
        await settings.unmount();
        finish({ status: 'success', sources: [] });
        await waitForHomeGovernance(() => expect(picker.getCurrent().view?.result).toEqual({ status: 'success', sources: [] }));
        expect(picker.getCurrent().refreshing).toBe(false);
        const { invalidateProviderConnectionUsage } = await import('@/sync/domains/connectedServices/accountUsage/providerConnectionUsageRefreshResource');
        invalidateProviderConnectionUsage({ serverId, accountId: 'account-a', connectionId: 'pc_a', machineId: 'machine-a' });
        await waitForHomeGovernance(() => expect(requests()).toHaveLength(2));
        await picker.rerender(false);
        finish({ status: 'unsupported' });
        expect(picker.getCurrent().refreshing).toBe(false);
        expect(picker.getCurrent().view?.result).toEqual({ status: 'success', sources: [] });
        expect(requests()).toHaveLength(2);
    });

    it('never prompts automatically, answers an explicit refresh in its native review, and keeps the rejection across reopening', async () => {
        const { serverId } = await account.restore();
        await account.home.requireUiApproval(serverId, 'providers.usage.refresh');
        const { Modal } = await import('@/modal');
        const confirm = vi.spyOn(Modal, 'confirm').mockResolvedValue(false);
        const { useProviderConnectionUsage } = await import('./useProviderConnectionUsage');
        const { useProviderActionClient } = await import('@/providers/actions/useProviderActionClient');
        const { invalidateProviderConnectionUsage } = await import('@/sync/domains/connectedServices/accountUsage/providerConnectionUsageRefreshResource');
        let attempts = 0;
        const refreshes = () => rpc.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH);
        const mount = () => renderHook((active: boolean) => {
            const client = useProviderActionClient(serverId);
            return useProviderConnectionUsage({ scope: { serverId, accountId: 'account-a' }, connectionId: 'pc_a',
                machineId: 'machine-a', identity: 'same-key', active: active && client.ready,
                invoke: (request, options) => { attempts += 1; return client.refreshProviderConnectionUsage(request, options); } });
        }, { initialProps: true });
        const settings = await mount();
        await waitForHomeGovernance(() => expect(attempts).toBe(1));
        await waitForHomeGovernance(() => expect(settings.getCurrent().refreshing).toBe(false));
        expect(confirm).not.toHaveBeenCalled();
        expect(settings.getCurrent().pendingApproval).toBeNull();
        expect(account.home.artifacts(serverId).list()).toHaveLength(0);
        expect(refreshes()).toHaveLength(0);
        // The person's own press answers the Ask policy in the native review: no approval Artifact exists to follow.
        await act(async () => { settings.getCurrent().refresh!(); });
        await waitForHomeGovernance(() => expect(confirm).toHaveBeenCalledOnce());
        await waitForHomeGovernance(() => expect(settings.getCurrent().refreshing).toBe(false));
        expect(settings.getCurrent().pendingApproval).toBeNull();
        expect(account.home.artifacts(serverId).list()).toHaveLength(0);
        expect(refreshes()).toHaveLength(0);
        invalidateProviderConnectionUsage({ serverId, accountId: 'account-a', connectionId: 'pc_a', machineId: 'machine-a' });
        await settings.rerender(false);
        await settings.rerender(true);
        expect(confirm).toHaveBeenCalledOnce();
        expect(account.home.artifacts(serverId).list()).toHaveLength(0);
        await account.restore({ accountId: 'account-b' });
        expect(settings.getCurrent().view).toBeNull();
        expect(settings.getCurrent().pendingApproval).toBeNull();
    });

    it('joins a late picker to the same actual credential authority after the settings reader has rebound', async () => {
        const { serverId } = await account.restore({ waivedActions: ['providers.usage.refresh'] });
        installProviderSettingsRpcBoundary(rpc);
        const { useProviderConnectionUsage } = await import('./useProviderConnectionUsage');
        const { useProviderActionClient } = await import('@/providers/actions/useProviderActionClient');
        const method = RPC_METHODS.DAEMON_PROVIDERS_USAGE_REFRESH;
        rpc.setResponse(method, { status: 'success', sources: [] });
        const mount = () => renderHook(() => {
            const client = useProviderActionClient(serverId);
            return useProviderConnectionUsage({ scope: { serverId, accountId: 'account-a' }, connectionId: 'pc_a',
                machineId: 'machine-a', identity: 'same-key', active: client.ready,
                invoke: client.refreshProviderConnectionUsage });
        });
        const settings = await mount();
        await waitForHomeGovernance(() => expect(settings.getCurrent().view?.result.status).toBe('success'));
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        await act(async () => {
            expect(await TokenStorage.setCredentialsForServerUrl(getServerProfileById(serverId)!.serverUrl,
                { serverId }, { token: createAccountTokenForTests('account-a', { currentAccount: true }) })).toBe(true);
            // The App reconnects its Home on a renewed sign-in.
            await (await import('@/sync/runtime/orchestration/connectionManager')).switchConnectionToActiveServer();
        });
        await waitForHomeGovernance(() => expect(settings.getCurrent().view?.result.status).toBe('success'));
        const before = settings.getCurrent().view;
        const requestCount = rpc.state.requests.filter(request => request.method === method).length;
        const picker = await mount();
        await waitForHomeGovernance(() => expect(picker.getCurrent().view?.result.status).toBe('success'));
        expect(settings.getCurrent().view).toBe(before);
        expect(picker.getCurrent().view).toBe(before);
        expect(rpc.state.requests.filter(request => request.method === method)).toHaveLength(requestCount);
        await picker.unmount();
        expect(settings.getCurrent().view).toBe(before);
    });
});
