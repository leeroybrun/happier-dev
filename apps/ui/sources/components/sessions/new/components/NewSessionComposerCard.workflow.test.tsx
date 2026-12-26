import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { createNewSessionPromptStore } from '../hooks/screenModel/newSessionPromptStore';
import { NewSessionComposerCard } from './NewSessionComposerCard';
import { NewSessionSimplePanel } from './NewSessionSimplePanel';
import { ComposerKeyboardScaffold } from '@/components/sessions/keyboardAvoidance';
import type { NewSessionSimplePanelProps } from './NewSessionSimplePanel';
import { createConnectedServicesAuthActionChip } from '@/components/sessions/agentInput/definitions/createConnectedServicesAuthActionChip';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { useNewSessionWorkflowStart } from '../hooks/useNewSessionWorkflowStart';
import { getStorage } from '@/sync/domains/state/storageStore';
import { pushRuntimeFetchOverlay } from '@/utils/system/runtimeFetch';
import { act } from 'react-test-renderer';
import { View } from 'react-native';
import { createMachineFixture, flattenTestStyle } from '@/dev/testkit';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import Color from 'color';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { createMountedCurrentUiContextWrapper } from '@/dev/testkit/harness/mountedCurrentUiContext';
import { GlassRuntimeEnvironmentProvider } from '@/components/ui/glass/glassRuntimeEnvironment';
import { glassPresetMaterials } from '@/components/ui/glass/glassMaterial';
import { GlassMaterialSettingsProvider } from '@/components/ui/glass/useGlassMaterialSettings';
import { reportPopoverContentLayout, withPopoverWebGlobals } from '@/dev/testkit/harness/popoverHarness';
import { OverlayPortalHost, OverlayPortalProvider } from '@/components/ui/popover/OverlayPortal';
import { AgentInputActionMenuPopoverContent } from '@/components/sessions/agentInput/components/AgentInputActionMenuPopoverContent';
import { SelectableRow } from '@/components/ui/lists/SelectableRow';
import { NewSessionEmbeddedHostProvider, type NewSessionEmbeddedHost } from '../navigation/newSessionHost';
import { AgentInput } from '@/components/sessions/agentInput';
import { AgentInputScrollableChipRow } from '@/components/sessions/agentInput/layout/AgentInputScrollableChipRow';
import { useSessionWorkflowRunChip } from '@/components/sessions/agents/launch/useSessionWorkflowRunChip';
import { useDiscussionWorkflowRun } from '@/components/discussions/useDiscussionWorkflowRun';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { SessionAgentsLaunchMenu } from '@/components/sessions/agents/launch/SessionAgentsLaunchMenu';
import { HomeJoiningMachinePlacement, HomeJoiningMachineWatch } from '@/components/hub/composer/HomeJoiningMachinePlacement';
import { beginHomeMachineArrival, settleHomeMachineArrival, useHomeMachineArrival } from '@/components/hub/homeArrival';
import type { SessionAgentLauncher } from '@/components/sessions/agents/launch/useSessionAgentLauncher';

const floatingTintSettings = {
    glassBlurEnabled: true,
    glassSurfaceMaterials: { ...glassPresetMaterials('everywhere'), floating: { blur: 'off' as const, opacity: 0.2 } },
};

const platformState = vi.hoisted(() => ({ os: 'web' as 'web' | 'android', width: 1440 }));
let home: Awaited<ReturnType<typeof serveActionHomes>> | null = null;
let serverId = '';
let CurrentContextWrapper: React.ComponentType<React.PropsWithChildren>;

beforeEach(async () => {
    home = await serveActionHomes({
        homes: [{ key: 'workflow', serverUrl: 'https://new-workflow.test', accountId: 'account-a' }],
        route: request => request.path === '/v1/kv/bulk' ? Response.json({ values: [] }) : undefined,
    });
    serverId = home.homes.workflow!.id;
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    CurrentContextWrapper = await createMountedCurrentUiContextWrapper();
});
afterEach(async () => {
    await home?.dispose();
    home = null;
});

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        useWindowDimensions: () => ({ width: platformState.width, height: 844, scale: 1, fontScale: 1 }),
        Platform: {
            get OS() { return platformState.os; },
            select: (values: Record<string, unknown>) => values[platformState.os] ?? values.default,
        },
    });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('react-native-enriched-markdown/lib/module/web/streamingReveal.js', () => ({
    splitStreamingRevealTextParts: () => [],
}));
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock().module;
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});
// Radix owns the browser DOM boundary; the workflow picker and placement stay real.
vi.mock('@/utils/web/radixCjs', async () => {
    const { createRadixCjsModuleMock } = await import('@/dev/testkit/mocks/radixCjs');
    return createRadixCjsModuleMock();
});

function panelProps(): NewSessionSimplePanelProps {
    return {
            // Native refs begin unmounted; this fixture does not measure the popover boundary.
            popoverBoundaryRef: React.createRef() as NewSessionSimplePanelProps['popoverBoundaryRef'],
            headerHeight: 0, safeAreaTop: 0, safeAreaBottom: 0,
            newSessionTopPadding: 0, newSessionSidePadding: 0, newSessionBottomPadding: 0, containerStyle: {},
            promptStore: createNewSessionPromptStore('Keep this brief'), setSessionPrompt: () => {},
            handleCreateSession: () => {}, canCreate: true, isCreating: false,
            emptyAutocompleteKinds: [], emptyAutocompleteSuggestions: async () => [],
            agentType: 'codex', handleAgentClick: undefined, permissionMode: 'default',
            handlePermissionModeChange: undefined, modelMode: 'default', setModelMode: undefined,
            modelOptions: [], connectionStatus: undefined, machineName: undefined, selectedPath: '/repo',
            selectedProfileId: null,
            showResumePicker: false, resumeSessionId: null, isResumeSupportChecking: false,
        } satisfies NewSessionSimplePanelProps;
}

const workflowPopoverOptions = {
    wrapper: ({ children }: React.PropsWithChildren) => <CurrentContextWrapper>
        <OverlayPortalProvider>{children}<OverlayPortalHost /></OverlayPortalProvider>
    </CurrentContextWrapper>,
    // Supply only the native ref boundary; menu placement and selection remain real.
    createNodeMock: () => ({
        offsetTop: 0, offsetHeight: 44,
        measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => callback(80, 120, 44, 44),
        getBoundingClientRect: () => ({ x: 80, y: 120, left: 80, top: 120, width: 44, height: 44, right: 124, bottom: 164 }),
        focus: () => {}, blur: () => {}, addEventListener: () => {}, removeEventListener: () => {},
        ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
    }),
};

async function openWorkflowPicker(screen: Awaited<ReturnType<typeof renderScreen>>) {
    await screen.pressByTestIdAsync('agent-input-action-menu-button');
    await act(async () => { reportPopoverContentLayout(screen.tree, { width: 420, height: 400 }); });
    const actions: React.ComponentProps<typeof AgentInputActionMenuPopoverContent>['actionMenuActions'] =
        screen.findByType(AgentInputActionMenuPopoverContent).props.actionMenuActions;
    const action = actions.find(item => item.id === 'workflow-start-definition');
    expect(action).toBeDefined();
    const row = screen.findAllByType(SelectableRow).find(item => item.props.onPress === action?.onPress);
    expect(row).toBeDefined();
    await act(async () => { row!.props.onPress(); });
    await act(async () => { reportPopoverContentLayout(screen.tree, { width: 420, height: 400 }); });
}

function SessionWorkflowComposer() {
    const chip = useSessionWorkflowRunChip({ sessionId: 'session-workflow', serverId });
    return <AgentInput value="" onChangeText={() => {}} placeholder="Question" autocompleteKinds={[]}
        autocompleteSuggestions={async () => []} extraActionChips={[chip]} />;
}

function DiscussionWorkflowComposer() {
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    if (!accountLifetime) throw new Error('Discussion Account is unavailable');
    const { chip } = useDiscussionWorkflowRun({ discussion: { serverId, discussionId: 'discussion-workflow' },
        accountLifetime, paneScopeId: 'discussion-workflow' });
    return <AgentInput value="" onChangeText={() => {}} placeholder="Question" autocompleteKinds={[]}
        autocompleteSuggestions={async () => []} extraActionChips={[chip]} />;
}

describe('New workflow entry', () => {
    it.each([
        ['session.workflow', SessionWorkflowComposer],
        ['discussion.workflow', DiscussionWorkflowComposer],
    ] as const)('operates the mounted %s chooser through the shared agent command surface', async (scope, Composer) => {
        const { renderMountedCurrentUiContext } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { readCurrentUiContextActionReader } = await import('@/components/appShell/currentUiContext/currentUiContextActionRuntime');
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { ACTION_ID_FAMILIES_V1 } = await import('@happier-dev/protocol/actions/actionIds');
        await withPopoverWebGlobals(async () => {
            const screen = await renderMountedCurrentUiContext(<OverlayPortalProvider><Composer /><OverlayPortalHost /></OverlayPortalProvider>,
                { createNodeMock: workflowPopoverOptions.createNodeMock });
            const executor = createDefaultActionExecutor();
            const commands = () => readCurrentUiContextActionReader({ surface: 'agent' })?.readCurrentUiContext()?.commands ?? [];
            const invoke = async (suffix: string, input?: { id: string } | { value: string }) => {
                const command = commands().find(row => row.description?.startsWith(`${scope}.${suffix}`));
                expect(command, `${scope}.${suffix}`).toBeDefined();
                await act(async () => { expect(await executor.execute(ACTION_ID_FAMILIES_V1.current_ui_context[1],
                    { commandId: command!.id, ...(input ? { input } : {}) }, { surface: 'agent' })).toMatchObject({ ok: true }); });
            };
            try {
                expect(commands().some(row => row.description?.startsWith(`${scope}.activate`))).toBe(false);
                await invoke('open');
                expect(screen.findByTestId('workflow-choice:builtin:plan-with-a-panel')).not.toBeNull();
                await invoke('search', { value: 'no matching workflow' });
                expect(screen.findByTestId('workflow-choice:builtin:plan-with-a-panel')).toBeNull();
                await invoke('close');
                expect(commands().some(row => row.description?.startsWith(`${scope}.activate`))).toBe(false);
                await invoke('open');
                await invoke('activate', { id: 'builtin:plan-with-a-panel' });
                expect(commands().some(row => row.description?.startsWith(`${scope}.activate`))).toBe(false);
            } finally { await screen.unmount(); }
        });
    });

    it('operates the Session launch-menu Workflow chooser through mounted commands', async () => {
        const { renderMountedCurrentUiContext } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { readCurrentUiContextActionReader } = await import('@/components/appShell/currentUiContext/currentUiContextActionRuntime');
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { ACTION_ID_FAMILIES_V1 } = await import('@happier-dev/protocol/actions/actionIds');
        const startWorkflow = vi.fn();
        const launcher: SessionAgentLauncher = { unavailableReason: null, intents: [], agentIds: [], providerLaunch: null,
            openConversation: vi.fn(), openRun: vi.fn(), openDetails: vi.fn(), openStartDraft: vi.fn(),
            startBuiltinWorkflow: vi.fn(), startPluginWorkflow: vi.fn(), startWorkflow };
        await withPopoverWebGlobals(async () => {
            const screen = await renderMountedCurrentUiContext(<OverlayPortalProvider><SessionAgentsLaunchMenu launcher={launcher} />
                <OverlayPortalHost /></OverlayPortalProvider>, { createNodeMock: workflowPopoverOptions.createNodeMock });
            try {
                await screen.pressByTestIdAsync('session-agents-launch-button');
                // The menu opens on the frame after its press (`DropdownMenu` schedules it); wait for its expanded state.
                await vi.waitFor(async () => {
                    await act(async () => {});
                    expect(screen.findByTestId('session-agents-launch-button')?.props.accessibilityState?.expanded).toBe(true);
                });
                await act(async () => { reportPopoverContentLayout(screen.tree, { width: 420, height: 400 }); });
                await screen.pressByTestIdAsync('session-agents-launch:run-workflow');
                await act(async () => { reportPopoverContentLayout(screen.tree, { width: 420, height: 400 }); });
                const command = readCurrentUiContextActionReader({ surface: 'agent' })?.readCurrentUiContext()?.commands
                    .find(row => row.description?.startsWith('session.agents.workflow.activate'));
                expect(command).toBeDefined();
                await act(async () => { expect(await createDefaultActionExecutor().execute(ACTION_ID_FAMILIES_V1.current_ui_context[1],
                    { commandId: command!.id, input: { id: 'builtin:plan-with-a-panel' } }, { surface: 'agent' })).toMatchObject({ ok: true }); });
                expect(startWorkflow).toHaveBeenCalledWith(
                    expect.objectContaining({ source: { kind: 'catalog', workflow: 'builtin:plan-with-a-panel' } }),
                    expect.objectContaining({ presentStart: expect.any(Function) }),
                );
                expect(screen.findByTestId('workflow-choice:builtin:plan-with-a-panel')).toBeNull();
            } finally { await screen.unmount(); }
        });
    });

    it.each([1440, 390])('seats the selected workflow on its own ground and retains its removable chip at %s', async width => {
        const previousWidth = platformState.width;
        platformState.width = width;
        try { await withPopoverWebGlobals(async () => {
            const screen = await renderScreen(<NewSessionSimplePanel {...panelProps()} />, workflowPopoverOptions);
            try {
                expect(screen.findByType(ComposerKeyboardScaffold).props.surface).toBe('transparent');
                await openWorkflowPicker(screen);
                await screen.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
                expect(screen.findByTestId('workflow-run-inputs')).not.toBeNull();
                expect(screen.findByType(ComposerKeyboardScaffold).props.surface).not.toBe('transparent');
                expect(screen.findByTestId('new-session-backdrop-dismiss')).toBeNull();
                expect(screen.findByTestId('new-session-workflow-chip')).not.toBeNull();
                await screen.pressByTestIdAsync('new-session-workflow-remove');
                expect(screen.findByType(ComposerKeyboardScaffold).props.surface).toBe('transparent');
                expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
            } finally { await screen.unmount(); }
        }); } finally { platformState.width = previousWidth; }
    });
    it('keeps the docked header actions and drops what the composer chips already say once a workflow is chosen', async () => {
        await withPopoverWebGlobals(async () => {
            const hostAction = <View testID="docked-header-close" />;
            const screen = await renderScreen(<NewSessionSimplePanel {...panelProps()} statusTrailingActions={hostAction} />, workflowPopoverOptions);
            try {
                expect(screen.findByTestId('docked-header-close')).not.toBeNull();
                await openWorkflowPicker(screen);
                await screen.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
                expect(screen.findByTestId('workflow-run-inputs')).not.toBeNull();
                // The docked host's row (close, new draft, collapse) stays in every composer mode (owner 08).
                expect(screen.findByTestId('docked-header-close')).not.toBeNull();
                // The composer's chips already name the workflow, the Machine, the folder and the Agent.
                expect(screen.findByTestId('workflow-start-lead')).toBeNull();
                expect(screen.findByTestId('workflow-run-inputs-review-where')).toBeNull();
                expect(screen.findByTestId('workflow-run-inputs-review-target')).toBeNull();
                expect(screen.findByTestId('workflow-run-inputs-main-label')).toBeNull();
            } finally { await screen.unmount(); }
        });
    });
    it('keeps a long draft inside the embedded composer so Send stays on the page', async () => {
        const props = { ...panelProps(), headerHeight: 56 } as NewSessionSimplePanelProps;
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="embedded" attachments={false} voiceAffordance="none" />);
        try {
            const maxCardHeight = screen.findByType(AgentInput).props.maxCardHeight as number;
            expect(maxCardHeight).toBeGreaterThan(0);
            expect(maxCardHeight).toBeLessThanOrEqual(360);
        } finally {
            await screen.unmount();
        }
    });
    it('wraps whole chips in a Side Chat draft instead of clipping them on a scrolling rail', async () => {
        const host = { kind: 'sideChat', params: {}, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {},
            demanded: true } satisfies NewSessionEmbeddedHost;
        const card = <NewSessionComposerCard panelProps={{ ...panelProps(), machineName: 'Workstation' }} layout="embedded"
            attachments={false} voiceAffordance="none" />;
        const page = await renderScreen(card);
        const sideChat = await renderScreen(<NewSessionEmbeddedHostProvider host={host}>{card}</NewSessionEmbeddedHostProvider>);
        try {
            // A wide page keeps the owner's scrolling rails; the narrow Side Chat card wraps its chips whole.
            expect(page.findAllByType(AgentInputScrollableChipRow).length).toBeGreaterThan(0);
            expect(sideChat.findAllByType(AgentInputScrollableChipRow)).toHaveLength(0);
        } finally {
            await page.unmount();
            await sideChat.unmount();
        }
    });
    it('offers a visitor none of the owner\'s tools in an embed\'s new chat', async () => {
        const host = { params: {}, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {},
            demanded: true, creationProfile: { hostBindsMachine: true } } satisfies NewSessionEmbeddedHost;
        const card = <NewSessionComposerCard layout="embedded" attachments={false} voiceAffordance="none" panelProps={{ ...panelProps(),
            agentInputExtraActionChips: [createConnectedServicesAuthActionChip({ label: 'Owner account', connectedCount: 1,
                authSource: 'connected', popoverContent: () => null })] }} />;
        const app = await renderScreen(card);
        const visitor = await renderScreen(<NewSessionEmbeddedHostProvider host={host}>{card}</NewSessionEmbeddedHostProvider>);
        try {
            const owned = ['agent-input-action-menu-button', 'agent-input-prompt-library'];
            expect(owned.filter(id => app.findByTestId(id) === null)).toEqual([]);
            expect(owned.filter(id => visitor.findByTestId(id) !== null)).toEqual([]);
            expect(app.findByType(AgentInput).props.extraActionChips).toHaveLength(2);
            expect(visitor.findByType(AgentInput).props.extraActionChips).toEqual([]);
            expect(visitor.findByTestId('new-session-composer-input')).not.toBeNull();
        } finally {
            await app.unmount();
            await visitor.unmount();
        }
    });
    it('keeps ordinary Machine and Agent controls without a second prompt or Send in a creation form', async () => {
        const screen = await renderScreen(<NewSessionComposerCard panelProps={{ ...panelProps(), machineName: 'Workstation', machinePopover: { renderContent: null } }}
            layout="embedded" inputPresentation="controlsOnly" attachments={false} voiceAffordance="none" />);
        expect(Boolean(screen.findByTestId('new-session-composer-input'))).toBe(false);
        expect(Boolean(screen.findByTestId('new-session-composer-send'))).toBe(false);
        expect(screen.getTextContent()).toContain('Workstation');
        await screen.unmount();
    });
    it('asks where to run while the Home has no Machine', async () => {
        const screen = await renderScreen(<NewSessionComposerCard panelProps={{ ...panelProps(), machineName: null, machinePopover: { renderContent: null } }}
            layout="embedded" />);
        expect(screen.findByTestId('agent-input-machine-chip')?.props.accessibilityLabel).toBe('agentInput.runOn');
    });

    it('says the just-connected Machine is joining, not offline, until it first comes online', async () => {
        const scope = captureActiveServerAccountScopeLifetime();
        if (!scope) throw new Error('Expected the mounted Home Account');
        const pending = { machineId: 'approved-b', scope };
        const controls = {
            ...panelProps(),
            selectedMachineId: 'approved-b',
            machineName: 'Unnamed machine',
            machinePopover: { renderContent: null },
            targetServerId: serverId,
            connectionStatus: { text: 'Machine is offline', color: 'red', dotColor: 'red', isPulsing: false, recovery: 'machine' as const },
        };
        const render = (arrival: typeof pending | null) => <HomeJoiningMachinePlacement pending={arrival} showControls={() => {}}>
            <NewSessionComposerCard panelProps={controls} layout="embedded" />
        </HomeJoiningMachinePlacement>;
        const screen = await renderScreen(render(pending));
        expect(screen.findByTestId('agent-input-machine-chip')?.props.accessibilityLabel).toBe('terminal.machineJoining');
        expect(screen.getTextContent()).not.toContain('Machine is offline');
        await screen.update(render(null));
        expect(screen.getTextContent()).toContain('Machine is offline');
        await screen.unmount();
    });

    it('keeps the selected Machine labelled while the admitted Machine joins', async () => {
        const scope = captureActiveServerAccountScopeLifetime();
        if (!scope) throw new Error('Expected the mounted Home Account');
        const pending = { machineId: 'approved-b', scope };
        const { serverId: sourceServerId, accountId: sourceAccountId } = scope.scope;
        const before = getStorage().getState();
        const controls = {
            ...panelProps(),
            selectedMachineId: 'selected-a',
            machineName: 'Selected workstation',
            machinePopover: { renderContent: null },
            targetServerId: serverId,
        };
        function ComposerWithArrival() {
            const arrival = useHomeMachineArrival();
            return <HomeJoiningMachinePlacement pending={arrival} showControls={() => {}}>
                {arrival ? <HomeJoiningMachineWatch pending={arrival} /> : null}
                <NewSessionComposerCard panelProps={controls} layout="embedded" inputPresentation="controlsOnly"
                    attachments={false} voiceAffordance="none" />
            </HomeJoiningMachinePlacement>;
        }
        const screen = await renderScreen(<ComposerWithArrival />);
        const arrival = await renderHook(useHomeMachineArrival);
        async function register(id: string) {
            await act(async () => {
                getStorage().getState().applyMachines([createMachineFixture({ id, active: true, activeAt: Date.now() })],
                    false, { sourceServerId, sourceAccountId });
            });
        }
        try {
            await act(async () => { beginHomeMachineArrival(pending); });
            expect(screen.getTextContent()).toContain('Selected workstation');
            await register('unrelated-c');
            expect(arrival.getCurrent()?.machineId).toBe('approved-b');
            expect(screen.getTextContent()).toContain('Selected workstation');
            await register('approved-b');
            await vi.waitFor(() => expect(arrival.getCurrent()).toBeNull());
            expect(screen.getTextContent()).toContain('Selected workstation');
        } finally {
            await screen.unmount();
            await arrival.unmount();
            settleHomeMachineArrival(pending);
            getStorage().setState(before);
        }
    });
    it('does not observe Machine inventory while no unsettled Workflow project needs a Where label', async () => {
        const store = getStorage(), previous = store.getState();
        const props = { ...panelProps(), selectedMachineId: 'machine-1', targetServerId: serverId };
        let renders = 0;
        const hook = await renderHook(() => {
            renders++;
            return useNewSessionWorkflowStart({ panelProps: props, prompt: 'Keep this brief' });
        });
        try {
            const settled = renders;
            await act(async () => store.getState().applyMachines([createMachineFixture({ id: 'unrelated-machine' })], false,
                { sourceServerId: serverId, sourceAccountId: 'account-a' }));
            expect(renders).toBe(settled);
            expect(hook.getCurrent().composer).toBeNull();
            // The current picker choice is not the retained request: without an unsettled request,
            // even this Machine has no Workflow Where presentation to refresh.
            await act(async () => store.getState().applyMachines([createMachineFixture({ id: 'machine-1' })], false,
                { sourceServerId: serverId, sourceAccountId: 'account-a' }));
            expect(renders).toBe(settled);
        } finally {
            await hook.unmount();
            store.setState(previous, true);
        }
    });
    it.each(['saved key', 'connected Account'] as const)('names the exact %s Provider model on the real composer chip', async (source) => {
        const { DaemonProviderModelProjectionGroupV1Schema } = await import('@happier-dev/protocol/rpc');
        const { AgentIcon } = await import('@/agents/registry/AgentIcon');
        const agentTargetKey = 'agent:happier.agent.claude/claude';
        const modelId = 'deepseek-v4-flash';
        const ref = source === 'saved key'
            ? { agentTargetKey, providerConnectionId: 'pc_deepseek', modelId }
            : { source: 'connected_account' as const, agentTargetKey, modelId, endpointTemplateId: 'api',
                purpose: { consumer: { pluginId: 'acme.provider', localId: 'gateway' }, purpose: 'inference' } };
        const group = DaemonProviderModelProjectionGroupV1Schema.parse({
            ...('source' in ref ? {
                connectionId: 'connected-source:deepseek', connectedAccountTarget: { kind: 'account', account: {
                    service: { pluginId: 'acme.provider', localId: 'account' }, accountId: 'deepseek',
                } },
            } : { connectionId: ref.providerConnectionId }),
            providerName: 'DeepSeek', connectionName: 'DeepSeek',
            connectionRole: 'named', connectionDisplayNameMode: 'custom', connectionRevision: 1,
            authorization: { authorized: true }, manualModelPolicy: 'allowed', supportsFreeformModelIds: false,
            suppressedConnectedServiceIds: [], modelLoadAction: 'descriptor_absent', modelLoadPreflightPolicy: null,
            rows: [{ ref, descriptor: { id: ref.modelId, name: 'DeepSeek V4 Flash' },
                sources: { manual: false, static: true, probe: false }, confidence: 'verified_static',
                compatibility: { result: { status: 'experimental', selectedProtocol: 'anthropic-messages',
                    reasons: ['compatibility_evidence_missing'], confirmationScope: { kind: 'model', modelId: ref.modelId } },
                    compatibilityFingerprint: 'compatibility:v1:deepseek', confirmed: true },
                endpointHealth: 'available', catalog: { stale: false }, loadState: 'unknown', visibility: 'visible' }],
        });
        const props = {
            ...panelProps(), agentType: 'claude', modelMode: ref.modelId,
            agentPickerOptions: [{ id: ref.agentTargetKey, label: 'Claude', icon: <AgentIcon agentId="claude" size={20} /> }],
            modelPickerPresentation: { declarationContext: { kind: 'account' as const }, agentTargetKey: ref.agentTargetKey, selected: group.rows[0]!.ref, nativeModels: [],
                providerGroups: [group], hiddenNativeModelKeys: new Set<string>(), providerProjectionAuthoritative: true,
                fallbackLabel: 'Loading model', fieldLabel: 'Model' },
        };
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />);
        expect(screen.getTextContent()).toContain('DeepSeek V4 Flash');
        expect(screen.getTextContent()).not.toContain(ref.modelId);
        expect(screen.findByTestId('agent-input-agent-chip-logo')).not.toBeNull();
        await screen.update(<NewSessionComposerCard panelProps={{ ...props, modelPickerPresentation: {
            ...props.modelPickerPresentation, providerGroups: [{ ...group, rows: [{ ...group.rows[0]!, descriptor: {
                id: ref.modelId, name: 'DeepSeek Flash renamed',
            } }] }],
        } }} layout="screen" attachments={false} />);
        expect(screen.getTextContent()).toContain('DeepSeek Flash renamed');
        // The settled failure may name the id; a projection still pending stays on the Agent.
        await screen.update(<NewSessionComposerCard panelProps={{ ...props, modelPickerPresentation: {
            ...props.modelPickerPresentation, providerGroups: [], providerProjectionAuthoritative: false, providerProjectionFailed: true,
        } }} layout="screen" attachments={false} />);
        expect(screen.getTextContent()).toContain(ref.modelId);
        expect(screen.getTextContent()).not.toContain('Loading model');
        await screen.update(<NewSessionComposerCard panelProps={{ ...props, modelPickerPresentation: {
            ...props.modelPickerPresentation, providerGroups: [], providerProjectionAuthoritative: true,
        } }} layout="screen" attachments={false} />);
        expect(screen.getTextContent()).toContain('Loading model');
        expect(screen.getTextContent()).not.toContain(ref.modelId);
    });
    it('names the inherited brokered Team model on the Project composer chip', async () => {
        const { TeamCredentialResourceCatalogEntryV1Schema } = await import('@happier-dev/protocol/teams');
        const selection = { kind: 'team_credential_provider_model' as const, teamId: 'team-1', resourceId: 'resource-1',
            expectedResourceRevision: 1, deliveryMode: 'brokered' as const,
            agentTargetKey: 'agent:happier.agent.claude/claude', modelId: 'spark-contributor' };
        const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
            id: selection.resourceId, teamId: selection.teamId, resourceRevision: selection.expectedResourceRevision,
            displayName: { content: { t: 'plain', v: 'Team model pool' }, recipientEnvelope: null, legacyPlaintext: true },
            readiness: { kind: 'available' }, recoveryAction: null,
            mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed',
            providerModels: [{
                selection, descriptor: { id: selection.modelId, name: 'Spark Contributor' }, availability: 'available',
                application: { agentTargetKey: selection.agentTargetKey,
                    implementationIdentity: { pluginId: 'provider.example', localId: 'example' },
                    endpointTemplateId: 'messages', protocol: 'anthropic-messages' },
                sourceRevision: 'source-v1',
            }],
            sourcePresentation: { kind: 'provider', provider: {
                identity: { pluginId: 'provider.example', localId: 'example' }, definitionRevision: 1,
            } },
        });
        const props = {
            ...panelProps(), agentType: 'claude',
            modelOptions: [{ value: 'default', label: 'Use CLI settings', description: '' }],
            agentPickerOptions: [{ id: selection.agentTargetKey, label: 'Claude' }],
            modelPickerPresentation: {
                agentTargetKey: selection.agentTargetKey, declarationContext: { kind: 'account' as const },
                nativeModels: [], providerGroups: [], hiddenNativeModelKeys: new Set<string>(),
                selected: null, selectedTeamCredentialModel: selection, teamCredentialResources: [resource],
                providerProjectionAuthoritative: false, fallbackLabel: 'Unavailable', fieldLabel: 'Model',
            },
        } satisfies NewSessionSimplePanelProps;
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />);
        const chip = screen.findByTestId('agent-input-agent-chip');
        expect(chip?.props.accessibilityLabel).toContain('Spark Contributor');
    });
    it('names an inherited Team permission default in the permission picker, not as a row above the composer', async () => {
        await withPopoverWebGlobals(async () => {
            const props = { ...panelProps(), permissionModeAttribution: 'Acme', handlePermissionModeChange: () => {} };
            const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />,
                workflowPopoverOptions);
            try {
                expect(screen.findByTestId('new-session-managed-permission')).toBeNull();
                expect(screen.getTextContent()).not.toContain('Acme');
                await screen.pressByTestIdAsync('agent-input-permission-chip');
                await act(async () => { reportPopoverContentLayout(screen.tree, { width: 420, height: 400 }); });
                expect(screen.findByTestId('permission-mode-default')).not.toBeNull();
                expect(screen.getTextContent()).toContain('Acme');
                // A policy lock is the one reason the composer carries its own permission line.
                await screen.update(<NewSessionComposerCard panelProps={{ ...props, permissionModeLock: { organization: 'Acme' } }}
                    layout="screen" attachments={false} />);
                expect(screen.findByTestId('new-session-managed-permission')).not.toBeNull();
            } finally { await screen.unmount(); }
        });
    });
    it('allows an ordinary session to submit without an optional composer document', async () => {
        const props = panelProps();
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />);
        expect(screen.findByTestId('new-session-composer-send')?.props.disabled).toBe(false);
        await screen.update(<NewSessionComposerCard panelProps={{ ...props, canCreate: false }} layout="screen" attachments={false} />);
        expect(screen.findByTestId('new-session-composer-send')?.props.disabled).toBe(true);
    });
    it('locks the typed prompt while the session is being created', async () => {
        const props = panelProps();
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />);
        expect(screen.findByTestId('new-session-composer-input')?.props.editable).not.toBe(false);
        await screen.update(<NewSessionComposerCard panelProps={{ ...props, isCreating: true }} layout="screen" attachments={false} />);
        expect(screen.findByTestId('new-session-composer-input')?.props.editable).toBe(false);
    });
    it('keeps the card and its composer chrome out of a keystroke: only the text leaf follows the prompt store', async () => {
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const props = panelProps();
        const screen = await renderScreen(<NewSessionComposerCard panelProps={props} layout="screen" attachments={false} />);
        const before = screen.findByType(AgentInput).props;
        await act(async () => { props.promptStore.setPrompt('Keep this brief, now longer'); });
        expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief, now longer');
        // A re-rendered card hands AgentInput a fresh props object (and fresh chip arrays).
        expect(screen.findByType(AgentInput).props).toBe(before);
    });
    it('retains the selected workflow and its inputs when the screen panel recomposes across phone width', async () => {
        const { NewSessionSimplePanel } = await import('./NewSessionSimplePanel');
        const previous = getStorage().getState().profileScope;
        const props = { ...panelProps(), selectedMachineId: 'machine-1', targetServerId: serverId };
        platformState.width = 1440;
        const restorePopoverGlobals = withPopoverWebGlobals();
        let cleanupScreen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            await act(async () => {
                getStorage().setState({ profileScope: { serverId, accountId: 'account-a' } });
            });
            const screen = await renderScreen(<NewSessionSimplePanel {...props} />, workflowPopoverOptions);
            cleanupScreen = screen;
            await openWorkflowPicker(screen);
            await screen.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
            const input = screen.findByTestId('workflow-run-inputs');
            expect(input).not.toBeNull();
            for (const width of [390, 430, 1440]) {
                platformState.width = width;
                await screen.update(<NewSessionSimplePanel {...props} />);
                expect(screen.findByTestId('workflow-run-inputs')).toBe(input);
                expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
            }
        } finally {
            await cleanupScreen?.unmount();
            restorePopoverGlobals();
            platformState.width = 1440;
            await act(async () => { getStorage().setState({ profileScope: previous }); });
        }
    });
    it.each([
        { preset: 'somebody else', account: 'e2ee', refused: true },
        { preset: 'this person', account: 'e2ee', refused: false },
        { preset: 'somebody else', account: 'plain', refused: false },
        // Not known is no reason to refuse: the computer's page still offers the way on.
        { preset: 'somebody else', account: 'unread', refused: false },
    ] as const)('says before the press that a new computer of $preset runs no Workflow yet ($account Account)', async ({ preset, account, refused }) => {
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        await home!.dispose();
        home = await serveActionHomes({
            homes: [{ key: 'workflow', serverUrl: 'https://new-workflow.test', accountId: 'account-a', accountMode: account === 'plain' ? 'plain' : 'e2ee' }],
            route: request => request.path === '/v1/kv/bulk' ? Response.json({ values: [] })
                : request.path === '/v1/features' || request.path === '/v1/features/authenticated'
                    ? Response.json(createRootLayoutFeaturesResponse({ features: { workflows: { enabled: true } } })) : undefined,
        });
        serverId = home.homes.workflow!.id;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        CurrentContextWrapper = await createMountedCurrentUiContextWrapper();
        const controller = { machineId: 'their-computer', installationId: 'their-installation' };
        const props: NewSessionSimplePanelProps = { ...panelProps(), selectedMachineId: null, targetServerId: serverId, managedMachineDraft: {
            selection: createManagedMachineSelectionDraft({
                selection: { kind: 'preset', homeId: 'home', id: 'preset', revision: 1 },
                presetOrigin: { id: 'preset', homeId: 'home', revision: 1, controller, ...(preset === 'somebody else' ? { teamAcquireDelegated: true as const } : {}) },
                receipt: { launch: { provider: { pluginId: 'machine.vercel', localId: 'sandbox' }, schemaVersion: 1, name: 'vercel-1', choices: {} },
                    controller, optionStatus: 'current', prerequisites: [], billing: { location: 'cloud', stoppedBilling: 'not-billed' },
                    retentionCapabilities: { supportedIntents: ['stop', 'delete'] }, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            }),
            acquisition: null, onAcquisitionChange: () => {}, select: () => {}, retryInstallation: () => {}, progress: { kind: 'idle' },
        } };
        const restoreFetch = account === 'unread' ? pushRuntimeFetchOverlay(next => async (input, init) =>
            new URL(input instanceof Request ? input.url : String(input)).pathname.startsWith('/v1/account/encryption')
                ? Response.json({ error: 'unavailable' }, { status: 400 }) : await next(input, init)) : () => {};
        const restorePopoverGlobals = withPopoverWebGlobals();
        const screen = await renderScreen(<NewSessionSimplePanel {...props} />, workflowPopoverOptions);
        try {
            await openWorkflowPicker(screen);
            await screen.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
            const start = () => screen.findByTestId('workflow-run-inputs-run')?.props;
            const sentence = 'managedMachines.creation.fullAccessAfterCreation';
            if (refused) await vi.waitFor(() => expect(screen.getTextContent()).toContain(sentence));
            else {
                await vi.waitFor(() => expect(start()?.disabled, JSON.stringify(screen.getTextContent())).toBe(false));
                expect(screen.getTextContent()).not.toContain(sentence);
            }
            if (refused) expect(start()?.disabled).toBe(true);
            expect(home!.requests.filter(({ path }) => path.includes('/machines/managed/'))).toEqual([]);
        } finally {
            await screen.unmount();
            restoreFetch();
            restorePopoverGlobals();
        }
    });
    it('keeps the admitted read-only document on the same floating material plane', async () => {
        const { AgentInput } = await import('@/components/sessions/agentInput');
        platformState.os = 'android';
        try {
            const screen = await renderScreen(<GlassRuntimeEnvironmentProvider value={{ nativeRenderer: true }}>
                <GlassMaterialSettingsProvider value={floatingTintSettings}>
                    <AgentInput value="Frozen document" placeholder="Document" surfaceGroup="floating"
                        autocompleteKinds={[]} autocompleteSuggestions={async () => []} />
                </GlassMaterialSettingsProvider>
            </GlassRuntimeEnvironmentProvider>);
            const surface = screen.findByTestId('agent-input-material-surface');
            expect(surface).not.toBeNull();
            expect(Color(flattenTestStyle(surface?.props.style).backgroundColor as string).alpha()).toBeCloseTo(0.2, 2);
            expect(screen.getTextContent()).toContain('Frozen document');
            expect(screen.findByTestId('new-session-composer-input')).toBeNull();
        } finally {
            platformState.os = 'web';
        }
    });
    it('keeps the phone floating composer opaque without Android blur and honors an unblurred tint', async () => {
        const store = getStorage();
        const previous = store.getState().settings;
        platformState.os = 'android';
        try {
            await act(async () => {
                store.setState({ settings: { ...previous, glassBlurEnabled: true, glassSurfaceMaterials: null } });
            });
            const screen = await renderScreen(<GlassRuntimeEnvironmentProvider value={{ nativeRenderer: true }}>
                <NewSessionComposerCard panelProps={panelProps()} layout="screen" attachments={false} surfaceGroup="floating" />
            </GlassRuntimeEnvironmentProvider>);
            const surface = screen.findByTestId('agent-input-material-surface');
            expect(surface).not.toBeNull();
            expect(Color(flattenTestStyle(surface?.props.style).backgroundColor as string).alpha()).toBe(1);
            expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
            await act(async () => {
                store.setState({ settings: { ...previous, ...floatingTintSettings } });
            });
            expect(Color(flattenTestStyle(screen.findByTestId('agent-input-material-surface')?.props.style).backgroundColor as string).alpha()).toBeCloseTo(0.2, 2);
            await act(async () => {
                store.setState({ settings: { ...previous, glassBlurEnabled: false, glassSurfaceMaterials: null } });
            });
            expect(Color(flattenTestStyle(screen.findByTestId('agent-input-material-surface')?.props.style).backgroundColor as string).alpha()).toBe(1);
            await act(async () => {
                store.setState({ settings: { ...previous, glassBlurEnabled: true, glassSurfaceMaterials: null } });
                screen.tree.update(<GlassRuntimeEnvironmentProvider value={{ nativeRenderer: true }}>
                    <NewSessionComposerCard panelProps={panelProps()} layout="screen" attachments={false} />
                </GlassRuntimeEnvironmentProvider>);
            });
            expect(Color(flattenTestStyle(screen.findByTestId('agent-input-material-surface')?.props.style).backgroundColor as string).alpha()).toBe(1);
        } finally {
            platformState.os = 'web';
            await act(async () => { store.setState({ settings: previous }); });
        }
    });
    it.each(['screen', 'embedded'] as const)('offers Workflow through the %s composer menu without replacing the plain-session prompt', async layout => {
        await withPopoverWebGlobals(async () => {
            const screen = await renderScreen(<NewSessionComposerCard panelProps={panelProps()} layout={layout} attachments={false} />, workflowPopoverOptions);
            await openWorkflowPicker(screen);
            expect(screen.findByTestId('workflow-choice:builtin:plan-with-a-panel')).not.toBeNull();
            expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
        });
    });
    it('lets an agent open, arm, change and remove the mounted Workflow through current-context commands', async () => {
        const { renderMountedCurrentUiContext } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { readCurrentUiContextActionReader } = await import('@/components/appShell/currentUiContext/currentUiContextActionRuntime');
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { ACTION_ID_FAMILIES_V1 } = await import('@happier-dev/protocol/actions/actionIds');
        await withPopoverWebGlobals(async () => {
            const screen = await renderMountedCurrentUiContext(<OverlayPortalProvider>
                <NewSessionComposerCard panelProps={panelProps()} layout="screen" attachments={false} /><OverlayPortalHost />
            </OverlayPortalProvider>, { createNodeMock: workflowPopoverOptions.createNodeMock });
            const executor = createDefaultActionExecutor();
            const invoke = async (description: string, input?: { id: string }) => {
                const commands = readCurrentUiContextActionReader({ surface: 'agent' })?.readCurrentUiContext()?.commands ?? [];
                const command = commands.find(row => row.description?.startsWith(description));
                expect(command, description).toBeDefined();
                await act(async () => { expect(await executor.execute(ACTION_ID_FAMILIES_V1.current_ui_context[1],
                    { commandId: command!.id, ...(input ? { input } : {}) }, { surface: 'agent' })).toMatchObject({ ok: true }); });
            };
            try {
                await invoke('new-session.workflow.open');
                expect(screen.findByTestId('workflow-choice:builtin:plan-with-a-panel')).not.toBeNull();
                await invoke('new-session.workflow.activate', { id: 'builtin:plan-with-a-panel' });
                expect(screen.findByTestId('new-session-workflow-remove')).not.toBeNull();
                const armedLabel = screen.findByTestId('new-session-workflow-chip')?.props.accessibilityLabel;
                expect(armedLabel).toEqual(expect.any(String));
                await invoke('new-session.workflow.open');
                await invoke('new-session.workflow.activate', { id: 'builtin:review-and-converge' });
                expect(screen.findByTestId('new-session-workflow-chip')?.props.accessibilityLabel).not.toBe(armedLabel);
                await invoke('new-session.workflow.remove');
                expect(screen.findByTestId('new-session-workflow-remove')).toBeNull();
                expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
            } finally { await screen.unmount(); }
        });
    });
    it('retains the floating material when a selected workflow replaces the phone composer', async () => {
        const store = getStorage();
        const previous = store.getState();
        await home!.dispose();
        home = null;
        platformState.os = 'android';
        // The native host reads SecureStore rather than the browser's credential storage.
        const nativeHome = await serveActionHomes({
            homes: [{ key: 'workflow', serverUrl: 'https://new-workflow.test', accountId: 'account-a', currentAccount: true }],
            route: request => request.path === '/v1/kv/bulk' ? Response.json({ values: [] }) : undefined,
        });
        try {
            const NativeContextWrapper = await createMountedCurrentUiContextWrapper();
            const nativeServerId = nativeHome.homes.workflow!.id;
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            const props = { ...panelProps(), selectedMachineId: 'machine-1', targetServerId: nativeServerId };
            const hook = await renderHook(() => useNewSessionWorkflowStart({ panelProps: props, prompt: 'Keep this brief', surfaceGroup: 'floating' }));
            const content = hook.getCurrent().chip.collapsedContentPopover?.renderContent;
            if (typeof content !== 'function') throw new Error('Workflow picker content is missing');
            const pickerNode = content({ requestClose: () => {}, maxHeight: 420 });
            if (!React.isValidElement(pickerNode)) throw new Error('Workflow picker is missing');
            const picker = await renderScreen(pickerNode, { wrapper: NativeContextWrapper });
            await picker.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
            const composer = hook.getCurrent().composer;
            if (composer === null) throw new Error('Selected workflow composer is missing');
            const screen = await renderScreen(<GlassRuntimeEnvironmentProvider value={{ nativeRenderer: true }}>
                <GlassMaterialSettingsProvider value={floatingTintSettings}>{composer}</GlassMaterialSettingsProvider>
            </GlassRuntimeEnvironmentProvider>);
            expect(Color(flattenTestStyle(screen.findByTestId('agent-input-material-surface')?.props.style).backgroundColor as string).alpha()).toBeCloseTo(0.2, 2);
            expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
        } finally {
            await nativeHome.dispose();
            platformState.os = 'web';
            await act(async () => { store.setState({ settings: previous.settings, profileScope: previous.profileScope }); });
        }
    });
    it('keeps typed text as the first text input, then withdraws that private draft on Account change', async () => {
        getStorage().setState({ profileScope: { serverId, accountId: 'account-a' } });
        const props = { ...panelProps(), selectedMachineId: 'machine-1', targetServerId: serverId };
        const hook = await renderHook(() => useNewSessionWorkflowStart({ panelProps: props, prompt: 'Keep this brief' }));
        const content = hook.getCurrent().chip.collapsedContentPopover?.renderContent;
        if (typeof content !== 'function') throw new Error('Workflow picker content is missing');
        const pickerNode = content({ requestClose: () => {}, maxHeight: 420 });
        if (!React.isValidElement(pickerNode)) throw new Error('Workflow picker is missing');
        const picker = await renderScreen(pickerNode, { wrapper: CurrentContextWrapper });
        await picker.pressByTestIdAsync('workflow-choice:builtin:plan-with-a-panel');
        const composer = hook.getCurrent().composer;
        if (composer === null) throw new Error('Selected workflow composer is missing');
        const screen = await renderScreen(composer);
        expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Keep this brief');
        // No Home feature snapshot has advertised Workflow support in this fixture.
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await act(async () => { await home!.switchAccount('workflow', 'account-b'); });
        expect(hook.getCurrent().composer).toBeNull();
    });
});

describe('new session composer offline cause', () => {
    it.each([false, true])('says an unavailable Machine once, on the outcome line under the composer (deleted=%s)', async deleted => {
        const policy = { configuredSandboxes: {}, workKinds: { sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' },
            automationsWorkflows: { kind: 'directly' } } } as const;
        const absent = { state: 'resource_absent', word: 'managedPower.resourceAbsent' };
        const isolation = (offline: boolean) => ({ snapshot: { status: 'ready', source: 'default', policy, metadataVersion: 1 } as const,
            serverId: null, machineName: 'devbox', offline, override: undefined,
            managedPresence: deleted && offline ? { online: absent, offline: absent } : null });
        const offlineStatus = { text: 'Machine is offline', color: 'red', dotColor: 'red', recovery: 'machine' as const };
        const element = (offline: boolean) => <NewSessionComposerCard
            panelProps={{ ...panelProps(), connectionStatus: offlineStatus, sessionIsolation: isolation(offline) } as NewSessionSimplePanelProps}
            layout="embedded" attachments={false} voiceAffordance="none" />;
        const screen = await renderScreen(element(true));
        try {
            const slot = screen.findByTestId('session-isolation-outcome-slot');
            expect(slot).toBeTruthy();
            expect(screen.findByTestId('session-isolation-outcome')).not.toBeNull();
            expect(screen.findByTestId('agent-input-connection-status-text')).toBeNull();
            if (deleted) {
                expect(screen.getTextContent()).toContain(absent.word);
                expect(screen.getTextContent()).not.toContain('machineDetailPage.isolation.outcome.offline');
            }
            // Without the line saying it (the Machine's state is unknown, so the line is quiet), the status line keeps the cause.
            await screen.update(element(false));
            expect(screen.findByTestId('session-isolation-outcome-slot')).toBe(slot);
            expect(screen.findByTestId('session-isolation-outcome')).toBeNull();
            expect(screen.findByTestId('agent-input-connection-status-text')).not.toBeNull();
        } finally { await screen.unmount(); }
    });
});
