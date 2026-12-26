import { act } from 'react-test-renderer';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import { AcpCatalogRecordV1Schema } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { DEFAULT_SESSION_PRESET_ID } from '@happier-dev/protocol/profiles/visibilityV1';

import { createMachineFixture, renderHook, standardCleanup } from '@/dev/testkit';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { resetAcpCatalogEngineForTests } from '@/sync/engine/settings/acpCatalogEngine';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { upsertRememberedEngineSelection } from '@/sync/domains/session/authoring/rememberedEngineSelections';
import { rememberLastUsedBackendSelection } from '@/sync/domains/state/newSessionTargetUiState';
import { storage } from '@/sync/domains/state/storageStore';
import { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerRuntimeAvailability,
    publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { applyAcpCatalogSnapshot, resetAcpCatalogSnapshotsForTests } from '@/sync/store/settings/acpCatalogSnapshot';
import { t } from '@/text';
import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';
import { useParticipantStartAsSources } from './useParticipantStartAs';

const scope = { serverId: 'focused-home', accountId: 'focused-account' };
const codex = { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex } as const;
const codexKey = buildBackendTargetKeyV2(codex);
const model = (modelId: string) => ({ v: 1 as const, updatedAt: 1, ref: { agentTargetKey: codexKey, providerConnectionId: null, modelId } });
let previousState = storage.getState();
let previousSnapshot = getAppliedActiveServerSnapshot();
let previousAvailable = isAppliedActiveServerRuntimeAvailable();

beforeAll(async () => { await loadSyncSingletonForTests(); });
beforeEach(() => {
    resetAcpCatalogEngineForTests();
    previousState = storage.getState();
    previousSnapshot = getAppliedActiveServerSnapshot();
    previousAvailable = isAppliedActiveServerRuntimeAvailable();
    publishAppliedActiveServerRuntimeAvailability(false);
    storage.getState().activateProfileScope(scope);
    publishAppliedActiveServerSnapshot({ serverId: scope.serverId, serverUrl: 'https://focused-home.test', generation: 1 });
    applyAcpCatalogSnapshot(scope, { status: 'ready', revision: 1, record: AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [] }) }, true);
    storage.setState({ settingsScope: scope, machineListByServerId: { [scope.serverId]: [createMachineFixture({ id: 'review-machine',
        metadata: { ...createMachineFixture().metadata!, displayName: 'Review computer' } })] } });
});
afterEach(async () => {
    await standardCleanup();
    rememberLastUsedBackendSelection(scope, { lastUsedAgent: null, lastUsedBackendTarget: null });
    resetAcpCatalogEngineForTests();
    resetAcpCatalogSnapshotsForTests();
    publishAppliedActiveServerRuntimeAvailability(false);
    storage.getState().clearProfileScope();
    storage.setState(previousState, true);
    publishAppliedActiveServerSnapshot(previousSnapshot, previousAvailable);
});

it('names a Preset without its own Agent by the Agent and model its start takes: the ones used last, an own default model first', async () => {
    rememberLastUsedBackendSelection(scope, { lastUsedAgent: 'codex', lastUsedBackendTarget: codex });
    storage.setState(state => ({ authoringMemory: { ...state.authoringMemory, currentRememberedEngineSelectionsByScopeV1: upsertRememberedEngineSelection({
        selectionsByScope: {}, serverId: scope.serverId, backendTarget: codex, selection: { modelSelection: model('used-last') }, updatedAt: 1 }) } }));
    const lifetime = captureActiveServerAccountScopeLifetime()!;
    const hook = await renderHook(() => useParticipantStartAsSources(lifetime, 'review-machine'));
    const start = () => hook.getCurrent()?.presetStart(DEFAULT_SESSION_PRESET_ID, 'review-machine')?.label;
    const named = (modelId: string) => t('workflows.start.participantModel', { agent: joinHappierFacts('Codex', modelId), machine: 'Review computer' });
    expect(start()).toBe(named('used-last'));
    await act(async () => storage.setState(state => ({ settings: { ...state.settings,
        providerDefaultModelSelectionsByAgentTargetKeyV1: { [codexKey]: model('own-default') } } })));
    expect(start()).toBe(named('own-default'));
});
