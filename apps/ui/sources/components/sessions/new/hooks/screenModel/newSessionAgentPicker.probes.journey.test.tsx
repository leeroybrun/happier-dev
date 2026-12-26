import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { DaemonProviderModelProjectionRequestV1Schema } from '@happier-dev/protocol/rpc';
import { AgentConfigOptionsProbeObservationSchema, AgentModelsProbeObservationSchema } from '@happier-dev/protocol/capabilities';
import type { ResolvedBackendCatalogEntry } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { createDeferred, renderScreen, standardCleanup } from '@/dev/testkit';
import { createResolvedAgentCatalogEntryFixture } from '@/dev/testkit/fixtures/agentCatalogFixtures';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createProviderSettingsAccountHarness, createProviderSettingsHarness, createProviderModelProjectionFixture,
    createExperimentalProviderModelProjectionFixture,
    installProviderSettingsRpcBoundary, installBundledProviderDeclarationsRpcBoundary } from '@/dev/testkit/harness/providerSettingsHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { parseToken } from '@/utils/auth/parseToken';
import type { SessionAgentPickerSelection } from '@/components/sessions/agentPicker/buildSessionAgentPickerDetailContent';
import { resolveSessionAgentPickerSelectionFields } from '@/components/sessions/agentPicker/sessionAgentPickerSelectionFields';
import { sessionModelSelectionKey } from '@/components/sessions/modelPicker/sessionModelSelectionKey';

// Socket/HTTP and native platform leaves only. Picker, inventory Actions, native
// preflight readers and Provider projection owners run without internal mocks.
const rpc = createProviderSettingsHarness();
installProviderSettingsRpcBoundary(rpc);
const account = createProviderSettingsAccountHarness();
const { buildNewSessionAgentPickerOptionInteractions } = await import('./buildNewSessionAgentPickerOptionInteractions');
const { buildNewSessionAgentPickerOptions } = await import('./buildNewSessionAgentPickerOptions');
const { useNewSessionAgentPickerControls } = await import('./useNewSessionAgentPickerControls');
const { useNewSessionAgentPickerEngineSelectionState } = await import('./useNewSessionAgentPickerEngineSelectionState');
const { useNewSessionScreenPreflightState } = await import('./useNewSessionScreenPreflightState');
const { useProviderModelProjection } = await import('@/providers/hooks/useProviderModelProjection');
await loadSyncSingletonForTests();
const machineId = '828e5af1-7b26-4ab6-b3ba-f0e4f8bdac1b';
let serverId = '';

function backendEntry(backendId: string, agentId: string, catalogAgentId: 'antigravity' | null): ResolvedBackendCatalogEntry {
    return {
        agentCatalogEntry: createResolvedAgentCatalogEntryFixture({ agentId }),
        backendTarget: { kind: 'backend', backendId }, backendTargetKey: `backend:${backendId}`,
        kind: 'pluginBackend', backendId, agentId, catalogAgentId, builtInAgentId: null,
        iconAgentId: catalogAgentId, title: 'Probe Agent', subtitle: null, cliAuthBackgroundCheckSafe: false,
    };
}
const installed = backendEntry('acme.review.agent', 'acme.review.agent', null);
const carrier = backendEntry('antigravity-localharness', 'antigravity', 'antigravity');
const selection = { modelId: 'default', modelSelection: null, sessionModeId: 'default', configOverrides: {} };
const ignore = () => {};
function detail(entry: ResolvedBackendCatalogEntry, providerProjection?: ReturnType<typeof useProviderModelProjection>) {
    const interaction = buildNewSessionAgentPickerOptionInteractions({ entry, disabled: false,
        selectedMachineId: machineId, capabilityServerId: serverId, selectedPath: '/repo',
        providerProjection, getEngineSelectionForTargetKey: () => selection,
        selectBackendTarget: ignore, selectEngineSelection: ignore });
    return interaction.renderDetailContent?.({ onRequestClose: ignore });
}
function ControlsDetail({ hosted = false, entry = carrier, includeSelectedConfiguredDefaultModel = false }: {
    hosted?: boolean;
    entry?: ResolvedBackendCatalogEntry;
    includeSelectedConfiguredDefaultModel?: boolean;
}) {
    const params = { selectedBackendEntry: entry, selectedBackendTargetKey: entry.backendTargetKey,
        modelMode: 'default' as const, modelSelectionIsExplicit: !includeSelectedConfiguredDefaultModel, acpSessionModeId: null,
        sessionConfigOptionOverrides: null, setBackendTarget: ignore, setModelMode: ignore,
        setAcpSessionModeId: ignore, setSessionConfigOptionOverrides: ignore };
    const engineSelectionState = useNewSessionAgentPickerEngineSelectionState(params);
    const controls = useNewSessionAgentPickerControls({ ...params, engineSelectionState,
        includeSelectedConfiguredDefaultModel, projectionCurrent: true, selectedProfileId: null, profileMap: new Map(),
        resolvedBackendEntries: entry === carrier ? [entry] : [entry, carrier], getCompatibleProfileBackendEntries: () => [],
        isBackendEntrySelectable: () => true, selectedMachineId: machineId,
        capabilityServerId: serverId, selectedPath: '/repo', selectedConnectedServices: null,
        ...(hosted ? { selectedRuntimeDescriptor: { v: 1, agentId: entry.agentId, agent: { source: 'cloud' } } } : {}) });
    const option = controls.agentPickerOptions?.find(candidate => candidate.id === entry.backendTargetKey);
    if (!option?.renderDetailContent) throw new Error('Carrier Agent detail missing');
    return option.renderDetailContent({ onRequestClose: ignore });
}
const { t } = await import('@/text');
const { getResolvedBackendCatalogEntries } = await import('@/agents/backendCatalog/getResolvedBackendCatalogEntries');
const { buildQualifiedPluginContributionKey } = await import('@happier-dev/protocol/plugins/contribution-identity');
const cursor = getResolvedBackendCatalogEntries({ enabledAgentIds: ['cursor'] }).find(entry => entry.agentId.includes('cursor'))!;
function SelectableCloudDetail({ entry = cursor, onSelection, onMachine = true }: {
    onMachine?: boolean;
    entry?: ResolvedBackendCatalogEntry;
    onSelection?: (selection: SessionAgentPickerSelection) => void;
}) {
    const [chosen, setChosen] = React.useState<SessionAgentPickerSelection>(
        { modelId: 'default', modelSelection: null, sessionModeId: null, configOverrides: {} });
    const interaction = buildNewSessionAgentPickerOptionInteractions({ entry, disabled: false,
        preferredPlacement: 'cloud', selectedMachineId: onMachine ? machineId : null, capabilityServerId: serverId, selectedPath: '/repo',
        runtimeDescriptorV1: { v: 1, agentId: buildQualifiedPluginContributionKey(entry.agentCatalogEntry.identity!), agent: { source: 'cloud' } },
        connectedServices: null, getEngineSelectionForTargetKey: () => chosen, selectBackendTarget: ignore,
        selectEngineSelection: (entry, selection) => {
            const next = { ...selection,
                modelSelection: resolveSessionAgentPickerSelectionFields({ agentTarget: entry.backendTargetKey, selection, updatedAt: 1 }).modelSelection };
            setChosen(next);
            onSelection?.(next);
        } });
    return interaction.renderDetailContent?.({ onRequestClose: ignore }) ?? null;
}
function ProjectionDetail({ open }: { open: boolean }) {
    const projection = useProviderModelProjection({ enabled: true, machineId, serverId,
        agentTargetKey: installed.backendTargetKey });
    return <>{projection.status === 'success' ? <span>Projection settled</span> : null}
        {open ? detail(installed, projection) : null}</>;
}
function nativeRequests() {
    return rpc.state.requests.filter(request => request.method === RPC_METHODS.CAPABILITIES_INVOKE);
}

beforeEach(async () => {
    rpc.state.machines.push(createMachineFixture({ id: machineId, activeAt: Date.now() }));
    installBundledProviderDeclarationsRpcBoundary(rpc);
    rpc.intercept(RPC_METHODS.CAPABILITIES_INVOKE, request => {
        const payload = request.payload as { id: string; method: string };
        const agentId = payload.id.replace(/^cli\./, '');
        const result = payload.method === 'probeConfigOptions'
            ? AgentConfigOptionsProbeObservationSchema.parse({ agentId, configOptions: [{
                id: 'effort', name: 'Native probe effort', type: 'select', currentValue: 'high',
                options: [{ value: 'high', name: 'Native high' }, { value: 'low', name: 'Native low' }],
            }] })
            : AgentModelsProbeObservationSchema.parse({ agentId, source: 'dynamic', supportsFreeform: false,
                availableModels: [{ id: 'native-review', name: 'Native probe model' }] });
        return { ok: true, result };
    });
});
afterEach(async () => { standardCleanup(); await account.reset(); rpc.reset(); });

async function restoreAccount(hosted = false) {
    serverId = (await account.restore({
        ...(hosted ? { currentAccount: true, serverIdentityId: 'srv_model_picker_fixture', machines: [] } : {}),
        waivedActions: ['providers.models.refresh', 'agents.models.list', 'agents.config_options.list'],
    })).serverId;
}

async function pickerAuth() {
    const [{ InjectedAuthProvider }, { TokenStorage }, { getServerProfileById }] = await Promise.all([
        import('@/auth/context/AuthContext'), import('@/auth/storage/tokenStorage'), import('@/sync/domains/server/serverProfiles'),
    ]);
    const home = getServerProfileById(serverId);
    const credentials = home && await TokenStorage.getCredentialsForServerUrl(home.serverUrl);
    if (!credentials) throw new Error('Hosted model picker fixture requires the restored Account');
    return (detail: React.ReactElement) => <InjectedAuthProvider credentials={credentials}>{detail}</InjectedAuthProvider>;
}

async function renderHostedPicker(detail: React.ReactElement) {
    return renderScreen((await pickerAuth())(detail));
}

it('probes an installed Agent under its operational identity and renders the native result', async () => {
    await restoreAccount();
    const screen = await renderScreen(<>{detail(installed)}</>);
    await waitForHomeGovernance(() => {
        expect(nativeRequests(), screen.getTextContent()).toEqual(expect.arrayContaining([
            expect.objectContaining({ machineId, serverId, payload: expect.objectContaining({ id: 'cli.acme.review.agent', method: 'probeConfigOptions' }) }),
        ]));
        expect(screen.getTextContent()).toContain('Native probe effort');
        expect(screen.getTextContent()).toContain('Native probe model');
    });
});

it('probes the plugin Agent rather than its backend carrier through mounted picker controls', async () => {
    await restoreAccount();
    const screen = await renderHostedPicker(<ControlsDetail />);
    await waitForHomeGovernance(() => {
        expect(nativeRequests(), screen.getTextContent()).toEqual(expect.arrayContaining([
            expect.objectContaining({ payload: expect.objectContaining({ id: 'cli.antigravity', method: 'probeModels' }) }),
            expect.objectContaining({ payload: expect.objectContaining({ id: 'cli.antigravity', method: 'probeConfigOptions' }) }),
        ]));
        expect(screen.getTextContent()).toContain('Native probe model');
    });
    expect(nativeRequests()).not.toContainEqual(expect.objectContaining({
        payload: expect.objectContaining({ id: 'cli.antigravity-localharness' }),
    }));
});

it.each([
    { order: 'in flight', configuredModelId: 'retired-model' },
    { order: 'already settled', configuredModelId: 'retired-model' },
    { order: 'already settled', configuredModelId: 'native-review' },
])('uses the $order picker catalog for the implicit Codex model $configuredModelId', async ({ order, configuredModelId }) => {
    await restoreAccount();
    const codex = getResolvedBackendCatalogEntries({ enabledAgentIds: ['codex'] }).find(entry => entry.catalogAgentId === 'codex');
    if (!codex) throw new Error('Codex is required for this model picker journey');
    const pending = createDeferred<void>();
    rpc.intercept(RPC_METHODS.CAPABILITIES_INVOKE, async request => {
        const payload = request.payload as { method: string; params?: { includeConfiguredDefaultModel?: boolean } };
        if (payload.method !== 'probeModels') return { ok: false, error: { code: 'unsupported', message: 'Not a model probe' } };
        await pending.promise;
        return { ok: true, result: AgentModelsProbeObservationSchema.parse({
            agentId: codex.agentId, source: 'dynamic', supportsFreeform: false,
            availableModels: [{ id: 'native-review', name: 'Native probe model' }],
            ...(payload.params?.includeConfiguredDefaultModel ? {
                configuredDefaultModel: { cwd: '/repo', modelId: configuredModelId },
            } : {}),
        }) };
    });
    function Draft({ demanded, implicit = true }: { demanded: boolean; implicit?: boolean }) {
        const preflight = useNewSessionScreenPreflightState({
            backendTarget: codex.backendTarget, runtimeCarrierAgentId: codex.agentId, modelId: 'default',
            selectedMachineId: machineId, capabilityServerId: serverId, cwd: '/repo',
            includeConfiguredDefaultModel: implicit, machineProbesEnabled: demanded, connectedServicesBindingsPayload: null,
        });
        return <><ControlsDetail entry={codex} includeSelectedConfiguredDefaultModel={implicit} />
            {preflight.unavailableConfiguredDefaultModel ? <span>Unavailable: {preflight.unavailableConfiguredDefaultModel.modelId}</span> : null}
            {preflight.modelOptionsProbeState.phase === 'loading' ? <span>Screen catalog pending</span> : null}
            {preflight.preflightModels ? <span>Screen catalog settled</span> : null}</>;
    }
    const modelRequests = () => nativeRequests().filter(request => (request.payload as { method: string }).method === 'probeModels');
    const withAuth = await pickerAuth();
    const screen = await renderScreen(withAuth(<Draft demanded={false} />));
    try {
        await waitForHomeGovernance(() => expect(modelRequests()).toHaveLength(1));
        if (order === 'already settled') {
            pending.resolve();
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Native probe model'));
            await screen.update(withAuth(<Draft demanded />));
        } else {
            await screen.update(withAuth(<Draft demanded />));
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Screen catalog pending'));
            expect(screen.getTextContent()).not.toContain('Unavailable:');
            pending.resolve();
        }
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Screen catalog settled'));
        expect(modelRequests()).toHaveLength(1);
        expect(modelRequests()[0]?.payload).toMatchObject({ params: { includeConfiguredDefaultModel: true } });
        if (configuredModelId === 'native-review') {
            expect(screen.getTextContent()).not.toContain('Unavailable:');
        } else {
            expect(screen.getTextContent()).toContain('Unavailable: retired-model');
            await screen.update(withAuth(<Draft demanded implicit={false} />));
            expect(screen.getTextContent()).not.toContain('Unavailable:');
            expect(modelRequests()).toHaveLength(1);
        }
    } finally { pending.resolve(); }
});

it('does not present native choices when opening the selected API-native Cloud Agent', async () => {
    await restoreAccount(true);
    let receivedModels = 0;
    await answerExternalActionAccountForHome(account.home, serverId, {
        actionId: 'agents.models.list', machineId, tokenEpoch: 0, requesterInvocation: 'required',
        custodian: { accountId: 'installed-custodian', displayName: 'Shared Machine' }, sharedMachineRole: 'use',
        execute(input, context) {
            receivedModels++;
            expect(parseToken(context.requesterAccountContext.token)).toBe('account-a');
            expect(input).toMatchObject({ probe: { runtimeDescriptorV1: {
                agentId: carrier.agentId, agent: { source: 'cloud' },
            } } });
            const availableModels = [{ id: 'hosted-fixture', name: 'Hosted fixture model', searchRank: 0 }];
            return { items: [{ id: 'hosted-fixture', label: 'Hosted fixture model', searchRank: 0 }], source: 'dynamic',
                probeObservation: AgentModelsProbeObservationSchema.parse({ agentId: carrier.agentId, source: 'dynamic',
                    availableModels, supportsFreeform: false, runtimeDescriptorV1Accepted: true }) };
        },
    });
    const screen = await renderHostedPicker(<ControlsDetail hosted />);
    await waitForHomeGovernance(() => {
        const path = '/v1/actions/agents.models.list';
        expect(screen.getTextContent(), JSON.stringify({ receivedModels, modelRequests: account.home.requestsFor(path).length,
            mintRequests: account.home.requestsFor(`${path}/execution-authorization`).length,
            machineReads: account.home.requestsFor('/v1/machines/read-batch').length })).toContain('Hosted fixture model');
    });
    expect(screen.getTextContent()).not.toContain('Native probe model');
    expect(screen.getTextContent()).not.toContain('Native probe effort');
    expect(nativeRequests()).toEqual([]);
    expect(receivedModels).toBe(1);
});

it('keeps the hosted model list after choosing one of its models', async () => {
    await restoreAccount(true);
    const hostedModels = [{ id: 'hosted-luna-high', name: 'Hosted Luna High', searchRank: 0 },
        { id: 'hosted-composer', name: 'Hosted Composer', searchRank: 1 }];
    await answerExternalActionAccountForHome(account.home, serverId, {
        actionId: 'agents.models.list', machineId, tokenEpoch: 0, requesterInvocation: 'required',
        custodian: { accountId: 'installed-custodian', displayName: 'Shared Machine' }, sharedMachineRole: 'use',
        execute: () => ({ items: hostedModels.map(model => ({ id: model.id, label: model.name, searchRank: model.searchRank })), source: 'dynamic',
            probeObservation: AgentModelsProbeObservationSchema.parse({ agentId: cursor.agentId, source: 'dynamic',
                availableModels: hostedModels, supportsFreeform: false, runtimeDescriptorV1Accepted: true }) }),
    });
    const screen = await renderHostedPicker(<SelectableCloudDetail />);
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Hosted Luna High'));
    const luna = sessionModelSelectionKey({ agentTargetKey: cursor.backendTargetKey, providerConnectionId: null, modelId: 'hosted-luna-high' });
    await screen.pressByTestIdAsync(`model-picker-overlay-option:${luna}`);
    await waitForHomeGovernance(() => expect(screen.findByTestId(`model-picker-overlay-option-selected-indicator:${luna}`),
        screen.getTextContent()).toBeTruthy());
    expect(screen.getTextContent()).toContain('Hosted Composer');
    expect(screen.getTextContent()).not.toContain('Unavailable');
});

it('offers the Factory Cloud default and commits a manual ID when the vendor publishes no catalog', async () => {
    await restoreAccount(true);
    const droid = getResolvedBackendCatalogEntries({ enabledAgentIds: ['droid'] }).find(entry => entry.catalogAgentId === 'droid')!;
    const agentId = buildQualifiedPluginContributionKey(droid.agentCatalogEntry.identity!);
    await answerExternalActionAccountForHome(account.home, serverId, {
        actionId: 'agents.models.list', machineId, tokenEpoch: 0, requesterInvocation: 'required',
        custodian: { accountId: 'installed-custodian', displayName: 'Shared Machine' }, sharedMachineRole: 'use',
        execute(input, context) {
            expect(parseToken(context.requesterAccountContext.token)).toBe('account-a');
            expect(input).toMatchObject({ probe: { runtimeDescriptorV1: { agentId, agent: { source: 'cloud' } } } });
            return { items: [], source: 'static', supportsFreeform: true,
                probeObservation: AgentModelsProbeObservationSchema.parse({ agentId, source: 'static',
                    availableModels: [], supportsFreeform: true, refreshError: false, runtimeDescriptorV1Accepted: true,
                    failureCause: { phase: 'client_start', code: 'cloud_model_catalog_not_published', failureReason: 'unknown', retryable: false } }) };
        },
    });
    const onSelection = vi.fn<(selection: SessionAgentPickerSelection) => void>();
    const screen = await renderHostedPicker(<SelectableCloudDetail entry={droid} onSelection={onSelection} />);
    const keyFor = (modelId: string) => sessionModelSelectionKey({
        agentTargetKey: droid.backendTargetKey, providerConnectionId: null, modelId,
    });
    await waitForHomeGovernance(() => {
        expect(screen.findByTestId(`model-picker-overlay-option:${keyFor('default')}`)).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-custom')).toBeTruthy();
    });
    await screen.pressByTestIdAsync('model-picker-overlay-custom');
    const customId = 'glm-5.3-flash';
    act(() => screen.changeTextByTestId('model-picker-overlay-custom-input', customId));
    const submit = screen.findByTestId('model-picker-overlay-custom-input')?.props.onSubmitEditing;
    if (typeof submit !== 'function') throw new Error('Factory Cloud custom model entry does not submit');
    act(() => { (submit as () => void)(); });
    await waitForHomeGovernance(() => expect(onSelection).toHaveBeenLastCalledWith(expect.objectContaining({
        modelId: customId, modelSelection: expect.objectContaining({ ref: expect.objectContaining({ modelId: customId }) }),
    })));
    expect(nativeRequests()).toEqual([]);
});


it.each(['cursor', 'droid'])('takes a typed %s model ID with no Machine to list models', async (agent) => {
    await restoreAccount(true);
    const entry = getResolvedBackendCatalogEntries({ enabledAgentIds: [agent] }).find(candidate => candidate.catalogAgentId === agent)!;
    const onSelection = vi.fn<(selection: SessionAgentPickerSelection) => void>();
    const screen = await renderHostedPicker(<SelectableCloudDetail entry={entry} onSelection={onSelection} onMachine={false} />);
    await waitForHomeGovernance(() => expect(screen.findByTestId('model-picker-overlay-custom')).toBeTruthy());
    expect(screen.getTextContent()).toContain(t('common.default'));
    await screen.pressByTestIdAsync('model-picker-overlay-custom');
    act(() => screen.changeTextByTestId('model-picker-overlay-custom-input', 'typed-model'));
    const submit = screen.findByTestId('model-picker-overlay-custom-input')?.props.onSubmitEditing;
    if (typeof submit !== 'function') throw new Error('Custom model entry does not submit');
    act(() => { (submit as () => void)(); });
    await waitForHomeGovernance(() => expect(onSelection).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: 'typed-model' })));
    expect(rpc.state.requests).toEqual([]);
    expect(account.home.requestsFor('/v1/actions/agents.models.list')).toEqual([]);
});

it('opening detail reuses the screen projection without repeating its Provider request; Account sources are one separate read', async () => {
    await restoreAccount();
    rpc.setResponse(RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION,
        createProviderModelProjectionFixture({ agentTargetKey: installed.backendTargetKey, groups: [] }));
    const screen = await renderScreen(<ProjectionDetail open={false} />);
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Projection settled'));
    const projectionRequests = () => rpc.state.requests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION);
    expect(projectionRequests()).toHaveLength(1);
    await screen.update(<ProjectionDetail open />);
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Native probe model'));
    // SessionAccountModelPicker owns one distinct read for Account/Pool sources (connectedServices bindings);
    // the host's saved-Provider projection is the one request already made.
    const providerRequests = projectionRequests().filter(request => !('connectedServices' in (request.payload as object)));
    expect(providerRequests).toHaveLength(1);
    expect(projectionRequests()).toHaveLength(2);
});

it('shows a saved Provider model when opening an Agent pane before selecting it', async () => {
    await restoreAccount();
    const { applyConnectedAccountCatalogSnapshot } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
    applyConnectedAccountCatalogSnapshot({ serverId, accountId: 'account-a' }, 'purposes', {
        status: 'ready', revision: 1, record: { key: 'purposes', value: { v: 1, bindings: [] } },
    }, true);
    const [target] = getResolvedBackendCatalogEntries({ enabledAgentIds: ['ohMyPi'],
        acpCatalogSnapshot: { status: 'ready', revision: 1, record: { v: 1, definitions: [] } } });
    if (!target) throw new Error('Expected the installed Agent entry');
    const modelId = 'inclusionai/ling-3.0-flash';
    const connectionId = 'pc_gateway';
    const catalog = createExperimentalProviderModelProjectionFixture({ agentTargetKey: target.backendTargetKey,
        modelId, connectionId });
    const targetQuery = { agentTargetKey: target.backendTargetKey, includeSavedConnections: true };
    rpc.intercept(RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION, request => {
        const query = DaemonProviderModelProjectionRequestV1Schema.parse(request.payload);
        if (query.agentTargetKey !== targetQuery.agentTargetKey || !query.includeSavedConnections) {
            return createProviderModelProjectionFixture({ agentTargetKey: query.agentTargetKey, groups: [] });
        }
        return { ...catalog, combinedProjection: {
            savedConnections: { status: 'success', groupCount: 1 }, managedSources: { status: 'success' },
        } };
    });
    function Browse() {
        const projection = useProviderModelProjection({ enabled: true, machineId, serverId,
            agentTargetKey: installed.backendTargetKey });
        const { agentPickerOptions } = buildNewSessionAgentPickerOptions({
            resolvedBackendEntries: [installed, target], selectedProfileId: null, profileMap: new Map(),
            getCompatibleProfileBackendEntries: () => [], isBackendEntrySelectable: () => true,
            getEngineSelectionForTargetKey: () => selection, selectBackendTarget: ignore, selectEngineSelection: ignore,
            selectedMachineId: machineId, capabilityServerId: serverId, selectedPath: '/repo',
            projectionCurrent: true, selectedBackendTargetKey: installed.backendTargetKey, selectedModelId: 'default',
            providerProjection: projection,
        });
        const pane = projection.status === 'success' && agentPickerOptions?.find(option => option.id === target.backendTargetKey)
            ?.renderDetailContent?.({ onRequestClose: ignore });
        return <>{projection.status === 'success' ? <span>Projection settled</span> : null}{pane}</>;
    }
    const screen = await renderHostedPicker(<Browse />);
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Projection settled'));
    await waitForHomeGovernance(() => {
        expect(rpc.state.requests).toEqual(expect.arrayContaining([expect.objectContaining({
            method: RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION, payload: expect.objectContaining(targetQuery),
        })]));
        expect(screen.findByTestId(`model-picker-overlay-option:${JSON.stringify([target.backendTargetKey, connectionId, modelId])}`)).toBeTruthy();
    });
});
