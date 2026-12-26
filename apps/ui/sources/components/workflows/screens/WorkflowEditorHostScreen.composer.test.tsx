import 'fake-indexeddb/auto';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { Alert, StyleSheet, View } from 'react-native';
import { invokeTestInstanceHandler, renderScreen as renderTestScreen } from '@/dev/testkit/render/renderScreen';
import { reportPopoverContentLayout } from '@/dev/testkit/harness/popoverHarness';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createWorkflowAutomationHttpBoundary } from '@/dev/testkit/harness/workflowAutomationHttpBoundary';
import { createWorkflowDefinitionFixture, createWorkflowRunSummaryFixture as createRunFixture, createWorkflowInvocationIndexFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { buildWorkflowReviewedRunSeed, storeWorkflowReviewedRunSeed } from '@/sync/domains/workflows/workflowReviewedRunSeed';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import type { WorkspaceNavigationContextValue } from '@/components/appShell/workspace/WorkspaceNavigationContext';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { teamSummaryFixture, teamCapabilitiesFixture } from '@/dev/testkit/fixtures/teamFixtures';
import { resetTeamsSnapshotsForTests } from '@/sync/store/teams/teamsSnapshots';
import { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { getActionSpec} from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema} from '@happier-dev/protocol/actions/actionIds';
import { StrictJsonValueSchema} from '@happier-dev/protocol/json/strictJsonValue';
import { WorkflowRunStartRequestV1Schema, WorkflowInvocationListRequestV1Schema,
    type WorkflowRunGetResultV1} from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowRunRecipientCensusResponseV1Schema} from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import {
    sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1,
    serializeWorkflowStoredContentEnvelopeV1} from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { WorkflowProgressEnvelopeV1Schema, type WorkflowInvocationDetailV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { materializeWorkflowAcceptedSnapshotV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { removeWorkflowBlock } from '@happier-dev/protocol/workflows/workflowDefinitionEditV1';
import { zodSchemaToJsonSchemaObject } from '@happier-dev/protocol/actions/actionInputJsonSchema';
import { createAuthoringMemoryHttpBoundary } from '@/dev/testkit/mocks/authoringMemoryHttp';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createAccountTokenForTests, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { workflowRunStoreKey } from '@/sync/store/domains/workflowRuns';
import { getPersistenceStorage } from '@/sync/domains/state/persistenceStorage';
import { WORKFLOW_DEVICE_DRAFT_PREFIX } from './useWorkflowDeviceDraft';

const runStart = vi.fn<(request: ReturnType<typeof WorkflowRunStartRequestV1Schema.parse>, project: unknown) => Promise<unknown>>();
let runFailure: Readonly<{ errorCode: string; error: string }> | null = null;
const runBoundaries = new Map<string, Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>>>();
const viewport = vi.hoisted(() => ({ width: 1280 }));
const yamlWebView = vi.hoisted(() => ({ draft: '', messages: [] as Array<{ type: string; payload?: { reveal?: { line: number }; line?: number; requestId?: string } }> }));
const appliedHome = vi.hoisted(() => ({ serverId: 'server-a', serverUrl: 'https://server-a.example', generation: 0 }));
const savedWorkflowFile = vi.hoisted(() => vi.fn(async () => {}));
// Writing the person's file is the platform boundary.
vi.mock('@/sync/domains/workflows/workflowDocumentFile', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/sync/domains/workflows/workflowDocumentFile')>(),
    saveWorkflowDocument: savedWorkflowFile,
}));
const routeBoundary = vi.hoisted(() => ({ pathname: '/workflows/new', params: {} as Record<string, string>, platform: 'ios', credentials: null as { token: string } | null }));
vi.mock('react-native', async () => {
    const { createReactNativeNativeMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeNativeMock({ platformOS: 'ios' }, {
        Platform: { get OS() { return routeBoundary.platform; }, select: (values: Record<string, unknown>) => values[routeBoundary.platform] ?? values.default },
        useWindowDimensions: () => ({ width: viewport.width, height: 844, scale: 1, fontScale: 1 }),
    });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
// The renderer has no viewport. Keep the real picker and its rows inside the recycler boundary.
vi.mock('@legendapp/list/react-native', async () =>
    (await import('@/dev/testkit/mocks/legendList')).createLegendListModuleMock({ renderItems: true }));
// Expo navigation is a platform boundary; Account, auth, workspace state and guards stay real.
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ pathname: () => routeBoundary.pathname, params: () => routeBoundary.params }).module;
});
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }));
vi.mock('@/components/ui/code/editor/CodeEditor', async () => import('@/components/ui/code/editor/CodeEditor.native'));
vi.mock('react-native-webview', () => ({
    WebView: React.forwardRef<{ postMessage: (data: string) => void },
        { onMessage: (event: { nativeEvent: { data: string } }) => void }>(function WorkflowTestWebView({ onMessage }, ref) {
        React.useImperativeHandle(ref, () => ({
            postMessage: data => {
                const message = JSON.parse(data) as { type: string; payload?: { requestId?: string } };
                yamlWebView.messages.push(message);
                if (message.type !== 'requestDoc' || !message.payload?.requestId) return;
                onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, type: 'docSnapshot',
                    payload: { requestId: message.payload.requestId, doc: yamlWebView.draft } }) } });
            },
        }), [onMessage]);
        return null;
    }),
}));
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string, params) => key === 'errors.errorWithCode'
        ? `${key}:${params?.code}` : key === 'workflows.interchange.importFailedInvalidYamlAt'
            ? `${key}:${params?.line}:${params?.column}` : key });
});

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
installDisconnectedServerSocketBoundary();
beforeAll(loadSyncSingletonForTests);
// Install genuine network leaves before these real owners bind their scoped transport.
const { WorkflowEditorHostScreen } = await import('./WorkflowEditorHostScreen');
const { WorkflowBuiltinEditorHostScreen } = await import('./WorkflowCatalogEditorHostScreen');
const { AgentInputChipPickerPanel } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerPanel');
const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
const { AgentInput } = await import('@/components/sessions/agentInput');
const { SessionAuthoringControls } = await import('@/components/sessions/authoring/controls/SessionAuthoringControls');
const { WorkflowTriggerSection } = await import('../triggers/WorkflowTriggerSection');
const { editWorkflowTriggerDraft } = await import('../triggers/workflowTriggerDraft');
const { WorkspaceProvider } = await import('@/components/appShell/workspace/WorkspaceProvider');
const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { WorkspaceRouteEntry } = await import('@/components/appShell/workspace/createWorkspaceRouteEntry');
const { useDestinationParams } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { SplitCanvasLeafFrame } = await import('@/components/appShell/splitCanvas/components/SplitCanvasLeafFrame');
const { resolveCompactAppDestinations } = await import('@/components/appShell/destinations/compactAppDestinationCatalog');
const { clearActiveUnsavedChangesGuard } = await import('@/utils/navigation/runGuardedNavigation');
const { resetTeamsDirectoryEngineForTests } = await import('@/sync/engine/teams/teamsDirectoryEngine');
const { getStorage } = await import('@/sync/domains/state/storageStore');
const { ModalProvider } = await import('@/modal');
const { AuthProvider, InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
const { createWorkflowDefinition, updateWorkflowDefinition } = await import('@/sync/domains/workflows/workflowDefinitionActions');
const { apiSocket } = await import('@/sync/api/session/apiSocket');
let previousAppliedSnapshot = getAppliedActiveServerSnapshot();
let previousRuntimeAvailable = isAppliedActiveServerRuntimeAvailable();
const storageRoute = '/v3/automations/runs/workflow-storage';
let accountConnection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;

function createWorkflowRunSummaryFixture(overrides: Parameters<typeof createRunFixture>[0] = {}) {
    return createRunFixture({ ownerAccountId: 'account-a', ...overrides });
}

function runKeyCensus(runId: string) {
    return WorkflowRunRecipientCensusResponseV1Schema.parse({ runId, ownerAccountId: 'account-a',
        access: 'owner', encryptionMode: 'plain', dataEncryptionKey: null, callerDataEncryptionKey: null,
        recipients: [], visibleTeamId: null, ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
}

async function renderScreen(element: React.ReactElement, options: Parameters<typeof renderTestScreen>[1] & { signedInShell?: boolean } = {}) {
    const Wrapper = options.wrapper;
    // The application shell owns an established modal host before a destination can open Start.
    const screen = await renderTestScreen(<></>, {
        ...options,
        createNodeMock: element => {
            const host = options.createNodeMock?.(element);
            // The native scroll port exists on real modal bodies, even when the renderer has no viewport.
            return element.type === 'ScrollView' ? { scrollTo() {}, ...(host && typeof host === 'object' ? host : {}) } : host ?? null;
        },
        wrapper: ({ children }) => {
            const content = <ModalProvider>{Wrapper ? <Wrapper>{children}</Wrapper> : children}</ModalProvider>;
            return options.signedInShell
                ? <InjectedAuthProvider credentials={routeBoundary.credentials}>{content}</InjectedAuthProvider>
                : <AuthProvider initialCredentials={routeBoundary.credentials}>{content}</AuthProvider>;
        },
    });
    await screen.update(element);
    return screen;
}

function startRequests() {
    return runStart.mock.calls.map(([request]) => request);
}

async function addComposerHome(name: string, serverUrl: string) {
    const serverIdentityId = `srv_composer-${new URL(serverUrl).hostname.replaceAll('.', '-')}`;
    const id = await home.addHome({ name, serverUrl, accountId: 'account-a', serverIdentityId,
        credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) } });
    runBoundaries.set(new URL(serverUrl).origin, await createExternalActionAccountHttpBoundary({
        serverUrl, serverIdentityId, accountId: 'account-a', machineId: 'machine-1', tokenEpoch: 0,
        actionId: 'workflow.run.start', execute: (raw, { target }) => runStart(WorkflowRunStartRequestV1Schema.parse(raw), target.project),
        failure: () => runFailure,
    }));
    if (accountConnection) {
        await (await import('@/sync/runtime/orchestration/connectionManager')).switchConnectionToActiveServer();
        await (await import('@/sync/sync')).sync.awaitBootstrapForegroundAcquisition();
        await waitForHomeGovernance(() => expect(getStorage().getState().isDataReady).toBe(true));
    }
    return { id, serverIdentityId };
}

function definitionWrites() {
    return home.requests.filter(request => request.path.startsWith('/v1/artifacts')
        && request.path !== '/v1/artifacts/read' && request.input !== null);
}

function automationWrites() {
    return home.requests.filter(request => request.path.startsWith('/v3/automations')
        && request.path.split('?')[0] !== '/v3/automations/query' && request.path !== storageRoute && request.input !== null);
}

function expectNoWorkflowWrites() {
    expect(definitionWrites()).toEqual([]);
    expect(automationWrites()).toEqual([]);
    expect(startRequests()).toEqual([]);
}

/**
 * Workflow settings are a companion of the editor's detail navigation (detail-navigation T1/T2/T6):
 * the rendered companion rail offers them and its select handler is the rail/overflow tap.
 */
async function readWorkflowCompanionRail(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const { WorkflowCompanionNavigation } = await import('../navigation/WorkflowNavigationViews');
    const rail = screen.root.findAllByType(WorkflowCompanionNavigation)[0];
    if (!rail) throw new Error('Missing workflow companion navigation');
    return rail;
}

async function readCompanionIds(screen: Awaited<ReturnType<typeof renderScreen>>): Promise<readonly string[]> {
    return (await readWorkflowCompanionRail(screen)).props.model.items.map((item: { id: string }) => item.id);
}

/** The workflow's long tail: More settings at the foot of How and where it runs (round 1116b change e). */
async function openMoreSettings(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const prefix = screen.findByTestId('workflow-builtin-how-where') ? 'workflow-builtin' : 'workflow-editor';
    if (screen.findByTestId(`${prefix}-more-settings-toggle`) === null) await screen.pressByTestIdAsync(`${prefix}-how-where-caret`);
    await screen.pressByTestIdAsync(`${prefix}-more-settings-toggle`);
}

/** When it runs: the page's trigger card, opened in place when a saved workflow shows it closed. */
async function openWhenItRuns(screen: Awaited<ReturnType<typeof renderScreen>>) {
    if (screen.findByTestId('workflow-editor-when-body') === null) await screen.pressByTestIdAsync('workflow-editor-when-caret');
}

function readWhenItRunsTriggers(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const section = screen.root.findAllByType(WorkflowTriggerSection).find(node => node.props.presentation !== 'sentence');
    if (!section) throw new Error('Missing workflow trigger card');
    return section.props;
}

function expectEnabledAccessibleButton(screen: Awaited<ReturnType<typeof renderScreen>>, testID: string) {
    const control = screen.findHostByTestId(testID);
    if (!control) throw new Error(`Missing accessory control: ${testID}`);
    expect(control.type).toBe('Pressable');
    expect(control.props).toMatchObject({
        accessibilityRole: 'button',
        accessibilityLabel: expect.stringMatching(/\S/),
        disabled: false,
    });
    // The canonical native stub preserves raw props. React Native Pressable defaults
    // accessible/focusable to true; enabled React Native Web Pressable defaults tabIndex to 0.
    expect(control.props.accessibilityState?.disabled).not.toBe(true);
    expect(control.props.accessible).not.toBe(false);
    expect(control.props.focusable).not.toBe(false);
    expect(control.props.tabIndex).not.toBe(-1);
    return control;
}

function savedAgentDefinition() {
    return createWorkflowDefinitionFixture({ defaults: {
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    } });
}

async function seedSavedDefinition(definitionId: string, definition = savedAgentDefinition(),
    title = 'Saved draft', access: 'owner' | 'view' | 'edit' | 'admin' = 'owner') {
    await createWorkflowDefinition({ definitionId, definition, metadata: { title } });
    const row = home.artifacts(appliedHome.serverId).read(definitionId);
    if (!row) throw new Error('Missing produced saved definition');
    if (access !== 'owner') home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}`, { body: { ...row, access } });
    home.requests.splice(0);
    return row;
}

async function acceptedStorage(detail: WorkflowRunGetResultV1) {
    const context = detail.acceptedContext;
    if (!detail.definition || !context || context.machineId === null) throw new Error('Fixture requires accepted content on a Machine');
    const run = detail.run;
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: detail.authoredDefinition ?? detail.definition,
        admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
            readActionContract: async actionId => {
                const spec = getActionSpec(ActionIdSchema.parse(actionId));
                if (!spec.outputSchema) throw new Error('Accepted Action requires its canonical result contract');
                return {
                    inputSchema: StrictJsonValueSchema.parse(zodSchemaToJsonSchemaObject(spec.inputSchema, { target: 'draft-7' })),
                    outputSchema: StrictJsonValueSchema.parse(zodSchemaToJsonSchemaObject(spec.outputSchema, { target: 'draft-7' })),
                };
            } },
        ingressContext: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
        roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.claude/claude' } },
        context: { ...context, authorization: { principal: { kind: 'host' } } } });
    if (!accepted.ok) throw new Error(`Fixture materialization failed: ${JSON.stringify(accepted.error)}`);
    const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: run.ownerAccountId, runId: run.id }, acceptedSnapshot: accepted.snapshot }));
    const keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ runId: run.id, ownerAccountId: run.ownerAccountId,
        access: 'owner', encryptionMode: 'plain', dataEncryptionKey: null, callerDataEncryptionKey: null,
        recipients: [], visibleTeamId: run.visibleTeamId, ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
    return { run, acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null, keyCensus };
}

function storedProgress(detail: WorkflowInvocationDetailV1, accountId: string) {
    const index = detail.index;
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId, runId: index.runId, recordId: index.id,
            sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt },
        progress: WorkflowProgressEnvelopeV1Schema.parse(detail.progress) }));
}

describe('editor workflow composer', () => {
    it('keeps a selected Workflow input binding when the composer publishes its token in the same turn', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({
            defaults: savedAgentDefinition().defaults,
            inputs: [{ name: 'subject', valueType: 'string', required: true }],
            blocks: [{ kind: 'step', id: 'prompt', document: { text: 'Summarize @', references: [], attachments: [] },
                input: [], result: { kind: 'text' } }],
        }));
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { ScopedAuthoringComposer } = await import('@/components/sessions/authoring/ScopedAuthoringComposer');
        await screen.pressByTestIdAsync('workflow-editor-step-prompt-summary-prompt');
        const composer = screen.root.findByType(ScopedAuthoringComposer);
        const suggestion = composer.props.additionalSuggestions?.('@subject').find(row => row.kind === 'composerReference');
        if (!suggestion || suggestion.kind !== 'composerReference' || !suggestion.structuredInput || !('ref' in suggestion.structuredInput)) {
            throw new Error('Expected the real Workflow input suggestion');
        }
        const reference = suggestion.structuredInput;
        const { resolveComposerSuggestionKind } = await import('@/components/autocomplete/composerSuggestionKinds');
        // Reference selection and the portable document publication happen before React renders
        // the newly appended input. Both writes must read the current draft, not the rendered one.
        await act(async () => {
            // AgentInput dispatches through the kind; invoking selectionEffect directly would
            // hide a missing composerReference registration and pass while the real picker fails.
            await resolveComposerSuggestionKind(suggestion.kind).applySelection?.({
                suggestion, inputText: 'Summarize @', selection: { start: 11, end: 11 }, activeWord: null,
            });
            composer.props.onChangeDocument?.({ text: `Summarize ${suggestion.text} `,
                references: [{ ...reference, token: suggestion.text }], attachments: [] });
        });
        const draft = screen.root.findByType(WorkflowEditorBody).props.draftStore.get();
        expect(draft.blocks[0]).toMatchObject({ kind: 'step', input: [{ kind: 'input', name: 'subject' }],
            document: { text: `Summarize ${suggestion.text} `, references: [{ ref: 'workflowInput:0' }] } });
        const { validateWorkflowEditorDraft } = await import('@/sync/domains/workflows/workflowAuthoring');
        expect(validateWorkflowEditorDraft(draft).issues.filter(issue => issue.path.includes('/document/references/'))).toEqual([]);
        expectNoWorkflowWrites();
    });

    it.each([
        { kind: 'new-session', admission: 'readiness' }, { kind: 'trigger', admission: 'readiness' },
        { kind: 'new-session', admission: 'shell' }, { kind: 'trigger', admission: 'shell' },
        { kind: 'new-session', admission: 'remote' }, { kind: 'trigger', admission: 'remote' },
        { kind: 'new-session', admission: 'route' }, { kind: 'trigger', admission: 'route' },
    ] as const)('retains the second pinned $kind handoff through $admission admission and readiness settlement', async ({ kind, admission }) => {
        const { storeNewSessionAutomationHandoffSeed, readNewSessionAutomationHandoffSeed } = await import('@/sync/domains/workflows/newSessionAutomationHandoffSeed');
        const { storeTriggerWorkflowSeed, readTriggerWorkflowSeed } = await import('../triggers/triggerWorkflowSeed');
        const { buildWorkflowEditorDraftFromDefinition } = await import('@/sync/domains/workflows/workflowAuthoring');
        const { authoringComposerSeedFromSnapshot } = await import('@/components/sessions/authoring/authoringComposerCustody');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { createWorkspaceState } = await import('@/components/appShell/workspace/workspaceState');
        const { useWorkspacePresentation } = await import('@/components/appShell/workspace/useWorkspaceShellEnabled');
        const { workspaceLayoutScopeKey, serializeWorkspaceLayout } = await import('@/components/appShell/workspace/workspacePersistence');
        const param = kind === 'new-session' ? 'newSessionDraftSeedId' : 'triggerWorkflowSeedId';
        const seed = (text: string) => {
            const definition = createWorkflowDefinitionFixture({ blocks: [{ kind: 'step', id: 'prompt',
                document: { text, references: [], attachments: [] }, input: [], result: { kind: 'text' } }] });
            return kind === 'new-session'
                ? storeNewSessionAutomationHandoffSeed({ name: text, description: null, enabled: true,
                    draft: buildWorkflowEditorDraftFromDefinition({ draftId: `workspace-${text}`, name: text, definition }), project: null, triggers: [],
                    composer: authoringComposerSeedFromSnapshot('prompt', { text, references: [], attachments: [] }) })
                : storeTriggerWorkflowSeed({ definition, retarget: { scope: 'account', automationId: '00000000-0000-4000-8000-000000000294',
                    triggerId: 'trigger', expectedRevision: 1 } });
        };
        if (admission === 'remote') {
            appliedHome.serverUrl = 'https://workspace-peer.test';
            appliedHome.serverId = (await addComposerHome('Workspace peer', appliedHome.serverUrl)).id;
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            const token = home.findByServerUrl(appliedHome.serverUrl)?.token;
            if (!token) throw new Error('Missing synthetic Account credential');
            routeBoundary.credentials = { token };
            const scope = { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' };
            getStorage().setState({ profileScope: scope, settingsScope: scope });
        }
        if (admission === 'shell' || admission === 'route') {
            // The browser this case becomes keeps its own sign-in; without it the shell would retire the Account the handoff was stored under.
            const token = home.findByServerUrl(appliedHome.serverUrl)?.token;
            if (!token) throw new Error('Missing synthetic Account credential');
            routeBoundary.credentials = { token };
            const stored = new Map<string, string>();
            vi.stubGlobal('localStorage', { get length() { return stored.size; }, key: (index: number) => [...stored.keys()][index] ?? null,
                getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); },
                removeItem: (key: string) => { stored.delete(key); }, clear: () => stored.clear() });
            routeBoundary.platform = 'web';
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            expect(await TokenStorage.setCredentialsForServerUrl(appliedHome.serverUrl, { serverId: appliedHome.serverId }, { token })).toBe(true);
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        }
        const first = seed('FIRST');
        routeBoundary.params = { [param]: first };
        const catalog = resolveCompactAppDestinations({ pages: [], builtins: { workflows: true, inbox: false, friends: false, externalSessions: false } });
        const { resolveDestinationRefFromHref } = await import('@/components/appShell/destinations/compactAppDestinationCatalog');
        const target = resolveDestinationRefFromHref(catalog, `/workflows/new?${param}=${first}`);
        if (!target) throw new Error('Workflow seed route was not admitted');
        const pinned = { id: 'pinned-editor', target, pinned: true, preview: false };
        let remoteRecord: import('@/components/appShell/workspace/workspaceSyncedTabs').SharedWorkspaceTabs = {
            v: 1, order: [pinned.id], tabsById: { [pinned.id]: pinned }, pairs: [],
        };
        let remoteVersion = 1;
        let kvWrites = 0;
        let kvReadVersion = 0;
        if (admission === 'remote') {
            const { encodeBase64StoredJsonContentEnvelope, decodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
            home.answer(appliedHome.serverId, '/v1/account/encryption/currentness', { body: {
                mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
            } });
            home.answer(appliedHome.serverId, 'POST /v1/kv/bulk', { select: () => {
                kvReadVersion = remoteVersion;
                return { body: { values: [{
                    key: 'workspace:tabs:v1', value: encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: remoteRecord }), version: remoteVersion,
                }] } };
            } });
            home.answer(appliedHome.serverId, 'POST /v1/kv', { select: input => {
                const parsed = (input as { mutations: { key: string; value: string }[] }).mutations[0];
                const opened = decodeBase64StoredJsonContentEnvelope(parsed.value);
                if (parsed.key !== 'workspace:tabs:v1' || opened?.t !== 'plain') throw new Error('Unexpected KV fixture write');
                remoteRecord = opened.v as typeof remoteRecord;
                kvWrites++;
                return { body: { success: true, results: [{ key: parsed.key, version: ++remoteVersion }] } };
            } });
        }
        if (admission === 'shell' || admission === 'route') {
            const location = new URL(admission === 'route' ? '/new' : `/workflows/new?${param}=${first}`, 'https://happier.invalid');
            const history = { state: null as unknown,
                replaceState: (state: unknown, _unused: string, href?: string | URL | null) => {
                    history.state = state;
                    if (!href) return;
                    location.href = new URL(href, location.href).href;
                },
                pushState: (state: unknown, unused: string, href: string) => history.replaceState(state, unused, href), go: () => {},
            };
            const events = new EventTarget();
            vi.stubGlobal('window', { location, history, sessionStorage: { getItem: () => 'main' },
                addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
                dispatchEvent: events.dispatchEvent.bind(events) });
        }
        const scopeKey = workspaceLayoutScopeKey({ serverId: getActiveServerSnapshot().serverId, accountId: 'account-a', windowId: 'main' });
        const { workspaceLayoutsState } = await import('@/sync/domains/state/filePaneUiState');
        workspaceLayoutsState.set(scopeKey, serializeWorkspaceLayout(createWorkspaceState(pinned)));
        getStorage().setState({ isDataReady: admission === 'shell' });
        let workspace: WorkspaceNavigationContextValue | undefined;
        function Body() {
            const params = useDestinationParams<Record<string, string>>();
            return <WorkflowEditorHostScreen source={{ kind: 'new', [param]: params[param] }} />;
        }
        let openExpoEntry: (() => void) | undefined;
        // `shell` admission starts deferred: the workspace claims routes without hosting them.
        let releaseDeferred: (() => void) | undefined;
        function ExpoScene() {
            const [open, setOpen] = React.useState(admission !== 'route');
            openExpoEntry = () => setOpen(true);
            return open ? <WorkspaceRouteEntry Body={Body} /> : null;
        }
        function Host() {
            const presentation = useWorkspacePresentation();
            const [deferred, setDeferred] = React.useState(admission === 'shell');
            releaseDeferred = () => setDeferred(false);
            return <AppPaneProvider><WorkspaceProvider enabled={admission !== 'shell' || (!deferred && presentation === 'shell')}
                deferred={deferred} catalog={catalog}>{navigation => {
            workspace = navigation;
            return <>
                <ExpoScene />
                {navigation.active ? Object.values(navigation.state.tabs).filter(tab => tab.target.params[param]).map(tab => <DestinationInstanceHost key={tab.id}
                    tabId={tab.id} ref={tab.target} pathname="/workflows/new" focused visible navigation={navigation.navigationForTab(tab.id)}>
                    <WorkspaceRouteEntry Body={Body} />
                </DestinationInstanceHost>) : null}
            </>;
            }}</WorkspaceProvider></AppPaneProvider>;
        }
        // The handoff originates in an already authenticated shell. The synthetic
        // browser host must preserve that same Account while exposing its URL.
        const screen = await renderScreen(<Host />, { signedInShell: admission === 'shell' || admission === 'route' });
        if (admission === 'route') {
            // Expo can commit its new scene before its browser-history mirror.
            // The parent still projects the preceding unhosted /new location.
            expect(workspace?.ownsRoute).toBe(false);
            await act(async () => openExpoEntry?.());
        }
        // Cold restoration must not lend seed custody to a temporary Expo body.
        expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(0);
        expect(kind === 'new-session' ? readNewSessionAutomationHandoffSeed(first) : readTriggerWorkflowSeed(first)).not.toBeNull();
        await act(async () => {
            if (admission === 'route') window.history.pushState({}, '', `/workflows/new?${param}=${first}`);
            releaseDeferred?.();
            getStorage().setState({ isDataReady: true });
        });
        if (admission === 'shell' || admission === 'route') {
            // The web editor shows the seed on the resting card until the person opens its prompt.
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
            await screen.pressByTestIdAsync('workflow-editor-step-prompt-summary-prompt');
        }
        expect(screen.root.findByType(AgentInput).props.value).toBe('FIRST');
        expect(workspace?.state.tabs['pinned-editor'].pinned).toBe(true);
        if (admission === 'remote') await vi.waitFor(() => expect(workspace?.tabSyncStatus).toBe('synced'));
        const second = seed('SECOND');
        await act(async () => {
            workspace?.navigationForTab('pinned-editor').setParams?.({ [param]: second });
            // The Expo boundary mirrors the URL committed by the real workspace
            // adapter; settlement must not feed it the superseded FIRST route.
            routeBoundary.params = { [param]: second };
        });
        const input = screen.root.findByType(AgentInput);
        expect(input.props.value).toBe('SECOND');
        expect(kind === 'new-session' ? readNewSessionAutomationHandoffSeed(second) : readTriggerWorkflowSeed(second)).toBeNull();
        await act(async () => {
            const body = screen.root.findByType(WorkflowEditorBody);
            body.props.onChange({ ...body.props.draftStore.get(), name: 'Keep my workspace edit' });
        });
        const draftId = screen.root.findByType(WorkflowEditorBody).props.draftStore.get().draftId;
        if (admission === 'remote') {
            const { dispatchKvBatchUpdate } = await import('@/sync/engine/socket/kvUpdateDispatcher');
            const peerTarget = { kind: 'workflows', params: { workspacePathname: '/workflows/new', [param]: 'peer-only-consumed-seed' } };
            for (const peerId of ['pinned-editor', 'peer-singleton']) {
                remoteRecord = { v: 1, order: [peerId], pairs: [], tabsById: {
                    [peerId]: { id: peerId, target: peerTarget, pinned: true },
                } };
                remoteVersion++;
                await act(async () => dispatchKvBatchUpdate({ kvUpdate: { changes: [{ key: 'workspace:tabs:v1', value: null, version: remoteVersion }] },
                    credentials: routeBoundary.credentials!, shouldContinue: () => true, applyTodoSocketUpdates: async () => {},
                    invalidateTodosSync: () => {}, log: { log: () => {} } }));
                // The import reads the peer record; this window keeps its mounted destination.
                await vi.waitFor(() => expect(kvReadVersion).toBe(remoteVersion));
                await act(async () => {});
                expect(screen.root.findByType(AgentInput)).toBe(input);
                expect(workspace?.state.groups['group:1'].activeTabId).toBe('pinned-editor');
                expect(workspace?.state.tabs['pinned-editor'].target.params[param]).toBe(second);
                expect(input.props.value).toBe('SECOND');
                expect(screen.root.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ draftId, name: 'Keep my workspace edit' });
            }
            // Where a tab stands belongs to this device: neither the handoff nor the peer's record is written back.
            expect(kvWrites).toBe(0);
        }
        // A late persisted-layout publication must not replace an admitted editor.
        await act(async () => workspaceLayoutsState.set(scopeKey, serializeWorkspaceLayout(createWorkspaceState(pinned))));
        expect(screen.root.findByType(AgentInput)).toBe(input);
        expect(input.props.value).toBe('SECOND');
        const lifetime = captureActiveServerAccountScopeLifetime();
        await act(async () => getStorage().setState({ isDataReady: false }));
        expect(captureActiveServerAccountScopeLifetime()).toBe(lifetime);
        expect(lifetime?.isCurrent()).toBe(true);
        expect(screen.root.findByType(AgentInput)).toBe(input);
        await act(async () => getStorage().setState({ isDataReady: true }));
        expect(screen.root.findByType(AgentInput)).toBe(input);
        expect(input.props.value).toBe('SECOND');
        expect(screen.root.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ draftId, name: 'Keep my workspace edit' });
        await screen.unmount();
    });

    it.each([
        ['new-session', 'first hydration'], ['trigger', 'first hydration'],
        ['new-session', 'refresh'], ['trigger', 'refresh'],
    ] as const)('retains adopted %s bytes and edits when real repository %s completes', async (kind, phase) => {
        const { createDeferred } = await import('@/dev/testkit');
        const repository = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { canonicalSessionDraftAddressV2, createSessionDraftPrivatePayloadV2} = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const { storeNewSessionAutomationHandoffSeed, readNewSessionAutomationHandoffSeed } = await import('@/sync/domains/workflows/newSessionAutomationHandoffSeed');
        const { storeTriggerWorkflowSeed, readTriggerWorkflowSeed } = await import('../triggers/triggerWorkflowSeed');
        const { buildWorkflowEditorDraftFromDefinition } = await import('@/sync/domains/workflows/workflowAuthoring');
        const { authoringComposerSeedFromSnapshot } = await import('@/components/sessions/authoring/authoringComposerCustody');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const scope = { serverId: appliedHome.serverId, accountId: 'account-a' };
        const address = { kind: 'newSession' as const, draftId: '00000000-0000-4000-8000-000000000292' };
        const records = new Map<string, import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftRecordV2>();
        const listStarted = createDeferred<void>();
        const release = createDeferred<void>();
        let holdList = false;
        // Network and encryption are system boundaries. Repository reconciliation,
        // seed custody, lifetime, host and composer remain their real implementations.
        const transport: import('@/sync/ops/sessionDrafts/sessionDraftRepository').SessionDraftRepositoryTransport = {
            list: async () => {
                if (holdList) { listStarted.resolve(); await release.promise; }
                return { items: [], nextAfter: undefined };
            },
            read: async (requested) => {
                const record = records.get(canonicalSessionDraftAddressV2(requested));
                return !record ? { status: 'absent' } : record.content === null ? { status: 'deleted', record } : { status: 'present', record };
            },
            mutate: async (request) => {
                const key = canonicalSessionDraftAddressV2(request.address);
                const previous = records.get(key);
                if (request.expectedRevision !== (previous?.revision ?? 'absent')) {
                    return { status: 'conflict', current: previous ?? { status: 'absent' } };
                }
                const record = { address: request.address, revision: (previous?.revision ?? -1) + 1,
                    content: request.content, createdAt: 1, updatedAt: 2 };
                records.set(key, record);
                return { status: 'updated', record };
            },
        };
        repository.configureSessionDraftRepository({ scope, syncEnabled: true, transport, cipher: {
            seal: async (target, document) => ({ t: 'plain', v: createSessionDraftPrivatePayloadV2(target, document) }),
            open: async (_target, content) => content.t === 'plain' ? content.v.document : null,
        } });
        let screen: Awaited<ReturnType<typeof renderScreen>> | null = null;
        let hydration: ReturnType<typeof repository.ensureSessionDraftRepositoryHydrated> | null = null;
        try {
            if (phase === 'refresh') await repository.ensureSessionDraftRepositoryHydrated(scope);
            const lifetime = captureActiveServerAccountScopeLifetime();
            holdList = true;
            hydration = repository.ensureSessionDraftRepositoryHydrated(scope);
            await listStarted.promise;
            repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'source prompt' }, materializationIntent: 'userEdit' });
            const definition = createWorkflowDefinitionFixture({ blocks: [{ kind: 'step', id: 'prompt',
                document: { text: 'SECOND', references: [], attachments: [] }, input: [], result: { kind: 'text' } }] });
            const draft = buildWorkflowEditorDraftFromDefinition({ draftId: 'hydrating-handoff', name: 'SECOND', definition });
            const id = kind === 'new-session'
                ? storeNewSessionAutomationHandoffSeed({ name: 'SECOND', description: null, enabled: true, draft, project: null, triggers: [],
                    composer: authoringComposerSeedFromSnapshot('prompt', { text: 'SECOND', references: [], attachments: [] }) })
                : storeTriggerWorkflowSeed({ definition, retarget: { scope: 'account', automationId: '00000000-0000-4000-8000-000000000293',
                    triggerId: 'trigger', expectedRevision: 1 } });
            const source = kind === 'new-session' ? { kind: 'new' as const, newSessionDraftSeedId: id }
                : { kind: 'new' as const, triggerWorkflowSeedId: id };
            screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>);
            const input = screen.root.findByType(AgentInput);
            expect(input.props.value).toBe('SECOND');
            expect(kind === 'new-session' ? readNewSessionAutomationHandoffSeed(id) : readTriggerWorkflowSeed(id)).toBeNull();
            const adoptedId = screen.root.findByType(WorkflowEditorBody).props.draftStore.get().draftId;
            await act(async () => {
                const body = screen!.root.findByType(WorkflowEditorBody);
                body.props.onChange({ ...body.props.draftStore.get(), name: 'Keep my edit' });
                repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'source edit during hydration' }, materializationIntent: 'userEdit' });
            });
            await act(async () => {
                release.resolve();
                await hydration;
                getStorage().setState({ isSessionDraftsReady: true });
                // Completing a same-Account generation publication is not a
                // lifetime retirement or a change of the editor's address.
                publishAppliedActiveServerSnapshot({ ...appliedHome, generation: appliedHome.generation + 1 });
            });
            const document = repository.getSessionDraftSnapshot(scope, address)?.document;
            expect(document && 'composer' in document ? document.composer.text.value : undefined).toBe('source edit during hydration');
            expect(captureActiveServerAccountScopeLifetime()).toBe(lifetime);
            expect(lifetime?.isCurrent()).toBe(true);
            expect(screen.root.findByType(AgentInput)).toBe(input);
            expect(input.props.value).toBe('SECOND');
            expect(screen.root.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ draftId: adoptedId, name: 'Keep my edit' });
        } finally {
            release.resolve();
            await hydration;
            await screen?.unmount();
            repository.configureSessionDraftRepository({ syncEnabled: false });
        }
    });

    it('renews a pending saved-document hydration but preserves an already opened draft after same-Account retirement', async () => {
        const { createDeferred } = await import('@/dev/testkit');
        const { retireActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        const previousApplied = getAppliedActiveServerSnapshot();
        const previousAvailable = isAppliedActiveServerRuntimeAvailable();
        publishAppliedActiveServerSnapshot({ ...appliedHome });
        let screen: Awaited<ReturnType<typeof renderScreen>> | null = null;
        const pending = createDeferred<void>();
        try {
            let reads = 0;
            let firstReadSignal: AbortSignal | null | undefined;
            const definitionId = '00000000-0000-4000-8000-000000000001';
            // The old credential-bound HTTP reply remains pending while the
            // renewed lifetime reads the same producer-created saved revision.
            const saved = home.artifacts(appliedHome.serverId).read(definitionId);
            if (!saved || saved.bodyVersion === undefined) throw new Error('Missing produced saved definition');
            const value = await updateWorkflowDefinition({ definitionId, definition: savedAgentDefinition(),
                metadata: { title: 'Restored document' }, expectedRevision: { headerVersion: saved.headerVersion, bodyVersion: saved.bodyVersion } });
            const row = home.artifacts(appliedHome.serverId).read(value.definitionId);
            home.requests.splice(0);
            home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}`, { select: (_input, request) => {
                const first = reads++ === 0;
                if (first) firstReadSignal = request.signal;
                return { body: row, ...(first ? { respondAfter: pending.promise } : {}) };
            } });
            const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
            screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
            expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(0);
            expect(home.requestsFor(`/v1/artifacts/${definitionId}`)).not.toHaveLength(0);
            await act(async () => retireActiveServerAccountScopeLifetime());
            expect(firstReadSignal?.aborted).toBe(true);
            await waitForHomeGovernance(() => expect(screen!.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const draft = screen.root.findByType(WorkflowEditorBody).props.draftStore.get();
            expect(draft.name).toBe('Restored document');
            await act(async () => retireActiveServerAccountScopeLifetime());
            expect(screen.root.findByType(WorkflowEditorBody).props.draftStore.get()).toBe(draft);
            expect(reads).toBe(2);
        } finally {
            pending.resolve();
            await screen?.unmount();
            publishAppliedActiveServerSnapshot(previousApplied, previousAvailable);
        }
    });

    it('keeps the loop card status on its executable container rather than its latest iteration frame', async () => {
        const { selectWorkflowTestStep } = await import('../editor/useWorkflowTestRunPresentation');
        const definition = createWorkflowDefinitionFixture({ blocks: [{ kind: 'loop', id: 'items',
            repetition: { kind: 'items', items: { kind: 'literal', value: [1] }, execution: 'sequential', failurePolicy: 'fail_stop' },
            body: [{ kind: 'wait', id: 'review', document: { text: 'Review', references: [], attachments: [] } }] }] });
        const root = createWorkflowInvocationIndexFixture({ id: 'root' });
        const loop = createWorkflowInvocationIndexFixture({ id: 'loop', parentRecordId: root.id, sequence: '1', lifecycle: 'running' });
        const frame = createWorkflowInvocationIndexFixture({ id: 'iteration', parentRecordId: loop.id, sequence: '2', lifecycle: 'completed' });
        const window = { invocationIds: [root.id, loop.id, frame.id], nextCursor: null, parentRevision: 1, loaded: true };
        expect(selectWorkflowTestStep({ factsById: { root, loop, iteration: frame }, history: window, attention: window,
            firstFailedId: null }, definition, 'items')).toBe(loop);
    });

    it('rereads an open repository catalog once for its workflow directory and never for unrelated invalidations', async () => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { acknowledgeWorkspaceFileWrites } = await import('@/sync/domains/workspaces/files/workspaceFileAcknowledgements');
        const { clearCachedWorkspaceRepositoryDirectoryEntries } = await import('@/sync/domains/workspaces/files/workspaceRepositoryDirectory');
        const { buildWorkspaceCacheKey } = await import('@/sync/domains/workspaces/workspaceScope');
        const { useRepositoryWorkflowCatalog } = await import('../library/useRepositoryWorkflowCatalog');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const project = { machineId: 'repository-machine', directory: '/repository' };
        const scope = { ...lifetime.scope, machineId: project.machineId, rootPath: project.directory };
        const workspaceCacheKey = buildWorkspaceCacheKey(scope);
        const directoryPath = '.happier/workflows';
        const firstPath = `${directoryPath}/checks.yaml`;
        const addedPath = `${directoryPath}/build.yml`;
        let paths = [firstPath];
        let reads = 0;
        const boundary = await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.list',
            execute: (input, { target }) => {
                expect(input).toEqual({ repositoryOnly: true });
                expect(target).toMatchObject({ kind: 'machine', machineId: project.machineId, project });
                reads += 1;
                return { definitions: [], repoWorkflows: paths.map(path => ({
                    status: 'available', workflow: `repo:${path}`, path, digest: 'a'.repeat(64), consent: 'review_required',
                })) };
            },
        });
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, boundary);
        function CatalogBody({ paths: displayed }: Readonly<{ paths: readonly string[] }>) {
            return <View accessibilityLabel={displayed.join(',')} />;
        }
        function Catalog({ enabled }: Readonly<{ enabled: boolean }>) {
            const catalog = useRepositoryWorkflowCatalog(project, lifetime, enabled);
            return <CatalogBody paths={catalog.rows.map(row => row.path)} />;
        }
        const screen = await renderScreen(<Catalog enabled />);
        try {
            const displayedPaths = () => screen.root.findByType(CatalogBody).props.paths;
            await vi.waitFor(() => expect(displayedPaths()).toEqual([firstPath]), { timeout: 10_000 });
            expect(reads).toBe(1);
            paths = [firstPath, addedPath];
            await act(async () => {
                clearCachedWorkspaceRepositoryDirectoryEntries({ workspaceCacheKey: buildWorkspaceCacheKey({ ...scope, rootPath: '/repository-other' }), directoryPath });
                clearCachedWorkspaceRepositoryDirectoryEntries({ workspaceCacheKey, directoryPath: 'src' });
            });
            expect(reads).toBe(1);
            await act(async () => clearCachedWorkspaceRepositoryDirectoryEntries({ workspaceCacheKey, directoryPath }));
            await vi.waitFor(() => expect(displayedPaths()).toEqual([firstPath, addedPath]), { timeout: 10_000 });
            expect(reads).toBe(2);
            paths = [addedPath];
            await act(async () => {
                acknowledgeWorkspaceFileWrites({ ...scope, accountId: 'another-account' }, [{ path: firstPath, hash: null }]);
                acknowledgeWorkspaceFileWrites(scope, [{ path: `${directoryPath}/notes.txt`, hash: 'changed' }]);
            });
            expect(reads).toBe(2);
            await act(async () => acknowledgeWorkspaceFileWrites(scope, [
                { path: firstPath, hash: null },
                { path: `${scope.rootPath}/${addedPath}`, hash: 'changed' },
            ]));
            await vi.waitFor(() => expect(displayedPaths()).toEqual([addedPath]), { timeout: 10_000 });
            expect(reads).toBe(3);
            await screen.update(<Catalog enabled={false} />);
            await act(async () => {
                clearCachedWorkspaceRepositoryDirectoryEntries({ workspaceCacheKey, directoryPath });
                acknowledgeWorkspaceFileWrites(scope, [{ path: firstPath, hash: 'changed' }]);
            });
            expect(reads).toBe(3);
        } finally {
            await screen.unmount();
        }
    });

    it('keeps an edited repository workflow draft through same-Account credential renewal', async () => {
        const { retireActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { t } = await import('@/text');
        const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const path = '.happier/workflows/checks.yaml';
        const workflow = `repo:${path}`;
        const project = { machineId: 'repository-machine', directory: '/repository' };
        const seedId = storeRepositoryWorkflowTargetSeed({ workflow, project }, lifetime);
        let reads = 0;
        const repositoryBoundary = await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.get',
            execute: (_input, { target }) => {
                expect(target).toMatchObject({ kind: 'machine', machineId: project.machineId, project });
                reads += 1;
                return { workflow, path, digest: (reads === 1 ? 'a' : 'b').repeat(64), consent: 'review_required',
                    document: { kind: 'happier.workflow', version: 1, definition: savedAgentDefinition() }, yaml: 'version: 1\n' };
            },
        });
        // The restored Account uses this Machine transport before the generic Home routes.
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, repositoryBoundary);
        const render = (binding: typeof lifetime) => <AppPaneProvider>
            <WorkflowRepositoryEditorRoute seedId={seedId} lifetime={binding} />
        </AppPaneProvider>;
        const screen = await renderScreen(render(lifetime));
        try {
            // A typed failure is a terminal result, so expose its reason instead
            // of waiting for a visual editor the failed read cannot render.
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody).length
                + screen.root.findAllByType(SurfaceStateCard).filter(card => card.props.kind === 'error').length).toBeGreaterThan(0));
            expect({ errors: screen.root.findAllByType(SurfaceStateCard).filter(card => card.props.kind === 'error')
                .map(card => card.props.reason), checkoutReads: reads,
                transport: home.requests.filter(request => request.path.includes('workflow.definition.get')
                    || request.path.includes(project.machineId)).map(request => request.path),
            }).toMatchObject({ errors: [], checkoutReads: 1 });
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const body = screen.root.findByType(WorkflowEditorBody);
            const draft = { ...body.props.draftStore.get(), name: 'Local edit' };
            await act(async () => body.props.onChange(draft));
            await act(async () => retireActiveServerAccountScopeLifetime());
            await screen.update(render(lifetime));
            // The withdrawn lifetime is a recheck in progress: the editor reads as loading, never as refused.
            const cards = screen.root.findAllByType(SurfaceStateCard);
            expect(cards.filter(card => card.props.title === t('common.unavailable'))).toHaveLength(0);
            expect(cards.some(card => card.props.kind === 'loading')).toBe(true);
            const renewed = captureActiveServerAccountScopeLifetime();
            if (!renewed || renewed === lifetime) throw new Error('Expected fresh Account authority');
            await screen.update(render(renewed));
            await waitForHomeGovernance(() => expect(screen.root.findByType(WorkflowEditorBody).props.draftStore.get().name).toBe('Local edit'));
            expect(reads).toBe(1);
        } finally {
            await screen.unmount();
        }
    });

    it.each([false, true])('compares an edited repository draft with the file on disk (invalid YAML: %s)', async (invalidYaml) => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { Modal } = await import('@/modal');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const path = '.happier/workflows/compare.yaml';
        const workflow = `repo:${path}`;
        const project = { machineId: 'repository-machine', directory: '/repository' };
        const invalidDisk = 'version: [broken\n';
        let reads = 0;
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.get',
            execute: () => {
                reads += 1;
                return { workflow, path, digest: 'a'.repeat(64), consent: 'review_required',
                    document: { kind: 'happier.workflow', version: 1, definition: savedAgentDefinition() }, yaml: 'version: 1\n' };
            },
            failure: () => invalidYaml && reads > 1 ? { errorCode: 'invalid_input', error: 'invalid_input',
                details: { code: 'workflow_document_invalid_yaml', issues: [], yaml: invalidDisk } } : null,
        }));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowRepositoryEditorRoute seedId={storeRepositoryWorkflowTargetSeed({ workflow, project }, lifetime)} lifetime={lifetime} />
        </AppPaneProvider>);
        const openModal = vi.spyOn(Modal, 'show');
        try {
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const body = () => screen.root.findByType(WorkflowEditorBody);
            // Nothing to compare until there is an unsaved draft.
            expect(body().props.menuActions?.find((action: { id: string }) => action.id === 'compareFile')?.disabled).toBe(true);
            await act(async () => body().props.onChange({ ...body().props.draftStore.get(), name: 'Local edit' }));
            await act(async () => { await body().props.menuActions?.find((action: { id: string }) => action.id === 'compareFile')?.onSelect(); });
            if (invalidYaml) {
                await waitForHomeGovernance(() => expect(openModal).toHaveBeenCalledWith(expect.objectContaining({ props: expect.objectContaining({
                    oldText: invalidDisk, filePath: path, newText: expect.stringContaining('kind: happier.workflow'),
                }) })));
            } else {
                await waitForHomeGovernance(() => expect(screen.root.findAll((node) =>
                    node.props.testID === 'workflow-repository-editor-comparison-sheet').length).toBeGreaterThan(0));
            }
            expect(reads).toBe(2);
        } finally {
            openModal.mockRestore();
            await screen.unmount();
        }
    });

    it('opens the repository save-conflict comparison and retains the unsaved draft', async () => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const path = '.happier/workflows/conflict.yaml';
        const workflow = `repo:${path}`;
        const project = { machineId: 'repository-machine', directory: '/repository' };
        const openingDigest = 'a'.repeat(64);
        const diskDigest = 'b'.repeat(64);
        const details = { title: 'Repository review', description: 'Review all tracked changes.' };
        const changedDescription = 'Review the current checkout first.';
        const definition = savedAgentDefinition();
        const writes: unknown[] = [];
        let reads = 0;
        const readBoundary = await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.get',
            execute: () => {
                reads += 1;
                const onDisk = writes.length === 0 ? definition : { ...definition, blocks: [{ ...definition.blocks[0]!, id: 'disk-step' }] };
                return { workflow, path, digest: writes.length === 0 ? openingDigest : diskDigest, consent: 'review_required',
                    document: { kind: 'happier.workflow', version: 1, ...details, definition: onDisk,
                        description: writes.length === 0 ? details.description : changedDescription }, yaml: 'version: 1\n' };
            },
        });
        const writeBoundary = await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.update',
            execute: input => {
                writes.push(input);
            },
            failure: () => ({ errorCode: 'currentness_conflict', error: 'currentness_conflict',
                details: { errorCode: 'hash_mismatch' } }),
        });
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, { ...readBoundary,
            async handle(url, init) { return await readBoundary.handle(url, init) ?? writeBoundary.handle(url, init); } });
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowRepositoryEditorRoute seedId={storeRepositoryWorkflowTargetSeed({ workflow, project }, lifetime)} lifetime={lifetime} />
        </AppPaneProvider>);
        try {
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const body = () => screen.root.findByType(WorkflowEditorBody);
            const draft = body().props.draftStore.get();
            const localDraft = { ...draft, blocks: [{ ...draft.blocks[0]!, id: 'local-step' }] };
            await act(async () => body().props.onChange(localDraft));
            expect(body().props.onSave).toBeTypeOf('function');
            await act(async () => body().props.onSave?.());
            await waitForHomeGovernance(() => expect({ writes: writes.length,
                refusal: screen.root.findAllByType(SurfaceStateCard).filter(card => card.props.kind === 'error').map(card => card.props.reason),
            }).toMatchObject({ writes: 1 }));
            expect(writes[0]).toMatchObject({ workflow, expectedHash: openingDigest, ...details, definition: { blocks: [{ id: 'local-step' }] } });
            await waitForHomeGovernance(() => expect(screen.root.findAll(node =>
                node.props.testID === 'workflow-repository-editor-comparison-sheet-description-saved').length).toBeGreaterThan(0));
            expect(reads).toBe(2);
            expect(body().props.draftStore.get()).toEqual(localDraft);
            expect(body().props.saveStatus).toMatchObject({ kind: 'unsaved' });
        } finally {
            await screen.unmount();
        }
    });

    it.each(['reveals its typed source location', 'keeps unchanged invalid Steps local', 'enables Run after direct Save', 'refuses a real disk change before Save', 'preserves metadata through Steps and YAML'] as const)('repairs the initial malformed repository source: %s', async scenario => {
        const { mkdtemp, mkdir, writeFile, readFile, rm } = await import('node:fs/promises');
        const { tmpdir } = await import('node:os');
        const { join } = await import('node:path');
        const { createHash } = await import('node:crypto');
        const { default: axios } = await import('axios');
        const { createRepositoryWorkflowDefinitions } = await import('../../../../../cli/src/session/actions/repositoryWorkflowDefinitions');
        const { executeConfiguredFilesystemEffect } = await import('../../../../../cli/src/rpc/handlers/fileSystem/filesystemEffectOperation');
        const { createProjectSetupTrustClient } = await import('../../../../../cli/src/workspaces/projectSetup/projectSetupTrust');
        const { createWorkflowActionExecutor } = await import('@happier-dev/protocol/actions/executor/workflowAccountActions');
        const { createWorkflowDefinitionActions } = await import('@happier-dev/protocol/actions/executor/workflowDefinitions');
        const { ActionExecuteFailureSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
        const { WorkflowActionInputSchemasV1 } = await import('@happier-dev/protocol/workflows/actionsV1');
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { serializeWorkflowDocumentYamlV1 } = await import('@happier-dev/protocol/workflows/workflowDocumentV1');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { CodeEditor } = await import('@/components/ui/code/editor/CodeEditor');
        const { WebView } = await import('react-native-webview');
        const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
        const { Modal } = await import('@/modal');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        yamlWebView.draft = '';
        yamlWebView.messages = [];
        const rootPath = await mkdtemp(join(tmpdir(), 'workflow-initial-repair-'));
        const path = '.happier/workflows/repair.yaml';
        const workflow = `repo:${path}`;
        const controlPath = '.happier/workflows/control.yaml';
        const controlWorkflow = `repo:${controlPath}`;
        const project = { machineId: 'repository-machine', directory: rootPath };
        const broken = 'kind: happier.workflow\nversion: 1\ntitle: Old broken title\ndescription: Old broken description\nversion: 1\n';
        const originalDigest = createHash('sha256').update(broken).digest('hex');
        const document = { kind: 'happier.workflow', version: 1, title: 'Repaired title',
            description: 'Repaired first line\nRepaired second line', definition: savedAgentDefinition() } as const;
        const repaired = await serializeWorkflowDocumentYamlV1(document);
        await mkdir(join(rootPath, '.happier/workflows'), { recursive: true });
        await writeFile(join(rootPath, path), broken);
        await writeFile(join(rootPath, controlPath), await serializeWorkflowDocumentYamlV1({ ...document,
            title: 'Known good control', description: 'Control description' }));
        const rows = new Map<string, unknown>();
        // HTTP is the trust store boundary; parsing, trust policy, filesystem effects and CAS stay real.
        const trustGet = vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data: {
            mode: 'plain', updatedAt: 1, version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null,
        } });
        const trustPost = vi.spyOn(axios, 'post').mockImplementation(async (url, body, options) => {
            const bearer = String(options?.headers?.Authorization);
            if (String(url).endsWith('/read')) return { status: 200, data: rows.has(bearer)
                ? { status: 'present', revision: 1, content: rows.get(bearer) } : { status: 'absent' } };
            if (!body || typeof body !== 'object' || !('content' in body)) throw new Error('Expected the trust content to store');
            rows.set(bearer, body.content);
            return { status: 200, data: { status: 'updated', revision: 1, cursor: 1 } };
        });
        const context = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
        const unexpected = (): never => { throw new Error('Unexpected artifact or Run operation'); };
        const definitions = createWorkflowDefinitionActions({ artifactStore: {
            read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected,
        }, encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected });
        const repository = createRepositoryWorkflowDefinitions({ context, rootPath,
                project: { serverId: lifetime.scope.serverId, projectId: 'repair-project' },
                trust: createProjectSetupTrustClient({ credentials: { token: 'author', encryption: null }, serverHttpBaseUrl: 'https://repair-trust.example' }),
                executeFilesystem: ({ actionId, input, context: filesystemContext }) => executeConfiguredFilesystemEffect({
                    workingDirectory: rootPath, accessPolicy: { kind: 'restrictedRoots', roots: [rootPath] },
                }, { actionId, input }, filesystemContext.signal),
            });
        const execute = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, definitions,
            repositoryDefinitions: { ...repository, get: workflow => repository.getEditable(workflow) },
            runs: { execute: unexpected } });
        const reads: unknown[] = [];
        const writes: unknown[] = [];
        const writeFailures: unknown[] = [];
        const boundaries = await Promise.all((['workflow.definition.get', 'workflow.definition.update'] as const).map(async actionId =>
            answerExternalActionAccountForHome(home, appliedHome.serverId, {
                machineId: project.machineId, tokenEpoch: 0, actionId,
                execute: input => {
                    (actionId === 'workflow.definition.get' ? reads : writes).push(input);
                    return actionId === 'workflow.definition.get'
                        ? execute({ actionId, input: WorkflowActionInputSchemasV1[actionId].parse(input), context })
                        : execute({ actionId, input: WorkflowActionInputSchemasV1[actionId].parse(input), context });
                },
                failure: result => {
                    const failure = ActionExecuteFailureSchema.safeParse(result);
                    if (actionId === 'workflow.definition.update' && failure.success) writeFailures.push(failure.data);
                    return failure.success ? failure.data : null;
                },
            })));
        boundaries.push(await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.run.start',
            execute: raw => runStart(WorkflowRunStartRequestV1Schema.parse(raw), project),
        }));
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, { ...boundaries[0]!,
            async handle(url, init) {
                for (const boundary of boundaries) {
                    const response = await boundary.handle(url, init);
                    if (response) return response;
                }
                return null;
            } });
        const catalog = resolveCompactAppDestinations({ pages: [], builtins: { workflows: true, inbox: false, friends: false, externalSessions: false } });
        let workspace: WorkspaceNavigationContextValue | undefined;
        const render = (reference = workflow) => {
            const seedId = storeRepositoryWorkflowTargetSeed({ workflow: reference, project }, lifetime);
            const editor = <WorkflowRepositoryEditorRoute seedId={seedId} lifetime={lifetime} />;
            if (scenario !== 'enables Run after direct Save') return <AppPaneProvider>{editor}</AppPaneProvider>;
            routeBoundary.params = { repositoryEditorSeedId: seedId, serverId: lifetime.scope.serverId };
            return <AppPaneProvider><WorkspaceProvider enabled catalog={catalog}>{navigation => {
                workspace = navigation;
                const state = navigation.state;
                const selected = state.groups[state.focusedGroupId].activeTabId;
                const tab = Object.values(state.tabs).find(candidate => candidate.target.params.repositoryEditorSeedId === seedId);
                return tab ? <DestinationInstanceHost key={tab.id} tabId={tab.id} ref={tab.target} pathname="/workflows/new"
                    focused={selected === tab.id} visible={selected === tab.id} navigation={navigation.navigationForTab(tab.id)}>
                    {editor}
                </DestinationInstanceHost> : null;
            }}</WorkspaceProvider></AppPaneProvider>;
        };
        const screen = await renderScreen(render(controlWorkflow));
        try {
            const editor = () => screen.root.findByType(CodeEditor);
            const body = () => screen.root.findByType(WorkflowEditorBody);
            await waitForHomeGovernance(() => expect(body().props.draftStore.get().name).toBe('Known good control'));
            await screen.update(<></>);
            await screen.update(render());
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(CodeEditor).map(node => node.props.value)).toEqual([broken]));
            expect(screen.root.findAllByType(SurfaceStateCard).some(card => card.props.kind === 'error'
                && card.props.title === 'workflows.interchange.importFailedInvalidYamlAt:5:1' && card.props.reason === undefined)).toBe(true);
            expect(writes).toHaveLength(0);
            expect(rows.size).toBe(0);
            expect(await readFile(join(rootPath, path), 'utf8')).toBe(broken);
            const emit = (type: string, payload: Record<string, unknown>) => invokeTestInstanceHandler(screen.root.findByType(WebView), 'onMessage', {
                nativeEvent: { data: JSON.stringify({ v: 1, type, payload }) },
            });
            await act(async () => { yamlWebView.draft = broken; emit('ready', {}); });
            if (scenario === 'reveals its typed source location') {
                expect(yamlWebView.messages.some(message => message.type === 'reveal' && message.payload?.line === 5
                    || message.type === 'init' && message.payload?.reveal?.line === 5)).toBe(true);
                return;
            }
            if (scenario === 'keeps unchanged invalid Steps local') {
                await screen.pressByTestIdAsync('workflow-repository-editor:steps');
                await waitForHomeGovernance(() => expect(screen.root.findAllByType(CodeEditor).map(node => node.props.value)).toEqual([broken]));
                expect(reads).toEqual([{ workflow: controlWorkflow }, { workflow }]);
                expect(writes).toHaveLength(0);
                expect(rows.size).toBe(0);
                expect(await readFile(join(rootPath, path), 'utf8')).toBe(broken);
                return;
            }
            await act(async () => { yamlWebView.draft = repaired; emit('docChanged', { doc: repaired }); });
            if (scenario !== 'enables Run after direct Save') {
                await screen.pressByTestIdAsync('workflow-repository-editor:steps');
                await waitForHomeGovernance(() => expect(body().props.draftStore.get().name).toBe(document.title));
                expect(body().props.description).toBe(document.description);
                await act(async () => body().props.menuActions.find((action: { id: string }) => action.id === 'yaml').onSelect());
                await waitForHomeGovernance(() => expect(editor().props.value).toBe(repaired));
                // A remounted physical editor needs its own ready handshake.
                await act(async () => emit('ready', {}));
            }
            expect(reads).toEqual([{ workflow: controlWorkflow }, { workflow }]);
            expect(writes).toHaveLength(0);
            expect(rows.size).toBe(0);
            expect(await readFile(join(rootPath, path), 'utf8')).toBe(broken);
            if (scenario === 'refuses a real disk change before Save') {
                const external = await serializeWorkflowDocumentYamlV1({ ...document,
                    title: 'Externally changed title', description: 'External disk description' });
                await writeFile(join(rootPath, path), external);
                const modal = vi.spyOn(Modal, 'show');
                try {
                    await screen.pressByTestIdAsync('workflow-repository-editor:save');
                    await waitForHomeGovernance(() => expect(modal).toHaveBeenCalledWith(expect.objectContaining({
                        props: expect.objectContaining({ oldText: external, newText: repaired }),
                    })));
                    expect(writes).toEqual([{ workflow, expectedHash: originalDigest, yaml: repaired }]);
                    expect(writeFailures).toMatchObject([{ errorCode: 'currentness_conflict', details: { errorCode: 'hash_mismatch' } }]);
                    expect(editor().props.value).toBe(repaired);
                    expect(screen.root.findAllByType(SurfaceStateCard).some(card => card.props.kind === 'error')).toBe(true);
                    expect(await readFile(join(rootPath, path), 'utf8')).toBe(external);
                    expect(rows.size).toBe(0);
                    expect(reads).toEqual([{ workflow: controlWorkflow }, { workflow }, { workflow }]);
                } finally { modal.mockRestore(); }
                return;
            }
            await screen.pressByTestIdAsync('workflow-repository-editor:save');
            await waitForHomeGovernance(() => expect(writes).toEqual([{ workflow, expectedHash: originalDigest, yaml: repaired }]));
            await waitForHomeGovernance(async () => expect(await readFile(join(rootPath, path), 'utf8')).toBe(repaired));
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(SurfaceStateCard)
                .some(card => card.props.accessibilitySemantics === 'status')).toBe(true));
            expect(screen.root.findByProps({ testID: 'workflow-repository-editor:run' }).props.disabled).toBe(false);
            expect(reads).toEqual([{ workflow: controlWorkflow }, { workflow }]);
            if (scenario === 'enables Run after direct Save') {
                // The person's own saved file with nothing to choose starts on this one press.
                const editorState = workspace!.state;
                const editorTabId = editorState.groups[editorState.focusedGroupId].activeTabId;
                await screen.pressByTestIdAsync('workflow-repository-editor:run');
                await waitForHomeGovernance(() => expect(startRequests()).toHaveLength(1));
                expect(startRequests()[0]).toMatchObject({ source: { kind: 'repo', workflow } });
                await waitForHomeGovernance(() => {
                    const state = workspace!.state;
                    expect(state.tabs[state.groups[state.focusedGroupId].activeTabId].target.params.runId).toBe(startRequests()[0]!.runId);
                });
                await act(async () => {
                    const state = workspace!.state;
                    workspace!.navigationForTab(state.groups[state.focusedGroupId].activeTabId).back();
                });
                await waitForHomeGovernance(() => {
                    const state = workspace!.state;
                    expect(state.groups[state.focusedGroupId].activeTabId).toBe(editorTabId);
                    expect(editor().props.value).toBe(repaired);
                });
                return;
            }
            await screen.update(<></>);
            await screen.update(render());
            await waitForHomeGovernance(() => expect(body().props.draftStore.get().name).toBe(document.title));
            expect(body().props.description).toBe(document.description);
        } finally {
            await screen.unmount();
            trustGet.mockRestore();
            trustPost.mockRestore();
            await rm(rootPath, { recursive: true, force: true });
        }
    });

    it('switches an unsaved repository draft between Steps and YAML without rereading the file', async () => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { serializeWorkflowDocumentYamlV1 } = await import('@happier-dev/protocol/workflows/workflowDocumentV1');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { CodeEditor } = await import('@/components/ui/code/editor/CodeEditor');
        const { WebView } = await import('react-native-webview');
        const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const path = '.happier/workflows/switch.yaml';
        const workflow = `repo:${path}`;
        const project = { machineId: 'repository-machine', directory: '/repository' };
        const document = { kind: 'happier.workflow', version: 1, title: 'Checkout review',
            description: 'Review the worktree.', definition: savedAgentDefinition() } as const;
        const yaml = await serializeWorkflowDocumentYamlV1(document);
        let reads = 0;
        runBoundaries.set(new URL(appliedHome.serverUrl).origin, await answerExternalActionAccountForHome(home, appliedHome.serverId, {
            machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.get',
            execute: () => {
                reads += 1;
                return { workflow, path, digest: 'a'.repeat(64), consent: 'review_required', document, yaml };
            },
        }));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowRepositoryEditorRoute seedId={storeRepositoryWorkflowTargetSeed({ workflow, project }, lifetime)} lifetime={lifetime} />
        </AppPaneProvider>);
        try {
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const body = () => screen.root.findByType(WorkflowEditorBody);
            const yamlAction = () => body().props.menuActions.find((action: { id: string }) => action.id === 'yaml');
            const editor = () => screen.root.findByType(CodeEditor);
            const draft = body().props.draftStore.get();
            await act(async () => body().props.onChange({ ...draft, blocks: [{ ...draft.blocks[0]!, id: 'visual-edit' }] }));
            expect(yamlAction()).toMatchObject({ disabled: false });
            await act(async () => yamlAction().onSelect());
            await waitForHomeGovernance(() => expect(editor().props.value).toContain('id: visual-edit'));
            expect(editor().props.value).toContain('title: Checkout review');
            expect(editor().props.value).toContain('description: Review the worktree.');
            const editedYaml = '# Uncommitted note\n' + editor().props.value.replace('id: visual-edit', 'id: yaml-edit');
            const emit = (type: 'ready' | 'docChanged', payload: Record<string, unknown>) => {
                invokeTestInstanceHandler(screen.root.findByType(WebView), 'onMessage', { nativeEvent: { data: JSON.stringify({ v: 1, type, payload }) } });
            };
            const invalidYaml = 'version: [broken\n';
            await act(async () => {
                emit('ready', {});
                yamlWebView.draft = invalidYaml;
                emit('docChanged', { doc: invalidYaml });
            });
            expect(editor().props.value).toBe(invalidYaml);
            await screen.pressByTestIdAsync('workflow-repository-editor:steps');
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(SurfaceStateCard)
                .some(card => card.props.kind === 'error')).toBe(true));
            expect(editor().props.value).toBe(invalidYaml);
            yamlWebView.draft = editedYaml;
            await screen.pressByTestIdAsync('workflow-repository-editor:steps');
            await waitForHomeGovernance(() => expect(body().props.draftStore.get().blocks[0].id).toBe('yaml-edit'));
            expect(body().props.saveStatus).toMatchObject({ kind: 'unsaved' });
            await act(async () => yamlAction().onSelect());
            await waitForHomeGovernance(() => expect(editor().props.value).toBe(editedYaml));
            expect(reads).toBe(1);
        } finally {
            await screen.unmount();
        }
    });

    beforeEach(async () => {
        routeBoundary.pathname = '/workflows/new';
        routeBoundary.params = {};
        routeBoundary.platform = 'ios';
        routeBoundary.credentials = null;
        previousAppliedSnapshot = getAppliedActiveServerSnapshot();
        previousRuntimeAvailable = isAppliedActiveServerRuntimeAvailable();
        installHomeGovernanceBoundaries(home);
        resetTeamsDirectoryEngineForTests(); resetTeamsSnapshotsForTests();
        await home.reset();
        runBoundaries.clear();
        runFailure = null;
        appliedHome.serverUrl = 'https://server-a.example';
        const restoredHome = await addComposerHome('Editor composer', appliedHome.serverUrl);
        appliedHome.serverId = restoredHome.id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        const credentials = home.findByServerUrl(appliedHome.serverUrl)?.token;
        if (!credentials) throw new Error('Missing synthetic Account credential');
        routeBoundary.credentials = { token: credentials };
        const memory = createAuthoringMemoryHttpBoundary();
        const prepareRequest = apiSocket.createRequestForPreparedTarget.bind(apiSocket);
        vi.spyOn(apiSocket, 'createRequestForPreparedTarget').mockImplementation(target => {
            const request = prepareRequest(target);
            return async (path: string, init?: RequestInit) => await memory.handle(new URL(path, target.endpoint), init) ?? request(path, init);
        });
        // Restoration creates the real memory owner and captures its HTTP port.
        // Install that port before restoration, just as the application does.
        accountConnection = await restoreServerAccountForTest({ serverUrl: appliedHome.serverUrl,
            serverIdentityId: restoredHome.serverIdentityId,
            additionalRequestOrigins: ['https://workspace-peer.test', 'https://workflow.example'],
            accountId: 'account-a', credentials: routeBoundary.credentials, request: async (url, init) =>
                await runBoundaries.get(new URL(String(url)).origin)?.handle(new URL(String(url)), init) ?? home.request(url, init) });
        await (await import('@/sync/sync')).sync.awaitBootstrapForegroundAcquisition();
        viewport.width = 1280;
        const machine = createMachineFixture();
        const scope = { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' };
        getStorage().setState({ profileScope: scope,
            settingsScope: scope, isDataReady: true, isSessionDraftsReady: true,
            machines: { [machine.id]: machine }, machineListByServerId: {} });
        runStart.mockReset();
        runStart.mockImplementation(async () => { throw new Error('Fixture Machine is offline'); });
        home.answer(appliedHome.serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        const automations = createWorkflowAutomationHttpBoundary();
        home.answer(appliedHome.serverId, 'POST /v3/automations/query', { select: async input => {
            const response = await automations.handle(new URL('/v3/automations/query', appliedHome.serverUrl),
                { method: 'POST', body: JSON.stringify(input) });
            if (!response) throw new Error('Expected the Automation query HTTP fixture');
            return { body: await response.json() };
        } });
        home.answer(appliedHome.serverId, '/v1/account/encryption/currentness', { body: {
            mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
        } });
        const kvRows = new Map<string, { key: string; value: string | null; version: number }>();
        home.answer(appliedHome.serverId, 'GET /v1/kv/workspace%3Atabs%3Av1', { select: () => ({ body: kvRows.get('workspace:tabs:v1')
            ?? { key: 'workspace:tabs:v1', value: null, version: 0 } }) });
        home.answer(appliedHome.serverId, 'POST /v1/kv', { select: input => {
            if (!input || typeof input !== 'object' || !('mutations' in input) || !Array.isArray(input.mutations)) throw new Error('Expected a KV mutation');
            const results = input.mutations.map((row: unknown) => {
                if (!row || typeof row !== 'object' || !('key' in row) || typeof row.key !== 'string'
                    || !('value' in row) || (row.value !== null && typeof row.value !== 'string')) throw new Error('Expected a KV row');
                const version = (kvRows.get(row.key)?.version ?? 0) + 1;
                kvRows.set(row.key, { key: row.key, value: row.value, version });
                return { key: row.key, version };
            });
            return { body: { success: true, results } };
        } });
        await seedSavedDefinition('00000000-0000-4000-8000-000000000001');
    });
    afterEach(async () => {
        clearActiveUnsavedChangesGuard();
        await standardCleanup();
        await accountConnection?.dispose(); accountConnection = null;
        vi.unstubAllGlobals();
        publishAppliedActiveServerSnapshot(previousAppliedSnapshot, previousRuntimeAvailable);
        vi.restoreAllMocks();
    });

    it('requires session context before opening a habit from a direct example route', async () => {
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'new',
            exampleKey: 'notify-when-agent-waits' }} /></AppPaneProvider>);
        expect(screen.findByTestId('workflow-editor-starter-context')).not.toBeNull();
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(0);
    });

    it.each(['input', 'default'] as const)('adopts a prepared Hunt %s Cwd into its editable project folder', async source => {
        const { resolveBuiltinWorkflowDefinitionV1 } = await import('@happier-dev/protocol/workflows/builtins/catalog');
        const { storeWorkflowDefinitionDraftSeed } = await import('@/sync/domains/workflows/workflowDefinitionDraftSeed');
        const builtin = resolveBuiltinWorkflowDefinitionV1('repository-review')!.definition;
        const directory = '/prepared/hunt-repository';
        const definition = source === 'default' ? { ...builtin, inputs: builtin.inputs.map(input => input.name === 'cwd'
            ? { ...input, required: false, default: directory } : input) } : builtin;
        const definitionDraftSeedId = storeWorkflowDefinitionDraftSeed({ name: 'Prepared Hunt', definition,
            project: { machineId: 'machine-1', directory: '~' },
            inputValues: { reviewers: [{ kind: 'engine', engineId: 'clawpatch' }], instructions: 'Inspect the repository',
                ...(source === 'input' ? { cwd: directory } : {}) } });
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'new', definitionDraftSeedId }} /></AppPaneProvider>);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        expect(screen.root.findByType(WorkflowEditorBody).props.projectTarget).toEqual({ machineId: 'machine-1', directory });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(1));
        const composer = screen.root.findByType(WorkflowRunComposer);
        expect(composer.props.directory).toBe(directory);
        expect(composer.props.values.cwd).toBeUndefined();
        // U8 R10 item 4: the folder chip owns Cwd; it is not a second composer text field.
        expect(screen.findByTestId('new-session-composer-input')).toBeNull();
        expect(screen.findByTestId('workflow-start-where-chip-folder')).not.toBeNull();
        const edited = '/edited/hunt-repository';
        const changeDirectory = composer.props.onChangeDirectory;
        if (!changeDirectory) throw new Error('Expected the Hunt review to allow editing its folder');
        await act(async () => changeDirectory(edited));
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStart.mock.calls.map(([request, project]) => ({ inputs: request.inputs, project }))).toEqual([
            { inputs: expect.objectContaining({ cwd: edited }), project: { machineId: 'machine-1', directory: edited } },
        ]));
        await screen.unmount();
    });

    it('opens a concrete habit seed with its trigger and exact session placement without writing', async () => {
        const { WORKFLOW_STARTER_EXAMPLES_V1} = await import('@happier-dev/protocol/workflows/builtins/examples');
        const { storeWorkflowDefinitionDraftSeed } = await import('@/sync/domains/workflows/workflowDefinitionDraftSeed');
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const session = createSessionFixture({ serverId: appliedHome.serverId });
        getStorage().setState({ sessions: { [session.id]: session },
            machineListByServerId: { ...getStorage().getState().machineListByServerId, [appliedHome.serverId]: Object.values(getStorage().getState().machines) } });
        const example = WORKFLOW_STARTER_EXAMPLES_V1.find(entry => entry.key === 'notify-when-agent-waits')!;
        const definitionDraftSeedId = storeWorkflowDefinitionDraftSeed({ name: 'Notify me', definition: example.definition,
            trigger: { kind: 'sessionLifecycle', enabled: true, sourceSessionId: session.id,
                events: ['userActionRequired'], policy: { kind: 'everyMatch' } },
            sessionTarget: { sessionId: session.id, machineId: 'machine-1' } });
        const source = { kind: 'new' as const, definitionDraftSeedId };
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        expect(body.props.projectTarget).toEqual({ machineId: 'machine-1', directory: '/Users/tester/project' });
        await openWhenItRuns(screen);
        expect(readWhenItRunsTriggers(screen).draft.adds).toMatchObject([{ trigger: { sourceSessionId: session.id, events: ['userActionRequired'] } }]);
        await act(async () => screen.update(<AppPaneProvider><WorkflowEditorHostScreen source={{ ...source }} /></AppPaneProvider>));
        expect(readWhenItRunsTriggers(screen).draft.adds).toHaveLength(1);
        expectNoWorkflowWrites();
    });

    it('undoes and redoes an inline habit, its trigger and placement as one editor change', async () => {
        const { WORKFLOW_STARTER_EXAMPLES_V1} = await import('@happier-dev/protocol/workflows/builtins/examples');
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const session = createSessionFixture({ serverId: appliedHome.serverId });
        getStorage().setState({ sessions: { [session.id]: session },
            machineListByServerId: { ...getStorage().getState().machineListByServerId, [appliedHome.serverId]: Object.values(getStorage().getState().machines) } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'new' }} /></AppPaneProvider>);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { WorkflowBlockListEditor } = await import('../editor/WorkflowBlockListEditor');
        const body = screen.root.findByType(WorkflowEditorBody);
        const before = { draft: body.props.draftStore.get(), project: body.props.projectTarget };
        const example = WORKFLOW_STARTER_EXAMPLES_V1.find(entry => entry.key === 'test-after-every-turn')!;
        const onUseExample = screen.root.findByType(WorkflowBlockListEditor).props.onUseExample;
        if (onUseExample === undefined) throw new Error('Missing starter insertion handler');
        const readHistory = () => {
            const history = body.props.history;
            if (history === undefined) throw new Error('Missing workflow editor history');
            return history;
        };
        // The real picker consumer owns insertion; the real Host owns the history and trigger delta.
        await act(async () => onUseExample({ ...example,
            trigger: { kind: 'sessionLifecycle', enabled: true, sourceSessionId: session.id,
                events: ['parentTurnCompleted', 'parentTurnFailed', 'parentTurnCancelled'], policy: { kind: 'everyMatch' } },
            sessionTarget: { sessionId: session.id, machineId: 'machine-1' } }));
        expect(body.props.projectTarget).toEqual({ machineId: 'machine-1', directory: '/Users/tester/project' });
        await openWhenItRuns(screen);
        expect(readWhenItRunsTriggers(screen).draft.adds).toHaveLength(1);
        await act(async () => readHistory().undo());
        expect(body.props.draftStore.get()).toEqual(before.draft);
        expect(body.props.projectTarget).toEqual(before.project);
        expect(readWhenItRunsTriggers(screen).draft.adds).toHaveLength(0);
        await act(async () => readHistory().redo());
        expect(body.props.draftStore.get().blocks).toMatchObject([{ kind: 'action', actionId: 'machines.command.run' }]);
        expect(body.props.projectTarget).toEqual({ machineId: 'machine-1', directory: '/Users/tester/project' });
        expect(readWhenItRunsTriggers(screen).draft.adds).toHaveLength(1);
        expectNoWorkflowWrites();
    });

    it('recovers a trigger-only example insertion after reopening the saved Workflow', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000009';
        await seedSavedDefinition(definitionId);
        const source = { kind: 'saved' as const, definitionId };
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await openWhenItRuns(screen);
        await waitForHomeGovernance(() => {
            const body = screen.root.findByType(WorkflowEditorBody);
            expect(body.props.draftStore.get().name).toBe('Saved draft');
            expect(readWhenItRunsTriggers(screen).status).toBe('ready');
        });
        const draft = screen.root.findByType(WorkflowEditorBody).props.draftStore.get();
        const schedule = { kind: 'schedule' as const, enabled: false,
            schedule: { kind: 'once' as const, scheduledAt: 1800000000000 } };
        const onUseExample = screen.root.findByType(WorkflowEditorBody).props.onUseExample;
        if (onUseExample === undefined) throw new Error('Missing starter insertion handler');
        await act(async () => onUseExample({
            before: draft, draft, rootIds: [], inputNames: [], replacedPlaceholder: false, trigger: schedule,
        }));
        expect(readWhenItRunsTriggers(screen).draft.adds)
            .toMatchObject([{ trigger: schedule }]);
        // Observe the actual device-storage handoff before reopening: a clean-baseline
        // deletion must fail here, rather than timing out waiting for absent recovery.
        const storage = getPersistenceStorage();
        const keys = storage.getAllKeys().filter(key => key.startsWith(WORKFLOW_DEVICE_DRAFT_PREFIX) && key.includes(definitionId));
        expect(keys).toHaveLength(1);
        expect(JSON.parse(storage.getString(keys[0])!)).toMatchObject({
            snapshot: { triggers: { rows: [{ trigger: schedule }] } },
        });
        await screen.unmount();
        const reopened = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>);
        await openWhenItRuns(reopened);
        await waitForHomeGovernance(() => {
            const body = reopened.root.findByType(WorkflowEditorBody);
            expect(body.props.draftStore.get().name).toBe(draft.name);
            expect(readWhenItRunsTriggers(reopened).status).toBe('ready');
        });
        expect(readWhenItRunsTriggers(reopened).draft.adds)
            .toMatchObject([{ trigger: schedule }]);
        expect(reopened.root.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ name: draft.name, blocks: draft.blocks });
        expectNoWorkflowWrites();
    });

    it('Test run tests the page as it is, in place, and saves nothing', async () => {
        const endpoint = runBoundaries.get(new URL(appliedHome.serverUrl).origin);
        if (!endpoint) throw new Error('Missing Workflow start fixture');
        const machine = endpoint.machine;
        home.answer(appliedHome.serverId, `GET /v1/machines/${machine.id}/access`, { body: {
            machineId: machine.id, custodian: machine.access.custodian, access: machine.access,
            canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
        } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] });
        await seedSavedDefinition(definitionId, definition);
        runStart.mockImplementation(async (request) => {
            return { admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId, sourceArtifactId: definitionId }) };
        });
        home.answer(appliedHome.serverId, storageRoute, { select: async input => {
            if (!input || typeof input !== 'object' || !('operation' in input)) throw new Error('Expected a storage request');
            const { operation, ...storageFields } = input;
            const { progressEnvelopes: _progress, pageByteLimit: _budget, ...fields } = storageFields as Record<string, unknown>;
            if (operation === 'invocations.list') {
                const request = WorkflowInvocationListRequestV1Schema.parse(fields);
                const root = createWorkflowInvocationIndexFixture({ id: 'root', runId: request.runId, lifecycle: 'completed', contentRevision: '1' });
                const leaf = createWorkflowInvocationIndexFixture({ id: 'review', runId: request.runId, parentRecordId: root.id,
                    sequence: '1', lifecycle: 'completed', contentRevision: '1', updatedAt: '2026-09-08T10:00:02.000Z' });
                const index = request.cursor === undefined && request.invocationId === undefined ? root : leaf;
                const detail = (await import('@happier-dev/protocol/workflows/workflowProgressV1')).WorkflowInvocationDetailV1Schema.parse({ index, parentRevision: 1,
                    progress: { kind: 'happier.workflow-progress.v1', blockKind: index === root ? 'root' : 'wait',
                        invocationPath: { blockId: index === root ? '$root' : 'review', scope: [] }, attempt: '0',
                        logicalInvocationRecordId: index.id, ...(index === root ? {} : { result: 'Saved result' }) } });
                return { body: { invocations: [index], parentRevision: 1, keyCensus: runKeyCensus(request.runId),
                    ...(_progress === true ? { progressEnvelopesByInvocationId: { [index.id]: storedProgress(detail, 'account-a') } } : {}),
                    ...(index === root ? { nextCursor: 'second-page' } : {}) } };
            }
            if (operation === 'run-key.census' && 'runId' in fields && typeof fields.runId === 'string') return { body: runKeyCensus(fields.runId) };
            throw new Error(`Unexpected test-run storage request: ${String(operation)}`);
        } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        const readWait = () => {
            const block = body.props.draftStore.get().blocks[0];
            if (block?.kind !== 'wait') throw new Error('Expected the saved Wait step');
            return block;
        };
        const changeWhere = body.props.onChangeProjectTarget;
        if (!changeWhere) throw new Error('Expected the editor target control');
        await act(async () => {
            body.props.onChange({ ...body.props.draftStore.get(), blocks: [{ ...readWait(), document: {
                text: 'Unsaved changes', references: [], attachments: [],
            } }] });
            changeWhere({ machineId: 'machine-1', directory: '/repo' });
        });
        const { router } = await import('expo-router');
        vi.mocked(router.push).mockClear();
        await screen.pressByTestIdAsync('workflow-editor-test-run');
        await act(async () => { reportPopoverContentLayout(screen, { width: 520, height: 320 }); });
        const start = await vi.waitFor(() => {
            const button = screen.findHostByTestId('workflow-run-inputs-run');
            expect(button?.props.disabled).toBe(false);
            return button!;
        });
        await act(async () => { invokeTestInstanceHandler(start, 'onPress'); });
        await waitForHomeGovernance(() => expect(startRequests()).toHaveLength(1));
        expect(startRequests()[0]).toMatchObject({
            source: { kind: 'inline', sourceArtifactId: definitionId, definition: { blocks: [{ id: 'review', document: { text: 'Unsaved changes' } }] } },
        });
        expect(readWait().document.text).toBe('Unsaved changes');
        expect(router.push).not.toHaveBeenCalled();
        expect(definitionWrites()).toHaveLength(0);
        await vi.waitFor(() => expect(screen.findByTestId('workflow-editor-test-review-status')).not.toBeNull());
        await vi.waitFor(() => expect(screen.findByTestId('workflow-editor-test-review-duration')).not.toBeNull());
        expect(screen.findByTestId('workflow-editor-test-review-output-body')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Saved result');
        expect(home.requestsFor(storageRoute).map(request => request.input).filter(input => input && typeof input === 'object'
            && 'operation' in input && input.operation === 'invocations.list')).toEqual([
            expect.objectContaining({ knownContentRevisions: {} }),
            expect.objectContaining({ knownContentRevisions: {}, cursor: 'second-page' }),
            expect.objectContaining({ progressEnvelopes: true, invocationId: 'review' }),
        ]);
        expect(home.requestsFor(storageRoute).filter(({ input }) => input && typeof input === 'object'
            && 'operation' in input && input.operation === 'invocations.get')).toHaveLength(0);
        await screen.pressByTestIdAsync('workflow-editor-test-review-open');
        expect(router.push).toHaveBeenLastCalledWith(`/workflows/runs/${startRequests()[0]!.runId}?invocationId=review&serverId=${encodeURIComponent(getStorage().getState().profileScope!.serverId)}`);
    });

    it('starts Test step from the selected occurrence with only earlier pins as mock outputs', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000003';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [
            { kind: 'wait', id: 'prepare', document: { text: 'Prepare input', references: [], attachments: [] } },
            { kind: 'wait', id: 'review', document: { text: 'Review input', references: [], attachments: [] } },
        ] });
        await seedSavedDefinition(definitionId, definition);
        runStart.mockImplementation(async (request) => {
            return { admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId, sourceArtifactId: definitionId }) };
        });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        // The editor's active Home Account: where this device keeps the workflow's pins.
        const scope = { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' };
        // A pin is device-local editor state: it reaches the server only inside this start request.
        const { pinWorkflowOutput, unpinWorkflowOutput } = await import('@/sync/domains/workflows/workflowPinnedOutputs');
        const earlierPin = { occurrencePath: { blockId: 'prepare', scope: [] }, output: 'Prepared input' };
        const selectedPin = { occurrencePath: { blockId: 'review', scope: [] }, output: { approved: true, note: 'Looks right' } };
        await act(async () => {
            pinWorkflowOutput(scope, definitionId, earlierPin);
            pinWorkflowOutput(scope, definitionId, selectedPin);
        });
        try {
            const changeWhere = body.props.onChangeProjectTarget;
            if (!changeWhere) throw new Error('Expected the editor target control');
            await act(async () => { changeWhere({ machineId: 'machine-1', directory: '/repo' }); });
            // A saved document opens with its steps as one-line summaries: open the Wait, then its Step options.
            await screen.pressByTestIdAsync('workflow-editor-wait-review-summary-prompt');
            if (screen.findByTestId('workflow-editor-step-io') === null) await screen.pressByTestIdAsync('workflow-editor-wait-review-options');
            // The Output pane shows the pin standing in for the occurrence.
            expect(screen.findByTestId('workflow-editor-step-io-output-pinned')).not.toBeNull();
            await screen.pressByTestIdAsync('workflow-editor-step-io-test-step');
            await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            expect(startRequests()).toHaveLength(1);
            expect(startRequests()[0]).toMatchObject({
                source: { kind: 'inline', sourceArtifactId: definitionId,
                    testStep: { fromOccurrencePath: { blockId: 'review', scope: [] }, mockOutputs: [earlierPin] } },
            });
            expect(definitionWrites()).toHaveLength(0);
        } finally {
            unpinWorkflowOutput(scope, definitionId, selectedPin.occurrencePath);
            unpinWorkflowOutput(scope, definitionId, earlierPin.occurrencePath);
        }
    });

    it('repeats Test step from the original Debug attempt after showing its result and removing a pin', async () => {
        const endpoint = runBoundaries.get(new URL(appliedHome.serverUrl).origin);
        if (!endpoint) throw new Error('Missing Workflow start fixture');
        const machine = endpoint.machine;
        home.answer(appliedHome.serverId, `GET /v1/machines/${machine.id}/access`, { body: {
            machineId: machine.id, custodian: machine.access.custodian, access: machine.access,
            canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
        } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000007';
        const sourceRunId = '8fab3a81-5e64-4000-8000-000000000008';
        const project = { machineId: 'machine-1', directory: '/repo' };
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [
            { kind: 'wait', id: 'prepare', document: { text: 'Prepare input', references: [], attachments: [] } },
            { kind: 'wait', id: 'review', document: { text: 'Review input', references: [], attachments: [] } },
        ] });
        await seedSavedDefinition(definitionId, definition);
        const { storeWorkflowDebugRunSeed } = await import('@/sync/domains/workflows/workflowDebugRunSeed');
        const { pinWorkflowOutput, unpinWorkflowOutput } = await import('@/sync/domains/workflows/workflowPinnedOutputs');
        const scope = { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' };
        const occurrencePath = { blockId: 'review', scope: [] };
        const seed = { seededFromRunId: sourceRunId, sourceAttemptId: 'original-review' };
        const pin = { occurrencePath: { blockId: 'prepare', scope: [] }, output: 'Pinned input' };
        const debugRunSeedId = storeWorkflowDebugRunSeed({
            sourceRunId, sourceAttemptId: seed.sourceAttemptId, definitionId,
            fromOccurrencePath: occurrencePath, project, inputs: {}, executionTarget: { kind: 'session' }, stepLabel: 'Review input',
        });
        const { WorkflowRunGetResultV1Schema } = await import('@happier-dev/protocol/workflows/actionsV1');
        const detailFor = (runId: string) => WorkflowRunGetResultV1Schema.parse({
            run: createWorkflowRunSummaryFixture({ id: runId, sourceArtifactId: definitionId, ownerAccountId: scope.accountId,
                origin: { kind: 'direct' }, state: runId === sourceRunId ? 'failed' : 'succeeded', workflowCustodyState: 'settled' }),
            callerAccess: { canEdit: true },
            definition, authoredDefinition: definition, checkpoint: null,
            acceptedContext: { startedBy: 'user', source: { kind: 'inline' }, inputs: {}, machineId: project.machineId,
                executionTarget: { kind: 'session' }, origin: { kind: 'direct' }, materializedLeaves: [], frozenChildren: {},
                workspaceTarget: { project: { ...project, checkoutRootPath: project.directory } } },
        });
        runStart.mockImplementation(async request => ({ admission: 'created', run: detailFor(request.runId).run }));
        const unexpectedOperations: string[] = [];
        home.answer(appliedHome.serverId, storageRoute, { select: async input => {
            if (!input || typeof input !== 'object' || !('operation' in input)) throw new Error('Expected a storage request');
            const { operation, progressEnvelopes, pageByteLimit: _budget, ...fields } = input as Record<string, unknown>;
            if (operation === 'get' && (fields.runId === sourceRunId || startRequests().some(request => request.runId === fields.runId))) {
                return { body: await acceptedStorage(detailFor(String(fields.runId))) };
            }
            if (operation === 'run-key.census') return { body: runKeyCensus(String(fields.runId)) };
            if (operation === 'invocations.list') {
                const request = WorkflowInvocationListRequestV1Schema.parse(fields);
                const isOriginal = request.runId === sourceRunId;
                const root = createWorkflowInvocationIndexFixture({ id: 'root', runId: request.runId, lifecycle: 'completed', contentRevision: '1' });
                const leaf = createWorkflowInvocationIndexFixture({
                    id: isOriginal ? seed.sourceAttemptId : `test-review-${request.runId}`, runId: request.runId,
                    parentRecordId: root.id, memberOrdinal: '1', sequence: '1', lifecycle: 'completed', contentRevision: '1',
                });
                const index = request.cursor === undefined && request.invocationId === undefined ? root : leaf;
                const progress = WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1', blockKind: index === root ? 'root' : 'wait',
                    invocationPath: index === root ? { blockId: '$root', scope: [] } : occurrencePath, attempt: '0',
                    logicalInvocationRecordId: index.id, ...(index === root ? {} : { result: `Result for ${request.runId}` }),
                });
                return { body: { invocations: [index], parentRevision: 1, keyCensus: runKeyCensus(request.runId),
                    ...(progressEnvelopes === true ? { progressEnvelopesByInvocationId: {
                        [index.id]: storedProgress({ index, parentRevision: 1, progress }, scope.accountId),
                    } } : {}),
                    ...(index === root ? { nextCursor: 'review-result' } : {}) } };
            }
            // "When it runs" names a Run that is waiting or running; none is.
            if (operation === 'summaries') return { body: { summaries: [] } };
            unexpectedOperations.push(String(operation));
            throw new Error(`Unexpected Test step storage request: ${String(operation)}`);
        } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId, debugRunSeedId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        try {
            await act(async () => { pinWorkflowOutput(scope, definitionId, pin); });
            await vi.waitFor(() => expect(screen.findByTestId('workflow-editor-step-io-test-step')).not.toBeNull());
            async function testReview(count: number) {
                await screen.pressByTestIdAsync('workflow-editor-step-io-test-step');
                await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
                await screen.pressByTestIdAsync('workflow-run-inputs-run');
                await vi.waitFor(() => expect(startRequests()).toHaveLength(count));
                return startRequests()[count - 1]!;
            }
            const first = await testReview(1);
            expect(first.source).toMatchObject({ kind: 'inline', testStep: { fromOccurrencePath: occurrencePath, seed, mockOutputs: [pin] } });
            await vi.waitFor(() => expect(screen.getTextContent()).toContain(`Result for ${first.runId}`));
            await act(async () => { unpinWorkflowOutput(scope, definitionId, pin.occurrencePath); });
            const second = await testReview(2);
            expect(second.runId).not.toBe(first.runId);
            expect(second.source).toMatchObject({ kind: 'inline', testStep: { fromOccurrencePath: occurrencePath } });
            expect(second.source).not.toHaveProperty('testStep.mockOutputs');
            expect(definitionWrites()).toHaveLength(0);
            expect(unexpectedOperations).toEqual([]);
            expect(second.source).toHaveProperty('testStep.seed', seed);
        } finally {
            unpinWorkflowOutput(scope, definitionId, pin.occurrencePath);
            await screen.unmount();
        }
    });

    it.each(['saved', 'repository', 'builtin'] as const)('reads the %s editor as its List on a phone, and as its Canvas again once wide', async (host) => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { storeRepositoryWorkflowTargetSeed } = await import('@/sync/domains/workflows/workflowRepositoryEditorSeed');
        const { WorkflowRepositoryEditorRoute } = await import('./WorkflowRepositoryEditor');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected the active Account');
        const definitionId = '8fab3a81-5e64-4000-8000-000000000003';
        const path = '.happier/workflows/checks.yaml';
        const project = { machineId: 'repository-machine', directory: '/repository' };
        if (host === 'saved') await seedSavedDefinition(definitionId);
        if (host === 'repository') runBoundaries.set(new URL(appliedHome.serverUrl).origin,
            await answerExternalActionAccountForHome(home, appliedHome.serverId, {
                machineId: project.machineId, tokenEpoch: 0, actionId: 'workflow.definition.get',
                execute: () => ({ workflow: `repo:${path}`, path, digest: 'a'.repeat(64), consent: 'review_required',
                    document: { kind: 'happier.workflow', version: 1, definition: savedAgentDefinition() }, yaml: 'version: 1\n' }),
            }));
        const prefix = host === 'saved' ? 'workflow-editor' : host === 'repository' ? 'workflow-repository-editor' : 'workflow-builtin';
        let seedId = '';
        const editor = () => <AppPaneProvider>{host === 'saved' ? <WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} />
            : host === 'repository' ? <WorkflowRepositoryEditorRoute seedId={seedId} lifetime={lifetime} />
                : <WorkflowBuiltinEditorHostScreen workflow="builtin:plan-with-a-panel" />}</AppPaneProvider>;
        const open = async (width: number) => {
            viewport.width = width;
            // A mounted editor takes its seed with it, so each opening brings its own.
            seedId = storeRepositoryWorkflowTargetSeed({ workflow: `repo:${path}`, project }, lifetime);
            const screen = await renderScreen(editor());
            await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            return screen;
        };
        const shown = (screen: Awaited<ReturnType<typeof open>>) => ({
            list: StyleSheet.flatten(screen.findHostByTestId(`${prefix}-steps-presentation`)?.props.style)?.display !== 'none',
            canvas: screen.findHostByTestId(`${prefix}-flow-starts-when`) !== null,
        });
        const resize = async (screen: Awaited<ReturnType<typeof open>>, width: number) => {
            viewport.width = width;
            await screen.update(editor());
        };

        const wide = await open(1280);
        await act(async () => wide.root.findByType(WorkflowEditorBody).props.onChangeView('flow'));
        expect(shown(wide)).toEqual({ list: false, canvas: true });
        await resize(wide, 390);
        expect(shown(wide)).toEqual({ list: true, canvas: false });
        expect(wide.findHostByTestId(`${prefix}-list-root`)).not.toBeNull();
        // Narrowing never changed the choice: the Canvas is back with the room for it.
        await resize(wide, 1280);
        expect(shown(wide)).toEqual({ list: false, canvas: true });
        await wide.unmount();

        const phone = await open(390);
        expect(shown(phone)).toEqual({ list: true, canvas: false });
        await phone.unmount();
    });

    it('offers the Agent Reply only in Settings on a phone', async () => {
        viewport.width = 390;
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({
            defaults: savedAgentDefinition().defaults,
            blocks: [{
                kind: 'step', id: 'prompt',
                document: { text: 'Name this report', references: [], attachments: [] },
                input: [],
                result: { kind: 'json', schema: { type: 'object', additionalProperties: false,
                    properties: { reportTitle: { type: 'string' } } } },
            }],
        }));
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
        await screen.pressByTestIdAsync('workflow-editor-step-prompt-open');
        const tabs = 'workflow-editor-step-io-tabs';
        const result = 'workflow-editor-inspector-result-field-reportTitle';
        await screen.pressByTestIdAsync(`${tabs}:step`);
        expect(screen.findHostByTestId('workflow-editor-step-io-step-replies')).toBeNull();
        await screen.pressByTestIdAsync(`${tabs}:output`);
        expect(screen.findByTestId('workflow-editor-step-io-output')).not.toBeNull();
        expect(screen.findByTestId('workflow-editor-step-io-output-result-kind:fields')).toBeNull();

        await screen.pressByTestIdAsync(`${tabs}:settings`);
        expect(screen.findByTestId(result)).toBeNull();
        await screen.pressByTestIdAsync('workflow-editor-inspector-replies');
        expect(screen.findByTestId(result)).not.toBeNull();
        expect(definitionWrites()).toHaveLength(0);
    });

    it('carries the Test Run footer onto an editable agent step (REVIEW-2 R6)', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000002';
        await seedSavedDefinition(definitionId);
        runStart.mockImplementation(async (request) => ({ admission: 'created',
            run: createWorkflowRunSummaryFixture({ id: request.runId, sourceArtifactId: definitionId }) }));
        home.answer(appliedHome.serverId, storageRoute, { select: async input => {
            if (!input || typeof input !== 'object' || !('operation' in input)) throw new Error('Expected a storage request');
            const { operation, ...fields } = input as Record<string, unknown>;
            if (operation === 'invocations.list') return { body: { invocations: [], parentRevision: 1,
                keyCensus: runKeyCensus(String(fields.runId)), progressEnvelopesByInvocationId: {} } };
            if (operation === 'run-key.census') return { body: runKeyCensus(String(fields.runId)) };
            throw new Error(`Unexpected test-run storage request: ${String(operation)}`);
        } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { WorkflowStepDataEditor } = await import('../editor/WorkflowStepDataEditor');
        const changeWhere = screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget;
        if (!changeWhere) throw new Error('Expected the editor target control');
        await act(async () => { changeWhere({ machineId: 'machine-1', directory: '/repo' }); });
        await screen.pressByTestIdAsync('workflow-editor-test-run');
        await act(async () => { reportPopoverContentLayout(screen, { width: 520, height: 320 }); });
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(startRequests()).toHaveLength(1);
        // An editable document's agent step gets the Test Run's output line (output, duration, Open details) too.
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowStepDataEditor)
            .some((node) => node.props.editable === true && node.props.footerAccessory != null)).toBe(true));
        await screen.unmount();
    });

    it.each(['in the box', 'in the editor'] as const)('Automate on a Project in a remote workspace says so, fills in no place and runs where the person picks one %s', async (picked) => {
        const { WorkflowSentenceView } = await import('../sentence/WorkflowSentenceView');
        const { ProjectAutomationsWidgetBody } = await import('@/components/projects/widgets/ProjectAutomationsWidgetBody');
        const { WidgetFrame } = await import('@/components/widgets/frame/WidgetFrame');
        const { WidgetFrameBodyMetaContext } = await import('@/components/widgets/frame/widgetFrameBodyCaption');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { router } = await import('expo-router');
        const checkout = { v: 2, kind: 'managed', id: 'coder-checkout', serverId: appliedHome.serverId, machineId: 'machine-1',
            managedId: 'qa-rws-workspace', controller: { machineId: 'machine-1', installationId: 'controller-install' },
            rootPath: '/home/coder/qa-rws-repo', createdAtMs: 1 } as const;
        function ProjectAutomations() {
            const [meta, setMeta] = React.useState<React.ReactNode>(null);
            return <WidgetFrameBodyMetaContext.Provider value={setMeta}>
                <WidgetFrame testID="project-automations" frameStyle="card" placement="home" title="Automations"
                    meta={meta} body={{ kind: 'content', children: <ProjectAutomationsWidgetBody
                        target={{ kind: 'project', projectKey: 'coder-repo', checkout }} serverId={appliedHome.serverId} /> }} />
            </WidgetFrameBodyMetaContext.Provider>;
        }
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        const screen = await renderScreen(<AppPaneProvider><ProjectAutomations /></AppPaneProvider>, {
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {}, scrollTo: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        await screen.pressByTestIdAsync('subject-triggers-add');
        const note = () => screen.findByTestId('workflow-builder-sentence-where-note');
        const chosenProject = { machineId: 'machine-1', directory: '/repo' };
        expect(note()?.props.children).toBe('workflows.sentence.remoteWorkspaceProject');
        expect(screen.root.findByType(WorkflowSentenceView).props.place.target).toBeNull();
        if (picked === 'in the box') {
            await act(async () => { screen.root.findByType(WorkflowSentenceView).props.place.onChange?.(chosenProject); });
            expect(note()).toBeNull();
        }
        await screen.pressByTestIdAsync('workflow-builder-open-editor');
        const entry = vi.mocked(router.push).mock.calls.at(-1)?.[0];
        if (typeof entry !== 'object' || typeof entry.params?.definitionDraftSeedId !== 'string') {
            throw new Error('Automate did not open a seeded editor');
        }
        await screen.update(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'new',
            definitionDraftSeedId: entry.params.definitionDraftSeedId }} /></AppPaneProvider>);
        const body = screen.root.findByType(WorkflowEditorBody);
        if (picked === 'in the box') expect(body.props.projectTarget).toEqual(chosenProject);
        else {
            expect(body.props.projectTarget).toBeNull();
            await act(async () => { body.props.onChangeProjectTarget?.(chosenProject); });
        }
        await act(async () => {
            const draft = body.props.draftStore.get();
            body.props.onChange({ ...draft, defaults: savedAgentDefinition().defaults,
                blocks: [{ kind: 'step', id: 'check', input: [], result: { kind: 'text' },
                document: { text: 'Check the repository', references: [], attachments: [] } }] });
        });
        await act(async () => {
            body.props.onChangeExecutionTarget?.('session');
        });
        const run = screen.findByTestId('workflow-editor-run-now');
        expect(run?.props.accessibilityHint).toBeUndefined();
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(runStart.mock.calls.map(([, acceptedProject]) => acceptedProject)).toEqual([expect.objectContaining(chosenProject)]));
    });

    it('runs the reviewed saved draft with its granted Team without saving or substituting saved contents', async () => {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        home.answer(appliedHome.serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        home.answer(appliedHome.serverId, '/v1/teams/get', { body: teamSummaryFixture({ id: 'team-a', name: 'Builders',
            viewerRole: 'member', capabilities: teamCapabilitiesFixture({}) }) });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] });
        await seedSavedDefinition(definitionId, definition, 'Shared draft');
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [{ principal: { kind: 'team', teamId: 'team-a' },
                accessLevel: 'edit', createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Builders' } }] } });
        runStart.mockImplementation(async (request) => {
            return { admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId,
                sourceArtifactId: definitionId, visibleTeamId: 'team-a' }) };
        });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        await act(async () => {
            const block = body.props.draftStore.get().blocks[0];
            if (block.kind !== 'wait') throw new Error('Expected the reviewed wait block');
            body.props.onChange({ ...body.props.draftStore.get(), blocks: [{ ...block, document: {
                ...block.document, text: 'Reviewed unsaved contents',
            } }] });
            const onChangeProjectTarget = body.props.onChangeProjectTarget;
            if (!onChangeProjectTarget) throw new Error('Missing workflow Project target handler');
            onChangeProjectTarget({ machineId: 'machine-1', directory: '/repo' });
        });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        // Run review of an editable draft can change its Agent right there (R170-3).
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        expect(screen.root.findByType(WorkflowRunComposer).props.agentControl).toBeTruthy();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(startRequests()[0]).toMatchObject({
            source: { kind: 'inline', sourceArtifactId: definitionId, visibleTeamId: 'team-a',
                definition: { blocks: [{ document: { text: 'Reviewed unsaved contents' } }] } },
        });
        const { router } = await import('expo-router');
        expect(router.push).toHaveBeenLastCalledWith(`/workflows/runs/${startRequests()[0]!.runId}?serverId=${encodeURIComponent(getStorage().getState().profileScope!.serverId)}`);
        expect(definitionWrites()).toHaveLength(0);
    });

    it('runs a Workflow whose only place is a saved cloud computer', async () => {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        home.answer(appliedHome.serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        const homeId = 'srv_composer-workflow-example';
        const { createPlainManagedMachinePresetFixture } = await import('@/dev/testkit/fixtures/machineProvisionerFixtures');
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const preset = createPlainManagedMachinePresetFixture({ id: 'cloud', homeId, revision: 1, name: 'Cloud', launch: {
            provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Cloud', choices: {} },
            owner: { kind: 'account', accountId: 'account-a' }, hostedProviderSecretRef: { resourceId: 'key', resourceRevision: 1 } });
        const machine = ManagedMachineV1Schema.parse({ id: 'cloud-machine', homeId, custodianAccountId: 'account-a', enrolledMachineId: 'machine-1',
            preset: { id: preset.id, revision: 1, contentEncryptionMode: 'plain' }, homePower: true, allocation: 'bound', creationState: 'active',
            desired: 'stop', desiredWhen: 'now', intentRevision: 2, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
            observation: { availability: 'present', power: 'stopped', storage: 'retained', observedAt: 1 } });
        home.answer(appliedHome.serverId, '/v1/machines/presets/get', { body: { kind: 'found', preset } });
        // The Home first makes the computer for this press, then it is there.
        let current = machine;
        let runId = '';
        const read = () => ({ machine: current, presetContent: { content: preset.content, recipientEnvelope: null } });
        home.answer(appliedHome.serverId, '/v1/machines/managed/controller/admit', { select: (input) => {
            runId = (input as { originalActionEnvelope: { input: { agentStart: { workflowRun: { runId: string } } } } })
                .originalActionEnvelope.input.agentStart.workflowRun.runId;
            const { enrolledMachineId: _enrolled, observation: _observation, ...unmade } = machine;
            current = ManagedMachineV1Schema.parse({ ...unmade,
                creationRequestId: (input as { requestId: string }).requestId, allocation: 'may-exist', desired: 'start',
                homeCreation: { pending: true } });
            return { body: { machine: current, presetContent: { content: preset.content, recipients: [] }, replayed: false } };
        } });
        home.answer(appliedHome.serverId, '/v1/machines/managed/actions/list', { select: () => ({ body: { machines: [read()] } }) });
        home.answer(appliedHome.serverId, '/v1/machines/managed/actions/get', { select: (input) => 'managedIds' in (input as object)
            ? { body: { items: [{ managedId: current.id, read: read() }] } }
            : 'creationRequestId' in (input as object) && current === machine ? { status: 404, body: { code: 'managed_not_found' } }
            : { body: read() } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000003';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] }), 'Cloud draft');
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId,
            sourceArtifactId: definitionId }) }));
        const place = { directory: '~' as const, sessionPlacement: { kind: 'preset' as const, homeId, presetId: preset.id } };
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.(place); });
        expect(screen.root.findByType(WorkflowEditorBody).props.projectTarget).toEqual(place);
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        // While the start waits, the panel says what happens to the computer it waits for, as the Home pushes it.
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const push = () => act(async () => publishHomeAccountChange(appliedHome.serverId, [machine.id], { changeKinds: ['account'],
            managedMachineChangedIds: [machine.id], managedMachineInventoryAffect: true }));
        await vi.waitFor(() => expect(current).not.toBe(machine));
        await push();
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-starting')?.props.children)
            .toBe('managedMachines.creation.starting'));
        expect(runStart).not.toHaveBeenCalled();
        // As soon as the page itself says it, with Stop, the panel no longer lies over that.
        current = ManagedMachineV1Schema.parse({ ...current, intentRevision: 3,
            homeCreation: { pending: true, run: { runId, workflow: definitionId, title: 'Cloud draft' } } });
        await push();
        await vi.waitFor(() => expect(screen.findByTestId(`workflow-starting-computer:${runId}:stop`)).toBeTruthy());
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-modal')).toBeNull());
        expect(runStart).not.toHaveBeenCalled();
        current = machine;
        await push();
        // The Run starts on the computer the Home gave, never on one the person would need.
        await vi.waitFor(() => expect(runStart.mock.calls.map(([, project]) => project)).toEqual([{ machineId: 'machine-1', directory: '~' }]));
    });

    it('says before the press that a new computer of somebody else\'s Preset runs no Workflow yet', async () => {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        const { serverId } = appliedHome;
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        home.answer(serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        const homeId = 'srv_composer-workflow-example';
        const { createPlainManagedMachinePresetFixture } = await import('@/dev/testkit/fixtures/machineProvisionerFixtures');
        const preset = createPlainManagedMachinePresetFixture({ id: 'cloud', homeId, revision: 1, name: 'Cloud', launch: {
            provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Cloud', choices: {} },
            owner: { kind: 'team', teamId: 'team-a' }, teamAcquireDelegated: true,
            controller: { machineId: 'their-computer', installationId: 'their-installation' } });
        home.answer(serverId, '/v1/machines/presets/get', { body: { kind: 'found', preset } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000005';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] }), 'Their cloud draft');
        home.answer(serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { invalidateAccountEncryptionModeCache } = await import('@/sync/api/account/apiAccountEncryptionMode');
        invalidateAccountEncryptionModeCache();
        home.answer(serverId, '/v1/account/encryption', { body: { mode: 'e2ee', updatedAt: 0 } });
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.(
            { directory: '~', sessionPlacement: { kind: 'preset', homeId, presetId: preset.id } }); });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('managedMachines.creation.fullAccessAfterCreation'));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        expect(runStart).not.toHaveBeenCalled();
    });

    async function seedBuildFarmPool() {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        const { serverId } = appliedHome;
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit');
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const features = createRootLayoutFeaturesResponse({ features: { workflows: { enabled: true }, machines: { pools: { enabled: true } } } });
        primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        home.answer(serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        const { createMachinePoolViewFixture, createMachinePoolPrivateViewFixture } = await import('@/dev/testkit/fixtures/machinePoolFixtures');
        const pool = createMachinePoolViewFixture({ name: 'Build farm', memberMachineIds: ['machine-1'] });
        const poolId = pool.pool.id;
        home.answer(serverId, '/v1/machines/pools/list', { body: { pools: [createMachinePoolPrivateViewFixture(pool)] } });
        home.answer(serverId, 'POST /v1/machines/pools/resolve', { body: { kind: 'resolved', poolId, machineId: 'machine-1', priorityTier: 0 } });
        home.answer(serverId, '/v1/machines/managed/actions/get', { status: 404, body: { code: 'managed_not_found' } });
        return { serverId, poolId };
    }

    it('clears a refused Workflow start when Where changes to a reachable Machine', async () => {
        const origin = new URL(appliedHome.serverUrl).origin;
        const reachable = runBoundaries.get(origin)!;
        const { createAnsweredMachineFixture, createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const offline = createAnsweredMachineFixture({ id: 'offline-machine', active: false });
        const offlineRow = createPlainMachineRowFixture({ id: offline.id, accountId: 'account-a', machine: offline });
        runBoundaries.set(origin, { ...reachable, async handle(url, init) {
            if (url.pathname === '/v1/machines') return Response.json([offlineRow, reachable.projectMachineRow(init)]);
            if (url.pathname === `/v1/machines/${offline.id}`) return Response.json({ machine: offlineRow });
            return reachable.handle(url, init);
        } });
        const machines = [offline, createAnsweredMachineFixture(reachable.machineProjection)];
        getStorage().setState({ machines: Object.fromEntries(machines.map(machine => [machine.id, machine])),
            machineListByServerId: { [appliedHome.serverId]: machines } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000006';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] }));
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId,
            sourceArtifactId: definitionId }) }));
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        try {
            const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
            const body = () => screen.root.findByType(WorkflowEditorBody);
            await act(async () => body().props.onChangeProjectTarget?.({ machineId: offline.id, directory: '/repo' }));
            await screen.pressByTestIdAsync('workflow-editor-run-now');
            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-start-problem-details')).not.toBeNull());
            const reason = screen.findByTestId('workflow-run-inputs-reason-text')?.props.children;
            expect(reason).toBe('errors.errorWithCode:machine_unavailable');

            await screen.pressByTestIdAsync('workflow-start-where-chip');
            await act(async () => { reportPopoverContentLayout(screen, { width: 520, height: 320 }); });
            await screen.pressByTestIdAsync(`workflow-start-where-machine-option:${reachable.machine.id}`);
            await vi.waitFor(() => expect(body().props.projectTarget?.machineId).toBe(reachable.machine.id));
            await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-reason-text')?.props.children).not.toBe(reason));
            expect(screen.findByTestId('workflow-run-inputs-start-problem-details') === null).toBe(true);
            expect(runStart).not.toHaveBeenCalled();

            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            await vi.waitFor(() => expect(runStart.mock.calls.map(([, project]) => project)).toEqual([
                expect.objectContaining({ machineId: reachable.machine.id }),
            ]));
        } finally {
            await screen.unmount();
        }
    });

    it('runs on a Machine Pool chosen in the Run composer, without moving the Workflow itself', async () => {
        const { serverId, poolId } = await seedBuildFarmPool();
        const definitionId = '8fab3a81-5e64-4000-8000-000000000004';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] }), 'Pool draft');
        home.answer(serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId,
            sourceArtifactId: definitionId }) }));
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const place = { machineId: 'machine-1', directory: '/repo' };
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.(place); });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await screen.pressByTestIdAsync('workflow-start-where-chip');
        const scopeServerId = captureActiveServerAccountScopeLifetime()!.scope.serverId;
        const row = `workflow-start-where-machine-pool-option:${scopeServerId}:${poolId}`;
        await vi.waitFor(() => expect(screen.findByTestId(row)?.props.disabled).not.toBe(true));
        await screen.pressByTestIdAsync(row);
        // Nobody asked the Pool for a computer yet: the Run does, when it starts.
        expect(home.requestsFor('/v1/machines/pools/resolve')).toHaveLength(0);
        expect(screen.getTextContent()).toContain('Build farm');
        expect(screen.getTextContent()).toContain('newSession.folder.noFolder');
        // The Workflow, its schedules and its triggers stay where they were.
        expect(screen.root.findByType(WorkflowEditorBody).props.projectTarget).toEqual(place);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStart.mock.calls.map(([, project]) => project)).toEqual([{ machineId: 'machine-1', directory: '~',
            sessionPlacement: { kind: 'machine', target: { serverId: scopeServerId, machineId: 'machine-1' }, projectFiles: { kind: 'none' } } }]));
        expect(screen.root.findByType(WorkflowEditorBody).props.projectTarget).toEqual(place);
    });

    it('runs a built-in Workflow on a Machine Pool chosen in its Run composer', async () => {
        const { poolId } = await seedBuildFarmPool();
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowBuiltinEditorHostScreen workflow="builtin:plan-with-a-panel" intent="run" />
        </AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        try {
            await screen.pressByTestIdAsync('workflow-builtin:run-where');
            const row = `workflow-builtin:run-machine-pool-option:${captureActiveServerAccountScopeLifetime()!.scope.serverId}:${poolId}`;
            await vi.waitFor(() => expect(screen.findByTestId(row)?.props.disabled).not.toBe(true));
            await screen.pressByTestIdAsync(row);
            expect(screen.getTextContent()).toContain('Build farm');
            const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
            expect(screen.root.findByType(WorkflowRunComposer).props.startDisabled).toBe(false);
            await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onRun({ request: 'Plan the next release' }); });
            await vi.waitFor(() => expect(runStart.mock.calls.map(([, project]) => project)).toEqual([expect.objectContaining({
                machineId: 'machine-1', directory: '~' })]));
            expect(home.requestsFor('/v1/machines/pools/resolve')).toHaveLength(1);
        } finally {
            await screen.unmount();
        }
    });

    it('reviews an unresolved Run now as the draft and Where it sent, not the draft as edited since', async () => {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        home.answer(appliedHome.serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        home.answer(appliedHome.serverId, storageRoute, { status: 404, body: { error: 'run_not_found' } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000002';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] });
        await seedSavedDefinition(definitionId, definition, 'Lost reply draft');
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async () => null);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const edit = async (text: string, directory: string) => act(async () => {
            const body = screen.root.findByType(WorkflowEditorBody);
            const block = body.props.draftStore.get().blocks[0];
            if (block.kind !== 'wait') throw new Error('Expected the reviewed wait block');
            body.props.onChange({ ...body.props.draftStore.get(), blocks: [{ ...block, document: { ...block.document, text } }] });
            body.props.onChangeProjectTarget?.({ machineId: 'machine-1', directory });
        });
        await edit('Reviewed contents', '/repo/reviewed');
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.root.findByType(WorkflowRunComposer).props.retainedRequest?.unresolved).toBe(true));
        const original = startRequests()[0];
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onCancel(); });
        // The canonical modal host retains the closed composer until its exit motion completes.
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(0));
        await edit('Edited after the lost reply', '/repo/elsewhere');
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        const review = screen.root.findByType(WorkflowRunComposer).props;
        expect(review.retainedRequest?.input).toEqual(original);
        expect(review.retainedRequest?.project).toEqual({ machineId: 'machine-1', directory: '/repo/reviewed' });
        expect(review.definition?.blocks[0]).toMatchObject({ document: { text: 'Reviewed contents' } });
        expect(review.directory).toBe('/repo/reviewed');
        expect(review.includesUnsavedEdits).toBe(false);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.retry.action');
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests().length).toBeGreaterThan(2));
        expect(startRequests().every((request) => JSON.stringify(request) === JSON.stringify(original))).toBe(true);

        // Page-level authoring choices belong to the next start. Even an unavailable
        // new runtime must not prevent recovery of the request already reviewed here.
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onCancel(); });
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(0));
        await act(async () => {
            const changeExecutionTarget = screen.root.findByType(WorkflowEditorBody).props.onChangeExecutionTarget;
            if (!changeExecutionTarget) throw new Error('Missing page-level runtime choice');
            changeExecutionTarget('detached_run');
        });
        expect(screen.root.findByType(WorkflowEditorBody).props.executionTarget).toBe('detached_run');
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        // The review names the runtime the sent request runs in, not the page's choice for the next start.
        expect(screen.root.findAll((node) => node.props?.testID === 'workflow-run-inputs-review-target' && node.props.subtitle !== undefined)[0]
            ?.props.subtitle).toBe('workflows.page.sections.aSession');
        expect(screen.root.findByType(WorkflowRunComposer).props.extraActionChips?.some((chip) => chip.key === 'workflow-start-run-as')).toBe(false);
        const beforeRuntimeChangeRetry = startRequests().length;
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests().length).toBeGreaterThan(beforeRuntimeChangeRetry));
        expect(startRequests().every((request) => JSON.stringify(request) === JSON.stringify(original))).toBe(true);
    });

    it('keeps the review\'s description through Start: the request carries it and the retained review reads it', async () => {
        appliedHome.serverUrl = 'https://workflow.example';
        appliedHome.serverId = (await addComposerHome('Workflow Home', appliedHome.serverUrl)).id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        getStorage().setState({ profileScope: { serverId: getActiveServerSnapshot().serverId, accountId: 'account-a' } });
        home.answer(appliedHome.serverId, '/v3/automations', { body: { automations: [], nextCursor: null } });
        home.answer(appliedHome.serverId, storageRoute, { status: 404, body: { error: 'run_not_found' } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000012';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text: 'Saved contents', references: [], attachments: [] } }] });
        await createWorkflowDefinition({ definitionId, definition,
            metadata: { title: 'Check the release build', description: 'Builds the release candidate before you tag it.' } });
        home.requests.splice(0);
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async () => null);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.({ machineId: 'machine-1', directory: '/repo' }); });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.root.findByType(WorkflowRunComposer).props.preview).toBe('Builds the release candidate before you tag it.');
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.root.findByType(WorkflowRunComposer).props.retainedRequest).not.toBeNull());
        expect(startRequests()[0]?.metadata?.description).toBe('Builds the release candidate before you tag it.');
        expect(screen.root.findByType(WorkflowRunComposer).props.preview).toBe('Builds the release candidate before you tag it.');
    });

    it.each(['test', 'run'] as const)('settles an unresolved editor start as originally launched (%s)', async mode => {
        const endpoint = runBoundaries.get(new URL(appliedHome.serverUrl).origin);
        if (!endpoint) throw new Error('Missing Workflow start fixture');
        const machine = endpoint.machine;
        home.answer(appliedHome.serverId, `GET /v1/machines/${machine.id}/access`, { body: {
            machineId: machine.id, custodian: machine.access.custodian, access: machine.access,
            canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
        } });
        home.answer(appliedHome.serverId, storageRoute, { status: 404, body: { error: 'run_not_found' } });
        const definitionId = '8fab3a81-5e64-4000-8000-000000000003';
        const waitDefinition = (text: string) => createWorkflowDefinitionFixture({ inputs: [], blocks: [{ kind: 'wait', id: 'review',
            document: { text, references: [], attachments: [] } }] });
        await seedSavedDefinition(definitionId, waitDefinition('Reviewed revision'), 'Tested draft');
        home.answer(appliedHome.serverId, `/v1/artifacts/${definitionId}/access/grants`, { body: { artifactId: definitionId,
            ownerAccountId: 'account-a', access: 'owner', grants: [] } });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async () => null);
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const { getWorkflowDefinition } = await import('@/sync/domains/workflows/workflowDefinitionActions');
        const current = await getWorkflowDefinition({ definitionId });
        const mount = () => renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const open = async (screen: Awaited<ReturnType<typeof mount>>, launch: typeof mode) => {
            const body = screen.root.findByType(WorkflowEditorBody);
            const launchReview = launch === 'test' ? body.props.onTestRun : body.props.onRunNow;
            if (launchReview === undefined) throw new Error(`Missing ${launch} review entry`);
            await act(async () => { launchReview(); });
        };
        const screen = await mount();
        await waitForHomeGovernance(() => expect(screen.root.findByType(WorkflowEditorBody).props.saveStatus?.kind).toBe('saved'));
        const reviewedProject = { machineId: machine.id, directory: '/repo/reviewed' };
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.(reviewedProject); });
        await open(screen, mode);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        act(() => screen.pressByTestId('workflow-run-inputs-run'));
        await waitForHomeGovernance(() => {
            const review = screen.root.findByType(WorkflowRunComposer).props;
            expect({
                dispatched: startRequests().length > 0,
                unresolved: review.retainedRequest?.unresolved,
                refusal: review.startProblem?.message,
            }).toEqual(expect.objectContaining({ dispatched: true, unresolved: true }));
        });
        const original = startRequests()[0]!;
        expect(original.source).toMatchObject({ kind: 'inline', sourceArtifactId: definitionId });
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onCancel(); });
        await waitForHomeGovernance(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(0));
        // Undo the local Where edit through the editor, so draft recovery can load the newer save.
        const history = screen.root.findByType(WorkflowEditorBody).props.history;
        if (!history) throw new Error('Missing editor history');
        await act(async () => { await history.undo(); });
        await waitForHomeGovernance(() => expect(screen.root.findByType(WorkflowEditorBody).props.saveStatus?.kind).toBe('saved'));
        await screen.unmount();

        // The saved definition moves on while the original Start outcome is unknown.
        const { updateWorkflowDefinition: update } = await import('@/sync/domains/workflows/workflowDefinitionActions');
        const savedLater = await update({ definitionId, definition: waitDefinition('Saved later'),
            metadata: { title: 'Tested draft' }, expectedRevision: current.revision });
        expect(savedLater.definition.blocks[0]).toMatchObject({ document: { text: 'Saved later' } });

        const returned = await mount();
        await waitForHomeGovernance(() => expect(returned.root.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0]).toMatchObject({ document: { text: 'Saved later' } }));
        await open(returned, mode === 'test' ? 'run' : 'test');
        await waitForHomeGovernance(() => expect(returned.root.findByType(WorkflowRunComposer).props.retainedRequest?.input).toEqual(original));
        const review = returned.root.findByType(WorkflowRunComposer).props;
        expect(review.retainedRequest?.project).toEqual(reviewedProject);
        // The review is the page as tested, never the newer save.
        expect(review.definition?.blocks[0]).toMatchObject({ document: { text: 'Reviewed revision' } });
        expect(returned.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.retry.action');
        const { router } = await import('expo-router');
        const { createWorkflowRunRoute } = await import('@/sync/domains/workflows/workflowRunRoute');
        vi.mocked(router.push).mockClear();
        runFailure = null;
        runStart.mockImplementation(async request => ({
            admission: 'existing', run: createWorkflowRunSummaryFixture({ id: request.runId, sourceArtifactId: definitionId }),
        }));
        const sent = startRequests().length;
        act(() => returned.pressByTestId('workflow-run-inputs-run'));
        await waitForHomeGovernance(() => expect(startRequests().length).toBeGreaterThan(sent));
        expect(startRequests().every((request) => JSON.stringify(request) === JSON.stringify(original))).toBe(true);
        if (mode === 'test') {
            await waitForHomeGovernance(() => expect(returned.root.findByType(WorkflowEditorBody).props.testRunId).toBe(original.runId));
            expect(router.push).not.toHaveBeenCalled();
        } else {
            expect(returned.root.findByType(WorkflowEditorBody).props.testRunId ?? null).toBeNull();
            await waitForHomeGovernance(() => expect(router.push).toHaveBeenCalledWith(
                createWorkflowRunRoute(original.runId, getStorage().getState().profileScope!.serverId)));
        }
        await returned.unmount();
    });

    it('reviews an unresolved Session composer start as the request it sent; a new selection is its own start', async () => {
        home.answer(appliedHome.serverId, storageRoute, { status: 404, body: { error: 'run_not_found' } });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async () => null);
        const { useWorkflowComposerStart } = await import('../run/useWorkflowComposerStart');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        let start: ReturnType<typeof useWorkflowComposerStart> | null = null;
        const Host = () => {
            start = useWorkflowComposerStart({ project: { machineId: 'machine-1', directory: '/repo/reviewed' },
                originSession: { sessionId: 'session-origin' }, onStarted: () => {} });
            return start.composerProps ? <WorkflowRunComposer {...start.composerProps} /> : null;
        };
        const screen = await renderScreen(<Host />);
        await act(async () => { start!.start('builtin:plan-with-a-panel', { retainedDraft: 'Reviewed brief' }); });
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.root.findByType(WorkflowRunComposer).props.retainedRequest?.unresolved).toBe(true));
        const original = startRequests()[0]!;
        expect(original.inputs).toMatchObject({ request: 'Reviewed brief' });
        act(() => screen.changeTextByTestId('new-session-composer-input', 'Edited after the lost reply'));
        expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Reviewed brief');
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.retry.action');
        const sent = startRequests().length;
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests().length).toBeGreaterThan(sent));
        expect(startRequests().every((request) => JSON.stringify(request) === JSON.stringify(original))).toBe(true);

        // Choosing a workflow again is a new start with its own values, never the unresolved one's review.
        for (const workflow of ['builtin:review-and-converge', 'builtin:plan-with-a-panel'] as const) {
            await act(async () => { start!.start(workflow, { retainedDraft: 'Another question' }); });
            const fresh = screen.root.findByType(WorkflowRunComposer).props;
            expect(fresh.retainedRequest ?? null).toBeNull();
            expect(screen.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.start');
        }
        await screen.unmount();
    });

    it('keeps a new Session workflow selection when an earlier start settles after dismissal', async () => {
        const { createDeferred } = await import('@/dev/testkit');
        const reply = createDeferred<unknown>();
        runStart.mockImplementation(() => reply.promise);
        const { useWorkflowComposerStart } = await import('../run/useWorkflowComposerStart');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const onStarted = vi.fn();
        let start: ReturnType<typeof useWorkflowComposerStart> | null = null;
        const Host = () => {
            start = useWorkflowComposerStart({ project: { machineId: 'machine-1', directory: '/repo/reviewed' },
                originSession: { sessionId: 'session-origin' }, onStarted });
            return start.composerProps ? <WorkflowRunComposer {...start.composerProps} /> : null;
        };
        const screen = await renderScreen(<Host />);
        await act(async () => { start!.start('builtin:plan-with-a-panel', { retainedDraft: 'First question' }); });
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests()).toHaveLength(1));
        const first = startRequests()[0]!;
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onCancel(); });
        await act(async () => { start!.start('builtin:plan-with-a-panel', { retainedDraft: 'Second question' }); });
        await act(async () => reply.resolve({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: first.runId }) }));
        await vi.waitFor(() => expect(getStorage().getState().workflowRunsById[workflowRunStoreKey(first.runId)]).toBeDefined());
        // The admitted Run remains a canonical fact, but an obsolete intent cannot navigate
        // or clear the review the person deliberately selected in the meantime.
        expect(onStarted).not.toHaveBeenCalled();
        const nextReview = screen.root.findAllByType(WorkflowRunComposer).find((node) => node.props.values.request === 'Second question');
        expect(nextReview).toBeDefined();
        runStart.mockImplementation(async (request) => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        await act(async () => { nextReview!.props.onRun({ request: 'Second question' }); });
        await vi.waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
        expect(startRequests()).toHaveLength(2);
        expect(startRequests()[1]!.runId).not.toBe(first.runId);
        expect(onStarted.mock.calls[0]![0].run.id).toBe(startRequests()[1]!.runId);
        await screen.unmount();
    });

    async function openNewWorkflowStart(managed: Readonly<Record<string, unknown>> = {}) {
        const { useNewSessionWorkflowStart } = await import('@/components/sessions/new/hooks/useNewSessionWorkflowStart');
        const { createNewSessionPromptStore } = await import('@/components/sessions/new/hooks/screenModel/newSessionPromptStore');
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        type Panel = Parameters<typeof useNewSessionWorkflowStart>[0]['panelProps'];
        const agentChip = { key: 'agent-chip', render: () => null } as unknown as NonNullable<Panel['agentInputExtraActionChips']>[number];
        let chip: ReturnType<typeof useNewSessionWorkflowStart>['chip'] | null = null;
        const Host = (props: Readonly<{ machineId?: string; path: string }>) => {
            const [prompt, setPrompt] = React.useState('Reviewed brief');
            const panelProps = {
                popoverBoundaryRef: React.createRef(), headerHeight: 0, safeAreaTop: 0, safeAreaBottom: 0,
                newSessionTopPadding: 0, newSessionSidePadding: 0, newSessionBottomPadding: 0, containerStyle: {},
                promptStore: createNewSessionPromptStore(prompt), setSessionPrompt: setPrompt,
                handleCreateSession: () => {}, canCreate: true, isCreating: false,
                emptyAutocompleteKinds: [], emptyAutocompleteSuggestions: async () => [],
                agentType: 'codex', permissionMode: 'default', modelMode: 'default', modelOptions: [],
                machineName: 'Current machine', selectedMachineId: props.machineId, selectedPath: props.path,
                onChangeDirectory: () => {},
                targetServerId: appliedHome.serverId, agentInputExtraActionChips: [agentChip],
                selectedProfileId: null, showResumePicker: false, resumeSessionId: null, isResumeSupportChecking: false, ...managed,
            } as unknown as Panel;
            const result = useNewSessionWorkflowStart({ panelProps, prompt });
            chip = result.chip;
            return result.composer;
        };
        const select = async (choice: string) => {
            const content = chip!.collapsedContentPopover?.renderContent;
            if (typeof content !== 'function') throw new Error('Workflow picker content is missing');
            const picker = await renderScreen(content({ requestClose: () => {}, maxHeight: 420 }) as React.ReactElement);
            await picker.pressByTestIdAsync(`workflow-choice:${choice}`);
            await picker.unmount();
        };
        return { Host, select, agentChip };
    }

    it('reviews an unresolved New workflow start with its sent Where instead of the page controls', async () => {
        home.answer(appliedHome.serverId, storageRoute, { status: 404, body: { error: 'run_not_found' } });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async () => null);
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const { Host, select, agentChip } = await openNewWorkflowStart();
        const screen = await renderScreen(<Host machineId="machine-1" path="/repo/reviewed" />);
        await select('builtin:plan-with-a-panel');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.root.findByType(WorkflowRunComposer).props.retainedRequest?.unresolved).toBe(true));
        const original = startRequests()[0]!;
        // The page moves to another machine and folder; those belong to the next start.
        await screen.update(<Host machineId="machine-2" path="/repo/elsewhere" />);
        const review = screen.root.findByType(WorkflowRunComposer).props;
        expect(review.retainedRequest?.input).toEqual(original);
        expect(review.directory).toBe('/repo/reviewed');
        expect(review.authoringControls).toBeUndefined();
        expect(review.extraActionChips).toBeUndefined();
        // The sent place reads on its two chips: the Machine, then the folder.
        expect(review.startPlacement?.target).toMatchObject({ machineId: 'machine-1', directory: '/repo/reviewed' });
        expect(screen.findByTestId('new-session-workflow-where-chip')).not.toBeNull();
        expect(screen.findByTestId('new-session-workflow-where-chip-folder')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
        const sent = startRequests().length;
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests().length).toBeGreaterThan(sent));
        expect(startRequests().every((request) => JSON.stringify(request) === JSON.stringify(original))).toBe(true);

        // A deliberate new selection is its own start with the page's current controls.
        await select('builtin:review-and-converge');
        const fresh = screen.root.findByType(WorkflowRunComposer).props;
        expect(fresh.retainedRequest ?? null).toBeNull();
        expect(fresh.directory).toBe('/repo/elsewhere');
        expect(fresh.extraActionChips).toEqual([agentChip]);
        await select('builtin:repository-review');
        const repositoryReview = screen.root.findByType(WorkflowRunComposer).props;
        expect(repositoryReview.directory).toBe('/repo/elsewhere');
        expect(repositoryReview.retainedText).toBe('Reviewed brief');
        expect(screen.findByTestId('new-session-composer-input')).toBeNull();
        await screen.unmount();
    });

    it('leaves a New workflow start with the computer the Home makes, under the request the page sends too', async () => {
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { ManagedAcquireRunStartV1Schema, bindManagedRunStartV1 } = await import('@happier-dev/protocol/machines/managed/agentStartV1');
        const { createPlainManagedMachinePresetFixture } = await import('@/dev/testkit/fixtures/machineProvisionerFixtures');
        const { managedMachinePresetOrigin } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const homeId = 'srv_composer-server-a-example';
        const preset = createPlainManagedMachinePresetFixture({ id: 'cloud', homeId, revision: 1, name: 'Cloud', launch: {
            provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Cloud', choices: {} },
            owner: { kind: 'account', accountId: 'account-a' }, hostedProviderSecretRef: { resourceId: 'key', resourceRevision: 1 } });
        const machine = ManagedMachineV1Schema.parse({ id: 'cloud-machine', homeId, custodianAccountId: 'account-a', enrolledMachineId: 'machine-1',
            preset: { id: preset.id, revision: 1, contentEncryptionMode: 'plain' }, homePower: true, homeCreation: {}, allocation: 'bound',
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' },
            wakeOnAcceptedMessage: true, observation: { availability: 'present', power: 'running', storage: 'retained', observedAt: 1 } });
        const read = { machine, presetContent: { content: preset.content, recipientEnvelope: null } };
        const handed: unknown[] = [];
        home.answer(appliedHome.serverId, '/v1/machines/managed/controller/admit', { select: (value) => {
            handed.push((value as { originalActionEnvelope?: { input: { agentStart?: unknown } } }).originalActionEnvelope?.input.agentStart);
            return { body: { machine, presetContent: { content: preset.content, recipients: [] }, replayed: false } };
        } });
        home.answer(appliedHome.serverId, '/v1/machines/managed/actions/get', { select: (value) => 'managedIds' in (value as object)
            ? { body: { items: [{ managedId: machine.id, read }] } } : handed.length > 0 ? { body: read } : { status: 404, body: { code: 'managed_not_found' } } });
        home.answer(appliedHome.serverId, '/v1/machines/managed/actions/birth.get', { body: { source: null } });
        runStart.mockImplementation(async (request) => ({ admission: 'existing', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        const { ManagedMachinePresetContentV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachinePresetContentV1');
        const content = ManagedMachinePresetContentV1Schema.parse(preset.content.t === 'plain' ? preset.content.v : null);
        const presetOrigin = managedMachinePresetOrigin({ ...preset, ...content });
        const selection = { deferredAuthorPreset: true, selection: { kind: 'preset', homeId, id: preset.id, revision: 1 },
            presetContentOverride: { content: preset.content }, presetOrigin, archiveEffect: 'keep' };
        const { Host, select } = await openNewWorkflowStart({ managedMachineDraft: { selection, onAcquisitionChange: () => {}, retire: () => {} } });
        const screen = await renderScreen(<Host path="/repo/reviewed" />);
        await select('builtin:plan-with-a-panel');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(startRequests()).toHaveLength(1));
        const start = ManagedAcquireRunStartV1Schema.parse(handed[0]);
        expect(start.ownComputer).toBe(true);
        const bound = bindManagedRunStartV1(start, { homeId, managedId: machine.id, machineId: 'machine-1' });
        expect(runStart.mock.calls[0]).toEqual([bound.input, bound.project]);
        await screen.unmount();
    });

    it('reads a builtin through the editor with settings, Run now and Duplicate instead of Save', async () => {
        const { getBuiltinWorkflowCatalogV1} = await import('@happier-dev/protocol/workflows/builtins/catalog');
        const builtin = getBuiltinWorkflowCatalogV1().find(entry => entry.id === 'builtin:plan-with-a-panel')!;
        const screen = await renderScreen(<AppPaneProvider><WorkflowBuiltinEditorHostScreen workflow={builtin.id} intent="run" /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        expect(body.props.documentPresentation).toMatchObject({ editable: false });
        expect(body.props.onSave).toBeUndefined();
        expect(body.props.onDuplicate).toBeTypeOf('function');
        expect(await readCompanionIds(screen)).not.toContain('settings');
        expect(screen.findByTestId('workflow-builtin-how-where-settings')).toBeNull();
        expect(screen.findByTestId('workflow-builtin-duplicate')).not.toBeNull();
        expect(screen.findByTestId('workflow-builtin-run-now')).not.toBeNull();
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(1);
        expect(body.findAllByType(AgentInput).every(input => input.props.disabled === true)).toBe(true);
        const { walkWorkflowBlocks } = await import('@happier-dev/protocol/workflows/workflowDefinitionEditV1');
        const step = walkWorkflowBlocks(builtin.definition.blocks).find(block => block.kind === 'step');
        if (!step || step.kind !== 'step') throw new Error('The shipped builtin must contain an Agent prompt');
        expect(body.findAll(node => String(node.type) === 'Text' && node.props.selectable === true && node.children.includes(step.document.text))).not.toHaveLength(0);
        expect(body.findAll(node => String(node.type) === 'MultiTextInput')).toHaveLength(0);
        expect(body.findAll(node => typeof node.props.testID === 'string' && /(?:composer-send|dictation|voice-composer)/u.test(node.props.testID))).toHaveLength(0);
        await openMoreSettings(screen);
        const { WorkflowMoreSettings } = await import('../editor/WorkflowMoreSettings');
        expect(screen.root.findAllByType(WorkflowMoreSettings).some(settings => settings.props.documentEditable === false)).toBe(true);
        expect(screen.findByTestId('workflow-builtin-more-settings-session')).not.toBeNull();
    });

    it('starts the pull request built-in against the Session selected in the existing Run form', async () => {
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const session = createSessionFixture({ serverId: appliedHome.serverId });
        getStorage().setState({ sessions: { [session.id]: session },
            machineListByServerId: { ...getStorage().getState().machineListByServerId,
                [appliedHome.serverId]: Object.values(getStorage().getState().machines) } });
        runStart.mockImplementation(async request => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId }) }));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowBuiltinEditorHostScreen workflow="builtin:review-pull-request" intent="run" />
        </AppPaneProvider>);
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const pullRequest = 'https://github.com/example/repository/pull/17';
        const quickReview = { reviewers: [{ kind: 'engine', engineId: 'clawpatch' }], instructions: 'Inspect the change.' };
        const address = { serverId: appliedHome.serverId, sessionId: session.id };
        try {
            expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
            await act(async () => screen.root.findByType(WorkflowRunComposer).props.onChangeValues({ pullRequest, quickReview, session: address }));
            await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            expect(runStart).toHaveBeenCalledWith(expect.objectContaining({
                source: { kind: 'catalog', workflow: 'builtin:review-pull-request' },
                inputs: { pullRequest, quickReview, session: address },
            }), { machineId: 'machine-1', directory: '/Users/tester/project' });
        } finally {
            await screen.unmount();
        }
    });

    it('applies the Workflow Start Action policy to catalog Run input options', async () => {
        const store = getStorage();
        const settings = store.getState().settings;
        await act(async () => home.setActionPolicy(appliedHome.serverId, 'workflow.run.start', 'ui', 'off'));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowBuiltinEditorHostScreen workflow="builtin:plan-with-a-panel" intent="run" />
        </AppPaneProvider>);
        try {
            const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
            const composer = screen.root.findByType(WorkflowRunComposer);
            const chip = composer.findByType(AgentInput).props.extraActionChips?.find(
                (entry: { key: string }) => entry.key === 'workflow-start-inputs');
            const content = chip?.collapsedContentPopover?.renderContent;
            if (!React.isValidElement(content)) throw new Error('Expected the Workflow inputs panel');
            const panel = await renderScreen(content);
            try {
                const readEngines = () => panel.root.findAll(node => node.props.field?.path === 'engines'
                    && node.props.optionsStatus !== undefined)[0];
                await waitForHomeGovernance(() => expect(readEngines()?.props.optionsStatus).toBe('failed'));
                const notice = readEngines()?.props.optionsNotice;
                if (!React.isValidElement(notice)) throw new Error('Expected the failed options notice');
                const { SurfaceStateCard } = await import('@/components/ui/surfaces');
                const failure = await renderScreen(notice);
                try {
                    expect(failure.root.findByType(SurfaceStateCard).props).toMatchObject({
                        kind: 'error', diagnosticCode: 'action_disabled',
                    });
                } finally {
                    await failure.unmount();
                }
            } finally {
                await panel.unmount();
            }
        } finally {
            await screen.unmount();
            store.setState({ settings });
        }
    });

    it('applies the export Action policy to the built-in Workflow export', async () => {
        const { Modal } = await import('@/modal');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const confirm = vi.spyOn(Modal, 'confirm').mockResolvedValue(false);
        const alert = vi.spyOn(Modal, 'alert').mockImplementation(() => {});
        const store = getStorage();
        const settings = store.getState().settings;
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowBuiltinEditorHostScreen workflow="builtin:plan-with-a-panel" />
        </AppPaneProvider>);
        try {
            const exportDocument = screen.root.findByType(WorkflowEditorBody).props.onExportJson;
            if (!exportDocument) throw new Error('Expected the workflow JSON export');
            const waitForExportOutcome = async () => {
                await act(async () => exportDocument());
                await waitForHomeGovernance(() => expect(savedWorkflowFile.mock.calls.length + alert.mock.calls.length).toBe(1));
            };
            savedWorkflowFile.mockClear();
            await waitForExportOutcome();
            // Export is the choice; a Workflow without entered environment values asks nothing more.
            expect(savedWorkflowFile).toHaveBeenCalledTimes(1);
            expect(confirm).not.toHaveBeenCalled();
            savedWorkflowFile.mockClear();

            await act(async () => home.setActionPolicy(appliedHome.serverId, 'workflow.definition.export', 'ui', 'off'));
            await waitForExportOutcome();
            expect(savedWorkflowFile).not.toHaveBeenCalled();
            expect(alert).toHaveBeenCalledTimes(1);
        } finally {
            await screen.unmount();
            store.setState({ settings });
            confirm.mockRestore();
            alert.mockRestore();
        }
    });

    it('applies the starter resolve Action policy when a person uses a Workflow example', async () => {
        const { Modal } = await import('@/modal');
        const { WorkflowExamplesSection } = await import('../library/WorkflowExamplesSection');
        const alert = vi.spyOn(Modal, 'alert').mockImplementation(() => {});
        const store = getStorage();
        const settings = store.getState().settings;
        const onUse = vi.fn();
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowExamplesSection presentation="list" session={{ sessionId: 'session-1', machineId: 'machine-1' }} onUse={onUse} />
        </AppPaneProvider>);
        try {
            const useExample = async () => {
                const button = screen.findByTestId('workflow-examples:ask-once:use');
                expect(button).not.toBeNull();
                await act(async () => button!.props.onPress());
                await waitForHomeGovernance(() => expect(onUse.mock.calls.length + alert.mock.calls.length).toBe(1));
            };
            await useExample();
            expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ key: 'ask-once' }));
            onUse.mockClear();

            await act(async () => home.setActionPolicy(appliedHome.serverId, 'workflow.starters.resolve', 'ui', 'off'));
            await useExample();
            expect(onUse).not.toHaveBeenCalled();
            expect(alert).toHaveBeenCalledTimes(1);
        } finally {
            await screen.unmount();
            store.setState({ settings });
            alert.mockRestore();
        }
    });

    it('applies the starter list Action policy before exposing example choices', async () => {
        const { WorkflowExamplesSection } = await import('../library/WorkflowExamplesSection');
        const store = getStorage();
        const settings = store.getState().settings;
        await act(async () => home.setActionPolicy(appliedHome.serverId, 'workflow.starters.list', 'ui', 'off'));
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowExamplesSection presentation="list" session={{ sessionId: 'session-1', machineId: 'machine-1' }} />
        </AppPaneProvider>);
        try {
            expect(screen.findByTestId('workflow-examples:ask-once:use')).toBeNull();
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId('workflow-examples-load-failed')).not.toBeNull();
            });
        } finally {
            await screen.unmount();
            store.setState({ settings });
        }
    });

    it('offers Sessions from the addressed starter Home while another Home is focused', async () => {
        const { WorkflowExamplesSection } = await import('../library/WorkflowExamplesSection');
        const { WorkflowAccountLifetimeProvider } = await import('../workflowAccountScope');
        const { reportCollectionLayout } = await import('@/dev/testkit/harness/collectionLayoutHarness');
        const { resolveServerCredentialAccountScope, captureServerCredentialAccountScopeLifetime } =
            await import('@/sync/domains/scope/serverCredentialAccountScope');
        const addressedHome = await home.addHome({
            name: 'Starter peer', serverUrl: 'https://workspace-peer.test', accountId: 'peer-account', active: false,
        });
        const emptySessions = { body: { sessions: [], nextCursor: null, hasNext: false } };
        for (const serverId of [appliedHome.serverId, addressedHome]) {
            home.answer(serverId, '/v2/sessions', emptySessions);
            home.answer(serverId, '/v2/sessions/archived', emptySessions);
        }
        const resolution = await resolveServerCredentialAccountScope(addressedHome);
        if (resolution.kind !== 'bound') throw new Error('Expected an addressed Home credential');
        const lifetime = captureServerCredentialAccountScopeLifetime(resolution);
        const screen = await renderScreen(<AppPaneProvider>
            <WorkflowAccountLifetimeProvider value={lifetime}>
                <WorkflowExamplesSection />
            </WorkflowAccountLifetimeProvider>
        </AppPaneProvider>);
        try {
            const collectionId = 'workflow-examples:cards';
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId('workflow-examples-load-failed')).toBeNull();
                expect(screen.findByTestId(`${collectionId}:stage`)).not.toBeNull();
            });
            await reportCollectionLayout(screen.root, collectionId);
            const earlier = home.requests.length;
            await screen.pressByTestIdAsync('workflow-examples:notify-when-agent-waits:use');
            const readPeers = () => home.requests.slice(earlier)
                .filter(request => request.path.startsWith('/v2/sessions') || request.path.startsWith('/v1/sessions'))
                .map(request => request.serverId);
            await waitForHomeGovernance(() => expect(readPeers().length).toBeGreaterThan(0));
            expect(readPeers()).toEqual(Array(readPeers().length).fill(addressedHome));
        } finally {
            await screen.unmount();
        }
    });

    it('reopens the catalog composer with recovery enabled and rejoins its exact unresolved admission', async () => {
        const [{ getBuiltinWorkflowCatalogV1}, { WorkflowRunStartRequestV1Schema, WorkflowRunGetResultV1Schema}] = await Promise.all([import('@happier-dev/protocol/workflows/builtins/catalog'), import('@happier-dev/protocol/workflows/actionsV1')]);
        const { WorkflowRunComposer } = await import('../run/WorkflowRunComposer');
        const builtin = getBuiltinWorkflowCatalogV1().find(entry => entry.id === 'builtin:plan-with-a-panel')!;
        const inputs = { request: 'Plan the next release' };
        let startedId: string | null = null;
        let admitted = false;
        const detailFor = (runId: string) => WorkflowRunGetResultV1Schema.parse({
            run: createWorkflowRunSummaryFixture({ id: runId, origin: { kind: 'direct' } }),
            callerAccess: { canEdit: true },
            definition: builtin.definition, authoredDefinition: builtin.definition, checkpoint: null,
            acceptedContext: { startedBy: 'user', source: { kind: 'catalog', ref: builtin.id, version: builtin.version },
                inputs, machineId: 'machine-1', executionTarget: { kind: 'session' },
                materializedLeaves: [], frozenChildren: {},
                workspaceTarget: { project: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } }, origin: { kind: 'direct' } },
        });
        runFailure = { errorCode: 'workflow_outcome_unresolved', error: 'Lost reply' };
        runStart.mockImplementation(async request => {
            startedId = request.runId;
            return null;
        });
        home.answer(appliedHome.serverId, storageRoute, { select: async input => {
            if (!input || typeof input !== 'object' || !('operation' in input)) throw new Error('Expected a storage request');
            if (input.operation === 'get' && admitted && startedId) return { body: await acceptedStorage(detailFor(startedId)) };
            if (input.operation === 'invocations.list' && admitted) return { body: {
                invocations: [], nextCursor: null, parentRevision: 1, progressEnvelopesByInvocationId: {},
            } };
            return { status: 404, body: { error: 'run_not_found' } };
        } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowBuiltinEditorHostScreen workflow={builtin.id} intent="run" /></AppPaneProvider>, {
            createNodeMock: () => ({ measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onRun(inputs); });
        expect(startedId).not.toBeNull();
        expect(screen.root.findByType(WorkflowRunComposer).props).toMatchObject({ pending: false, reconciling: false,
            startProblem: { message: 'workflows.problem.unanswered' } });
        const original = startRequests()[0];
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onCancel(); });
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(0));
        await screen.pressByTestIdAsync('workflow-builtin-run-now');
        expect(screen.root.findByType(WorkflowRunComposer).props).toMatchObject({ pending: false, reconciling: false });
        expect(startRequests()).toEqual([original, original]);
        // Validate the boundary fixture outside the recovery catch, so malformed
        // transport data fails here rather than masquerading as an unknown outcome.
        await acceptedStorage(detailFor(startedId!));
        admitted = true;
        runFailure = null;
        runStart.mockImplementation(async request => ({ admission: 'existing', run: detailFor(request.runId).run }));
        await act(async () => { screen.root.findByType(WorkflowRunComposer).props.onRun({ request: 'Changed draft' }); });
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowRunComposer)).toHaveLength(0));
        expect(startRequests()).toEqual([original, original, original]);
        expect(getStorage().getState().workflowRunsById[workflowRunStoreKey(startedId!)]?.summary?.id).toBe(startedId);
        const { router } = await import('expo-router');
        const { createWorkflowRunRoute } = await import('@/sync/domains/workflows/workflowRunRoute');
        expect(router.push).toHaveBeenLastCalledWith(createWorkflowRunRoute(startedId!, getStorage().getState().profileScope!.serverId));
    });

    it('opens the real native engine panel from the step card’s engine chip and only edits authoring values', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        const definition = createWorkflowDefinitionFixture({ defaults: savedAgentDefinition().defaults,
            roles: [{ roleId: 'local-reviewer', name: 'Local reviewer',
            instructions: roleInstructionsFromTextV1('Review this workflow'), runsAs: { kind: 'session' } }] });
        await seedSavedDefinition(definitionId, definition);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const stepId = screen.root.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].id;
        await screen.pressByTestIdAsync(`workflow-editor-step-${stepId}-summary-prompt`);
        // Round 1116b: who runs the step is the card header's engine chip; the composer is the prompt alone.
        const composer = screen.root.findAllByType(AgentInput)[0]!;
        expect(composer.props.onAgentClick).toBeUndefined();
        const trigger = expectEnabledAccessibleButton(screen, `workflow-editor-step-${stepId}-engine-agentTarget`);
        const pressEngine = trigger.props.onPress;
        await act(async () => pressEngine());
        expect(screen.root.findAllByType(AgentInputChipPickerPanel)).toHaveLength(1);
        const panel = screen.root.findByType(AgentInputChipPickerPanel);
        const option = panel.props.options.find((candidate: {
            renderDetailContent?: unknown; onSelectImmediate?: unknown; disabled?: boolean;
        }) => !candidate.disabled && candidate.onSelectImmediate && candidate.renderDetailContent);
        expect(option, 'A selectable Agent with its model and options panel').toBeDefined();
        if (!option) throw new Error('Missing selectable workflow Agent option');
        await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${option.id}`);
        const body = screen.root.findByType(WorkflowEditorBody);
        const readStep = () => {
            const block = body.props.draftStore.get().blocks[0];
            if (block.kind !== 'step') throw new Error('Expected the workflow authoring step');
            return block;
        };
        expect(readStep().execution?.agentTarget).toBeDefined();
        expect(readStep().execution?.engine).toBeUndefined();
        expect(readStep().execution?.roleId).toBeUndefined();
        expect(readStep().execution?.modelSelection).toBeNull();
        await act(async () => body.props.onChange({ ...body.props.draftStore.get(), blocks: [{ ...readStep(),
            execution: { ...readStep().execution, sessionConfigOptionOverrides: { v: 1, updatedAt: 1,
                overrides: { budget: { value: 42, updatedAt: 1 } } } } }] }));
        const { NewSessionEngineOptionDetail } = await import('@/components/sessions/new/components/NewSessionEngineOptionDetail');
        const detail = screen.root.findByType(NewSessionEngineOptionDetail);
        const onSelectionChange = detail.props.onSelectionChange;
        if (!onSelectionChange) throw new Error('Missing workflow engine detail selection handler');
        await act(async () => onSelectionChange({ modelId: 'selected-model', modelSelection: null, modelLabel: null,
            sessionModeId: 'default', configOverrides: { reasoning_effort: 'high' } }));
        expect(readStep().execution?.modelSelection).toMatchObject({ ref: { modelId: 'selected-model' } });
        expect(readStep().execution?.sessionConfigOptionOverrides?.overrides.reasoning_effort?.value).toBe('high');
        expect(readStep().execution?.engine).toBeUndefined();
        expect(detail.props.selectedModelId).toBe('selected-model');
        expect(detail.props.selectedConfigOverrides?.reasoning_effort).toBe('high');
        expect(readStep().execution?.sessionConfigOptionOverrides?.overrides.budget?.value).toBe(42);
        const { validateWorkflowEditorDraft } = await import('@/sync/domains/workflows/workflowAuthoring');
        expect(validateWorkflowEditorDraft(body.props.draftStore.get()).valid).toBe(true);
        await screen.pressByTestIdAsync('agent-input-chip-picker.option:roles');
        await screen.pressByTestIdAsync('roles-rail-option:local-reviewer');
        expect(readStep().execution?.roleId).toBe('local-reviewer');
        expect(readStep().execution?.engine).toBeUndefined();
        expect(readStep().execution?.agentTarget).toBeUndefined();
        expect(readStep().execution?.modelSelection).toBeUndefined();
        expect(readStep().execution?.sessionConfigOptionOverrides?.overrides.reasoning_effort).toBeUndefined();
        expect(readStep().execution?.sessionConfigOptionOverrides?.overrides.budget?.value).toBe(42);
        expect(validateWorkflowEditorDraft(body.props.draftStore.get()).valid).toBe(true);
        expectNoWorkflowWrites();
        expect(home.requests.filter(request => request.path === '/v1/actions/session.spawn_new')).toHaveLength(0);
        // The changed engine chip's own picker leads with the way back to the workflow's engine.
        await act(async () => expectEnabledAccessibleButton(screen, `workflow-editor-step-${stepId}-engine-agentTarget`).props.onPress());
        const resetOption = screen.root.findByType(AgentInputChipPickerPanel).props.options[0];
        expect(resetOption.label).toBe('workflows.page.useWorkflowsValue');
        await screen.pressByTestIdAsync(`agent-input-chip-picker.option:${resetOption.id}`);
        expect(readStep().execution?.engine).toBeUndefined();
        expect(readStep().execution?.roleId).toBeUndefined();
        expect(readStep().execution?.acpSessionModeId).toBeUndefined();
        expect(readStep().execution?.sessionConfigOptionOverrides).toBeUndefined();
    });

    it('opens the real prompt library from an expanded step and keeps it closed after editing', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        await seedSavedDefinition(definitionId);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
        const { AgentInputPromptPicker } = await import('@/components/sessions/agentInput/commandMenu/AgentInputPromptPicker');
        expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await screen.pressByTestIdAsync(`workflow-editor-step-${screen.root.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].id}-summary-prompt`);
        const trigger = expectEnabledAccessibleButton(screen, 'agent-input-prompt-library');
        const pressLibrary = trigger.props.onPress;
        await act(async () => pressLibrary());
        expect(screen.root.findAllByType(AgentInputPromptPicker)).toHaveLength(1);
        // Closing must stay closed through a draft publication: the initiating intent is consumed.
        await act(async () => screen.root.findByType(AgentInputPromptPicker).props.onRequestClose());
        const composer = screen.root.findByType(AgentInput);
        const changePrompt = composer.props.onChangeText;
        if (!changePrompt) throw new Error('Expected editable authoring composer');
        await act(async () => changePrompt('A revised prompt'));
        expect(screen.root.findAllByType(AgentInputPromptPicker)).toHaveLength(0);
        expectNoWorkflowWrites();
    });

    it('opens the existing action menu from an expanded step’s plus control', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        await seedSavedDefinition(definitionId);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
        const { AgentInputActionMenuPopoverContent } = await import('@/components/sessions/agentInput/components/AgentInputActionMenuPopoverContent');
        expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await screen.pressByTestIdAsync(`workflow-editor-step-${screen.root.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].id}-summary-prompt`);
        expectEnabledAccessibleButton(screen, 'agent-input-action-menu-button');
        await screen.pressByTestIdAsync('agent-input-action-menu-button');
        expect(screen.root.findAllByType(AgentInputActionMenuPopoverContent)).toHaveLength(1);
        expectNoWorkflowWrites();
    });

    it('requests microphone permission once from an expanded step’s dictation control', async () => {
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit');
        const { loadVitestModuleForNodeRequire } = await import('@/dev/vitestRnShim');
        const { primeServerFeaturesSnapshot, resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { voiceSettingsDefaults } = await import('@/sync/domains/settings/voiceSettings');
        const { voiceDictationController } = await import('@/voice/dictation/useVoiceDictation');
        const { AudioModule } = await import('expo-audio');
        const { PermissionStatus } = await import('expo-modules-core');
        // Expo is the microphone permission boundary. Capture admission and the real Dictation
        // controller run; a refusal stops before hardware recording is needed in this host test.
        const permission = vi.spyOn(AudioModule, 'requestRecordingPermissionsAsync').mockResolvedValue({
            status: PermissionStatus.DENIED, granted: false, canAskAgain: false, expires: 'never',
        });
        const recordingModule = await loadVitestModuleForNodeRequire(
            new URL('../../../voice/runtime/mic/NativeMicSession.ts', import.meta.url),
            () => import('@/voice/runtime/mic/NativeMicSession'),
        );
        const settings = getStorage().getState().settings;
        try {
            primeServerFeaturesSnapshot({ serverId: appliedHome.serverId, snapshot: { status: 'ready',
                features: createRootLayoutFeaturesResponse({ features: { voice: { enabled: true, happierVoice: { enabled: false } } } }) } });
            getStorage().setState({ settings: { ...settings, featureToggles: { ...settings.featureToggles, voice: true },
                voice: { ...voiceSettingsDefaults, dictation: { ...voiceSettingsDefaults.dictation, sttBinding: 'explicit',
                    stt: { ...voiceSettingsDefaults.dictation.stt, provider: 'local_neural', localNeural: {
                        ...voiceSettingsDefaults.dictation.stt.localNeural, execution: 'daemon',
                    } } } } } });
            const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
            await seedSavedDefinition(definitionId);
            const { createMountedCurrentUiContextWrapper } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
            const screen = await renderScreen(<WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} />, {
                wrapper: await createMountedCurrentUiContextWrapper(),
            });
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
            const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
            await screen.pressByTestIdAsync(`workflow-editor-step-${screen.root.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].id}-summary-prompt`);
            expectEnabledAccessibleButton(screen, 'agent-input-dictation');
            await screen.pressByTestIdAsync('agent-input-dictation');
            await vi.waitFor(() => expect(permission).toHaveBeenCalledTimes(1));
            const changePrompt = screen.root.findByType(AgentInput).props.onChangeText;
            if (!changePrompt) throw new Error('Expected editable authoring composer');
            await act(async () => changePrompt('Keep my prompt'));
            expect(permission).toHaveBeenCalledTimes(1);
            expectNoWorkflowWrites();
        } finally {
            await act(async () => {
                await voiceDictationController.cancel();
                getStorage().setState({ settings });
                resetServerFeaturesClientForTests();
            });
            recordingModule.dispose();
        }
    });

    it('opens the saved Workflow from Composer recovery and arms it after editing', async () => {
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const { createWorkflowAutomationHttpBoundary } = await import('@/dev/testkit/harness/workflowAutomationHttpBoundary');
        const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { AutomationSchedulePreviewRequestSchema } = await import('@happier-dev/protocol/automations/automationSchedule');
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { buildNewSessionAuthoringDraftFromTempData } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { createNewSessionPromptStore } = await import('@/components/sessions/new/hooks/screenModel/newSessionPromptStore');
        const { useNewSessionComposerDocument } = await import('@/components/sessions/new/hooks/screenModel/useNewSessionComposerDocument');
        const { useNewSessionAutomationCreation } = await import('@/components/sessions/new/hooks/screenModel/useNewSessionAutomationCreation');
        const { NewSessionAutomationStatusLine } = await import('@/components/sessions/new/components/NewSessionAutomationStatusLine');
        const { getWorkflowDefinition } = await import('@/sync/domains/workflows/workflowDefinitionActions');
        const { WorkflowEditorRoute } = await import('./WorkflowEditorRoute');
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const { router } = await import('expo-router');
        vi.mocked(router.push).mockClear();
        const serverId = appliedHome.serverId;
        const homeIdentity = getServerProfileById(serverId)?.serverIdentityId;
        if (!homeIdentity) throw new Error('Expected the Home identity advertised during restoration');
        const features = createRootLayoutFeaturesResponse({ features: { workflows: { enabled: true } } });
        primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        home.answer(serverId, 'POST /v1/machines/read-batch', { body: { results: [{ machineId: 'machine-1', status: 'found',
            machine: createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-a' }) }] } });
        const automationHome = createWorkflowAutomationHttpBoundary();
        for (const endpoint of ['POST /v3/automations', 'POST /v3/automations/query', 'GET /v3/automations']) {
            home.answer(serverId, endpoint, { select: async (input, request) => {
                if (AutomationSchedulePreviewRequestSchema.safeParse(input).success) {
                    return { body: { status: 'ready', nextRunAt: Date.now() + 60_000 } };
                }
                const response = await automationHome.handle(new URL(request.url), request.init);
                if (!response) throw new Error('Expected the Home Automation persistence boundary');
                return { status: response.status, body: await response.json() as unknown };
            } });
        }
        // Home rolls back the new schedule if the assignment became unavailable after the Composer read it.
        automationHome.respondWith(() => Response.json({ error: 'Unknown machine assignments: machine-1' }, { status: 400 }));
        await prepareSessionDraftPersistenceStorage();
        const scope = { serverId, accountId: 'account-a' };
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime?.isCurrent()) throw new Error('Expected the signed-in Composer scope');
        const definitionId = 'c0cc39e1-a511-4168-a533-ff1f4f28a473';
        const initial = { pendingAutomationId: definitionId, creationMode: 'composer', name: '', description: '', enabled: true,
            triggers: [{ clientId: '7dc5735c-2924-4a63-ae9a-bd025ab40fdd', definition: { kind: 'schedule', enabled: true,
                schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: 'UTC' } } }] } as const;
        const draftId = 'new-scheduled-draft';
        const promptStore = createNewSessionPromptStore('Original review');
        writeNewSessionDraft({ scope, draftId, patch: { text: promptStore.getPrompt() }, materializationIntent: 'userEdit' });
        const authoring = buildNewSessionAuthoringDraftFromTempData({ prompt: promptStore.getPrompt(), directory: '/repo',
            executionTarget: { kind: 'machine', target: { machineId: 'machine-1', serverId } },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } });
        const attachments = [] as const;
        const attachmentEntries = {};
        const canSubmitRef = { current: true };
        let submit: (() => Promise<void>) | undefined;
        function ComposerRecovery() {
            const [draft, setDraft] = React.useState<import('@/sync/domains/automations/automationDraft').NewSessionAutomationDraft>(initial);
            const composerDocument = useNewSessionComposerDocument({ draftId, draftScope: scope, scopeKey: scope.accountId, promptStore,
                persistedAttachments: attachments, composerAttachmentEntriesById: attachmentEntries, canSubmitRef, isSubmitting: false });
            const action = useNewSessionAutomationCreation({ availability: 'available', draft, setDraft, accountLifetime,
                buildAuthoringDraft: () => authoring, readComposer: composerDocument.readCurrentDocumentSnapshot, composerDocument, router });
            submit = action.automationSubmit?.submit;
            return action.status ? <NewSessionAutomationStatusLine status={action.status} onOpen={action.openCreated}
                onRetry={action.automationSubmit ? () => { void action.automationSubmit?.submit(); } : undefined} /> : null;
        }
        const screen = await renderScreen(<AppPaneProvider><ComposerRecovery /></AppPaneProvider>, {
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {}, scrollTo: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        try {
            if (!submit) throw new Error('Expected the Composer Create action');
            await act(submit);
            expect(automationHome.creates).toHaveLength(1);
            expect(automationHome.rows.size).toBe(0);
            const saved = await getWorkflowDefinition({ definitionId });
            expect(saved.definition.blocks[0]).toMatchObject({ document: { text: 'Original review' } });
            await act(async () => { promptStore.setPrompt('Unsubmitted composer edit'); });
            await screen.pressByTestIdAsync('new-session-automation-open');
            const href = vi.mocked(router.push).mock.calls.at(-1)?.[0];
            if (typeof href !== 'string') throw new Error('Expected the recovery control to open the saved Workflow');
            const destination = new URL(href, 'https://happier.invalid');
            expect(destination.pathname).toBe(`/workflows/${definitionId}`);
            expect(destination.searchParams.get('serverId')).toBe(homeIdentity);
            routeBoundary.pathname = destination.pathname;
            routeBoundary.params = { ...Object.fromEntries(destination.searchParams), id: decodeURIComponent(destination.pathname.split('/').at(-1)!) };
            await screen.update(<AppPaneProvider><WorkflowEditorRoute /></AppPaneProvider>);
            await waitForHomeGovernance(() => expect(screen.findAllByType(WorkflowEditorBody)).toHaveLength(1));
            const stepId = screen.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0]?.id;
            if (!stepId) throw new Error('Expected the saved step');
            await screen.pressByTestIdAsync(`workflow-editor-step-${stepId}-summary-prompt`);
            const changePrompt = screen.findByType(AgentInput).props.onChangeText;
            if (!changePrompt) throw new Error('Expected the saved Workflow prompt to be editable');
            await act(async () => changePrompt('Corrected Workflow prompt'));
            const setProject = screen.findByType(WorkflowEditorBody).props.onChangeProjectTarget;
            if (!setProject) throw new Error('Expected the Workflow placement control');
            await act(async () => setProject({ machineId: 'machine-1', directory: '/repo' }));
            await openWhenItRuns(screen);
            await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-editor-triggers-add')).not.toBeNull());
            await screen.pressByTestIdAsync('workflow-editor-triggers-add');
            await waitForHomeGovernance(() => expect(screen.findHostByTestId('workflow-editor-triggers-add:schedule')).not.toBeNull());
            await screen.pressByTestIdAsync('workflow-editor-triggers-add:schedule');
            await waitForHomeGovernance(() => expect(screen.findByTestId('workflows-column-new-trigger-popover-submit')?.props.disabled).toBe(false));
            await screen.pressByTestIdAsync('workflows-column-new-trigger-popover-submit');
            automationHome.respondWith(undefined);
            await screen.pressByTestIdAsync('workflow-editor-save');
            await waitForHomeGovernance(() => expect([...automationHome.rows.values()]).toMatchObject([{
                enabled: true, workflowDefinitionId: definitionId, triggers: [{ kind: 'schedule', enabled: true }],
            }]));
            const corrected = await getWorkflowDefinition({ definitionId });
            expect(corrected.revision.bodyVersion).toBeGreaterThan(saved.revision.bodyVersion);
            expect(corrected.definition.blocks[0]).toMatchObject({ document: { text: 'Corrected Workflow prompt' } });
            expect(startRequests()).toEqual([]);
        } finally {
            await screen.unmount();
        }
    });

    it('makes a Can-use recipient’s personal triggers reachable and saves them through the real page without definition.update', async () => {
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        await seedSavedDefinition(definitionId, savedAgentDefinition(), 'Shared workflow', 'view');
        // Home refusal belongs to the real Automation writer; the page keeps
        // the person's trigger draft and surfaces a failed save.
        home.answer(appliedHome.serverId, 'POST /v3/automations', { status: 503, body: { error: 'target_unavailable' } });
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>);
        expect(screen.findByTestId('workflow-editor-when')).not.toBeNull();
        await openWhenItRuns(screen);
        // The read-only Canvas draws the same triggers on its Starts card, as a sentence; this is the card just opened.
        const section = readWhenItRunsTriggers(screen);
        await act(async () => section.onChangeDraft(editWorkflowTriggerDraft(section.draft, {
            kind: 'add', clientId: 'personal', trigger: { kind: 'schedule', enabled: true,
                schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: null } },
        })));
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        const onChangeProjectTarget = body.props.onChangeProjectTarget;
        if (!onChangeProjectTarget) throw new Error('Missing workflow Project target handler');
        await act(async () => onChangeProjectTarget({ machineId: 'machine-1', directory: '/repo' }));
        await screen.pressByTestIdAsync('workflow-editor-save');
        await vi.waitFor(() => expect(body.props.saveStatus?.kind).toBe('failed'));
        expect(automationWrites(), JSON.stringify(body.props.saveStatus)).toHaveLength(1);
        expect(definitionWrites()).toHaveLength(0);
        expect(body.props.saveStatus).toMatchObject({ kind: 'failed' });
    });

    it.each([
        { access: 'view', agentSnapshot: false, width: 1280 }, { access: 'owner', agentSnapshot: false, width: 1280 },
        { access: 'edit', agentSnapshot: false, width: 1280 }, { access: 'admin', agentSnapshot: false, width: 1280 },
        { access: 'view', agentSnapshot: true, width: 1280 }, { access: 'view', agentSnapshot: false, width: 390 },
    ] as const)('opens a saved document with effective $access access (agent snapshot: $agentSnapshot, width: $width) through the real editor', async ({ access, agentSnapshot, width }) => {
        viewport.width = width;
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        const definition = createWorkflowDefinitionFixture({ inputs: [], blocks: [{
            kind: 'wait', id: 'review', document: { text: 'Read the complete shared prompt', references: [], attachments: [] },
        }] });
        await seedSavedDefinition(definitionId, definition, 'Shared workflow', access);
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId,
            ...(agentSnapshot ? { agentRevision: { definitionId, definition, revision: { headerVersion: 2, bodyVersion: 2 },
                metadata: { title: 'Reviewed agent snapshot' }, changedBlockIds: [] } } : {}),
        }} /></AppPaneProvider>, {
            wrapper: ({ children }) => <ModalProvider>{children}</ModalProvider>,
            // The anchor's geometry is a native/DOM boundary, not editor logic.
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        const body = screen.root.findByType(WorkflowEditorBody);
        if (access === 'view') {
            expect(body.props.documentPresentation).toMatchObject({ editable: false });
            expect(body.props.onSave).toBeTypeOf('function');
            expect(body.props.onEditWithAgent).toBeUndefined();
            expect(body.props.triggersSection).toBeDefined();
            expect(screen.findByTestId('workflow-editor-name')).toBeNull();
            expect(screen.findByTestId('workflow-editor-save')).toBeNull();
            expect(screen.findByTestId('workflow-editor-edit-with-agent')).toBeNull();
            expect(screen.findByTestId('workflow-editor-prompt-review')).toBeNull();
            // A phone's List is cards: the whole prompt reads on the Step page its card opens.
            if (width === 390) await screen.pressByTestIdAsync('workflow-editor-wait-review-open');
            const prompts = screen.root.findAllByType(AgentInput);
            expect(prompts).toHaveLength(1);
            expect(prompts[0]?.props).toMatchObject({ value: 'Read the complete shared prompt', disabled: true });
            expect(prompts[0]?.props.onChangeText).toBeUndefined();
            expect(prompts[0]?.props.onStructuredInputMentionsChange).toBeUndefined();
            expect(screen.findByTestId('workflow-editor-how-where')).not.toBeNull();
            expect(screen.root.findAllByType(SessionAuthoringControls).every((controls) => controls.props.disabled === true)).toBe(true);
            const menuActions = body.props.menuActions;
            if (!menuActions) throw new Error('Missing read-only workflow menu actions');
            expect(menuActions.map((action: { id: string }) => action.id)).not.toContain('agent');
            expect(menuActions.map((action: { id: string }) => action.id)).not.toContain('delete');
        } else {
            expect(body.props.documentPresentation?.editable).not.toBe(false);
            expect(body.props.onSave).toBeTypeOf('function');
            expect(body.props.onEditWithAgent).toBeTypeOf('function');
            expect(screen.findByTestId('workflow-editor-name')).not.toBeNull();
        }
        expect(body.props.onRunNow).toBeTypeOf('function');
        if (access === 'view') {
            await screen.pressByTestIdAsync('workflow-editor-run-now');
            expect(screen.findByTestId('workflow-run-inputs-preview')).not.toBeNull();
            expect(screen.findByTestId('workflow-start-where-chip')).not.toBeNull();
            expect(startRequests()).toHaveLength(0);
        }
        expect(definitionWrites()).toHaveLength(0);
        expect(automationWrites()).toHaveLength(0);
    });

    it.each(['new', 'saved'] as const)('runs an unsaved %s draft on one press, without a departure guard, from its inline source', async (kind) => {
        expect(captureActiveServerAccountScopeLifetime()?.isCurrent()).toBe(true);
        const seedId = storeWorkflowReviewedRunSeed(buildWorkflowReviewedRunSeed({
            run: createWorkflowRunSummaryFixture(), definition: createWorkflowDefinitionFixture({ inputs: [], blocks: [{
                kind: 'wait', id: 'review', document: { text: 'Check status', references: [], attachments: [] },
            }] }),
            acceptedContext: { startedBy: 'user', source: { kind: 'inline' }, inputs: {}, machineId: 'machine-1',
                executionTarget: { kind: 'session' }, materializedLeaves: [], frozenChildren: {}, origin: { kind: 'direct' }, metadata: { title: 'Reviewed draft' },
                workspaceTarget: { project: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } } },
        }));
        const definitionId = '8fab3a81-5e64-4000-8000-000000000001';
        const source = kind === 'new' ? { kind, reviewedRunSeedId: seedId } : { kind, definitionId, agentRevision: {
            definitionId, definition: createWorkflowDefinitionFixture({ inputs: [], blocks: [{
                kind: 'wait', id: 'review', document: { text: 'Check status', references: [], attachments: [] },
            }] }), revision: { headerVersion: 3, bodyVersion: 3 }, metadata: { title: 'Saved draft' }, changedBlockIds: [],
        } };
        if (source.kind === 'saved') await seedSavedDefinition(definitionId, source.agentRevision.definition, source.agentRevision.metadata.title);
        const alert = vi.spyOn(Alert, 'alert');
        const catalog = resolveCompactAppDestinations({ pages: [], builtins: { workflows: true, inbox: false, friends: false, externalSessions: false } });
        let workspace: WorkspaceNavigationContextValue | undefined;
        let editorTabId = '';
        const screen = await renderScreen(<AppPaneProvider><WorkspaceProvider enabled catalog={catalog}>{navigation => {
            workspace = navigation;
            const group = navigation.state.groups[navigation.state.focusedGroupId];
            editorTabId ||= group.activeTabId;
            return <SplitCanvasLeafFrame leafId={group.id} isFocused isMaximized={false} showControls={false} showFocusRing={false}
                onFocus={() => {
                    navigation.activateTab(group.id, group.activeTabId);
                    navigation.dispatch({ type: 'activateTab', groupId: group.id, tabId: group.activeTabId });
                    navigation.dispatch({ type: 'focusGroup', groupId: group.id });
                }} onClose={() => {}} onToggleMaximize={() => {}}>
                {group.tabIds.map(tabId => {
                    const tab = navigation.state.tabs[tabId];
                    const visible = tabId === group.activeTabId;
                    return <DestinationInstanceHost key={tabId} tabId={tab.id} ref={tab.target} pathname={tabId === editorTabId ? '/workflows/new' : `/workflows/runs/${tab.target.params.runId}`}
                        focused={visible} visible={visible} navigation={navigation.navigationForTab(tab.id)}>
                        {tabId === editorTabId ? <WorkflowEditorHostScreen source={source} /> : <View testID="admitted-run" />}
                    </DestinationInstanceHost>;
                })}
            </SplitCanvasLeafFrame>;
        }}</WorkspaceProvider></AppPaneProvider>, {
            // Physical layout is the RN/DOM boundary; keep the real Popover and composer beneath it.
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        await act(async () => { screen.changeTextByTestId('workflow-editor-name', 'Unsaved name'); });
        // The renderer has no native event bubbling. Exercise the real canvas capture before the button press.
        await act(async () => {
            invokeTestInstanceHandler(screen.root.findByProps({ testID: 'split-canvas-leaf-interaction-surface-group:1' }), 'onStartShouldSetResponderCapture');
        });
        runStart.mockImplementation(async (request) => {
            return { admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId, origin: { kind: 'direct' } }) };
        });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(startRequests()).toHaveLength(1));
        expect(startRequests()[0]).toMatchObject({
            metadata: { title: 'Unsaved name' }, source: { kind: 'inline', definition: { blocks: [{ kind: 'wait', id: 'review' }] } },
        });
        expect(definitionWrites()).toHaveLength(0);
        expect(alert).not.toHaveBeenCalled();
        expect(workspace?.state.tabs[workspace.state.groups[workspace.state.focusedGroupId].activeTabId].target.kind).toBe('workflowRun');
        expect(screen.findByTestId('admitted-run')).not.toBeNull();
        expect(workspace?.state.tabs[editorTabId].target.kind).not.toBe('workflowRun');
        expect(workspace?.state.tabs[editorTabId].preview).toBe(false);
        await act(async () => { workspace?.activateTab('group:1', editorTabId); });
        expect(screen.findByTestId('workflow-editor-name')?.props.value).toBe('Unsaved name');
        await act(async () => { workspace?.navigationForTab(editorTabId).push('/workflows'); });
        expect(alert).toHaveBeenCalledTimes(1);
        expect(workspace?.state.groups['group:1'].activeTabId).toBe(editorTabId);
    });

    it.each([true, false])('returns focus to the field edited before Run now → Start when the editor is shown again (focused=%s, S10)', async (fieldFocused) => {
        // The browser document is the platform focus boundary; the editor, composer and tab retention stay real.
        const focus = vi.fn();
        const field = { getAttribute: (name: string) => name === 'data-testid' ? 'workflow-editor-name' : null,
            focus, isConnected: true, getClientRects: () => [{}], getBoundingClientRect: () => ({ width: 200, height: 32 }), closest: () => null };
        const body = { getAttribute: () => null };
        const activeElement = fieldFocused ? field : body;
        const doc = { activeElement, body, documentElement: {}, querySelectorAll: () => [field] };
        const catalog = resolveCompactAppDestinations({ pages: [], builtins: { workflows: true, inbox: false, friends: false, externalSessions: false } });
        let workspace: WorkspaceNavigationContextValue | undefined;
        let editorTabId = '';
        const source = { kind: 'new' as const };
        const screen = await renderScreen(<AppPaneProvider><WorkspaceProvider enabled catalog={catalog}>{navigation => {
            workspace = navigation;
            const group = navigation.state.groups[navigation.state.focusedGroupId];
            editorTabId ||= group.activeTabId;
            return <>{group.tabIds.map(tabId => {
                const tab = navigation.state.tabs[tabId];
                const visible = tabId === group.activeTabId;
                return <DestinationInstanceHost key={tabId} tabId={tab.id} ref={tab.target} pathname={tabId === editorTabId ? '/workflows/new' : `/workflows/runs/${tab.target.params.runId}`}
                    focused={visible} visible={visible} navigation={navigation.navigationForTab(tab.id)}>
                    {tabId === editorTabId ? <WorkflowEditorHostScreen source={source} /> : <View testID="admitted-run" />}
                </DestinationInstanceHost>;
            })}</>;
        }}</WorkspaceProvider></AppPaneProvider>, {
            createNodeMock: () => ({ getBoundingClientRect: () => ({ left: 600, top: 100, width: 160, height: 40 }),
                addEventListener: () => {}, removeEventListener: () => {}, scrollTo: () => {},
                measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await act(async () => {
            const editor = screen.root.findByType(WorkflowEditorBody);
            const draft = editor.props.draftStore.get();
            const { draft: withoutStarter } = removeWorkflowBlock(draft, draft.blocks[0].id);
            editor.props.onChange({ ...withoutStarter, name: 'Edited name', blocks: [{ kind: 'wait', id: 'review',
                document: { text: 'Check status', references: [], attachments: [] } }] });
        });
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.({ machineId: 'machine-1', directory: '/repo' }); });
        vi.stubGlobal('document', doc);
        try {
            await screen.pressByTestIdAsync('workflow-editor-run-now');
        } finally { vi.unstubAllGlobals(); }
        runStart.mockImplementation(async (request) => ({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: request.runId, origin: { kind: 'direct' } }) }));
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.findByTestId('admitted-run')).not.toBeNull());
        expect(startRequests()[0]).toMatchObject({ metadata: { title: 'Edited name' } });
        vi.stubGlobal('document', { ...doc, activeElement: body });
        try {
            await act(async () => { workspace?.activateTab('group:1', editorTabId); });
        } finally { vi.unstubAllGlobals(); }
        expect(focus).toHaveBeenCalledTimes(fieldFocused ? 1 : 0);
    });

    it('reviews Run now of a workflow whose default is an Account Role by that Role, with its Roles at rest (O32 §7.2)', async () => {
        // The Account's prompt-library rows (role overrides) are Home HTTP; the real role catalog reads them.
        const { PromptLibraryCatalogKeyV1Schema } = await import('@happier-dev/protocol/prompts/library/promptLibraryRowsV1');
        const { emptyPromptLibraryRecordV1 } = await import('@happier-dev/protocol/prompts/library/promptLibraryCatalogV1');
        home.answer(appliedHome.serverId, 'GET /v1/account/entity-rows/prompt-library', { body: { status: 'listed',
            rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1, content: { t: 'plain', v: emptyPromptLibraryRecordV1(key) } })) } });
        home.answer(appliedHome.serverId, 'GET /v1/account/entity-rows/prompt-library/role-overrides', { body: { status: 'present',
            revision: 1, content: { t: 'plain', v: emptyPromptLibraryRecordV1('role-overrides') } } });
        const { roleActions } = await import('@/sync/ops/roles/roleActions');
        const { RoleActionOutputSchemasV1 } = await import('@happier-dev/protocol/prompts/roles/roleActionsV1');
        const created = await roleActions.create({ name: 'Security reviewer', instructions: roleInstructionsFromTextV1('Review the change for security issues.'),
            engine: { agentTargetKey: 'agent:happier.agent.claude/claude' },
            runsAs: { kind: 'session' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true });
        if (!created.ok) throw new Error(created.error);
        const roleId = RoleActionOutputSchemasV1['roles.create'].parse(created.result).roleId;
        const definitionId = '8fab3a81-5e64-4000-8000-0000000000a2';
        await seedSavedDefinition(definitionId, createWorkflowDefinitionFixture({ defaults: { roleId } }), 'Role review');
        const screen = await renderScreen(<AppPaneProvider><WorkflowEditorHostScreen source={{ kind: 'saved', definitionId }} /></AppPaneProvider>, {
            createNodeMock: () => ({ scrollTo: () => {}, measureInWindow: (receive: (x: number, y: number, width: number, height: number) => void) => receive(600, 100, 160, 40) }),
        });
        const { WorkflowEditorBody } = await import('./WorkflowEditorBody');
        await vi.waitFor(() => expect(screen.root.findAllByType(WorkflowEditorBody)).toHaveLength(1));
        await act(async () => { screen.root.findByType(WorkflowEditorBody).props.onChangeProjectTarget?.({ machineId: 'machine-1', directory: '/repo' }); });
        await screen.pressByTestIdAsync('workflow-editor-run-now');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')).not.toBeNull());
        const reviewEngine = () => screen.findHostByTestId('workflow-run-inputs-review-engine-agentTarget')
            ?? screen.findHostByTestId('workflow-run-inputs-review-engine-modelSelection');
        // The review names the Role the workflow runs with, never its id or "Choose an agent".
        const { collectNodeText } = await import('@/dev/testkit/harness/toolViewTestHelpers');
        const reviewText = () => { const node = reviewEngine(); return node ? node.findAllByType('Text').flatMap(collectNodeText).join(' ') : ''; };
        await vi.waitFor(() => expect(reviewText()).toContain('Security reviewer'));
        expect(reviewText()).not.toContain(roleId);
        // The Roles it will use are visible at rest on the Start Review, not behind "+".
        expect(screen.findByTestId('workflow-run-inputs-roles-chip')).not.toBeNull();
    });
});
