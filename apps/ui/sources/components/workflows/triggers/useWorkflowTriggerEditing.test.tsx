import * as React from 'react';
import { Platform } from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { WorkflowTriggerSetV1Schema, type WorkflowTriggerSetV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { AutomationDefinitionCreateRequestSchema, AutomationDefinitionDetailSchema,
    AutomationDefinitionListResponseSchema, AutomationDefinitionDetailsRequestSchema, AutomationDefinitionReconcileRequestSchema, type AutomationDefinitionDetail} from '@happier-dev/protocol/automations/automationApiV3';
import { AutomationStoredWorkflowDefinitionRecipeV2Schema } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import {
    ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent} from '@happier-dev/protocol/storage/artifactStoredContent';
import { WorkflowDefinitionArtifactHeaderV1Schema,
    WorkflowDefinitionArtifactBodyV1Schema} from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { AutomationTriggerIdSchema} from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationTriggerDetailSchema} from '@happier-dev/protocol/automations/automationTriggerProjectionV1';
import { AutomationTriggerDefinitionStoredPayloadV1Schema, sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import { AutomationStoredContentEnvelopeV1Schema } from '@happier-dev/protocol/automations/automationEventV1';
import { AutomationSourceSelectorIdV1Schema } from '@happier-dev/protocol/automations/automationEventJsonBoundsV1';
import { WorkflowDraftTriggerSnapshotV1Schema } from '@happier-dev/protocol/actions/workflowAuthoringAction';
import {
    type AutomationTriggerDefinitionInput} from '@happier-dev/protocol/automations/automationTriggerDefinition';
import { createDeferred, flushHookEffects, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createWorkflowDefinitionFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { createMachineFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createWorkflowAutomationTriggerDetailFixture, selectWorkflowAutomationDetailsFixture } from '@/dev/testkit/harness/workflowAutomationHttpBoundary';
import { createSessionFixture, createSessionListRenderableSessionFixture, createPlainSessionByIdResponseFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { WORKFLOW_STARTER_EXAMPLES_V1, materializeWorkflowStarterExample } from '@happier-dev/protocol/workflows/builtins/examples';
import { WorkflowRunAutomationSummariesResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import type { TriggerWhenValue } from './sessionTriggerForm';

// Native confirmation is the user-input boundary; these Save/history cases accept it.
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ confirmResult: true }).module);
// Locale presentation is outside these read/Action contracts; use the shared translation boundary.
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock());
const workflowRoute = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
    router: { push: workflowRoute.push },
}).module);
// Native portal and vendor Markdown are platform boundaries; the editor and Actions stay real.
vi.mock('@/components/ui/popover', async importOriginal =>
    (await import('@/dev/testkit/mocks/popover')).createInlinePopoverModuleMock(importOriginal, { maxHeight: 640, maxWidth: 280, placement: 'bottom' }));
vi.mock('react-native-enriched-markdown/lib/module/web/streamingReveal.js', () => ({ splitStreamingRevealTextParts: () => [] }));

// Expo is the native HTTP boundary; preserve the real host placement and Account Action owners.
vi.mock('expo/fetch', async () => (await import('@/dev/testkit/mocks/expoFetch'))
    .createExpoFetchModuleMock((input, init) => home.request(input, init)));

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
installDisconnectedServerSocketBoundary();
const { storage } = await import('@/sync/domains/state/storageStore');
const { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerSnapshot } =
    await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
const { useWorkflowTriggerEditing } = await import('./useWorkflowTriggerEditing');
const { editWorkflowTriggerDraft } = await import('./workflowTriggerDraft');
const { commitWorkflowTriggerWhen } = await import('./workflowTriggerStarts');
const { useWorkflowTriggerSets } = await import('./useWorkflowTriggerSets');
const { useSessionWorkflowContext } = await import('./useSessionWorkflowContext');
const { SessionHabitsSection } = await import('@/components/sessions/work/SessionSetupSections');

/** The Session read owner as the presented Info host demands it. */
function useSessionTriggers(sessionId: string) {
    return useSessionWorkflowContext(sessionId, { demanded: true });
}

const definitionId = '00000000-0000-4000-8000-000000000001';
const projectTarget = { machineId: 'm1', directory: '/repo' };
const trigger = { kind: 'schedule', enabled: true, schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: null } } as const;
const privateEvent = { kind: 'pluginEvent', enabled: true, eventRef: { pluginId: 'acme.monitor', localId: 'message' },
    sourceInstanceId: 'conversation:42', sourceContractVersion: 1, sourceConfig: { conversation: '42' },
    displayLabel: 'Private conversation', filter: null, maximumObservationAgeMs: null,
    observationTransport: { kind: 'socket', watcherMaterializationRef: {
        machineId: 'm1', pluginId: 'acme.monitor', materializationId: 'monitor-1',
    } } } as const satisfies AutomationTriggerDefinitionInput;
const set = WorkflowTriggerSetV1Schema.parse({ automationId: 'set-1', revision: 1, enabled: true, health: 'available', project: projectTarget,
    target: { kind: 'workflow', ref: definitionId }, triggers: [{ ...trigger, id: 't1', revision: 1, createdAt: 1, updatedAt: 1,
        nextRunAt: null, triggerDefinitionEnvelope: null }] });
const definition = createWorkflowDefinitionFixture({
    defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
    inputs: [{ name: 'name', valueType: 'string', required: false }],
});
let rows: AutomationDefinitionDetail[] = [];
let serverId: string;
let disposeLoader: (() => void) | undefined;
let listReply: (() => Promise<ReturnType<typeof AutomationDefinitionListResponseSchema.parse>>)| undefined;
let beforeWrite: (() => Promise<void>) | undefined;
/** The Home refuses this write as it does live (409 with a typed code). */
let refuseWrite: (() => Readonly<{ status: number; body: unknown }> | undefined) | undefined;
/** The Home saves this write, and its answer never reaches the App. */
let loseWriteAnswer = false;
const writes: Array<ReturnType<typeof AutomationDefinitionCreateRequestSchema.parse> | ReturnType<typeof AutomationDefinitionReconcileRequestSchema.parse>> = [];

// Only the Home's stored Automation rows/CAS are synthetic. The Action front door,
// registration, codecs, live-definition reader and hook acknowledgements run for real.
function seed(value: WorkflowTriggerSetV1) {
    const row = AutomationDefinitionDetailSchema.parse({ id: value.automationId, name: 'Workflow triggers', description: null,
        enabled: value.enabled, workflowDefinitionId: definitionId, scopeSessionId: null, targetType: null, existingSessionId: null,
        templateVersion: value.revision, lastRunAt: null, createdAt: 1, updatedAt: 1,
        assignments: [{ machineId: value.project?.machineId ?? projectTarget.machineId, enabled: true, priority: 0, updatedAt: 1 }],
        executionRecipe: AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ v: 2, templateVersion: value.revision,
            workflow: { t: 'plain', v: value.context ?? { workspace: { directory: projectTarget.directory }, executionTarget: { kind: 'session' } } },
            triggerEvidence: null }), triggers: value.triggers });
    rows = [row];
    installRow(row.id);
}
function listRows() {
    return AutomationDefinitionListResponseSchema.parse({ automations: rows.map(({ executionRecipe: _recipe, templateCiphertext: _template, ...row }) => ({
        ...row, triggers: row.triggers.map(({ triggerDefinitionEnvelope: _envelope, ...trigger }) => trigger),
    })), nextCursor: null });
}
function persistedTrigger(id: string, value: AutomationTriggerDefinitionInput, revision = 1, automationId = 'set-1'): AutomationDefinitionDetail['triggers'][number] {
    const base = { ...value, id: AutomationTriggerIdSchema.parse(id), revision, createdAt: 1, updatedAt: 1, triggerDefinitionEnvelope: null };
    if (value.kind === 'schedule') return AutomationTriggerDetailSchema.parse({ ...base, nextRunAt: null });
    if (value.kind === 'prComment' || value.kind === 'ciFailed') {
        const sourceSessionId = rows.find(row => row.id === automationId)?.scopeSessionId;
        if (!sourceSessionId) throw new Error('PR fixture requires its admitted lifetime Session');
        const envelope = 'triggerDefinitionEnvelope' in value ? value.triggerDefinitionEnvelope
            : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain', binding: {
                v: 1, automationId, triggerId: AutomationTriggerIdSchema.parse(id), triggerRevision: revision, triggerKind: value.kind,
            }, definition: { kind: value.kind, pullRequest: value.pullRequest } });
        return AutomationTriggerDetailSchema.parse({ id, kind: value.kind, enabled: value.enabled, revision,
            createdAt: 1, updatedAt: 1, sourceSessionId, triggerDefinitionEnvelope: JSON.stringify(envelope) });
    }
    if (value.kind === 'sessionLifecycle') return createWorkflowAutomationTriggerDetailFixture(automationId,
        { triggerId: AutomationTriggerIdSchema.parse(id), trigger: value }, revision);
    // The server boundary stores private Event input in its revision-bound envelope.
    if (value.kind === 'pluginEvent' && 'sourceInstanceId' in value && value.observationTransport.kind !== 'durablePush') {
        const sourceSelectorId = AutomationSourceSelectorIdV1Schema.parse('00000000-0000-4000-8000-000000000042');
        return AutomationTriggerDetailSchema.parse({ id, revision, enabled: value.enabled, createdAt: 1, updatedAt: 1,
            kind: value.kind, eventRef: value.eventRef, sourceSelectorId, sourceContractVersion: value.sourceContractVersion,
            observation: { kind: value.observationTransport.kind,
                watcher: { ...value.observationTransport.watcherMaterializationRef, machineInstallationId: 'observer-installation' } },
            sourceStatus: null, sourceCatalogStatus: null,
            triggerDefinitionEnvelope: JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
                binding: { v: 1, automationId, triggerId: AutomationTriggerIdSchema.parse(id), triggerRevision: revision,
                    triggerKind: value.kind, eventRef: value.eventRef, sourceSelectorId },
                definition: { v: 1, sourceInstanceId: value.sourceInstanceId, sourceConfig: value.sourceConfig,
                    displayLabel: value.displayLabel, filter: value.filter, maximumObservationAgeMs: value.maximumObservationAgeMs } })) });
    }
    throw new Error('Creation fixture supports schedules and Session lifecycle only');
}
function installRow(id: string) {
    const path = `/v3/automations/${id}`;
    home.answer(serverId, `GET ${path}`, { select: () => ({ body: rows.find(row => row.id === id) }) });
    home.answer(serverId, `PUT ${path}`, { select: async raw => {
        const input = AutomationDefinitionReconcileRequestSchema.parse(raw);
        writes.push(input);
        const current = rows.find(row => row.id === id);
        if (!current) return { status: 404, body: { error: 'not_found' } };
        if (input.expectedTemplateVersion !== current.templateVersion) return { status: 409, body: { error: 'template_version_conflict' } };
        if ([...input.triggers.filter(value => value.kind === 'existing'), ...input.removedTriggers]
            .some(value => current.triggers.find(trigger => trigger.id === value.triggerId)?.revision !== value.expectedRevision)) {
            return { status: 409, body: { error: 'trigger_revision_conflict' } };
        }
        const refusal = refuseWrite?.();
        if (refusal) return refusal;
        await beforeWrite?.();
        const row = AutomationDefinitionDetailSchema.parse({ ...current, name: input.name, description: input.description, enabled: input.enabled,
            workflowDefinitionId: input.workflowDefinitionId ?? current.workflowDefinitionId,
            executionRecipe: input.executionRecipe ?? current.executionRecipe, templateVersion: current.templateVersion + 1,
            assignments: input.assignments.map(value => ({ ...value, enabled: value.enabled ?? true, priority: value.priority ?? 0, updatedAt: 1 })),
            triggers: input.triggers.map(value => {
                if (value.kind === 'new') return persistedTrigger(value.triggerId, value.trigger, 1, id);
                const trigger = current.triggers.find(candidate => candidate.id === value.triggerId);
                if (!trigger) throw new Error('Missing retained trigger');
                const updated = value.trigger ? persistedTrigger(trigger.id,
                    { ...value.trigger, enabled: value.enabled ?? trigger.enabled }, trigger.revision + 1, id) : trigger;
                const revision = trigger.revision + (value.trigger || value.enabled !== undefined ? 1 : 0);
                // The plain HTTP writer rebinds retained private content when enablement changes its revision.
                let triggerDefinitionEnvelope = updated.triggerDefinitionEnvelope;
                if (!value.trigger && value.enabled !== undefined && triggerDefinitionEnvelope) {
                    const envelope = AutomationStoredContentEnvelopeV1Schema.parse(JSON.parse(triggerDefinitionEnvelope));
                    if (envelope.t !== 'plain') throw new Error('Expected the plain HTTP fixture');
                    const payload = AutomationTriggerDefinitionStoredPayloadV1Schema.parse(envelope.v);
                    triggerDefinitionEnvelope = JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
                        binding: { ...payload.binding, triggerRevision: revision }, definition: payload.definition }));
                }
                return { ...updated, ...(value.enabled === undefined ? {} : { enabled: value.enabled }),
                    revision, triggerDefinitionEnvelope };
            }) });
        rows = rows.map(value => value.id === id ? row : value);
        if (loseWriteAnswer) throw new TypeError('Failed to fetch');
        return { body: row };
    } });
}
function listRequests() { return home.requests.filter(request => request.path.split('?')[0] === '/v3/automations/query'); }
let channels: Awaited<ReturnType<typeof import('@/dev/testkit/harness/portableAccountPlugin').installPortableAccountPluginReleaseForTest>> | undefined;
async function seedChannels() {
    await channels?.dispose();
    const { PLUGIN_MANIFEST } = await import('@happier-dev/plugins-channels/manifest');
    const { activate } = await import('@happier-dev/plugins-channels/happier-plugin-ui/channels-account-runtime');
    const [{ normalizePluginAccountCollectionContractV1}, { PluginAccountCollectionContributionV1Schema}] = await Promise.all([import('@happier-dev/protocol/plugins/data/collectionsV1'), import('@happier-dev/protocol/plugins/data/collectionContributionV1')]);
    const contribution = PLUGIN_MANIFEST.contributes?.accountCollections?.find(entry => entry.id === 'channel-state');
    if (!contribution) throw new Error('Missing Channels producer contract');
    const contract = normalizePluginAccountCollectionContractV1({ pluginId: 'happier.channels',
        contribution: PluginAccountCollectionContributionV1Schema.parse(contribution) });
    home.answer(serverId, '/v1/plugins/data/contract', { body: { access: 'readOnly', contract } });
    home.answer(serverId, '/v1/plugins/data/query', { body: { rows: [], changeCursor: 1 } });
    home.answer(serverId, '/v1/plugins/data/get', { body: { row: null, absenceEpoch: 0 } });
    home.answer(serverId, '/v1/account/plugin-settings/happier.channels', { body: { status: 'absent' } });
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('Active Account required');
    const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
    channels = await installPortableAccountPluginReleaseForTest({ manifest: PLUGIN_MANIFEST, activate,
        accountLifetime: lifetime, publishProjection: true });
}
/** The explicit Session Machine is a remote process; its HTTP carrier stays below real admission. */
async function answerChannelsMachineMetadata() {
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
    const { SessionPullRequestWatchInputV1Schema, SessionPullRequestWatchReadResultV1Schema } = await import('@happier-dev/channels-protocol/v1');
    await answerExternalActionAccountForHome(home, serverId, {
        machineId: projectTarget.machineId, actionId: 'action.invoke', tokenEpoch: 0,
        execute(input) {
            const invocation = getActionSpec('action.invoke').inputSchema.parse(input);
            expect(invocation.action).toEqual({ pluginId: 'happier.channels', localId: 'session-pull-request-watch-v1' });
            const request = SessionPullRequestWatchInputV1Schema.parse(invocation.input);
            if (request.kind !== 'get') throw new Error('Expected a Session pull-request metadata read');
            return SessionPullRequestWatchReadResultV1Schema.parse({ kind: 'ready', sessionId: request.sessionId, bindings: [] });
        },
    });
}
const previousPlatform = Platform.OS;
function resetTriggerSets() {
    const state = storage.getState();
    if (!('resetWorkflowTriggerSets' in state) || typeof state.resetWorkflowTriggerSets !== 'function') throw new Error('Real trigger store reset required');
    state.resetWorkflowTriggerSets();
}
let previous = storage.getState();
let previousAppliedSnapshot = getAppliedActiveServerSnapshot();
let previousRuntimeAvailable = isAppliedActiveServerRuntimeAvailable();
beforeEach(async () => {
    await loadSyncSingletonForTests();
    previous = storage.getState();
    previousAppliedSnapshot = getAppliedActiveServerSnapshot();
    previousRuntimeAvailable = isAppliedActiveServerRuntimeAvailable();
    await home.reset();
    disposeLoader = await installRealActionExecutorModuleLoader();
    const homeProfileId = await home.addHome({ name: 'Trigger history', serverUrl: `https://trigger-history-${crypto.randomUUID()}.test`,
        accountId: 'account-a', currentAccount: true, serverIdentityId: `srv_trigger-history-${crypto.randomUUID()}` });
    serverId = (await import('@/sync/domains/server/serverProfiles')).resolveServerProfileScopeIdForIdentifier(homeProfileId);
    home.answer(serverId, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
    // Restore Sync through the real census so the Session's Machine has answered scoped presence.
    home.answer(serverId, '/v1/machines', { select: () => ({ body: [createPlainMachineRowFixture({
        id: projectTarget.machineId, accountId: 'account-a',
        machine: createMachineFixture({ id: projectTarget.machineId, accessClass: 'full' }),
    })] }) });
    // Trigger custody resolves the selected Machine's current Account access at HTTP admission.
    home.answer(serverId, `/v1/machines/${projectTarget.machineId}`, {
        body: { machine: createPlainMachineRowFixture({ id: projectTarget.machineId, accountId: 'account-a',
            machine: createMachineFixture({ id: projectTarget.machineId, accessClass: 'full' }) }) },
    });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
    storage.setState({ profileScope: { serverId, accountId: 'account-a' }, settingsScope: { serverId, accountId: 'account-a' },
        sessions: { 'session-a': createSessionFixture({ id: 'session-a', serverId, active: false, metadata: {
            machineId: projectTarget.machineId, path: projectTarget.directory, host: 'test', homeDir: '/home/test' } }) } });
    home.answer(serverId, '/v2/sessions/session-a', { select: () => {
        const session = storage.getState().sessions['session-a'];
        return session ? { body: createPlainSessionByIdResponseFixture(session) }
            : { status: 404, body: { error: 'session_not_found' } };
    } });
    resetTriggerSets();
    rows = [];
    writes.length = 0;
    listReply = undefined;
    beforeWrite = undefined;
    refuseWrite = undefined;
    loseWriteAnswer = false;
    home.answer(serverId, 'GET /v3/automations', { select: async () => ({ body: await listReply?.() ?? listRows() }) });
    home.answer(serverId, 'POST /v3/automations', { select: async raw => {
        const input = AutomationDefinitionCreateRequestSchema.parse(raw);
        writes.push(input);
        const refusal = refuseWrite?.();
        if (refusal) return refusal;
        await beforeWrite?.();
        const row = AutomationDefinitionDetailSchema.parse({ id: input.automationId, name: input.name, description: input.description ?? null,
            enabled: input.enabled, workflowDefinitionId: input.workflowDefinitionId ?? null, scopeSessionId: input.scopeSessionId ?? null,
            targetType: null, existingSessionId: null, templateVersion: 1, lastRunAt: null, createdAt: 1, updatedAt: 1,
            executionRecipe: input.executionRecipe, assignments: input.assignments?.map(value => ({ ...value,
                enabled: value.enabled ?? true, priority: value.priority ?? 0, updatedAt: 1 })) ?? [],
            triggers: input.triggers.map(value => persistedTrigger(value.triggerId, value.trigger, 1, input.automationId)) });
        rows = [...rows, row];
        installRow(row.id);
        if (loseWriteAnswer) throw new TypeError('Failed to fetch');
        return { body: row };
    } });
    await home.artifacts(serverId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({ id: definitionId,
        dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        header: encodePlainArtifactStoredContent(WorkflowDefinitionArtifactHeaderV1Schema.parse({ kind: 'workflow-definition.v1', definitionId,
            revision: { headerVersion: 1, bodyVersion: 1 }, metadata: { title: 'History' }, previewSteps: [] })),
        body: encodePlainArtifactStoredContent({ body: JSON.stringify(WorkflowDefinitionArtifactBodyV1Schema.parse({ kind: 'workflow-definition.v1', definition })) }),
    }) });
    await seedChannels();
});
afterEach(async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: previousPlatform });
    await standardCleanup();
    await channels?.dispose(); channels = undefined;
    resetTriggerSets();
    (await import('../library/workflowLibraryReads')).resetWorkflowLibraryReadsForTests();
    await home.reset();
    disposeLoader?.();
    storage.setState(previous);
    publishAppliedActiveServerSnapshot(previousAppliedSnapshot, previousRuntimeAvailable);
});

describe('workflow trigger editing lifetime', () => {
    it('opens the owning Environment controller from a read-only Workflow assignment', async () => {
        const { WorkflowTriggerSection } = await import('./WorkflowTriggerSection');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { deploymentEnvironmentRoute } = await import('@/components/projects/deployments/deploymentNavigation');
        const { createDeploymentEnvironmentHeaderV1 } = await import('@happier-dev/protocol/testing/deploymentHeaderFixturesV1');
        const { buildDeploymentAccountChangeV1 } = await import('@happier-dev/protocol/deployments/deploymentReceiptEventsV1');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const environment = { serverId, projectSourceId: 'production-source', environmentId: 'production-environment' };
        let record = createDeploymentEnvironmentHeaderV1({
            id: environment.environmentId, serverId, projectSourceId: environment.projectSourceId,
            controllerMachineId: 'environment-controller', contentRedacted: true,
        });
        home.answer(serverId, `/v1/deployments/environments/${environment.environmentId}`,
            { select: () => ({ body: { ok: true, environment: record, targetLinks: [] } }) });
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Workflow test requires an admitted Account');
        workflowRoute.push.mockClear();
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, deploymentEnvironment: environment }));
        function Editor() {
            const editor = useWorkflowTriggerEditing({ definitionId, sourceKey: 'environment-controller', projectTarget,
                accountLifetime: lifetime });
            return <WorkflowTriggerSection testIDPrefix="deployed" set={editor.set} draft={editor.draft}
                accountLifetime={lifetime} onChangeDraft={editor.setDraft} status={editor.status} onRetry={editor.retry}
                stepsUnsaved={false} whereTarget={projectTarget} whereSummary="/repo" inputs={[]} />;
        }
        const screen = await renderScreen(<Editor />);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('deployed-trigger-runs-on-change-controller')).not.toBeNull());
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('environment-controller'));
            expect(screen.findByTestId('deployed-trigger-runs-on-use-same')).toBeNull();
            await screen.pressByTestIdAsync('deployed-trigger-runs-on-change-controller');
            expect(workflowRoute.push).toHaveBeenLastCalledWith(deploymentEnvironmentRoute({
                ...environment, tab: 'settings', section: 'controller',
            }));
            await act(async () => {
                record = { ...record, revision: 2, controllerMachineId: 'replacement-controller' };
                const change = buildDeploymentAccountChangeV1({
                    projectSourceId: environment.projectSourceId, environmentId: environment.environmentId, revision: record.revision,
                });
                publishHomeAccountChange(serverId, [change.entityId], { changeKinds: ['account'], workflowTriggersAffect: false });
            });
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('replacement-controller'));
            expect(writes).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it('keeps an explicit Cron draft through a presentation remount, saves its expression and reopens it', async () => {
        const { WorkflowTriggerSection } = await import('./WorkflowTriggerSection');
        seed(WorkflowTriggerSetV1Schema.parse({ ...set, triggers: [{ ...set.triggers[0],
            schedule: { ...trigger.schedule, scheduleExpr: '0 9 * * 1' } }] }));
        let editor!: ReturnType<typeof useWorkflowTriggerEditing>;
        function Editor({ shown = true }: { shown?: boolean }) {
            editor = useWorkflowTriggerEditing({ definitionId, sourceKey: 'cron-mode', projectTarget });
            return shown ? <WorkflowTriggerSection {...editor} testIDPrefix="cron-mode" draft={editor.draft}
                onChangeDraft={editor.setDraft} onRetry={editor.retry} whereTarget={projectTarget} whereSummary="/repo"
                inputs={[]} incomplete={{ state: editor.incomplete, onChange: editor.updateIncomplete }} /> : null;
        }
        const screen = await renderScreen(<Editor />);
        const repeat = () => screen.findAll(node =>
            typeof node.props.testID === 'string' && node.props.testID.endsWith('-repeat') && typeof node.props.onSelect === 'function'
            || typeof node.props.testIDPrefix === 'string' && node.props.testIDPrefix.endsWith('-repeat') && typeof node.props.onSelectTab === 'function')[0];
        const selected = () => repeat()?.props.selectedId ?? repeat()?.props.activeTabId;
        const expressionField = () => screen.findAll(node => typeof node.type === 'string'
            && node.props.accessibilityLabel === 'workflows.triggers.popover.expression'
            && typeof node.props.onChangeText === 'function')[0] ?? null;
        try {
            await waitForHomeGovernance(() => expect(selected()).toBe('weekly'));
            const original = editor.captureSnapshot();
            await act(async () => { const control = repeat()!; (control.props.onSelect ?? control.props.onSelectTab)('custom'); });
            expect(selected()).toBe('custom');
            expect(expressionField()).not.toBeNull();
            expect(editor.complete).toBe(true);
            await screen.update(<Editor shown={false} />);
            await screen.update(<Editor />);
            expect(selected()).toBe('custom');
            const expression = '0 9 1,15 * *';
            await act(async () => { expressionField()!.props.onChangeText(expression); });
            await act(async () => { expressionField()!.props.onBlur(); });
            expect(selected()).toBe('custom');
            expect(editor.complete).toBe(true);
            const edited = editor.captureSnapshot();
            // Undo and Redo restore the semantic schedule, including its displayed mode.
            await act(async () => { editor.restoreSnapshot(original); });
            expect(selected()).toBe('weekly');
            expect(expressionField()).toBeNull();
            await act(async () => { editor.restoreSnapshot(edited); });
            expect(selected()).toBe('custom');
            expect(expressionField()?.props.value).toBe(expression);
            // Discard uses the same restoration boundary and must drop an explicit Cron choice.
            await act(async () => { editor.restoreSnapshot(original); });
            expect(selected()).toBe('weekly');
            await act(async () => { editor.restoreSnapshot(edited); });
            await act(async () => { expect(await editor.save(definitionId, () => true)).toBe('saved'); });
            expect(rows[0]?.triggers[0]).toMatchObject({ kind: 'schedule', schedule: { scheduleExpr: expression } });
            // A fresh editor has no explicit mode choice: the saved non-simple expression selects Cron.
            await screen.update(<></>);
            await screen.update(<Editor />);
            await waitForHomeGovernance(() => expect(selected()).toBe('custom'));
            expect(expressionField()?.props.value).toBe(expression);
        } finally { await screen.unmount(); }
    });
    it('keeps intended Event membership unknown until a saved workflow read settles', async () => {
        const held = createDeferred<void>();
        home.answer(serverId, 'POST /v3/automations/query', { select: async input => {
            await held.promise;
            return { body: selectWorkflowAutomationDetailsFixture(rows, input) };
        } });
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'pending-event-membership', projectTarget }));
        try {
            expect(hook.getCurrent().status).toBe('loading');
            expect(hook.getCurrent().triggerEvents).toBeUndefined();
            expect(hook.getCurrent().intendedTriggers).toBeUndefined();
            await act(async () => { held.resolve(); });
            await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
            expect(hook.getCurrent().triggerEvents).toEqual([]);
            expect(hook.getCurrent().intendedTriggers).toEqual([]);
        } finally {
            held.resolve();
            await hook.unmount();
        }
    });

    it('says an unfinished trigger\'s values need setting up only when that kind of trigger gives values', async () => {
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId: null, sourceKey: 'values-need-setup', projectTarget }));
        try {
            const unfinished = async (when: TriggerWhenValue) => {
                await act(async () => hook.getCurrent().updateIncomplete(() => ({ pending: [{ clientId: 'unfinished', when }], edits: {} })));
                return hook.getCurrent().valuesNeedSetup;
            };
            expect(hook.getCurrent().valuesNeedSetup).toBe(false);
            expect(await unfinished({ kind: 'pluginEvent', value: null, eventRef: privateEvent.eventRef })).toBe(true);
            expect(await unfinished({ kind: 'action', phase: 'before', actionIds: [], mode: 'wait' })).toBe(true);
            expect(await unfinished({ kind: 'schedule', schedule: null, expression: '', timezone: null })).toBe(false);
            await act(async () => hook.getCurrent().updateIncomplete(() => ({ pending: [], edits: { saved: { kind: 'pluginEvent', value: null } } })));
            expect(hook.getCurrent().valuesNeedSetup).toBe(true);
            await act(async () => hook.getCurrent().updateIncomplete(() => ({ pending: [], edits: {} })));
            expect(hook.getCurrent().valuesNeedSetup).toBe(false);
        } finally { await hook.unmount(); }
    });

    it('projects declared Event fields once per editor read and follows unsaved trigger membership through history', async () => {
        const payloadSchema = { type: 'object', properties: { title: { type: 'string', title: 'Title' } }, additionalProperties: false } as const;
        const savedId = AutomationTriggerIdSchema.parse('declared-event');
        seed(WorkflowTriggerSetV1Schema.parse({ ...set, triggers: [{ ...persistedTrigger(savedId, { ...privateEvent, enabled: false }), payloadSchema }] }));
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'declared-events', projectTarget }));
        await flushHookEffects();
        expect(hook.getCurrent().triggerEvents).toEqual([{ event: privateEvent.eventRef, payloadSchema }]);
        expect(hook.getCurrent().intendedTriggers).toMatchObject([{ kind: 'pluginEvent', automationId: set.automationId,
            triggerId: savedId, eventRef: privateEvent.eventRef }]);
        const reads = listRequests().length;
        const before = hook.getCurrent().captureSnapshot();
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'remove', triggerId: savedId })));
        expect(hook.getCurrent().triggerEvents).toEqual([]);
        await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().triggerEvents).toEqual([{ event: privateEvent.eventRef, payloadSchema }]);
        const newEvent = { ...privateEvent, eventRef: { ...privateEvent.eventRef, localId: 'created' } };
        await act(async () => {
            const next = commitWorkflowTriggerWhen({ draft: hook.getCurrent().draft, row: { kind: 'new', clientId: 'created' },
                when: { kind: 'pluginEvent', value: newEvent, payloadSchema }, enabled: true });
            if (!next) throw new Error('Expected the completed Event to join the draft');
            hook.getCurrent().setDraft(next);
        });
        const added = hook.getCurrent().captureSnapshot();
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'discardAdd', clientId: 'created' })));
        await act(async () => { await hook.getCurrent().restoreSnapshot(WorkflowDraftTriggerSnapshotV1Schema.parse(added)); });
        expect(hook.getCurrent().triggerEvents).toEqual([{ event: privateEvent.eventRef, payloadSchema }, { event: newEvent.eventRef, payloadSchema }]);
        expect(hook.getCurrent().intendedTriggers).toMatchObject([{ kind: 'pluginEvent', triggerId: savedId },
            { kind: 'pluginEvent', eventRef: newEvent.eventRef, observationTransport: newEvent.observationTransport }]);
        expect(listRequests()).toHaveLength(reads);
    });

    it('restores a demand-loaded private Event value through Undo and Redo before and after Save', async () => {
        const original = { ...privateEvent, maximumObservationAgeMs: 120_000 };
        const savedId = AutomationTriggerIdSchema.parse('saved-private-event');
        seed(WorkflowTriggerSetV1Schema.parse({ ...set, triggers: [persistedTrigger(savedId, original)] }));
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'private-loaded-history', projectTarget }));
        await flushHookEffects();
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: null }]);
        // The Event editor already read this private input before the person changes it.
        const before = hook.getCurrent().captureSnapshot(undefined, { triggerId: savedId, revision: 1, trigger: original });
        expect(before.rows).toMatchObject([{ trigger: original }]);
        expect(hook.getCurrent().dirty).toBe(false);
        const changed = { ...original, maximumObservationAgeMs: 120_001 };
        const { enabled: _enabled, ...changedDefinition } = changed;
        const next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'update', triggerId: savedId, trigger: changedDefinition });
        const after = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        await act(async () => { hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: original }]);
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { hook.getCurrent().restoreSnapshot(after); });
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: changed }]);
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(hook.getCurrent().dirty).toBe(false);
        expect(hook.getCurrent().captureSnapshot(undefined, { triggerId: savedId, revision: 1, trigger: original }).rows)
            .toMatchObject([{ trigger: changed }]);
        await act(async () => { hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: original }]);
        expect(hook.getCurrent().draft.updates[savedId]?.trigger).toMatchObject({ maximumObservationAgeMs: 120_000 });
        expect(hook.getCurrent().dirty).toBe(true);
        await act(async () => { hook.getCurrent().restoreSnapshot(WorkflowDraftTriggerSnapshotV1Schema.parse(after)); });
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: changed }]);
        expect(hook.getCurrent().dirty).toBe(false);
        expect(writes).toHaveLength(1);
    });

    it('settles a private Event Save and preserves Undo/Redo before and after acknowledgement', async () => {
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'private-save', projectTarget }));
        const before = hook.getCurrent().captureSnapshot();
        const next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'private-event', trigger: privateEvent });
        const after = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        await act(async () => { hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { hook.getCurrent().restoreSnapshot(after); });
        expect(hook.getCurrent().draft.adds).toMatchObject([{ trigger: privateEvent }]);
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(rows[0]?.triggers).toMatchObject([{ kind: 'pluginEvent' }]);
        expect(hook.getCurrent().dirty).toBe(false);
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: privateEvent }]);
        await act(async () => { hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().draft.removes).toEqual([rows[0]!.triggers[0]!.id]);
        // Agent history uses the strict wire snapshot, without editor-only acknowledgement state.
        await act(async () => { hook.getCurrent().restoreSnapshot(WorkflowDraftTriggerSnapshotV1Schema.parse(after)); });
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(writes).toHaveLength(1);
    });

    it('keeps a newer private Event edit during Save and rebases history after its later Save', async () => {
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'private-newer', projectTarget }));
        const next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'private-event', trigger: privateEvent });
        const original = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
        await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
        const changed = { ...privateEvent, maximumObservationAgeMs: 60_000 };
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'add', clientId: 'private-event', trigger: changed })));
        await act(async () => { deferred.resolve(); expect(await saving).toBe('saved'); });
        const savedId = rows[0]!.triggers[0]!.id;
        const { enabled: _enabled, ...changedDefinition } = changed;
        expect(hook.getCurrent().draft.updates).toEqual({ [savedId]: { trigger: changedDefinition } });
        expect(hook.getCurrent().dirty).toBe(true);
        const changedSnapshot = hook.getCurrent().captureSnapshot();
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { hook.getCurrent().restoreSnapshot(original); });
        const { enabled: _originalEnabled, ...originalDefinition } = privateEvent;
        expect(hook.getCurrent().draft.updates).toEqual({ [savedId]: { trigger: originalDefinition } });
        await act(async () => { hook.getCurrent().restoreSnapshot(changedSnapshot); });
        expect(hook.getCurrent().dirty).toBe(false);
        expect(writes).toHaveLength(2);
    });

    it('retries only the unacknowledged private Event after a partial Save', async () => {
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'private-retry', projectTarget }));
        await act(async () => {
            let next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'first', trigger: privateEvent });
            next = editWorkflowTriggerDraft(next, { kind: 'add', clientId: 'second', trigger: { ...privateEvent,
                eventRef: { ...privateEvent.eventRef, localId: 'reaction' } } });
            hook.getCurrent().setDraft(next);
        });
        // F11 (WF-ACCEPT-1118): the failed Save says why, through the workflow problem owner, not a bare "not updated".
        refuseWrite = () => writes.length === 2 ? { status: 409, body: { error: 'invalid_request', code: 'target_unavailable' } } : undefined;
        await act(async () => {
            const outcome = await hook.getCurrent().save(definitionId, () => true);
            expect(outcome).toMatchObject({ kind: 'failed' });
            // The status line carries the problem owner's cause, never the bare "Triggers not updated".
            const message = typeof outcome === 'object' ? outcome.message : '';
            expect(message).toContain('someTriggersSaved');
            expect(message).toContain('trigger=');
            expect(message).toMatch(/cause=workflows\.[a-zA-Z.]+/);
        });
        expect(hook.getCurrent().draft.adds.map(add => add.clientId)).toEqual(['second']);
        expect(hook.getCurrent().draft.updates).toEqual({});
        refuseWrite = undefined;
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(hook.getCurrent().dirty).toBe(false);
        expect(rows[0]?.triggers).toHaveLength(2);
        expect(writes).toHaveLength(3);
    });

    describe.each([['first', false], ['further', true]] as const)('when the answer to saving a %s trigger is lost', (_which, seeded) => {
        const added = { ...trigger, schedule: { ...trigger.schedule, scheduleExpr: '51 23 * * *' } };
        const edited = { ...trigger, schedule: { ...trigger.schedule, scheduleExpr: '30 7 * * *' } };
        const times = () => rows.flatMap(row => row.triggers.map(row => row.kind === 'schedule' && row.schedule.kind === 'cron' ? row.schedule.scheduleExpr : null));
        const kept = seeded ? ['0 9 * * *'] : [];
        async function saveUnanswered() {
            if (seeded) seed(set);
            const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'lost-answer', projectTarget }));
            await vi.waitFor(() => expect(hook.getCurrent().status).toBe('ready'));
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'add', clientId: 'late', trigger: added })));
            loseWriteAnswer = true;
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toMatchObject({ kind: 'failed' }); });
            loseWriteAnswer = false;
            expect(times()).toEqual([...kept, '51 23 * * *']);
            return hook;
        }

        it('saves it once when the person tries again', async () => {
            const hook = await saveUnanswered();
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(times()).toEqual([...kept, '51 23 * * *']);
            expect(hook.getCurrent().dirty).toBe(false);
        });

        it('saves the time the person chose in the meantime on that same trigger', async () => {
            const hook = await saveUnanswered();
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'add', clientId: 'late', trigger: edited })));
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(times()).toEqual([...kept, '30 7 * * *']);
            expect(hook.getCurrent().dirty).toBe(false);
        });

        it('shows it once, as saved, when the next read brings it', async () => {
            const hook = await saveUnanswered();
            await act(async () => { hook.getCurrent().retry(); });
            await vi.waitFor(() => expect(hook.getCurrent().set?.triggers).toHaveLength(kept.length + 1));
            expect(hook.getCurrent().draft.adds).toEqual([]);
            expect(hook.getCurrent().dirty).toBe(false);
            expect(hook.getCurrent().captureSnapshot().rows).toHaveLength(kept.length + 1);
        });
    });

    it('settles an enabled-only private Event Save without recreating its accepted private edit', async () => {
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'private-enabled', projectTarget }));
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'add', clientId: 'private-event', trigger: privateEvent })));
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        const enabled = hook.getCurrent().captureSnapshot();
        const savedId = rows[0]!.triggers[0]!.id;
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'update', triggerId: savedId, enabled: false })));
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(hook.getCurrent().dirty).toBe(false);
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ trigger: { ...privateEvent, enabled: false } }]);
        await act(async () => { hook.getCurrent().restoreSnapshot(enabled); });
        expect(hook.getCurrent().draft.updates).toEqual({ [savedId]: { enabled: true } });
        expect(writes).toHaveLength(2);
    });

    it('saves an Account Event beside a Session CI rule for the same Workflow', async () => {
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, scopeSessionId: 'session-a' }));
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, triggers: [persistedTrigger('t1', {
            kind: 'ciFailed', enabled: true, pullRequest: { repository: 'acme/widgets', number: 7 },
        }, 1, row.id)] }));
        const [sessionBefore] = rows;
        const accountEditor = () => useWorkflowTriggerEditing({ definitionId, sourceKey: 'saved-account', projectTarget });
        const hook = await renderHook(accountEditor);
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'add', clientId: 'private-event', trigger: privateEvent })));
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(rows.find(row => row.scopeSessionId === 'session-a')).toEqual(sessionBefore);
        expect(rows.filter(row => row.scopeSessionId === null)).toMatchObject([{
            workflowDefinitionId: definitionId, triggers: [{ kind: 'pluginEvent', eventRef: privateEvent.eventRef }],
        }]);
        expect(writes).toHaveLength(1);
        await hook.unmount();
        const reopened = await renderHook(accountEditor);
        await waitForHomeGovernance(() => expect(reopened.getCurrent().set).toMatchObject({
            scopeSessionId: null, triggers: [{ kind: 'pluginEvent', eventRef: privateEvent.eventRef }],
        }));
        await reopened.unmount();
    });

    describe('Account and Session sets for one Workflow', () => {
        /** A Session-lifetime set for the same Workflow, as the Home stores it beside the Account set. */
        function addSessionSet(id: string, sessionId: string) {
            const row = AutomationDefinitionDetailSchema.parse({ ...rows[0], id, scopeSessionId: sessionId,
                triggers: [persistedTrigger(`${id}-t`, trigger, 1, id)] });
            rows = [...rows, row];
            installRow(id);
            return row;
        }
        const editorFor = (sourceKey: string, sessionId?: string) => useWorkflowTriggerEditing({ definitionId, sourceKey, projectTarget,
            ...(sessionId === undefined ? {} : { lifetimeSession: { sessionId } }) });
        const add = (clientId: string) => ({ kind: 'add', clientId, trigger: { ...trigger, schedule: { ...trigger.schedule, scheduleExpr: '0 10 * * *' } } }) as const;

        it('adds a Session rule in its own Session set when an Account set exists', async () => {
            seed(set);
            const [accountBefore] = rows;
            const hook = await renderHook(() => editorFor('session-add', 'session-a'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
            expect(hook.getCurrent().set).toBeNull();
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, add('rule'))));
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(rows.find(row => row.id === set.automationId)).toEqual(accountBefore);
            expect(rows.filter(row => row.scopeSessionId === 'session-a')).toMatchObject([{ triggers: [{ kind: 'schedule' }] }]);
        });

        it('edits the Account trigger without touching the Session set', async () => {
            seed(set);
            const sessionBefore = addSessionSet('set-session-a', 'session-a');
            const hook = await renderHook(() => editorFor('account-edit'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().set?.automationId).toBe(set.automationId));
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'update', triggerId: AutomationTriggerIdSchema.parse('t1'), enabled: false })));
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(rows.find(row => row.id === set.automationId)?.triggers).toMatchObject([{ id: 't1', enabled: false }]);
            expect(rows.find(row => row.id === sessionBefore.id)).toEqual(sessionBefore);
        });

        it('removes the Account trigger and leaves the Session set', async () => {
            seed(set);
            const sessionBefore = addSessionSet('set-session-a', 'session-a');
            const hook = await renderHook(() => editorFor('account-remove'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().set?.automationId).toBe(set.automationId));
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'remove', triggerId: AutomationTriggerIdSchema.parse('t1') })));
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(rows.find(row => row.id === set.automationId)?.triggers ?? []).toEqual([]);
            expect(rows.find(row => row.id === sessionBefore.id)).toEqual(sessionBefore);
        });

        it('keeps two Sessions on their own sets for one Workflow', async () => {
            seed(set);
            const sessionA = addSessionSet('set-session-a', 'session-a');
            const sessionB = addSessionSet('set-session-b', 'session-b');
            storage.setState({ sessions: { ...storage.getState().sessions, 'session-b': createSessionFixture({ id: 'session-b', serverId, active: false, metadata: {
                machineId: projectTarget.machineId, path: projectTarget.directory, host: 'test', homeDir: '/home/test' } }) } });
            home.answer(serverId, '/v2/sessions/session-b', { select: () => ({ body: createPlainSessionByIdResponseFixture(storage.getState().sessions['session-b']!) }) });
            const hook = await renderHook(() => editorFor('session-b-edit', 'session-b'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().set?.automationId).toBe('set-session-b'));
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'update', triggerId: AutomationTriggerIdSchema.parse('set-session-b-t'), enabled: false })));
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(rows.find(row => row.id === 'set-session-b')?.triggers).toMatchObject([{ enabled: false }]);
            expect(rows.find(row => row.id === sessionA.id)).toEqual(sessionA);
            expect(rows.find(row => row.id === set.automationId)?.triggers).toMatchObject([{ id: 't1', enabled: true }]);
            expect(sessionB.scopeSessionId).toBe('session-b');
        });
    });

    it('shows a disabled schedule in the summary until its draft is switched back on', async () => {
        const { formatTriggerSetSummary } = await import('./formatTriggerSummary');
        seed(set);
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'schedule-summary', projectTarget }));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const active = hook.getCurrent().summary;
        const toggle = (enabled: boolean) => act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'update', triggerId: AutomationTriggerIdSchema.parse('t1'), enabled })));
        await toggle(false);
        expect(hook.getCurrent().summary).toBe(formatTriggerSetSummary([{ ...trigger, enabled: false }]));
        await toggle(true);
        expect(hook.getCurrent().summary).toBe(active);
    });

    it.each(['add', 'update'] as const)('acknowledges an accepted %s even when subsequent Workflow reads fail', async operation => {
        if (operation === 'update') seed(set);
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'save-ack', projectTarget }));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            operation === 'add' ? { kind: 'add', clientId: 'accepted-trigger', trigger }
                : { kind: 'update', triggerId: AutomationTriggerIdSchema.parse('t1'), enabled: false })));
        beforeWrite = async () => {
            home.answer(serverId, `GET /v1/artifacts/${definitionId}`, { status: 503, body: { error: 'unavailable' } });
        };
        await act(async () => expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'));
        expect(hook.getCurrent().dirty).toBe(false);
        expect(hook.getCurrent().captureSnapshot().rows).toMatchObject([{ enabled: operation === 'add' }]);
        expect(rows[0]?.triggers).toMatchObject([{ enabled: operation === 'add' }]);
        await act(async () => expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'));
        expect(writes).toHaveLength(1);
    });
    it('lets a one-time start switched on elsewhere past its time stand, and asks for a new time only when it is changed here', async () => {
        const scheduledAt = Date.now() - 60_000;
        seed(WorkflowTriggerSetV1Schema.parse({ ...set, triggers: [{ ...set.triggers[0], schedule: { kind: 'once', scheduledAt },
            nextRunAt: null, remainingOccurrences: 1 }] }));
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, definition, name: 'Workflow triggers', projectTarget }));
        await waitForHomeGovernance(() => expect(hook.getCurrent().set?.triggers).toHaveLength(1));
        expect(hook.getCurrent().hasExpiredOnceTime()).toBe(false);
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'add', clientId: 'late', trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'once', scheduledAt } } })));
        expect(hook.getCurrent().hasExpiredOnceTime()).toBe(true);
        await hook.unmount();
    });

    it('does not reopen private trigger definitions for unrelated planned Home arrivals', async () => {
        seed(set);
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const { planSyncActionsFromChanges } = await import('@/sync/runtime/orchestration/changesPlanner');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the real Account lifetime');
        const hook = await renderHook(() => useWorkflowTriggerSets({ scope: 'account_all' }, lifetime));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const detailReads = () => listRequests().length;
        const initialReads = detailReads();
        expect(initialReads).toBe(1);
        for (let index = 0; index < 12; index++) {
            const changes = [{ cursor: index + 1, kind: 'machine' as const, entityId: `machine-${index}`, changedAt: index + 1, hint: null }];
            const planned = planSyncActionsFromChanges(changes);
            await act(async () => publishHomeAccountChange(serverId, changes.map(change => change.entityId), {
                feedPageConsumed: true, changeKinds: changes.map(change => change.kind),
                accountSettingsAffects: planned.invalidate.settings, profileCatalogAffects: false,
            }));
            await flushHookEffects();
        }
        expect(detailReads() - initialReads).toBe(0);
        expect(hook.getCurrent().sets.map(value => value.automationId)).toEqual([set.automationId]);
        await act(async () => publishHomeAccountChange(serverId, undefined, { source: 'connected' }));
        await waitForHomeGovernance(() => expect(detailReads()).toBe(initialReads + 1));
        await hook.unmount();
    });

    it('re-reads once when the active Home recovers, only while its own last read failed', async () => {
        seed(set);
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const { useActiveHomeSettling } = await import('@/components/navigation/connectionStatus/HomeReachabilityGate');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the real Account lifetime');
        const hook = await renderHook(() => useWorkflowTriggerSets({ scope: 'account_all' }, lifetime));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        // The Home summary reads connected, so only the applied runtime's availability decides settling.
        await act(async () => storage.setState({ endpointStatus: 'online', endpointReason: null, socketStatus: 'connected',
            machineListStatusByServerId: { [serverId]: 'idle' } }));
        const settling = await renderHook(() => useActiveHomeSettling());
        await waitForHomeGovernance(() => expect(settling.getCurrent()).toBe(false));
        const reads = () => listRequests().length;
        // The Home summary reads "reconnecting" while its socket is down; the applied runtime stays available
        // (an unavailable runtime retires the Account lifetime, which re-reads by itself).
        const settle = async (answered: boolean) => {
            await act(async () => storage.setState(answered
                ? { endpointStatus: 'online', endpointReason: null, socketStatus: 'connected', machineListStatusByServerId: { [serverId]: 'idle' } }
                : { endpointStatus: 'connecting', endpointReason: 'server_restarting', socketStatus: 'disconnected' }));
            await waitForHomeGovernance(() => expect(settling.getCurrent()).toBe(!answered));
        };

        // A Home that reconnects while the last read is current costs no read.
        const currentReads = reads();
        await settle(false);
        await settle(true);
        await flushHookEffects();
        expect(reads()).toBe(currentReads);

        // A read that failed is read once more when the Home answers again.
        listReply = () => Promise.reject(new Error('home_unavailable'));
        await act(async () => publishHomeAccountChange(serverId));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('failed'));
        await settle(false);
        const failedReads = reads();
        listReply = undefined;
        await settle(true);
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        expect(reads()).toBe(failedReads + 1);
        await settling.unmount();
        await hook.unmount();
    });

    it('keeps an addressed saved workflow trigger acknowledgement visible without a socket wake', async () => {
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the real Account lifetime');
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'saved', projectTarget,
            accountLifetime: lifetime }));
        expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
        await act(async () => { hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            { kind: 'add', clientId: 'new-trigger', trigger })); });
        await act(async () => {
            const outcome = await hook.getCurrent().save(definitionId, () => true);
            expect(outcome).toBe('saved');
        });
        const acknowledged = hook.getCurrent().captureSnapshot();
        expect(acknowledged.rows).toMatchObject([{ identity: { clientId: 'new-trigger', triggerId: expect.any(String) }, trigger }]);
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { hook.getCurrent().restoreSnapshot({ ...acknowledged, rows: [] }); });
        expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
        await act(async () => { hook.getCurrent().restoreSnapshot(acknowledged); });
        expect(hook.getCurrent().captureSnapshot()).toEqual(acknowledged);
        expect(hook.getCurrent().dirty).toBe(false);
        expect(writes).toHaveLength(1);
        await act(async () => { await home.switchAccount(serverId, 'account-b'); });
        expect(lifetime.isCurrent()).toBe(false);
        expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('stale'); });
        expect(writes).toHaveLength(1);
    });
    it.each([
        { unfocusedBeforeSave: false, delayedRead: false },
        { unfocusedBeforeSave: true, delayedRead: false },
        { unfocusedBeforeSave: true, delayedRead: true },
        { unfocusedBeforeSave: false, delayedRead: true },
    ])('retains an acknowledged trigger across an addressed Home focus change (unfocused: $unfocusedBeforeSave, delayed read: $delayedRead)', async ({ unfocusedBeforeSave, delayedRead }) => {
        const otherServerId = await home.addHome({ name: 'Other triggers', serverUrl: 'https://acknowledged-trigger-other-home.test',
            accountId: 'account-b', active: false });
        const { setActiveServerId } = await import('@/sync/domains/server/serverProfiles');
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const { listWorkflowTriggerSets } = await import('@/sync/domains/workflows/workflowTriggerActions');
        const hook = await renderHook(() => {
            const { binding } = useServerCredentialAccountScopeBinding(serverId);
            return { binding, ...useWorkflowTriggerEditing({ definitionId, sourceKey: 'saved', projectTarget,
                accountLifetime: binding ?? null }) };
        });
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const binding = hook.getCurrent().binding;
        if (!binding) throw new Error('Expected the real addressed Account binding');
        const focusOtherHome = async () => {
            await act(async () => {
                await setActiveServerId(otherServerId, { scope: 'tab' });
                publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
                storage.setState({ profileScope: { serverId: otherServerId, accountId: 'account-b' },
                    settingsScope: { serverId: otherServerId, accountId: 'account-b' } });
                resetTriggerSets();
                storage.getState().upsertWorkflowTriggerSet({ set: { ...set, automationId: 'other-account-set' },
                    queryKey: `workflow:${definitionId}` });
            });
        };
        if (unfocusedBeforeSave) await focusOtherHome();
        const releaseWrite = createDeferred<void>();
        const pendingRead = createDeferred<void>();
        const releaseOldList = createDeferred<void>();
        const settling: Promise<unknown>[] = [];
        try {
            beforeWrite = () => releaseWrite.promise;
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'add', clientId: 'new-trigger', trigger })));
            let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
            await act(async () => {
                saving = hook.getCurrent().save(definitionId, () => true);
                settling.push(Promise.allSettled([saving]));
            });
            // Add must finish its census before we hold a stale observation. Holding
            // that census would deadlock Save before it can reach the POST boundary.
            await waitForHomeGovernance(() => expect(writes).toHaveLength(1));
            let staleRead: ReturnType<typeof listWorkflowTriggerSets> | undefined;
            if (delayedRead) {
                let readStarted = false;
                listReply = async () => {
                    const page = listRows();
                    readStarted = true;
                    await pendingRead.promise;
                    return page;
                };
                // Keep a logical borrower alive when acknowledgement retires the
                // hook's read, so the stale physical response actually completes.
                await act(async () => {
                    hook.getCurrent().retry();
                    staleRead = listWorkflowTriggerSets({ workflow: definitionId }, { accountLifetime: binding });
                    settling.push(Promise.allSettled([staleRead]));
                });
                await waitForHomeGovernance(() => expect(readStarted).toBe(true));
            }
            await act(async () => { releaseWrite.resolve(); expect(await saving).toBe('saved'); });
            const acknowledged = hook.getCurrent().captureSnapshot();
            expect(acknowledged.rows).toMatchObject([{ trigger }]);
            if (delayedRead) {
                await act(async () => { pendingRead.resolve(); expect(await staleRead).toEqual([]); });
                expect(hook.getCurrent().captureSnapshot()).toEqual(acknowledged);
            }
            if (!unfocusedBeforeSave) await focusOtherHome();
            expect(hook.getCurrent().binding).toBe(binding);
            expect(binding?.isCurrent()).toBe(true);
            expect(hook.getCurrent().captureSnapshot()).toEqual(acknowledged);
            expect(hook.getCurrent().dirty).toBe(false);
            if (unfocusedBeforeSave && delayedRead) {
                const saved = rows[0]!;
                let oldListRequested = false;
                listReply = async () => {
                    const page = listRows();
                    oldListRequested = true;
                    await releaseOldList.promise;
                    return page;
                };
                let oldRead!: ReturnType<typeof listWorkflowTriggerSets>;
                await act(async () => {
                    hook.getCurrent().retry();
                    oldRead = listWorkflowTriggerSets({ workflow: definitionId }, { accountLifetime: binding });
                    settling.push(Promise.allSettled([oldRead]));
                });
                await waitForHomeGovernance(() => expect(oldListRequested).toBe(true));
                listReply = undefined;
                await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                    { kind: 'remove', triggerId: saved.triggers[0]!.id })));
                await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
                expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
                expect(hook.getCurrent().dirty).toBe(false);
                await act(async () => {
                    releaseOldList.resolve();
                    expect(await oldRead).toMatchObject([{ automationId: saved.id }]);
                });
                expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
            }
            const staleSave = hook.getCurrent().save;
            await act(async () => {
                // The replacement Account owns a different Automation collection.
                rows = [];
                await home.switchAccount(serverId, 'replacement-account');
            });
            expect(binding?.isCurrent()).toBe(false);
            expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
            await act(async () => { expect(await staleSave(definitionId, () => true)).toBe('stale'); });
            expect(writes).toHaveLength(unfocusedBeforeSave && delayedRead ? 2 : 1);
        } finally {
            await act(async () => {
                releaseWrite.resolve();
                pendingRead.resolve();
                releaseOldList.resolve();
                await Promise.all(settling);
            });
        }
    });
    it('keeps reads started during Save from replacing its receipt across default and addressed lifetimes', async () => {
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const { listWorkflowTriggerSets } = await import('@/sync/domains/workflows/workflowTriggerActions');
        const hook = await renderHook(() => {
            const { binding } = useServerCredentialAccountScopeBinding(serverId);
            return { binding, ...useWorkflowTriggerEditing({ definitionId, sourceKey: 'saved', projectTarget,
                accountLifetime: binding ?? null }) };
        });
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const binding = hook.getCurrent().binding;
        if (!binding) throw new Error('Expected the real addressed Account binding');
        const releaseWrite = createDeferred<void>();
        const releaseReads = createDeferred<void>();
        const settling: Promise<unknown>[] = [];
        try {
            beforeWrite = () => releaseWrite.promise;
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
                { kind: 'add', clientId: 'new-trigger', trigger })));
            let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
            await act(async () => {
                saving = hook.getCurrent().save(definitionId, () => true);
                settling.push(Promise.allSettled([saving]));
            });
            await waitForHomeGovernance(() => expect(writes).toHaveLength(1));
            let readsStarted = 0;
            listReply = async () => {
                const page = listRows();
                readsStarted += 1;
                await releaseReads.promise;
                return page;
            };
            const ordinary = listWorkflowTriggerSets({ workflow: definitionId });
            const addressed = listWorkflowTriggerSets({ workflow: definitionId }, { accountLifetime: binding });
            settling.push(Promise.allSettled([ordinary, addressed]));
            // These are independent Action admissions borrowing one physical JSON
            // acquisition. A mis-bound caller still fails its own Account admission.
            await waitForHomeGovernance(() => expect(readsStarted).toBe(1));
            await expect(listWorkflowTriggerSets({ workflow: definitionId }, {
                accountLifetime: binding, context: { runtimeAccountId: 'wrong-account' },
            })).rejects.toMatchObject({ rawCode: 'action_account_scope_changed' });
            await act(async () => { releaseWrite.resolve(); expect(await saving).toBe('saved'); });
            const acknowledged = hook.getCurrent().captureSnapshot();
            expect(acknowledged.rows).toMatchObject([{ trigger }]);
            await act(async () => {
                releaseReads.resolve();
                expect(await ordinary).toEqual([]);
                expect(await addressed).toEqual([]);
            });
            expect(hook.getCurrent().captureSnapshot()).toEqual(acknowledged);
            expect(readsStarted).toBe(1);
            // A new read after acknowledgement still has authority to observe deletion.
            rows = [];
            listReply = undefined;
            await act(async () => { expect(await listWorkflowTriggerSets({ workflow: definitionId })).toEqual([]); });
            expect(hook.getCurrent().captureSnapshot().rows).toEqual([]);
        } finally {
            await act(async () => {
                releaseWrite.resolve();
                releaseReads.resolve();
                await Promise.all(settling);
            });
        }
    });
    it('publishes only changed addressed trigger rows across unchanged refreshes and reordering', async () => {
        seed(set);
        const firstRow = rows[0]!;
        rows = [firstRow, { ...firstRow, id: 'set-2' }];
        installRow('set-2');
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const publications: Array<readonly WorkflowTriggerSetV1[]> = [];
        const hook = await renderHook(() => {
            const { binding } = useServerCredentialAccountScopeBinding(serverId);
            const read = useWorkflowTriggerSets({ workflow: definitionId }, binding ?? null);
            React.useEffect(() => { publications.push(read.sets); }, [read.sets]);
            return { binding, ...read };
        });
        await waitForHomeGovernance(() => expect(hook.getCurrent().sets).toHaveLength(2));
        await act(async () => {
            const otherServerId = await home.addHome({ name: 'Other trigger refreshes',
                serverUrl: 'https://other-trigger-refresh-home.test', accountId: 'account-b' });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
            storage.setState({ profileScope: { serverId: otherServerId, accountId: 'account-b' },
                settingsScope: { serverId: otherServerId, accountId: 'account-b' } });
            resetTriggerSets();
        });
        await waitForHomeGovernance(() => expect(hook.getCurrent().binding?.isCurrent()).toBe(true));
        const captured = hook.getCurrent().sets;
        publications.length = 0;
        for (let refresh = 0; refresh < 3; refresh++) {
            await act(async () => hook.getCurrent().retry());
            await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
            expect(hook.getCurrent().sets).toBe(captured);
        }
        expect(publications).toHaveLength(0);

        rows = [{ ...rows[1]!, enabled: false, templateVersion: 2 }, rows[0]!];
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(hook.getCurrent().sets[0]).toMatchObject({ automationId: 'set-2', enabled: false }));
        expect(publications).toHaveLength(1);
        expect(hook.getCurrent().sets[1]).toBe(captured[0]);
        expect(hook.getCurrent().sets[0]).not.toBe(captured[1]);
        expect(hook.getCurrent().sets[0]?.triggers).toBe(captured[1]?.triggers);
        await hook.unmount();
    });

    it('keeps an unfocused addressed Home independent of the focused Account trigger projection', async () => {
        seed(set);
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const hook = await renderHook(() => {
            const { binding } = useServerCredentialAccountScopeBinding(serverId);
            return { binding, ...useWorkflowTriggerSets({ workflow: definitionId }, binding ?? null) };
        });
        await waitForHomeGovernance(() => expect(hook.getCurrent().sets).toMatchObject([{ automationId: set.automationId }]));
        await act(async () => {
            const otherServerId = await home.addHome({ name: 'Other triggers', serverUrl: 'https://other-trigger-home.test', accountId: 'account-b' });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
            storage.setState({ profileScope: { serverId: otherServerId, accountId: 'account-b' },
                settingsScope: { serverId: otherServerId, accountId: 'account-b' } });
            resetTriggerSets();
            storage.getState().upsertWorkflowTriggerSet({ set: { ...set, automationId: 'other-account-set' },
                queryKey: `workflow:${definitionId}` });
        });
        await waitForHomeGovernance(() => {
            expect(hook.getCurrent().binding?.isCurrent()).toBe(true);
            expect(hook.getCurrent().sets.map(value => value.automationId)).toEqual([set.automationId]);
        });
    });
    it.each([
        { kind: 'prComment', operation: 'update', bindingRefused: false },
        { kind: 'ciFailed', operation: 'update', bindingRefused: false },
        { kind: 'prComment', operation: 'update', bindingRefused: true },
        { kind: 'prComment', operation: 'remove', bindingRefused: true },
    ] as const)('saves $operation of $kind with its saved lifetime (binding refused: $bindingRefused)', async ({ kind, operation, bindingRefused }) => {
        const { WorkflowTriggerSection } = await import('./WorkflowTriggerSection');
        const { WorkflowTriggerBlock } = await import('./WorkflowTriggerBlock');
        const { readPresentationNotice, retirePresentationNotice } = await import('@/components/sessions/presentation/presentationNotices');
        retirePresentationNotice();
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, scopeSessionId: 'session-a' }));
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, triggers: [persistedTrigger('t1', {
            kind, enabled: true, pullRequest: { repository: 'acme/widgets', number: 7 },
        }, 1, row.id)] }));
        // Channels owns the remote binding write; retain real requester admission and transport.
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
        const { SESSION_PULL_REQUEST_BINDING_ACTION_ID_V1, SessionPullRequestBindingInputV1Schema,
            SessionPullRequestBindingResultV1Schema } = await import('@happier-dev/channels-protocol/v1');
        const attachments: ReturnType<typeof SessionPullRequestBindingInputV1Schema.parse>[] = [];
        await answerExternalActionAccountForHome(home, serverId, { machineId: projectTarget.machineId, actionId: 'action.invoke', tokenEpoch: 0,
            failure: result => result === null ? { errorCode: 'target_unavailable', error: 'target_unavailable',
                details: { code: 'target_unavailable', reason: 'action_unavailable' } } : null,
            execute(input) {
                const invocation = getActionSpec('action.invoke').inputSchema.parse(input);
                expect(invocation.action).toEqual({ pluginId: 'happier.channels', localId: SESSION_PULL_REQUEST_BINDING_ACTION_ID_V1 });
                const attachment = SessionPullRequestBindingInputV1Schema.parse(invocation.input);
                attachments.push(attachment);
                if (bindingRefused) return null;
                if (attachment.kind !== 'attach') throw new Error('Expected the saved trigger binding update');
                return SessionPullRequestBindingResultV1Schema.parse({ kind: 'attached', bindingId: 'binding-a' });
            } });
        const hook = await renderHook(() => useWorkflowTriggerEditing({ definitionId, sourceKey: 'saved-pr', projectTarget,
            lifetimeSession: { sessionId: 'session-a' } }));
        await waitForHomeGovernance(() => expect(hook.getCurrent().set?.scopeSessionId).toBe('session-a'));
        const editor = hook.getCurrent();
        const screen = await renderScreen(<WorkflowTriggerSection testIDPrefix="saved-pr" set={editor.set} draft={editor.draft}
            onChangeDraft={editor.setDraft} status={editor.status} onRetry={editor.retry} stepsUnsaved={false}
            whereTarget={projectTarget} whereSummary="/repo" inputs={[]} />);
        const block = screen.findAll(node => node.type === WorkflowTriggerBlock)[0];
        if (!block) throw new Error('Expected the saved PR editor');
        await act(async () => {
            if (operation === 'remove') block.props.onRemove();
            else block.props.onChangeWhen({ kind, pullRequest: { repository: 'acme/widgets', number: 8 } });
        });
        await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
        expect(rows[0]).toMatchObject({ scopeSessionId: 'session-a', templateVersion: 2 });
        await waitForHomeGovernance(() => {
            if (operation === 'remove') expect(hook.getCurrent().set).toBeNull();
            else expect(hook.getCurrent().set).toMatchObject({ revision: 2,
                triggers: [{ kind, pullRequest: { repository: 'acme/widgets', number: 8 } }] });
        });
        expect(attachments).toMatchObject(operation === 'remove'
            ? [{ kind: 'removeTrigger', sessionId: 'session-a', automationId: set.automationId }]
            : [{ kind: 'attach', sessionId: 'session-a', pullRequest: { repository: 'acme/widgets', number: 8 },
                target: { automationId: set.automationId, triggerKind: kind } }]);
        if (bindingRefused) {
            expect(readPresentationNotice()).toMatchObject({ severity: 'warning', message: 'workflows.problem.preExecution.actionUnavailable' });
            expect(hook.getCurrent().dirty).toBe(false);
            await act(async () => { expect(await hook.getCurrent().save(definitionId, () => true)).toBe('saved'); });
            expect(writes).toHaveLength(1);
            retirePresentationNotice();
        }
    });

    it('supplies Session context and Account destinations through one shared physical-Account census', async () => {
        const { useResourceAutomationsSection } = await import('./useResourceAutomationsSection');
        const { resolvePortableServerIdentityForRoutingId } = await import('@/sync/domains/server/resolvePortableServerIdentityForRoutingId');
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, scopeSessionId: 'session-a' }));
        const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
        const selection = materializeWorkflowStarterExample(example, { session: { sessionId: 'session-a', machineId: 'm1' } });
        if (selection.status !== 'ready') throw new Error('Session-bound example required');
        const destination = AutomationDefinitionDetailSchema.parse({ ...rows[0], id: 'account-destination', scopeSessionId: null,
            workflowDefinitionId: null, executionRecipe: { v: 2, templateVersion: 1, triggerEvidence: null, workflow: { t: 'plain', v: {
                workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inlineDefinition: selection.example.definition,
            } } } });
        rows = [...rows, destination];
        installRow(destination.id);
        const subject = { kind: 'session', serverId: resolvePortableServerIdentityForRoutingId(serverId)!, sessionId: 'session-a' } as const;
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const retirement = new AbortController();
        const physical = await captureLazyActionAccountContext(serverId, retirement.signal);
        const physicalServerUrl = (await import('@/sync/domains/server/serverProfiles')).getServerProfileById(serverId)?.serverUrl;
        let presented = false;
        try {
            const focusedServerId = await home.addHome({ name: 'Another focused Home', serverUrl: `https://session-focused-${crypto.randomUUID()}.test`,
                accountId: 'another-account' });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
            storage.setState({ profileScope: { serverId: focusedServerId, accountId: 'another-account' },
                settingsScope: { serverId: focusedServerId, accountId: 'another-account' } });
            const hook = await renderHook(() => useResourceAutomationsSection({ subject, subjectName: 'Review', accountLifetime: physical.accountLifetime }), {
                wrapper: ({ children }) => <PluginSurfaceFocusEligibilityProvider active={presented}>{children}</PluginSurfaceFocusEligibilityProvider>,
            });
            expect(listRequests()).toEqual([]);
            presented = true;
            await hook.rerender();
            await waitForHomeGovernance(() => expect(hook.getCurrent().session?.status).toBe('ready'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().session?.read.status).toBe('ready'));
            expect(hook.getCurrent().session?.read.sets).toMatchObject([{ scopeSessionId: 'session-a' }]);
            expect(hook.getCurrent().session?.sets.map(value => value.automationId).sort())
                .toEqual(['account-destination', set.automationId].sort());
            expect(hook.getCurrent().session?.pullRequestLinks).toMatchObject({ status: 'unavailable' });
            const queries = listRequests();
            expect(queries.map(query => query.serverUrl)).toEqual(queries.map(() => physicalServerUrl));
            expect(queries.map(query => query.input).filter(query => query && typeof query === 'object' && !('subject' in query) && !('scopeSessionId' in query))).toHaveLength(1);
            expect(queries.map(query => query.input).filter(query => query && typeof query === 'object' && 'scopeSessionId' in query)).toHaveLength(1);
            expect(hook.getCurrent().session?.createSentenceIntent()).toMatchObject({
                trigger: { kind: 'sessionLifecycle', subject }, lifetimeSession: { sessionId: subject.sessionId },
                startContext: { session: { subject } },
            });
            await hook.unmount();
            retirement.abort();
            physical.dispose();
            const beforeRetiredMount = home.requests.length;
            await renderHook(() => useResourceAutomationsSection({ subject, accountLifetime: physical.accountLifetime }));
            await flushHookEffects();
            expect(home.requests.slice(beforeRetiredMount).filter(request => request.path.split('?')[0] === '/v3/automations/query'
                || request.path === '/v1/plugins/data/query')).toEqual([]);
        } finally { physical.dispose(); }
    });
    it('reads Session and Account Habits while the real pull-request observer attachment is pending', async () => {
        // A native client runs this portable Account Action locally; browser placement requires an advertised daemon receiver.
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        const credentials = await TokenStorage.getCredentials();
        const profile = getServerProfileById(serverId);
        if (!credentials || !profile?.serverIdentityId) throw new Error('Current Account credentials required');
        const sessions = storage.getState().sessions;
        const connection = await restoreServerAccountForTest({ serverUrl: profile.serverUrl,
            serverIdentityId: profile.serverIdentityId, credentials, request: home.request,
            configureSocket: configureConnectedServerSocketBoundary });
        const attachment = createDeferred<void>();
        let unmount: (() => Promise<void>) | undefined;
        try {
            storage.setState({ sessions });
            await seedChannels();
            await answerChannelsMachineMetadata();
            const { executeDefaultActionInCapturedAccount } = await import('@/sync/ops/actions/defaultActionExecutor');
            const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
            const ready = await executeDefaultActionInCapturedAccount(await captureLazyActionAccountContext(serverId), 'action.invoke', {
                action: { pluginId: 'happier.channels', localId: 'session-pull-request-watch-v1' },
                input: { kind: 'get', sessionId: 'session-a' },
            }, { surface: 'ui', defaultSessionId: 'session-a' });
            expect(ready).toMatchObject({ ok: true, result: { kind: 'ready', bindings: [] } });
            const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
            const selection = materializeWorkflowStarterExample(example, { session: { sessionId: 'session-a', machineId: 'm1' } });
            if (selection.status !== 'ready') throw new Error('Session-bound example required');
            seed(set);
            const scoped = AutomationDefinitionDetailSchema.parse({ ...rows[0], scopeSessionId: 'session-a' });
            const account = AutomationDefinitionDetailSchema.parse({ ...rows[0], id: 'account-habit', workflowDefinitionId: null,
                executionRecipe: { v: 2, templateVersion: 1, triggerEvidence: null, workflow: { t: 'plain', v: {
                    workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inlineDefinition: selection.example.definition,
                } } } });
            rows = [scoped, account];
            installRow(account.id);
            let collectionReads = 0;
            home.answer(serverId, '/v1/plugins/data/query', { select: () => ({ body: { rows: [], changeCursor: 1 },
                // The observer opens first; the Session's own pull request read shares that pending answer.
                ...(collectionReads++ === 0 ? { respondAfter: attachment.promise } : {}),
            }) });
                const hook = await renderHook(() => useSessionTriggers('session-a'));
            unmount = hook.unmount;
            await waitForHomeGovernance(() => expect(collectionReads).toBeGreaterThan(0));
            await vi.waitFor(() => expect(hook.getCurrent().sets.map(value => value.automationId).sort())
                .toEqual(['account-habit', set.automationId].sort()));
            expect(hook.getCurrent().observationFailure).toBeNull();
            await act(async () => attachment.resolve());
            await waitForHomeGovernance(() => expect(hook.getCurrent()).toMatchObject({ status: 'ready', pullRequestLinks: [] }));
        } finally {
            await act(async () => attachment.resolve());
            await unmount?.();
            await (await import('@/sync/runtime/orchestration/connectionManager')).disconnectActiveServerConnection();
            await connection.dispose();
        }
    });
    it('keeps a Session trigger receipt when its pre-Save reads finish after the replacement read', async () => {
        const hook = await renderHook(() => useSessionTriggers('session-a'));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const releaseReads = createDeferred<void>();
        let pendingReads = 0;
        listReply = async () => {
            const page = listRows();
            if (pendingReads < 2) { pendingReads += 1; await releaseReads.promise; }
            return page;
        };
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(pendingReads).toBe(2));
        // The shared editor writes a Session-lifetime trigger through the one Action, then reads the Session again.
        const { addWorkflowTrigger } = await import('@/sync/domains/workflows/workflowTriggerActions');
        await act(async () => {
            await addWorkflowTrigger({ target: { kind: 'inline',
                definition: createWorkflowDefinitionFixture({ blocks: [{ kind: 'wait', id: 'wait',
                    document: { text: 'Continue', references: [], attachments: [] } }] }) },
                executionTarget: { kind: 'session' }, trigger, lifetimeSession: { sessionId: 'session-a' } },
                { context: { externalActionTarget: { kind: 'machine', machineId: projectTarget.machineId } } });
            hook.getCurrent().read.retry();
        });
        expect(hook.getCurrent().sets).toMatchObject([{ scopeSessionId: 'session-a', triggers: [{ kind: 'schedule' }] }]);
        const acknowledged = hook.getCurrent().sets;
        await act(async () => { releaseReads.resolve(); await releaseReads.promise; });
        expect(hook.getCurrent().sets).toBe(acknowledged);
        expect(hook.getCurrent().status).toBe('ready');
    });
    it('renews a pending Session-trigger read after same-Account retirement', async () => {
        // A native client runs this portable Account Action locally; browser placement requires an advertised daemon receiver.
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
        // Reinstall the release for the native executable platform selected by this case.
        await seedChannels();
        const { executeDefaultActionInCapturedAccount } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        const credentials = await TokenStorage.getCredentials();
        const profile = getServerProfileById(serverId);
        if (!credentials || !profile?.serverIdentityId) throw new Error('The fixture Home must have current Account credentials');
        const readLinks = async () => executeDefaultActionInCapturedAccount(await captureLazyActionAccountContext(serverId), 'action.invoke', {
            action: { pluginId: 'happier.channels', localId: 'session-pull-request-watch-v1' },
            input: { kind: 'get', sessionId: 'session-a' },
        }, { surface: 'ui', defaultSessionId: 'session-a' });
        // A plugin release alone cannot read through an unrestored Account runtime.
        const unrestoredLinks = await readLinks();
        expect(unrestoredLinks, JSON.stringify(unrestoredLinks)).toMatchObject({ ok: false, errorCode: 'plugin_account_storage_unavailable' });
        const sessions = storage.getState().sessions;
        // Channels reads Account settings through the real connected Sync owner.
        // Saved credentials alone are not a restored Account runtime.
        const connection = await restoreServerAccountForTest({ serverUrl: profile.serverUrl,
            serverIdentityId: profile.serverIdentityId, credentials, request: home.request,
            configureSocket: configureConnectedServerSocketBoundary });
        storage.setState({ sessions });
        await seedChannels();
        await answerChannelsMachineMetadata();
        const retired = createDeferred<void>();
        try {
            const beforeLinks = await readLinks();
            expect(beforeLinks, JSON.stringify(beforeLinks)).toMatchObject({ ok: true, result: { kind: 'ready', bindings: [] } });
            let first = true;
            listReply = async () => { if (first) { first = false; await retired.promise; } return listRows(); };
            const hook = await renderHook(() => useSessionTriggers('session-a'));
            expect(hook.getCurrent().status).toBe('loading');
            await waitForHomeGovernance(() => expect(first).toBe(false));
            await act(async () => { (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime(); await seedChannels(); });
            const links = await readLinks();
            expect(links, JSON.stringify(links)).toMatchObject({ ok: true, result: { kind: 'ready', sessionId: 'session-a', bindings: [] } });
            await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
            expect(hook.getCurrent().pullRequestLinks).toEqual([]);
            // Take down only the Channels collection behind the native Action.
            // The Session and Account trigger queries both remain available.
            home.answer(serverId, '/v1/plugins/data/query', { status: 503, body: { error: 'unavailable' } });
            await act(async () => hook.getCurrent().read.retry());
            await waitForHomeGovernance(() => expect(hook.getCurrent().pullRequestLinks)
                .toEqual({ status: 'unavailable', code: 'target_unavailable' }));
            expect(hook.getCurrent().status).toBe('ready');
        } finally {
            retired.resolve();
            await standardCleanup();
            await (await import('@/sync/runtime/orchestration/connectionManager')).disconnectActiveServerConnection();
            await connection.dispose();
        }
    });

    it('renews a mounted Workflow-trigger collection after same-Account retirement', async () => {
        seed(set);
        const hook = await renderHook(() => useWorkflowTriggerSets({ workflow: definitionId }));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const loaded = hook.getCurrent().sets;
        expect(loaded).toMatchObject([set]);
        await act(async () => (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime());
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        expect(hook.getCurrent().sets).toEqual(loaded);
    });

    it('loads a new Account’s session triggers without claiming the previous Account’s settled status', async () => {
        const hook = await renderHook(() => useSessionTriggers('session-a'));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        const next = createDeferred<void>();
        listReply = async () => { await next.promise; return listRows(); };
        await act(async () => { await home.switchAccount(serverId, 'account-b'); storage.setState({ profileScope: { serverId, accountId: 'account-b' } }); await seedChannels(); });
        expect(hook.getCurrent().status).toBe('loading');
        expect(hook.getCurrent().pullRequestLinks).toEqual({ status: 'loading' });
        await act(async () => { next.resolve(); await next.promise; });
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
    });
    it('does not reread an unchanged semantic query when its request object is replaced', async () => {
        const hook = await renderHook(useWorkflowTriggerSets, { initialProps: { workflow: definitionId } });
        expect(hook.getCurrent().status).toBe('ready');
        await hook.rerender({ workflow: definitionId });
        expect(listRequests()).toHaveLength(1);
        const otherId = '00000000-0000-4000-8000-000000000002';
        await hook.rerender({ workflow: otherId });
        expect(listRequests().map(request => AutomationDefinitionDetailsRequestSchema.parse(request.input).workflowDefinitionId))
            .toEqual([definitionId, otherId]);
    });
    it('restores semantic history across addition acknowledgement without duplicating a saved trigger', async () => {
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'history', projectTarget } });
        const before = hook.getCurrent().captureSnapshot();
        const next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'c1', trigger });
        const after = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        await act(async () => { await hook.getCurrent().save(definitionId, () => true); });
        expect(hook.getCurrent().dirty).toBe(false);
        await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().draft.removes).toEqual([rows[0]!.triggers[0]!.id]);
        await act(async () => { await hook.getCurrent().restoreSnapshot(after); });
        expect(hook.getCurrent().dirty).toBe(false);
        expect(hook.getCurrent().draft.adds).toEqual([]);
    });

    it('can Undo the first trigger Save before the created definition id reaches the hook props', async () => {
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId: null, sourceKey: 'new-history', projectTarget } });
        const before = hook.getCurrent().captureSnapshot();
        await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().dirty).toBe(false);
        const next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'c1', trigger });
        const after = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        await act(async () => { await hook.getCurrent().save(definitionId, () => true); });
        await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().draft.removes).toEqual([rows[0]!.triggers[0]!.id]);
        await act(async () => { await hook.getCurrent().restoreSnapshot(after); });
        expect(hook.getCurrent().dirty).toBe(false);
    });

    it('refuses Undo of a private Event whose removal is already being saved without consuming the current draft', async () => {
        const first = set.triggers[0]!;
        if (first.kind !== 'schedule') throw new Error('schedule fixture required');
        const { schedule: _schedule, nextRunAt: _nextRunAt, ...base } = first;
        const eventSet = WorkflowTriggerSetV1Schema.parse({ ...set, triggers: [{ ...base, kind: 'pluginEvent',
            eventRef: { pluginId: 'plugin', localId: 'event' }, sourceSelectorId: 'source', sourceContractVersion: 1,
            observation: { kind: 'socket', watcher: null }, sourceStatus: null, sourceCatalogStatus: null, triggerDefinitionEnvelope: 'sealed-private' }] });
        seed(eventSet);
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'private-history', projectTarget } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().set).toMatchObject({ automationId: eventSet.automationId }));
        const before = hook.getCurrent().captureSnapshot();
        let saving: ReturnType<ReturnType<typeof hook.getCurrent>['save']> | undefined;
        try {
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'remove', triggerId: eventSet.triggers[0]!.id })));
            await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
            await waitForHomeGovernance(() => expect(writes).toHaveLength(1));
            expect(() => hook.getCurrent().restoreSnapshot(before)).toThrowError(expect.objectContaining({ code: 'workflow_trigger_restore_requires_setup' }));
            expect(hook.getCurrent().draft.removes).toEqual(['t1']);
            await act(async () => { deferred.resolve(); await saving; });
            expect(hook.getCurrent().dirty).toBe(false);
        } finally {
            await act(async () => { deferred.resolve(); await Promise.allSettled(saving ? [saving] : []); });
        }
    });

    it('keeps an Undo made while a removal is being saved after its acknowledgement', async () => {
        seed(set);
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'history', projectTarget } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().set).toMatchObject({ automationId: set.automationId }));
        const before = hook.getCurrent().captureSnapshot();
        let saving: ReturnType<ReturnType<typeof hook.getCurrent>['save']> | undefined;
        try {
            await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'remove', triggerId: set.triggers[0]!.id })));
            await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
            await waitForHomeGovernance(() => expect(writes).toHaveLength(1));
            await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
            await act(async () => { deferred.resolve(); await saving; });
            expect(hook.getCurrent().draft.adds).toEqual([{ clientId: 'saved:t1', trigger }]);
            expect(hook.getCurrent().dirty).toBe(true);
        } finally {
            await act(async () => { deferred.resolve(); await Promise.allSettled(saving ? [saving] : []); });
        }
    });

    it('restores deleted schedules and set context after Save, and reuses the replacement identity on redo', async () => {
        home.answer(serverId, '/v1/machines/m2', {
            body: { machine: createPlainMachineRowFixture({ id: 'm2', accountId: 'account-a' }) },
        });
        const original = WorkflowTriggerSetV1Schema.parse({ ...set, context: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inputs: { name: 'old' } } });
        seed(original);
        const removedProject = { machineId: 'm2', directory: '/other' };
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'history', projectTarget } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().set).toMatchObject({ automationId: original.automationId, context: original.context }));
        const before = hook.getCurrent().captureSnapshot();
        let next = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'remove', triggerId: set.triggers[0]!.id });
        next = editWorkflowTriggerDraft(next, { kind: 'setContext', context: { project: removedProject, inputs: { name: 'new' } } });
        const after = hook.getCurrent().captureSnapshot(next);
        await act(async () => hook.getCurrent().setDraft(next));
        await act(async () => { await hook.getCurrent().save(definitionId, () => true); });
        await act(async () => { await hook.getCurrent().restoreSnapshot(before); });
        expect(hook.getCurrent().draft.adds).toEqual([{ clientId: 'saved:t1', trigger }]);
        expect(hook.getCurrent().draft.context).toEqual({ project: projectTarget, inputs: { name: 'old' } });
        await act(async () => { await hook.getCurrent().save(definitionId, () => true); });
        const replacementId = rows[0]!.triggers[0]!.id;
        expect(replacementId).not.toBe('t1');
        await act(async () => { await hook.getCurrent().restoreSnapshot(after); });
        expect(hook.getCurrent().draft.removes).toEqual([replacementId]);
        expect(hook.getCurrent().draft.adds).toEqual([]);
    });

    it('resets pending edits across source, Account and server changes, including unsaved sources', async () => {
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId: null, sourceKey: 'new-a', projectTarget } });
        const add = async () => act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'c1', trigger })));
        await add();
        expect(hook.getCurrent().dirty).toBe(true);
        await hook.rerender({ definitionId: null, sourceKey: 'new-b', projectTarget });
        expect(hook.getCurrent().dirty).toBe(false);
        await add();
        await act(async () => { await home.switchAccount(serverId, 'account-b'); storage.setState({ profileScope: { serverId, accountId: 'account-b' } }); });
        expect(hook.getCurrent().dirty).toBe(false);
        await add();
        await act(async () => {
            const other = await home.addHome({ name: 'Other', serverUrl: 'https://trigger-other.test', accountId: 'account-b' });
            storage.setState({ profileScope: { serverId: other, accountId: 'account-b' } });
        });
        expect(hook.getCurrent().dirty).toBe(false);
    });

    it('subtracts acknowledged additions while keeping edits made during Save', async () => {
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-a', projectTarget } });
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'captured', trigger })));
        let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
        await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'later', trigger })));
        await act(async () => { deferred.resolve(); await saving; });
        expect(hook.getCurrent().draft.adds.map((add) => add.clientId)).toEqual(['later']);
    });

    it.each(['change', 'discard'] as const)('keeps a %s made to an addition while Save is pending on its new saved identity', async (edit) => {
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-a', projectTarget } });
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'c1', trigger })));
        let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
        await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
        const changed = { ...trigger, enabled: false, schedule: { ...trigger.schedule, scheduleExpr: '0 8 * * *' } };
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft,
            edit === 'change' ? { kind: 'add', clientId: 'c1', trigger: changed } : { kind: 'discardAdd', clientId: 'c1' })));
        await act(async () => { deferred.resolve(); await saving; });
        expect(hook.getCurrent().draft.adds).toEqual([]);
        const savedId = rows[0]!.triggers[0]!.id;
        if (edit === 'change') expect(hook.getCurrent().draft.updates).toEqual({ [savedId]: { trigger: { kind: 'schedule', schedule: changed.schedule }, enabled: false } });
        else expect(hook.getCurrent().draft.removes).toEqual([savedId]);
    });

    it('keeps later trigger and context values while acknowledging the captured update batch', async () => {
        home.answer(serverId, '/v1/machines/m2', {
            body: { machine: createPlainMachineRowFixture({ id: 'm2', accountId: 'account-a' }) },
        });
        const original = WorkflowTriggerSetV1Schema.parse({ ...set, context: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inputs: { name: 'old' } } });
        const capturedTrigger = { kind: 'schedule', schedule: { ...trigger.schedule, scheduleExpr: '0 7 * * *' } } as const;
        seed(original);
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-a', projectTarget } });
        await act(async () => {
            let draft = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'update', triggerId: original.triggers[0]!.id, trigger: capturedTrigger, enabled: false });
            draft = editWorkflowTriggerDraft(draft, { kind: 'setContext', context: { project: { machineId: 'm2', directory: '/captured' }, inputs: { name: 'captured' } } });
            hook.getCurrent().setDraft(draft);
        });
        let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
        await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
        const changedTrigger = { kind: 'schedule', schedule: { ...trigger.schedule, scheduleExpr: '0 8 * * *' } } as const;
        const changedContext = { project: { machineId: 'm3', directory: '/later' }, inputs: { name: 'later' } };
        await act(async () => {
            let draft = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'update', triggerId: original.triggers[0]!.id, trigger: changedTrigger, enabled: true });
            draft = editWorkflowTriggerDraft(draft, { kind: 'setContext', context: changedContext });
            hook.getCurrent().setDraft(draft);
        });
        await act(async () => { deferred.resolve(); await saving; });
        expect(hook.getCurrent().draft.updates).toEqual({ t1: { trigger: changedTrigger, enabled: true } });
        expect(hook.getCurrent().draft.context).toEqual(changedContext);
    });

    it('stops the captured batch after navigation even when the caller fence stays true', async () => {
        const deferred = createDeferred<void>();
        beforeWrite = () => deferred.promise;
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-a', projectTarget } });
        await act(async () => {
            let draft = editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'first', trigger });
            draft = editWorkflowTriggerDraft(draft, { kind: 'add', clientId: 'second', trigger });
            hook.getCurrent().setDraft(draft);
        });
        let saving!: ReturnType<ReturnType<typeof hook.getCurrent>['save']>;
        await act(async () => { saving = hook.getCurrent().save(definitionId, () => true); });
        await waitForHomeGovernance(() => expect(writes).toHaveLength(1));
        await hook.rerender({ definitionId, sourceKey: 'saved-b', projectTarget });
        let outcome: Awaited<typeof saving> | undefined;
        await act(async () => { deferred.resolve(); outcome = await saving; });
        expect(outcome).toBe('stale');
        expect(writes).toHaveLength(1);
        expect(hook.getCurrent().dirty).toBe(false);
    });

    it('keeps the unsaved source draft when its first definition is saved', async () => {
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId: null as string | null, sourceKey: 'new-a', projectTarget } });
        await act(async () => hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, { kind: 'add', clientId: 'first', trigger })));
        await hook.rerender({ definitionId, sourceKey: 'new-a', projectTarget });
        expect(hook.getCurrent().draft.adds.map((add) => add.clientId)).toEqual(['first']);
    });

    it('reports a settled Account read failure while its Home reconnects and recovers through the original query', async () => {
        storage.setState({ endpointStatus: 'connecting', socketStatus: 'connecting' });
        listReply = async () => { listReply = undefined; throw new Error('offline'); };
        const query = { scope: 'account_inline' } as const;
        const hook = await renderHook(() => useWorkflowTriggerSets(query));
        expect(hook.getCurrent().status).toBe('failed');
        expect(hook.getCurrent().sets).toEqual([]);
        await act(async () => hook.getCurrent().retry());
        expect(hook.getCurrent().status).toBe('ready');
        expect(listRequests().map(request => AutomationDefinitionDetailsRequestSchema.parse(request.input).scope)).toEqual(['account_inline', 'account_inline']);
    });

    it('settles Habits from a Session list row without demanding Session detail hydration', async () => {
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, scopeSessionId: 'session-a' }));
        storage.setState({ sessions: {}, sessionListRowsByServerId: { [serverId]: {
            'session-a': createSessionListRenderableSessionFixture({ id: 'session-a',
                metadata: { machineId: 'm1', path: '/repo', host: 'test' } }),
        } } });
        const held = createDeferred<void>();
        listReply = async () => { await held.promise; return listRows(); };
        const hook = await renderHook(() => useSessionTriggers('session-a'));
        try {
            expect(hook.getCurrent().status).toBe('loading');
            await waitForHomeGovernance(() => expect(listRequests()).toHaveLength(2));
            await act(async () => { held.resolve(); });
            await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
            expect(hook.getCurrent().sets).toMatchObject([{ automationId: set.automationId }]);
            expect(storage.getState().sessions['session-a']).toBeUndefined();
            expect(listRequests()).toHaveLength(2);
        } finally {
            held.resolve();
            await hook.unmount();
        }
    });

    it('does not restart a pending Account census when identical Session refreshes publish fresh rows', async () => {
        // This Account Workflow has no accepted destination in session-a. Its
        // held detail is still needed to establish complete Account coverage.
        seed(set);
        const detail = createDeferred<void>();
        const started = createDeferred<AbortSignal | null>();
        home.answer(serverId, 'POST /v3/automations/query', { select: async (input, request) => {
            if (input && typeof input === 'object' && !('scopeSessionId' in input)) {
                started.resolve(request.signal ?? null);
                await detail.promise;
            }
            return { body: selectWorkflowAutomationDetailsFixture(rows, input) };
        } });
        const hook = await renderHook(() => useSessionTriggers('session-a'));
        try {
            const physicalSignal = await started.promise;
            expect(hook.getCurrent()).toMatchObject({ status: 'loading', sets: [] });
            const session = storage.getState().sessions['session-a'];
            if (!session) throw new Error('Expected the mounted Session fixture');
            for (let refresh = 0; refresh < 3; refresh += 1) {
                await act(async () => { storage.getState().applySessions([{ ...session }]); });
                expect(hook.getCurrent()).toMatchObject({ status: 'loading', sets: [] });
                expect(physicalSignal?.aborted).toBe(false);
            }
            await flushHookEffects();
            const queries = () => home.requests.filter(request => request.path.split('?')[0] === '/v3/automations/query')
                .map(request => request.input);
            expect(queries().filter(query => query && typeof query === 'object' && !('scopeSessionId' in query))).toHaveLength(1);
            expect(queries().filter(query => query && typeof query === 'object' && 'scopeSessionId' in query
                && query.scopeSessionId === 'session-a')).toHaveLength(1);
            expect(physicalSignal?.aborted).toBe(false);
            await act(async () => { detail.resolve(); });
            await waitForHomeGovernance(() => expect(hook.getCurrent()).toMatchObject({ status: 'ready', sets: [] }));
            expect(storage.getState().workflowTriggerSetIdsByQuery.account_all).toEqual([set.automationId]);
            expect(queries().filter(query => query && typeof query === 'object' && !('scopeSessionId' in query))).toHaveLength(1);
        } finally {
            await act(async () => { detail.resolve(); });
            await hook.unmount();
        }
    });

    it('reports a failed Session lifetime read after a successful Account census and recovers through Retry', async () => {
        let failSessionRead = false;
        home.answer(serverId, 'POST /v3/automations/query', { select: input => {
            const sessionQuery = input !== null && typeof input === 'object' && 'scopeSessionId' in input;
            return failSessionRead && sessionQuery ? { status: 503, body: { error: 'storage_unavailable' } }
                : { body: selectWorkflowAutomationDetailsFixture([], input) };
        } });
        const hook = await renderHook(() => useSessionTriggers('session-a'));
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        expect(hook.getCurrent().sets).toEqual([]);
        failSessionRead = true;
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('failed'));
        failSessionRead = false;
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        expect(hook.getCurrent().sets).toEqual([]);
    });

    it('shows a failed Account census in Session Habits while the Session query is pending, then retries into its targeted Account row', async () => {
        const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
        const selection = materializeWorkflowStarterExample(example, { session: { sessionId: 'session-a', machineId: 'm1' } });
        if (selection.status !== 'ready') throw new Error('Session-bound example required');
        seed(set);
        rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, workflowDefinitionId: null,
            executionRecipe: { v: 2, templateVersion: 1, triggerEvidence: null, workflow: { t: 'plain', v: {
                workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inlineDefinition: selection.example.definition,
            } } } }));
        const sessionRead = createDeferred<void>();
        let failAccountRead = true;
        home.answer(serverId, 'POST /v3/automations/query', { select: async input => {
            if (input && typeof input === 'object' && 'subject' in input) {
                return { body: { automations: [], attached: [], nextCursor: null, skippedNotSharedCount: 0 } };
            }
            if (input && typeof input === 'object' && 'scopeSessionId' in input) {
                await sessionRead.promise;
                return { body: selectWorkflowAutomationDetailsFixture([], input) };
            }
            return failAccountRead ? { status: 503, body: { error: 'storage_unavailable' } }
                : { body: selectWorkflowAutomationDetailsFixture(rows, input) };
        } });
        // The composed Info section reads what wrote into this Session (none yet) and, once the census recovers,
        // the row's public Run status.
        home.answer(serverId, '/v3/automations/runs/workflow-storage', { select: input => ({ body:
            input && typeof input === 'object' && 'operation' in input && input.operation === 'summaries'
                ? WorkflowRunAutomationSummariesResultV1Schema.parse({
                    automationSummaries: [{ automationId: set.automationId, lastRun: null }], remainingAutomationIds: [] })
                : { runs: [], acceptedEnvelopesByRunId: {}, keyCensusByRunId: {} } }) });
        storage.setState({ endpointStatus: 'connecting', socketStatus: 'connecting' });
        // The Account census is asked only while "Writes here" is open.
        const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
        sessionInfoDisclosuresState.set('writesHere', true);
        onTestFinished(() => sessionInfoDisclosuresState.remove('writesHere'));
        const screen = await renderScreen(<SessionHabitsSection sessionId="session-a" serverId={serverId} />);
        try {
            await flushHookEffects();
            await waitForHomeGovernance(() => expect(screen.findByTestId('subject-triggers-read-retry')).not.toBeNull());
            failAccountRead = false;
            await act(async () => { await screen.pressByTestIdAsync('subject-triggers-read-retry'); sessionRead.resolve(); });
            // An Account Workflow that writes into this Session is listed under what writes here.
            await waitForHomeGovernance(() => expect(screen.findByTestId('scheduled-workflow:set-1:t1')).not.toBeNull());
            await waitForHomeGovernance(() => expect(screen.findByTestId('subject-triggers-read') === null).toBe(true));
            expect(storage.getState().workflowTriggerSetIdsByQuery).toMatchObject({ account_all: ['set-1'], 'session:session-a': [] });
        } finally { await act(async () => sessionRead.resolve()); }
    });

    /** A refresh shows the last-known answer: a workflow with no triggers keeps reading Manual, not Loading. */
    it('stays ready while a settled read refreshes', async () => {
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'refresh', projectTarget } });
        expect(hook.getCurrent().status).toBe('ready');
        const manual = hook.getCurrent().summary;
        const refresh = createDeferred<void>();
        listReply = async () => { await refresh.promise; return listRows(); };
        await act(async () => hook.getCurrent().retry());
        expect(hook.getCurrent().status).toBe('ready');
        expect(hook.getCurrent().summary).toBe(manual);
        await act(async () => { refresh.resolve(); await refresh.promise; });
        expect(hook.getCurrent().status).toBe('ready');
    });

    it('reports failed reads, keeps known rows and retries the same owner', async () => {
        storage.setState({ endpointStatus: 'connecting', socketStatus: 'connecting' });
        seed(set);
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-a', projectTarget } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().set?.automationId).toBe('set-1'));
        listReply = async () => { throw new Error('offline'); };
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('failed'));
        expect(hook.getCurrent().set?.automationId).toBe('set-1');
        listReply = undefined;
        await act(async () => hook.getCurrent().retry());
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
    });

    it('clears a stale failed read status on the focused Account once a workflow trigger save is acknowledged', async () => {
        storage.setState({ endpointStatus: 'connecting', socketStatus: 'connecting' });
        listReply = async () => { throw new Error('offline'); };
        const hook = await renderHook(useWorkflowTriggerEditing, { initialProps: { definitionId, sourceKey: 'saved-failed-ack', projectTarget } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('failed'));

        await act(async () => {
            hook.getCurrent().setDraft(editWorkflowTriggerDraft(hook.getCurrent().draft, {
                kind: 'add',
                clientId: 'disabled-daily',
                trigger: { ...trigger, enabled: false },
            }));
        });
        listReply = undefined;
        let outcome: unknown;
        await act(async () => {
            outcome = await hook.getCurrent().save(definitionId, () => true);
        });
        expect(outcome).toBe('saved');
        await waitForHomeGovernance(() => expect(hook.getCurrent().status).toBe('ready'));
        expect(hook.getCurrent().set?.triggers).toMatchObject([{ kind: 'schedule', enabled: false }]);
    });
});
