import { AutomationOccurrenceKeyV1Schema } from '@happier-dev/protocol/automations/automationOccurrenceKeyV1';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { sealAutomationRunFailureDetailStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationRunFailureDetailStoredContent';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { setScreenSharingPrivacyActive } from '@/desktop/capture/useNativeRecordingActive';
import * as React from 'react';
import 'fake-indexeddb/auto';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { WorkflowRunStartRequestV1Schema, type WorkflowRunStartResultV1} from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowAcceptedSnapshotV1Schema,
    type WorkflowAcceptedSnapshotV1, type WorkflowRunExecutionSeedV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { WorkflowProgressEnvelopeV1Schema, WorkflowInvocationDetailV1Schema, WorkflowFinalResultV1Schema, type WorkflowProgressEnvelopeV1} from '@happier-dev/protocol/workflows/workflowProgressV1';
import { WORKFLOW_ADMISSION_REVIEW_SLOT_V1, WORKFLOW_PR_ADMISSION_REVIEW_BLOCK_V1, workflowAdmissionReviewIdV1 } from '@happier-dev/protocol/workflows/workflowRunStorageV1';
import {
    sealWorkflowRunAcceptedEnvelopesV1, sealWorkflowProgressStoredEnvelopeV1,
    sealWorkflowFinalResultStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1} from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import {
    SOCKET_RPC_EVENTS} from '@happier-dev/protocol/socketRpc';
import { PluginProjectionV2Schema} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { ActionExecuteFailureSchema,
} from '@happier-dev/protocol/actions/actionExecutionResult';
import { materializeWorkflowAcceptedSnapshotV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { createWorkflowActionHttpTransport } from '@/dev/testkit/fixtures/workflowActionHttpTransport';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createArtifactStoreBoundary, createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE } from '@/dev/testkit/fixtures/executionRunCapabilitiesDescribe';
import { AuthTokenProvenanceSchema } from '@happier-dev/protocol/auth/authToken';
import { parseToken } from '@/utils/auth/parseToken';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { SessionModelSelectionV1Schema } from '@happier-dev/protocol/providers/selection/v1';
import { AccountNoticeInvestigationBoundary } from '@/hooks/inbox/AccountNoticeInvestigationProvider';
import { SideChatHost } from '@/components/sessions/sideChat/SideChatHost';
import { SideChatContextChip } from '@/components/sessions/sideChat/SideChatWindowChrome';
import { KeyboardShortcutProvider } from '@/keyboard/KeyboardShortcutProvider';
import { SIDE_CHAT_ACTION_IDS } from '@happier-dev/protocol/actions/sideChatActionIds';
import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import { createWorkflowAccountRunActionOwner, getActionSpec, actionSpecToActionDefinitionV1, type WorkflowAccountRunActionDeps } from '@happier-dev/protocol/actions';
import { WorkflowRunGetResultV1Schema, type WorkflowInvocationGetResultV1, type WorkflowRunGetResultV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowRunRecipientCensusResponseV1Schema} from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { ACTION_INVOKE_ACTION_ID_V1, ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { type RoleArtifactV1} from '@happier-dev/protocol/prompts/roles/roleArtifactV1';
import { Modal, ModalProvider } from '@/modal';
import { getStorage } from '@/sync/domains/state/storageStore';
import { workflowRunListWindowStoreKey, workflowRunRowFromSummary, workflowRunStoreKey } from '@/sync/store/domains/workflowRuns';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { resolveServerProfileScopeId } from '@/sync/domains/server/serverProfiles';
import { createMachineFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { readSessionDisplayTitle } from '@/utils/sessions/sessionDisplayTitle';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { DestinationInstanceHost } from '@/components/appShell/workspace/DestinationInstanceHost';
import { resolveCompactAppDestinations } from '@/components/appShell/destinations/compactAppDestinationCatalog';
import { WorkspaceProvider } from '@/components/appShell/workspace/WorkspaceProvider';
import { WorkspaceShell } from '@/components/appShell/workspace/WorkspaceShell';
import { registerWorkspaceRouteContext } from '@/components/appShell/workspace/workspaceRouteContext';
import { t } from '@/text';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { clearMachineRequestReachabilityForMachine, isMachineReachable, recordMachineRequestFailed } from '@/sync/domains/machines/reachability/machineReachability';

import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { renderScreen as renderTestScreen, invokeTestInstanceHandler } from '@/dev/testkit/render/renderScreen';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { withPopoverWebGlobals } from '@/dev/testkit/harness/popoverHarness';
import { installShippedNativeFrameScheduler } from '@/dev/testkit/legend/shippedNativeLegendRuntime';
import {
    createWorkflowDefinitionFixture,
    createWorkflowInvocationIndexFixture as createInvocationFixture,
    createWorkflowRunSummaryFixture as createRunFixture,
} from '@/dev/testkit/fixtures/workflowRunFixtures';
import { buildWorkflowReviewedRunSeed, readWorkflowReviewedRunSeed, storeWorkflowReviewedRunSeed } from '@/sync/domains/workflows/workflowReviewedRunSeed';
import { readWorkflowDefinitionDraftSeed, storeWorkflowDefinitionDraftSeed } from '@/sync/domains/workflows/workflowDefinitionDraftSeed';
import { buildWorkflowEditorDraftFromDefinition } from '@/sync/domains/workflows/workflowAuthoring';
import { readNewSessionAutomationHandoffSeed, storeNewSessionAutomationHandoffSeed } from '@/sync/domains/workflows/newSessionAutomationHandoffSeed';
import { readTriggerWorkflowSeed, storeTriggerWorkflowSeed } from '../triggers/triggerWorkflowSeed';
import { WorkflowRunScreen } from './WorkflowRunScreen';
import { createWorkflowPublicationApprovalArtifact } from '@/dev/testkit/fixtures/workflowPublicationApprovalFixture';
import { buildApprovalHref } from '@/components/approvals/approvalNavigation';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { WorkflowEditorHostScreen, type WorkflowEditorSource } from './WorkflowEditorHostScreen';
import { WorkflowEditorBody } from './WorkflowEditorBody';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { WorkflowRunContent } from '../run/WorkflowRunContent';
import { projectWorkflowInvocationStructure } from '../run/workflowInvocationStructure';
import { WorkflowInvocationDetail } from '../run/WorkflowInvocationDetail';
import { WorkflowReviewCard } from '../run/WorkflowReviewCard';
import { RoleEngineField } from '@/components/roles/engine/RoleEngineField';
import { resolveBuiltinWorkflowDefinitionV1 } from '@happier-dev/protocol/workflows';
import { WorkflowRunPeekDetailsView } from '@/components/sessions/work/WorkflowRunPeekDetailsView';
import { useSessionWorkOpeners } from '@/components/sessions/work/useSessionWorkOpeners';
import { useAppPaneScope } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { isWorkflowRunPeekDetailsResource } from '@/components/sessions/work/createWorkflowRunPeekDetailsTab';
import { Alert, Platform, Pressable } from 'react-native';
import type { WorkItem } from '@/components/sessions/work/workProjection';
import { CollectionRequestPeekBody } from '@/components/ui/lists/collection/CollectionRequestPeekBody';
import { SessionExecutionRunDetailsView } from '@/components/sessions/runs/details/SessionExecutionRunDetailsView';

// Select the browser frame explicitly in the host renderer, which has no Metro platform resolution.
vi.mock('@/components/sessions/sideChat/SideChatFloatingFrame', async () =>
    import('@/components/sessions/sideChat/SideChatFloatingFrame.web'));

// These Run fixtures do not stream Markdown; keep its external web adapter at the boundary.
vi.mock('react-native-enriched-markdown/lib/module/web/streamingReveal.js', () => ({
    splitStreamingRevealTextParts: () => { throw new Error('Unexpected vendor Markdown reveal in Run screen test'); },
}));

type WorkflowRunContentProps = React.ComponentProps<
    typeof import('../run/WorkflowRunContent').WorkflowRunContent
>;

/**
 * Host-level Run detail contracts.
 *
 * These deliberately start from what the screen really builds — a paged public
 * invocation index plus the frozen definition — instead of a hand-injected
 * progress map. A component test that is handed complete private progress
 * cannot decide whether the host can ever produce it.
 */

let observedRunScreen: Awaited<ReturnType<typeof renderTestScreen>> | null = null;
function readContentProps(): WorkflowRunContentProps | null {
    const content = observedRunScreen?.findAllByType(WorkflowRunContent)[0];
    // React's external test renderer exposes untyped props; component identity
    // fixes this boundary to the actual production component's public contract.
    return content ? content.props as WorkflowRunContentProps : null;
}
async function renderScreen(...args: Parameters<typeof renderTestScreen>) {
    const [element, options] = args;
    const Wrapper = options?.wrapper;
    const credentials = await TokenStorage.getCredentials();
    function RunScreenProviders({ children }: React.PropsWithChildren) {
        const content = <InjectedAuthProvider credentials={credentials}><AccountNoticeInvestigationBoundary>{children}</AccountNoticeInvestigationBoundary></InjectedAuthProvider>;
        return Wrapper ? <Wrapper>{content}</Wrapper> : content;
    }
    const screen = await renderTestScreen(element, { ...options, wrapper: RunScreenProviders });
    observedRunScreen = screen;
    return { ...screen, unmount: async () => {
        if (observedRunScreen === screen) observedRunScreen = null;
        await screen.unmount();
    } };
}
let restoreRunPopoverGlobals: (() => void) | undefined;

// The screen validates route identities through Protocol. Fixture defaults
// and opaque-storage replies must address those same valid identities.
function createWorkflowRunSummaryFixture(overrides: Parameters<typeof createRunFixture>[0] = {}) {
    return createRunFixture({ id: '11111111-1111-4111-8111-111111111111', ownerAccountId: 'account-a', ...overrides });
}

function createWorkflowInvocationIndexFixture(overrides: Parameters<typeof createInvocationFixture>[0] = {}) {
    return createInvocationFixture({ id: '77777777-7777-4777-8777-777777777777',
        runId: '11111111-1111-4111-8111-111111111111', ...overrides });
}

function requireDefined<T>(value: T | undefined, message: string): T {
    if (value === undefined) throw new Error(message);
    return value;
}
/**
 * Answers through the host's single responder. A failure belongs to the
 * canonical card that awaits it, so the returned promise is observed here
 * rather than left as an unhandled rejection.
 */
function respondToRequest(
    response: Parameters<NonNullable<WorkflowRunContentProps['onRespondToRequest']>>[0],
): Promise<void> | undefined {
    const answer = readContentProps()?.onRespondToRequest?.(response);
    answer?.catch(() => {});
    return answer;
}

const actionTransport = vi.hoisted(() => vi.fn());
const startResponse = vi.hoisted(() => vi.fn());
const sourceAccessResponse = vi.hoisted(() => vi.fn());
const catalogResponse = vi.hoisted(() => vi.fn());
const routerSpy = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
const routeState = vi.hoisted((): { runId: string; invocationId?: string; serverId?: string; editFailedStep?: string } => ({ runId: '11111111-1111-4111-8111-111111111111' }));
const workspaceRoute = vi.hoisted(() => ({ pathname: '/' }));
const platformViewport = vi.hoisted(() => ({ width: 800, height: 600, scale: 1, fontScale: 1 }));
// Per-Action transport replies. The real detail client still parses every reply.
const detailActions = vi.hoisted(() => ({
    markFailureSeen: vi.fn(),
    getRun: vi.fn(),
    listRuns: vi.fn(),
    listInvocations: vi.fn(),
    getInvocation: vi.fn(),
    resumeRun: vi.fn(),
    restoreWorkspace: vi.fn(),
    retryInvocation: vi.fn(),
    pauseRun: vi.fn(),
    cancelRun: vi.fn(),
    deleteRun: vi.fn(),
}));
const storeState = {
    get state() { return getStorage().getState(); },
    reset(): void {
        const base = createMachineFixture();
        // The signed-in Account is the Machine's custodian: automatic Account execution
        // (retry, continuation) relays only through an own Machine.
        const machine = createMachineFixture({ storageMode: 'plain', activeAt: Date.now(), metadata: { ...base.metadata!, homeDir: '/Users/me' },
            access: createPlainMachineRowFixture({ id: base.id, accountId: 'account-a' }).access });
        getStorage().setState({
            // The real editor waits for the repository's first draft hydration.
            isSessionDraftsReady: true,
            machines: {}, machineListByServerId: {},
            workflowRunsById: {}, workflowRunDetailsById: {}, workflowRunInvocationsByRunId: {}, workflowRunListWindows: {},
            artifacts: {},
        });
        getStorage().getState().applyMachines([machine], true, { sourceServerId: servedHomeId, sourceAccountId: 'account-a' });
    },
};
type MachineRpcCall = Readonly<{ machineId: string; method: string; payload: unknown; requestId?: string;
    serverUrl?: string; accountId?: string }>;
const machineRpcSpy = vi.hoisted(() => vi.fn<(params: MachineRpcCall) => Promise<unknown>>());
const socketCancellations: string[] = [];
/** Every Home HTTP path the screen reads, in order (the request boundary below records it). */
const homeRequestPaths: string[] = [];
/** What the Home answers about a computer it runs. */
let homeComputer: ((path: string, input: unknown) => unknown) | undefined;
let machinePreparationFailure: Error | undefined;
let catalogMachineReadUnavailable = false;
// Native process observation is outside the UI process. Its facts enter the
// real shared recovery owner at the external Machine Action boundary below.
const nativeRecoveryEvidence = new Map<string, Awaited<ReturnType<NonNullable<WorkflowAccountRunActionDeps['observeRecovery']>>>>();
const nativeRecoveryReads: string[] = [];
let nativeRecoveryFailure: 'target_unavailable' | 'run_access_denied' | null = null;
let supplementalRecoveryLookupFailure: 503 | 403 | null = null;
let supplementalRecoveryLookupPending = false;
let supplementalRecoveryLookupEffect: (() => void | Promise<unknown>) | undefined;
const supplementalRecoveryLookupFailures: number[] = [];
let accountConnection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
const storedRunDetails = new Map<string, Record<string, unknown>>();
const storedRunAcceptedEnvelopes = new Map<string, string>();
// The persistent storage boundary seals the same seed admission already produced.
const storedRunExecutionSeeds = new Map<string, WorkflowRunExecutionSeedV1>();
const keyedInvocationProgress = new Map<string, WorkflowProgressEnvelopeV1>();
const disclosedProgressIds: string[] = [];
const approvalArtifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
let approvalRequired = false;
let inlineWorkflow: Readonly<{ id: string; name: string }> | null = null;
const appliedRuntime = vi.hoisted(() => ({ serverId: 'server-a', serverUrl: 'https://server-a', generation: 0 }));
let servedHomeId = 'server-a';
const runStorageHomes: string[] = [];
const sourceHeaderReads: unknown[] = [];
let sourceArtifactAccess: 'owner' | 'edit' | 'admin' | 'view' = 'view';
let heldSourceHeaderRead: Promise<void> | undefined;
let sourceHeaderSignal: AbortSignal | null | undefined;
const accountScopeHarness = {
    switchTo(scope: Readonly<{ serverId: string; accountId: string }>): void {
        retireActiveServerAccountScopeLifetime();
        appliedRuntime.serverId = scope.serverId === 'server-a' ? servedHomeId : scope.serverId;
        getStorage().setState({ profileScope: { ...scope, serverId: appliedRuntime.serverId } });
        publishAppliedActiveServerSnapshot(appliedRuntime);
    },
    reset(): void {
        retireActiveServerAccountScopeLifetime();
        appliedRuntime.serverId = 'server-a';
    },
};

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        Dimensions: { get: () => platformViewport },
    });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key) => key });
});
// DOM layer/focus SDK adapters stay outside the real Modal custody owner.
vi.mock('@/utils/web/radixCjs', async () =>
    (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: routerSpy, pathname: () => workspaceRoute.pathname, params: () => ({ ...routeState }) }).module;
});
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }));
// Clipboard is an OS boundary; keep the UI helper and Action admission real.
const clipboardWrite = vi.hoisted(() => vi.fn(async (_text: string) => true));
vi.mock('expo-clipboard', () => ({ setStringAsync: clipboardWrite }));
vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
installDisconnectedServerSocketBoundary();

const DEFINITION = createWorkflowDefinitionFixture({
    blocks: [
        {
            kind: 'step',
            id: 'analyze',
            document: { text: 'Analyze the repository', references: [], attachments: [] },
            input: [],
            result: { kind: 'text' },
        },
    ],
});

const ACCEPTED_CONTEXT = {
    startedBy: 'user' as const,
    source: { kind: 'inline' as const },
    inputs: {},
    machineId: 'machine-1',
    executionTarget: { kind: 'detached_run' as const },
    materializedLeaves: [],
    frozenChildren: {},
    workspaceTarget: {
        project: { machineId: 'machine-1', directory: '/Users/me/project', checkoutRootPath: '/Users/me/project' },
    },
    origin: { kind: 'direct' as const },
};

type UnsavedSeedKind = 'new-session' | 'trigger' | 'definition-copy' | 'reviewed-run';

function createUnsavedEditorSource(kind: UnsavedSeedKind, name: string): Extract<WorkflowEditorSource, { kind: 'new' }> {
    const definition = { ...DEFINITION, blocks: DEFINITION.blocks.map((block) => ({ ...block, name })) };
    switch (kind) {
        case 'new-session': return { kind: 'new', newSessionDraftSeedId: storeNewSessionAutomationHandoffSeed({
            name, description: name, enabled: true,
            draft: buildWorkflowEditorDraftFromDefinition({ draftId: name, name, definition }),
            project: ACCEPTED_CONTEXT.workspaceTarget.project, triggers: [],
        }) };
        case 'trigger': return { kind: 'new', triggerWorkflowSeedId: storeTriggerWorkflowSeed({
            definition, retarget: { scope: 'account', automationId: '00000000-0000-4000-8000-000000000009', expectedRevision: 1 },
        }) };
        case 'definition-copy': return { kind: 'new', definitionDraftSeedId: storeWorkflowDefinitionDraftSeed({ name, definition }) };
        case 'reviewed-run': return { kind: 'new', reviewedRunSeedId: storeWorkflowReviewedRunSeed(buildWorkflowReviewedRunSeed({
            run: createWorkflowRunSummaryFixture(), definition,
            acceptedContext: { ...ACCEPTED_CONTEXT, metadata: { title: name } },
        })) };
    }
}

function invocationPage(invocations: readonly unknown[]) {
    return { invocations, parentRevision: 1 };
}

/** The storage boundary answers the exact row, including structural graph reads. */
function keyInvocationReads(invocations: readonly ReturnType<typeof createWorkflowInvocationIndexFixture>[],
    progressById: ReadonlyMap<string, WorkflowProgressEnvelopeV1> = new Map()) {
    keyedInvocationProgress.clear();
    for (const [id, progress] of progressById) keyedInvocationProgress.set(id, progress);
    const selectedReply = requireDefined(detailActions.getInvocation.getMockImplementation(), 'Expected the selected invocation reply');
    detailActions.getInvocation.mockImplementation(async (input: Readonly<{ invocationId: string }>, signal?: AbortSignal) => {
        const response = await selectedReply(input, signal);
        if (response.invocation.index.id === input.invocationId) return response;
        const index = requireDefined(invocations.find(row => row.id === input.invocationId), 'Unexpected exact invocation read');
        return { invocation: { index, parentRevision: 1, progress: progressById.get(index.id) ?? {
            kind: 'happier.workflow-progress.v1', blockKind: index.parentRecordId === null ? 'root' : 'step',
            invocationPath: { blockId: index.parentRecordId === null ? '$root' : 'analyze', scope: [] },
            attempt: index.attempt, logicalInvocationRecordId: index.id,
        } } };
    });
}

function runStartCalls() {
    return actionTransport.mock.calls.filter(([action]) => action === 'workflow.run.start');
}

function createRunScreenElement() {
    return <AppPaneProvider><ModalProvider><WorkflowRunScreen /></ModalProvider></AppPaneProvider>;
}

const NO_SUBAGENTS = Object.freeze([]);
function LeadRunPeekHost(props: Readonly<{ home: string; runId: string; visible: boolean }>) {
    const scopeId = `session:lead:${props.home}`;
    const { openItem } = useSessionWorkOpeners({ sessionId: 'lead', serverId: props.home, scopeId, subagents: NO_SUBAGENTS });
    const pane = useAppPaneScope(scopeId);
    const tab = pane.scopeState?.details?.tabs.find(candidate => isWorkflowRunPeekDetailsResource(candidate.resource));
    const resource = tab && isWorkflowRunPeekDetailsResource(tab.resource) ? tab.resource : null;
    const item = { key: `run:${props.runId}`, kind: 'workflow_run', title: 'Lead workflow', agentId: null,
        facts: [], parentKey: null, level: 0, progress: null,
        status: { state: 'running', bucket: 'working', tone: 'neutral', attentionType: null, word: 'Working' }, open: { kind: 'workflow_run', runId: props.runId },
    } satisfies WorkItem;
    return <>
        <Pressable testID="lead-open-workflow" onPress={() => openItem(item)} />
        {resource ? <WorkflowRunPeekDetailsView runId={resource.runId} serverId={resource.serverId}
            active={props.visible} onClose={() => {}} /> : null}
    </>;
}

async function openEditorAfterRouteHydration(screen: Awaited<ReturnType<typeof renderScreen>>, source: WorkflowEditorSource) {
    const hydration = createDeferred<void>();
    let hydrated = false;
    // React's route hydration can discard a rendered tree before commit;
    // no seed may be consumed by that speculative render.
    function RouteHydrationBoundary() {
        if (!hydrated) throw hydration.promise;
        return null;
    }
    await screen.update(<React.StrictMode><AppPaneProvider><React.Suspense fallback={null}>
        <WorkflowEditorHostScreen source={source} />
        <RouteHydrationBoundary />
    </React.Suspense></AppPaneProvider></React.StrictMode>);
    await act(async () => { hydrated = true; hydration.resolve(); });
}

async function reviewRunAgain(screen: Awaited<ReturnType<typeof renderScreen>>) {
    await screen.pressByTestIdAsync('workflow-run-run-again');
    expect(runStartCalls()).toHaveLength(0);
    expect(screen.findByTestId('workflow-run-inputs-preview')).not.toBeNull();
    expect(screen.findByTestId('workflow-start-where-chip')).not.toBeNull();
}

function permissionInvocationResponse(params: Readonly<{
    index: ReturnType<typeof createWorkflowInvocationIndexFixture>;
    requestIds: readonly string[];
    executionRunId?: string;
    parentRevision?: number;
}>): WorkflowInvocationGetResultV1 {
    return {
        invocation: {
            index: params.index,
            parentRevision: params.parentRevision ?? 1,
            progress: {
                kind: 'happier.workflow-progress.v1',
                invocationPath: { blockId: 'analyze', scope: [] },
                blockKind: 'step',
                attempt: '0',
                logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                execution: {
                    kind: 'detached_run', runId: params.executionRunId ?? 'exec-1',
                    localInputId: 'input-1', runtimeSelection: {},
                },
                interaction: {
                    requests: Object.fromEntries(params.requestIds.map((requestId, index) => [
                        requestId,
                        {
                            tool: index === 0 ? 'Write' : 'Read', createdAt: index + 1,
                            arguments: { file_path: '/Users/me/project/README.md', ...(index === 0 ? { content: 'work' } : {}) },
                        },
                    ])),
                },
            },
        },
    };
}

/**
 * A selected detached-run attempt holding two open permission requests.
 *
 * Two are needed because the contract is per-request: a decision in flight for
 * one request may not disable — or settle — the other.
 */
async function renderSelectedPermissionRequests(contentRevision = '0') {
    const invocations = [
        createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
        createWorkflowInvocationIndexFixture({
            id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'waiting_for_approval', contentRevision,
        }),
    ];
    detailActions.getInvocation.mockResolvedValue(permissionInvocationResponse({
        index: invocations[1],
        requestIds: ['permission-1', 'permission-2'],
    }));
    const screen = await renderRunScreen({
        run: createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111', state: 'running', machineId: 'machine-1', origin: { kind: 'direct' },
        }),
        invocations,
    });
    await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
    await act(async () => {});
    return screen;
}

async function renderRunScreen(overrides: Readonly<{
    run?: ReturnType<typeof createWorkflowRunSummaryFixture>;
    invocations?: readonly unknown[];
    invocationPageParentRevision?: number;
    invocationDetails?: readonly WorkflowInvocationGetResultV1['invocation'][];
    memberInvocationDetails?: readonly WorkflowInvocationGetResultV1['invocation'][];
    failedInvocationDetails?: readonly WorkflowInvocationGetResultV1['invocation'][];
    failedInvocation?: unknown;
    definition?: unknown;
    authoredDefinition?: unknown;
    result?: unknown;
    usage?: Readonly<{ inputTokens?: number; outputTokens?: number; costUsd?: number }>;
    finalOutputInvocationId?: string;
    executionSeed?: WorkflowRunExecutionSeedV1;
    historyNextCursor?: string;
    historyContinuation?: () => Promise<ReturnType<typeof invocationPage> & Readonly<{ invocationDetails: readonly WorkflowInvocationGetResultV1['invocation'][] }>>;
    attentionInvocations?: readonly unknown[];
    attentionNextCursor?: string;
    acceptedContext?: unknown;
    acceptedSnapshot?: WorkflowAcceptedSnapshotV1;
    invocationListFailure?: Error;
    getRunFailure?: Error;
    canEdit?: boolean;
    wrap?: (screen: React.ReactElement) => React.ReactElement;
}> = {}) {
    const run = overrides.run ?? createWorkflowRunSummaryFixture({
        id: '11111111-1111-4111-8111-111111111111',
        state: 'succeeded',
        workflowCustodyState: 'settled',
        origin: { kind: 'direct' },
        availability: { cancel: false, pause: false },
    });
    const invocations = overrides.invocations ?? [];
    if (overrides.failedInvocation !== undefined) {
        const index = createWorkflowInvocationIndexFixture(fixtureRecord(overrides.failedInvocation));
        const previousGet = detailActions.getInvocation.getMockImplementation();
        detailActions.getInvocation.mockImplementation(async (input: Readonly<{ invocationId: string }>, signal?: AbortSignal) => (
            overrides.invocationDetails?.some(detail => detail.index.id === input.invocationId)
                ? { invocation: overrides.invocationDetails.find(detail => detail.index.id === input.invocationId) }
                : input.invocationId === index.id ? { invocation: overrides.failedInvocationDetails?.[0] ?? {
                index, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1', blockKind: 'root', attempt: index.attempt,
                    logicalInvocationRecordId: index.id, invocationPath: { blockId: '$root', scope: [] },
                }),
            } } : previousGet?.(input, signal)
        ));
    }
    detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {} });
    const detail = {
        run,
        callerAccess: { canEdit: overrides.canEdit ?? true },
        definition: overrides.definition ?? DEFINITION,
        authoredDefinition: overrides.authoredDefinition ?? overrides.definition ?? DEFINITION,
        acceptedContext: overrides.acceptedContext ?? ACCEPTED_CONTEXT,
        checkpoint: null,
        ...(Object.prototype.hasOwnProperty.call(overrides, 'result') ? { result: overrides.result } : {}),
        ...(overrides.usage === undefined ? {} : { usage: overrides.usage }),
        ...(overrides.finalOutputInvocationId === undefined
            ? {}
            : { finalOutputInvocationId: overrides.finalOutputInvocationId }),
    };
    // Home has the Run and its progress before any of the independent reads.
    storedRunDetails.set(run.id, detail);
    if (overrides.acceptedSnapshot) {
        const { acceptedEnvelope } = sealWorkflowRunAcceptedEnvelopesV1({ mode: 'plain', accountId: run.ownerAccountId,
            runId: run.id, acceptedSnapshot: overrides.acceptedSnapshot });
        storedRunAcceptedEnvelopes.set(run.id, acceptedEnvelope);
    }
    if (overrides.executionSeed) storedRunExecutionSeeds.set(run.id, overrides.executionSeed);
    detailActions.getRun.mockResolvedValue(detail);
    if (overrides.getRunFailure !== undefined) detailActions.getRun.mockRejectedValue(overrides.getRunFailure);
    if (overrides.invocationListFailure === undefined) {
        detailActions.listInvocations.mockImplementation(async (input: Readonly<{ parentRecordId?: string; memberOrdinal?: string; lifecycles?: readonly string[]; includeContent?: boolean; cursor?: string }>) => {
            if (input.memberOrdinal !== undefined) {
                const knownDetails = [...(overrides.memberInvocationDetails ?? []), ...(overrides.invocationDetails ?? [])];
                const candidateIndices = [
                    ...(overrides.memberInvocationDetails ?? []).map(detail => detail.index),
                    ...invocations.filter((raw) => {
                        const row = fixtureRecord(raw);
                        return !(overrides.memberInvocationDetails ?? []).some(detail => detail.index.id === row.id);
                    }),
                ];
                return {
                    ...invocationPage(candidateIndices.filter((raw) => {
                        const row = fixtureRecord(raw);
                        return (row.parentRecordId ?? null) === (input.parentRecordId ?? null)
                            && row.memberOrdinal === input.memberOrdinal;
                    })),
                    invocationDetails: knownDetails,
                };
            }
            return input.lifecycles?.length === 1 && input.lifecycles[0] === 'failed'
                ? invocationPage(overrides.failedInvocation === undefined ? [] : [overrides.failedInvocation])
                : input.cursor && overrides.historyContinuation ? overrides.historyContinuation() : {
                    ...invocationPage(input.cursor === undefined
                        ? input.lifecycles === undefined ? invocations : overrides.attentionInvocations ?? invocations
                        : []),
                    ...(overrides.invocationPageParentRevision === undefined ? {} : { parentRevision: overrides.invocationPageParentRevision }),
                    ...(input.includeContent && overrides.invocationDetails ? { invocationDetails: overrides.invocationDetails } : {}),
                    ...(input.cursor === undefined && input.lifecycles === undefined && overrides.historyNextCursor !== undefined
                        ? { nextCursor: overrides.historyNextCursor }
                        : {}),
                    ...(input.cursor === undefined && input.lifecycles !== undefined && overrides.attentionNextCursor !== undefined
                        ? { nextCursor: overrides.attentionNextCursor }
                        : {}),
                };
        });
    } else {
        detailActions.listInvocations.mockRejectedValue(overrides.invocationListFailure);
    }
    const element = createRunScreenElement();
    const screen = await renderScreen(overrides.wrap ? overrides.wrap(element) : element);
    await act(async () => {});
    return screen;
}

describe('wide Run opening selection', () => {
    it.each([1440, 390])('opens the authoritative final output only when details fit beside the Run (%s)', async width => {
        Object.assign(platformViewport, { width, height: 900 });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const final = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const invocation = { index: final, parentRevision: 1, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: final.attempt,
            logicalInvocationRecordId: final.id, invocationPath: { blockId: 'analyze', scope: [] }, result: 'The analysis is ready',
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root, final]);
        const screen = await renderRunScreen({ invocations: [root, final], invocationDetails: [invocation],
            result: 'The analysis is ready', finalOutputInvocationId: final.id });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(width === 1440 ? final.id : null));
        if (width === 1440) {
            await vi.waitFor(() => expect(screen.findAllByType(WorkflowInvocationDetail)).toHaveLength(1));
            await act(async () => readContentProps()?.onDeselectInvocation?.());
            await screen.update(createRunScreenElement());
            expect(readContentProps()?.selectedInvocationId).toBeNull();
        }
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('opens no step beside a finished Run whose page already shows its result', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const final = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const invocation = { index: final, parentRevision: 1, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: final.attempt,
            logicalInvocationRecordId: final.id, invocationPath: { blockId: 'analyze', scope: [] }, result: 'The analysis is ready',
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root, final]);
        const screen = await renderRunScreen({ invocations: [root, final], invocationDetails: [invocation],
            definition: { ...DEFINITION, finalOutput: { kind: 'result', producer: { blockId: 'analyze', scope: { kind: 'current' } }, path: [] } },
            result: 'The analysis is ready', finalOutputInvocationId: final.id });
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-report')).toBeTruthy());
        expect(readContentProps()?.selectedInvocationId).toBeNull();
    });

    it('moves the opening selection from a resolved hold to the final output when the Run completes (A7)', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const run = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', revision: 2 });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'waiting_for_review', contentRevision: '2' });
        const final = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const invocation = { index: root, parentRevision: 2, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: root.attempt,
            logicalInvocationRecordId: root.id, invocationPath: { blockId: 'analyze', scope: [] }, result: 'Review this',
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root]);
        await renderRunScreen({ run, invocations: [root], invocationDetails: [invocation] });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(root.id));
        const completed = { ...run, state: 'succeeded' as const, revision: 3 };
        detailActions.listRuns.mockResolvedValue({ runs: [completed], metadataByRunId: {} });
        detailActions.getRun.mockResolvedValue({
            run: completed, callerAccess: { canEdit: true }, definition: DEFINITION, authoredDefinition: DEFINITION,
            acceptedContext: ACCEPTED_CONTEXT, checkpoint: null, result: 'Done', finalOutputInvocationId: final.id,
        });
        const settled = { ...root, lifecycle: 'completed' as const, contentRevision: '3' };
        detailActions.listInvocations.mockImplementation(async () => ({ invocations: [settled, final], parentRevision: 3 }));
        await act(async () => publishHomeAccountChange('server-a', [`workflow-run:${run.id}`]));
        await act(async () => {});
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(final.id));
    });

    it.each(['follow', 'row', 'closed'] as const)('selects a hold arriving after mount without replacing an explicit choice (%s)', async explicitChoice => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const run = createWorkflowRunSummaryFixture({ state: 'running' });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const held = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_review' });
        const invocation = { index: held, parentRevision: 1, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: held.attempt,
            logicalInvocationRecordId: held.id, invocationPath: { blockId: 'analyze', scope: [] }, result: 'Review this analysis',
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root, held]);
        const page = createDeferred<ReturnType<typeof invocationPage>>();
        await renderRunScreen({ run, wrap: screen => {
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => (
                input.lifecycles === undefined ? invocationPage([root]) : page.promise
            ));
            return screen;
        } });
        await vi.waitFor(() => expect(readContentProps()?.run.id).toBe(run.id));
        if (explicitChoice === 'row') await act(async () => readContentProps()?.onSelectInvocation(root.id));
        if (explicitChoice === 'closed') await act(async () => readContentProps()?.onDeselectInvocation?.());
        await act(async () => page.resolve(invocationPage([held])));
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(explicitChoice === 'row' ? root.id
            : explicitChoice === 'closed' ? null : held.id));
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('opens the failed leaf instead of its aggregate frame or a completed output', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const run = createWorkflowRunSummaryFixture({ state: 'succeeded', workflowCustodyState: 'settled' });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const leaf = createWorkflowInvocationIndexFixture({ lifecycle: 'failed', parentRecordId: root.id, sequence: '1' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step',
            attempt: leaf.attempt, logicalInvocationRecordId: leaf.id, invocationPath: { blockId: 'analyze', scope: [] },
            reason: { code: 'step_failed', message: 'The review could not finish.' } });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: leaf, progress, parentRevision: run.revision } });
        keyInvocationReads([root, leaf]);
        await renderRunScreen({ run, invocations: [root, leaf], failedInvocation: root,
            invocationDetails: [{ index: leaf, progress, parentRevision: run.revision }],
            result: 'A partial result', finalOutputInvocationId: '88888888-8888-4888-8888-888888888888' });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(leaf.id));
    });
});

it.each(['flow', 'steps'] as const)('counts reads and commits for a 500-item %s Run arrival', async view => {
    const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running', origin: { kind: 'direct' } });
    const root = createWorkflowInvocationIndexFixture({ id: 'budget-root', runId: run.id });
    const invocations = [root, ...Array.from({ length: 500 }, (_, index) => createWorkflowInvocationIndexFixture({
        id: `budget-item-${index}`, runId: run.id, parentRecordId: root.id, sequence: String(index + 1), memberOrdinal: String(index),
        lifecycle: index === 499 ? 'running' : 'completed',
    }))];
    const definition = createWorkflowDefinitionFixture({ blocks: Array.from({ length: 500 }, (_, index) => ({
        kind: 'wait', id: `budget-${index}`, document: { text: `Review ${index}`, references: [], attachments: [] },
    })) });
    let commits = 0;
    await renderRunScreen({ run, invocations, definition, wrap: content =>
        <React.Profiler id="run-arrival" onRender={() => { commits += 1; }}>{content}</React.Profiler> });
    await vi.waitFor(() => expect(readContentProps()?.invocations).toHaveLength(501));
    await act(async () => { readContentProps()?.onChangeView(view); });
    const reset = () => {
        commits = 0;
        for (const method of [detailActions.getRun, detailActions.listRuns, detailActions.listInvocations, detailActions.getInvocation]) method.mockClear();
    };
    const reads = () => ({ run: detailActions.getRun.mock.calls.length, summaries: detailActions.listRuns.mock.calls.length,
        pages: detailActions.listInvocations.mock.calls.length, exact: detailActions.getInvocation.mock.calls.length });
    const scope = getStorage().getState().profileScope!;
    reset();
    await act(async () => { publishHomeAccountChange(scope.serverId, ['workflow-run:other-run'], { changeKinds: ['account'] }); });
    expect(reads()).toEqual({ run: 0, summaries: 0, pages: 0, exact: 0 });
    console.info('FIN-FLOWBUDGET Run unrelated arrival', { view, commits, reads: reads() });
    expect(commits).toBe(0);
    invocations[500] = createWorkflowInvocationIndexFixture({ ...invocations[500]!, lifecycle: 'completed', contentRevision: '1' });
    const current = await detailActions.getRun.getMockImplementation()!();
    detailActions.getRun.mockResolvedValue({ ...current, run: { ...run, revision: 2 } });
    reset();
    await act(async () => { publishHomeAccountChange(scope.serverId, [`workflow-run:${run.id}`], { changeKinds: ['account'] }); });
    await vi.waitFor(() => expect(readContentProps()?.invocations.find(row => row.id === 'budget-item-499')?.lifecycle).toBe('completed'));
    console.info('FIN-FLOWBUDGET Run page arrival', { view, items: 500, commits, reads: reads() });
    expect(commits).toBeLessThanOrEqual(4);
    expect(reads()).toEqual({ run: 0, summaries: 1, pages: 2, exact: 0 });
    expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles === undefined)).toHaveLength(1);
});

it('keeps the Home managed-machine read across a switch between two Runs on that Home', async () => {
    const runA = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
    const runB = createWorkflowRunSummaryFixture({ id: '22222222-2222-4222-8222-222222222222', state: 'succeeded', origin: { kind: 'direct' } });
    const screen = await renderRunScreen({ run: runA, invocations: [] });
    const store = getStorage();
    const machine = store.getState().machines[runA.machineId!]!;
    await act(async () => store.getState().applyMachines(
        [{ ...machine, managedMachineRef: { homeId: servedHomeId, managedId: 'managed-1' } }],
        false,
        { sourceServerId: servedHomeId, sourceAccountId: 'account-a' },
    ));
    await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
    const managedReads = () => homeRequestPaths.filter(path => path.startsWith('/v1/machines/managed')).length;
    await vi.waitFor(() => expect(managedReads()).toBeGreaterThan(0));
    const opened = managedReads();
    const current = await detailActions.getRun.getMockImplementation()!();
    detailActions.getRun.mockImplementation(async (id: string) => ({ ...current, run: id === runB.id ? runB : runA }));
    for (const runId of [runB.id, runA.id]) {
        routeState.runId = runId;
        await screen.update(createRunScreenElement());
        await vi.waitFor(() => expect(readContentProps()?.run.id).toBe(runId));
        await act(async () => {});
    }
    // The inventory belongs to the Home, not the Run: a Run switch is not new demand for it.
    expect(managedReads()).toBe(opened);
});

it('keeps the computer name open until the given name of a cloud computer has been read', async () => {
    const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
    const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
    const provider = { pluginId: 'happier.machine.e2b', localId: 'e2b' };
    const computer = ManagedMachineV1Schema.parse({ id: 'cloud-machine', homeId: 'srv_workflow_run_screen', custodianAccountId: 'account-a',
        enrolledMachineId: run.machineId, launch: { provider, schemaVersion: 1, name: 'B cloud', choices: {} }, homePower: true,
        resource: { contributionRef: provider, schemaVersion: 1, value: { sandboxId: 'sandbox' } },
        allocation: 'bound', creationState: 'active', desired: 'suspend', desiredWhen: 'now', intentRevision: 2,
        retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
        observation: { availability: 'present', power: 'suspended', storage: 'retained', observedAt: 1 } });
    let answer: () => void = () => {};
    const answered = new Promise<void>(resolve => { answer = resolve; });
    homeComputer = (path, input) => path === '/v1/machines/managed/actions/list' ? answered.then(() => ({ machines: [computer] }))
        : path === '/v1/machines/managed/actions/get' ? answered.then(() => 'managedIds' in fixtureRecord(input)
            ? { items: [{ managedId: computer.id, read: computer }] } : computer) : undefined;
    const recorded = getStorage().getState().machines[run.machineId!]!;
    const machine = { ...recorded, metadata: { ...recorded.metadata!, displayName: undefined, host: 'e2b.local' },
        managedMachineRef: { homeId: computer.homeId, managedId: computer.id } };
    const screen = await renderRunScreen({ run, invocations: [] });
    await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
    const publish = () => act(async () => getStorage().getState().applyMachines([machine], false,
        { sourceServerId: servedHomeId, sourceAccountId: 'account-a' }));
    // The page's own Machine list read can still answer after this record and replace it.
    await vi.waitFor(async () => {
        await publish();
        expect(homeRequestPaths.some(path => path.startsWith('/v1/machines/managed'))).toBe(true);
    });
    await publish();
    expect(readContentProps()).toMatchObject({ machineName: undefined, machineNamePending: true });
    await act(async () => { answer(); });
    await vi.waitFor(async () => {
        await publish();
        expect(readContentProps()).toMatchObject({ machineName: 'B cloud', machineNamePending: false });
    });
    await screen.unmount();
});

it('skips managed-machine inventory reads when the Run Machine is confirmed unmanaged (managedMachineRef: null)', async () => {
    homeRequestPaths.length = 0;
    const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
    const screen = await renderRunScreen({ run, invocations: [] });
    await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
    await act(async () => {});
    const managedReads = homeRequestPaths.filter(path => path.startsWith('/v1/machines/managed'));
    expect(managedReads).toEqual([]);
    await screen.unmount();
});

it('renders an executing Run once for a native Start and stays quiet on unchanged heartbeats', async () => {
    const { t } = await import('@/text');
    const { getMachineDisplayName } = await import('@/utils/sessions/machineUtils');
    const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running', origin: { kind: 'direct' } });
    let commits = 0;
    await renderRunScreen({ run, invocations: [], wrap: content =>
        <React.Profiler id="run-heartbeat" onRender={() => { commits += 1; }}>{content}</React.Profiler> });
    await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
    const store = getStorage();
    const source = { sourceServerId: servedHomeId, sourceAccountId: 'account-a' };
    const machine = { ...store.getState().machines[run.machineId!]!, active: true, activeAt: Date.now(), presenceProtocolVersion: 1 as const };
    await act(async () => store.getState().applyMachines([machine], false, source));
    commits = 0;
    for (let beat = 1; beat <= 3; beat += 1) {
        await act(async () => store.getState().applyMachineActivityUpdates([
            { id: machine.id, active: true, activeAt: machine.activeAt + beat * 1000 },
        ], source));
    }
    expect(commits).toBe(0);
    const asleep = { ...store.getState().machines[machine.id]!, active: false, activeAt: machine.activeAt + 4000,
        managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' as const } };
    await act(async () => store.getState().applyMachines([asleep], false, source));
    expect(readContentProps()?.machineStatus?.word).toBe(t('managedPower.asleep'));
    // Nothing here says this person may start it, so the way on is the computer's page.
    expect(readContentProps()?.waitingMachine?.action?.label).toBe(t('runs.openMachine'));
    commits = 0;
    await act(async () => store.getState().applyMachines([{ ...asleep,
        managedInputRuntime: { nativeReady: false, wakeState: null, state: 'starting' } }], false, source));
    expect(readContentProps()?.machineStatus?.word).toBe(t('managedWake.starting', { machine: getMachineDisplayName(machine) }));
    expect(commits).toBe(1);
});

it.each(['invitation', 'external'] as const)('FIX250 carries %s approval custody through Screen into one Needs-you entry per waiting invocation', async requestKind => {
    const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running',
        workflowCustodyState: 'pending', origin: { kind: 'direct' } });
    const scope = getStorage().getState().profileScope;
    if (!scope) throw new Error('Expected an active Account scope');
    const requests = ['approval-a', 'approval-b'].map(id => createWorkflowPublicationApprovalArtifact({ id, runId: run.id, scope, requestKind }));
    const publication = createWorkflowPublicationApprovalArtifact({ id: 'publication', runId: run.id, scope });
    for (const artifact of [...requests, publication]) approvalArtifacts.replaceStoredRow(createPlainArtifactHttpFixture(artifact, scope.accountId));
    const indices = requests.map((_, index) => createWorkflowInvocationIndexFixture({ id: `waiting-${index}`,
        runId: run.id, parentRecordId: 'root', lifecycle: 'waiting_for_approval', memberOrdinal: String(index), sequence: String(index + 1) }));
    const invocationDetails = indices.map((index, ordinal) => ({ index, parentRevision: run.revision,
        progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: index.attempt,
            logicalInvocationRecordId: index.id, invocationPath: { blockId: 'analyze',
                scope: [{ kind: 'iteration', blockId: 'opinions', index: ordinal }] },
            execution: { kind: 'action', actionId: requestKind === 'invitation' ? 'discussion.invite'
                : TargetActionApprovalRequestV1Schema.parse(JSON.parse(requests[ordinal]!.body)).qualifiedActionId,
                actionRequestId: `request-${ordinal}`, localInputId: `input-${ordinal}`, input: {},
                output: ActionApprovalRequestCreatedResultSchema.parse({ kind: 'approval_request_created',
                    artifactId: requests[ordinal]!.id, actionId: requestKind === 'invitation' ? 'discussion.invite' : ACTION_INVOKE_ACTION_ID_V1 }) },
        }) }));
    const definition = createWorkflowDefinitionFixture({
        inputs: [{ name: 'participants', valueType: 'json', required: true }],
        blocks: [{ kind: 'loop', id: 'opinions', repetition: { kind: 'items',
            items: { kind: 'input', name: 'participants' }, execution: 'parallel', failurePolicy: 'collect_outcomes' },
            body: [DEFINITION.blocks[0]!] }],
    });
    const beforeRows = approvalArtifacts.list();
    getStorage().setState({ isDataReady: true, artifacts: {} });
    const screen = await renderRunScreen({ run, definition, invocations: indices, invocationDetails,
        acceptedContext: { ...ACCEPTED_CONTEXT, inputs: { participants: ['first', 'second'] } } });
    await vi.waitFor(() => {
        const content = readContentProps();
        expect(content?.publicationRequests).toHaveLength(3);
        for (const [ordinal, index] of indices.entries()) {
            const artifactId = requests[ordinal]!.id;
            const execution = content?.invocationProgressById?.get(index.id)?.execution;
            expect(execution).toMatchObject({
                kind: 'action', output: { kind: 'approval_request_created', artifactId },
            });
            const evidence = {
                invocation: content?.invocations.find(candidate => candidate.id === index.id)?.lifecycle,
                coverage: content?.invocationStructure?.get(index.id)?.coverageKind,
                requests: content?.publicationRequests?.map(request => request.artifactId),
                execution,
            };
            expect(screen.findByTestId(`workflow-run-publication-request-${artifactId}`) === null, JSON.stringify(evidence)).toBe(true);
            expect(screen.findByTestId(`workflow-run-needs-you-step-${index.id}`) !== null, JSON.stringify(evidence)).toBe(true);
        }
    });
    expect(readContentProps()?.invocationStructure?.get(indices[0]!.id)?.nodeId)
        .toBe(readContentProps()?.invocationStructure?.get(indices[1]!.id)?.nodeId);
    expect(readContentProps()?.invocationStructure?.get(indices[1]!.id)?.occurrence).toMatchObject([{ kind: 'item', index: 1 }]);
    for (const [index, request] of requests.entries()) {
        routerSpy.push.mockClear();
        await screen.pressByTestIdAsync(`workflow-run-needs-you-${indices[index]!.id}`);
        expect(routerSpy.push).toHaveBeenCalledExactlyOnceWith(buildApprovalHref(request.id, scope.serverId, createWorkflowRunRoute(run.id, scope.serverId)));
    }
    // Two requests from one Action share its title; each row also names the item it belongs to, so they read apart.
    const textOf = (node: unknown): string => typeof node === 'string' ? node
        : node && typeof node === 'object' && 'children' in node ? ((node as { children: unknown[] }).children ?? []).map(textOf).join('') : '';
    const rowTexts = indices.map(index => textOf(screen.findByTestId(`workflow-run-needs-you-step-${index.id}`)));
    expect(new Set(rowTexts).size).toBe(requests.length);
    expect(screen.findByTestId(`workflow-run-publication-request-${publication.id}`)).not.toBeNull();
    expect(approvalArtifacts.list()).toEqual(beforeRows);
    // Removing the production content wire must leave the exact approval discoverable in F2.
    await act(async () => {
        getStorage().getState().applyWorkflowRunInvocationPage({ runId: run.id, scope, mode: 'replace',
            invocations: indices.map(index => ({ ...index, contentRevision: '2' })),
            invocationDetails: invocationDetails.map(detail => ({ ...detail, index: { ...detail.index, contentRevision: '2' },
                progress: { ...detail.progress, execution: { kind: 'action', actionId: 'discussion.invite',
                    actionRequestId: 'misbound', localInputId: 'misbound', input: {},
                    output: ActionApprovalRequestCreatedResultSchema.parse({ kind: 'approval_request_created', artifactId: 'absent', actionId: 'discussion.invite' }) } },
            })), parentRevision: run.revision, nextCursor: null });
    });
    expect(screen.findByTestId(`workflow-run-needs-you-step-${indices[0]!.id}`)).not.toBeNull();
    expect(screen.findByTestId(`workflow-run-publication-request-${requests[0]!.id}`)).not.toBeNull();
});

function fixtureRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a transport fixture object');
    return value as Record<string, unknown>;
}

function runKeyCensus(runId: string, canEdit = true, ownerAccountId = 'account-a') {
    return WorkflowRunRecipientCensusResponseV1Schema.parse({ runId, ownerAccountId,
        access: canEdit ? 'owner' : 'view', encryptionMode: 'plain', visibleTeamId: null,
        dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [],
        ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
}

async function materializeRunFixtureEnvelope(detail: WorkflowRunGetResultV1) {
    const context = detail.acceptedContext;
    if (context.machineId === null) throw new Error('Run fixture requires a Machine');
    const materialized = await materializeWorkflowAcceptedSnapshotV1({
        definition: detail.authoredDefinition ?? detail.definition, admission: { kind: 'user' },
        roleOverrides: context.roleOverrides,
        ingressContext: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
        effects: { resolveTargetAvailability: async () => true },
        context: { ...context, authorization: { principal: { kind: 'host' } } },
    });
    if (!materialized.ok) throw new Error(`Run fixture materialization failed: ${JSON.stringify(materialized.error)}`);
    const { run } = detail;
    const executionSeed = storedRunExecutionSeeds.get(run.id);
    const acceptedSnapshot = executionSeed === undefined ? materialized.snapshot
        : WorkflowAcceptedSnapshotV1Schema.parse({ ...materialized.snapshot, executionSeed });
    return sealWorkflowRunAcceptedEnvelopesV1({ mode: 'plain', accountId: run.ownerAccountId, runId: run.id, acceptedSnapshot }).acceptedEnvelope;
}

async function acceptedStorage(value: unknown) {
    const detail = WorkflowRunGetResultV1Schema.parse(value);
    const run = detail.run;
    storedRunDetails.set(run.id, fixtureRecord(detail));
    return { run, acceptedEnvelope: storedRunAcceptedEnvelopes.get(run.id) ?? await materializeRunFixtureEnvelope(detail),
        checkpointEnvelope: null, resultEnvelope: detail.result === undefined ? null : serializeWorkflowStoredContentEnvelopeV1(
            sealWorkflowFinalResultStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'final_result', accountId: run.ownerAccountId, runId: run.id },
                finalResult: WorkflowFinalResultV1Schema.parse({ kind: 'happier.workflow-final-result.v1', result: { kind: typeof detail.result === 'string' ? 'text' : 'json', value: detail.result },
                    producerInvocation: { recordId: detail.finalOutputInvocationId } }) })),
        keyCensus: runKeyCensus(run.id, detail.callerAccess.canEdit, run.ownerAccountId),
    };
}

function storedInvocation(value: unknown) {
    const detail = WorkflowInvocationDetailV1Schema.parse(value);
    const index = detail.index;
    const ownerAccountId = String(storedRunDetails.get(index.runId)?.run
        ? fixtureRecord(storedRunDetails.get(index.runId)!.run).ownerAccountId : 'account-a');
    return { index, parentRevision: detail.parentRevision, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(
        sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: ownerAccountId,
            runId: index.runId, recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
            memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress: WorkflowProgressEnvelopeV1Schema.parse(detail.progress) })) };
}

async function workflowStorageResponse(operation: Record<string, unknown>, signal?: AbortSignal | null) {
    const { operation: kind, progressEnvelopes, pageByteLimit: _budget, ...fields } = operation;
    const input = { ...fields, ...(progressEnvelopes ? { includeContent: true } : {}) };
    switch (kind) {
        case 'read_state.set': return detailActions.markFailureSeen(fields, signal);
        case 'get': return acceptedStorage(await detailActions.getRun(fields.runId, signal));
        case 'list': {
            const page = fixtureRecord(await detailActions.listRuns(fixtureRecord(operation.request), signal));
            const rows = await Promise.all((page.runs as unknown[]).map(async run => {
                const summary = fixtureRecord(run);
                if (summary.workflowCustodyState === 'pending') return null;
                // The list answers for a Run whose own content cannot be read.
                const detail = await Promise.resolve(detailActions.getRun.getMockImplementation()?.(summary.id, signal)).catch(() => null);
                return detail ? acceptedStorage({ ...fixtureRecord(detail), run }) : null;
            }));
            // Access is a fact of the caller, not of the content: a Run without content yet answers with it too.
            const canEditByRunId = new Map(await Promise.all((page.runs as unknown[]).map(async run => {
                const id = String(fixtureRecord(run).id);
                const detail = await Promise.resolve(detailActions.getRun.getMockImplementation()?.(id, signal)).catch(() => null);
                return [id, detail ? fixtureRecord(fixtureRecord(detail).callerAccess).canEdit !== false : true] as const;
            })));
            return { runs: page.runs, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
                ...(page.heldProgressByRunId === undefined ? {} : { heldProgressByRunId: page.heldProgressByRunId }),
                // The Home leaves the slot out when nothing was sealed for the Run; any other missing snapshot is an empty slot.
                acceptedEnvelopesByRunId: Object.fromEntries((page.runs as unknown[]).map(fixtureRecord).flatMap(run =>
                    run.workflowCustodyState === 'pending' && (run.state === 'queued' || run.state === 'claimed')
                        || (page.runIdsWithoutContent as readonly unknown[] | undefined)?.includes(run.id) ? []
                        : [[run.id, rows.find(row => row?.run.id === run.id)?.acceptedEnvelope ?? null]])),
                keyCensusByRunId: Object.fromEntries((page.runs as unknown[]).map(run => [fixtureRecord(run).id,
                    rows.find(row => row?.run.id === fixtureRecord(run).id)?.keyCensus
                        ?? runKeyCensus(String(fixtureRecord(run).id), canEditByRunId.get(String(fixtureRecord(run).id)) ?? true, String(fixtureRecord(run).ownerAccountId))])) };
        }
        case 'invocations.list': {
            // Usage projection and public history read the same stored facts;
            // omission of a row limit does not identify a different consumer.
            const page = fixtureRecord(await detailActions.listInvocations(input, signal));
            const details = [...(page.invocationDetails ?? []) as unknown[]];
            const invocations = [...page.invocations as unknown[]];
            const detail = storedRunDetails.get(String(fields.runId));
            if (detail?.usage && progressEnvelopes && fields.cursor === undefined
                && fields.lifecycles === undefined && invocations.length === 0) {
                const index = createWorkflowInvocationIndexFixture({ runId: String(fields.runId),
                    id: '88888888-8888-4888-8888-888888888888', lifecycle: 'completed' });
                invocations.push(index);
                details.push({ index, parentRevision: fixtureRecord(detail.run).revision,
                    progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0', logicalInvocationRecordId: index.id,
                        invocationPath: { blockId: 'analyze', scope: [] }, usage: detail.usage,
                        execution: { kind: 'detached_run', runId: 'usage-execution', localInputId: 'usage-input', runtimeSelection: {} } } });
            }
            return { ...page, invocations, invocationDetails: undefined, ...(progressEnvelopes ? {
                keyCensus: runKeyCensus(String(fields.runId), true, String(fixtureRecord(storedRunDetails.get(String(fields.runId))?.run ?? { ownerAccountId: 'account-a' }).ownerAccountId)),
                progressEnvelopesByInvocationId: Object.fromEntries(invocations.flatMap(raw => {
                    const index = createWorkflowInvocationIndexFixture(fixtureRecord(raw));
                    if (fields.knownProgressRevisions && fixtureRecord(fields.knownProgressRevisions)[index.id] === index.contentRevision) return [];
                    const detail = details.find(value => fixtureRecord(fixtureRecord(value).index).id === index.id) ?? {
                        index, parentRevision: page.parentRevision ?? 1, progress: keyedInvocationProgress.get(index.id) ?? {
                            kind: 'happier.workflow-progress.v1', blockKind: index.parentRecordId === null ? 'root' : 'step',
                            invocationPath: { blockId: index.parentRecordId === null ? '$root' : 'analyze', scope: [] },
                            attempt: index.attempt, logicalInvocationRecordId: index.id,
                        },
                    };
                    const stored = storedInvocation(detail);
                    disclosedProgressIds.push(stored.index.id);
                    return [[stored.index.id, stored.contentEnvelope] as const];
                })),
            } : {}) };
        }
        case 'invocations.get': {
            const result = fixtureRecord(await detailActions.getInvocation(fields, signal));
            const detail = storedRunDetails.get(String(fields.runId));
            const ownerAccountId = String(fixtureRecord(detail?.run ?? { ownerAccountId: 'account-a' }).ownerAccountId);
            return { invocation: result.invocation ? storedInvocation(result.invocation) : null,
                keyCensus: runKeyCensus(String(fields.runId), true, ownerAccountId) };
        }
        case 'run-key.census': return runKeyCensus(String(fields.runId), true,
            String(fixtureRecord(storedRunDetails.get(String(fields.runId))?.run ?? { ownerAccountId: 'account-a' }).ownerAccountId));
        case 'pause': return detailActions.pauseRun(fields, signal);
        case 'cancel': return detailActions.cancelRun(fields, signal);
        case 'delete': return detailActions.deleteRun(fields, signal);
        case 'resume': return detailActions.resumeRun(fields, signal);
        default: throw new Error(`Unexpected Run storage operation: ${String(kind)}`);
    }
}

beforeEach(async (context) => {
    installShippedNativeFrameScheduler();
    // Restore credentials on the same OS storage boundary the mounted case reads.
    Object.assign(Platform, { OS: context.task.name.startsWith('FIX270') ? 'ios' : 'web' });
    clipboardWrite.mockReset().mockResolvedValue(true);
    observedRunScreen = null;
    routeState.runId = '11111111-1111-4111-8111-111111111111';
    routeState.invocationId = undefined;
    routeState.serverId = undefined;
    workspaceRoute.pathname = '/';
    Object.assign(platformViewport, { width: 800, height: 600 });
    accountScopeHarness.reset();
    storeState.reset();
    publishAppliedActiveServerSnapshot(appliedRuntime);
    actionTransport.mockReset();
    startResponse.mockReset();
    sourceAccessResponse.mockReset();
    sourceAccessResponse.mockResolvedValue({ ok: false, errorCode: 'artifact_not_found', error: 'artifact_not_found' });
    catalogResponse.mockReset();
    catalogResponse.mockResolvedValue({ definitions: [], pluginWorkflows: [] });
    startResponse.mockImplementation(async (input: unknown) => {
        const request = WorkflowRunStartRequestV1Schema.parse(input);
        return { admission: 'created', run: createWorkflowRunSummaryFixture({
            id: request.runId, state: 'queued', origin: { kind: 'direct' },
        }) };
    });
    routerSpy.push.mockClear();
    routerSpy.back.mockClear();
    machineRpcSpy.mockReset();
    machineRpcSpy.mockResolvedValue({ ok: true });
    socketCancellations.splice(0);
    storedRunDetails.clear();
    storedRunAcceptedEnvelopes.clear();
    storedRunExecutionSeeds.clear();
    keyedInvocationProgress.clear();
    runStorageHomes.length = 0;
    sourceHeaderReads.length = 0;
    disclosedProgressIds.length = 0;
    sourceArtifactAccess = 'view';
    heldSourceHeaderRead = undefined;
    sourceHeaderSignal = undefined;
    approvalArtifacts.clear();
    approvalRequired = false;
    inlineWorkflow = null;
    machinePreparationFailure = undefined;
    catalogMachineReadUnavailable = false;
    nativeRecoveryEvidence.clear();
    nativeRecoveryReads.splice(0);
    nativeRecoveryFailure = null;
    homeComputer = undefined;
    supplementalRecoveryLookupFailure = null;
    supplementalRecoveryLookupPending = false;
    supplementalRecoveryLookupEffect = undefined;
    supplementalRecoveryLookupFailures.splice(0);
    for (const action of Object.values(detailActions)) action.mockReset();
    (await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool')).resetScopedMachineTransportCacheForTests();
    await loadSyncSingletonForTests();
    const baseline = createWorkflowActionHttpTransport({ accountId: () => 'account-a', fixtureResponse: async (actionId, input) => ({
        ok: true, result: actionId === 'workflow.definition.list' ? await catalogResponse(input)
            : actionId === 'workflow.definition.get' ? {
                definitionId: input.definitionId, revision: { headerVersion: 1, bodyVersion: 1 },
                definition: DEFINITION, metadata: { title: 'Source' }, access: sourceArtifactAccess,
            } : undefined,
    }) });
    const serverIdentityId = 'srv_workflow_run_screen';
    const nativeReader = createWorkflowAccountRunActionOwner({
        resolveAccountId: async () => 'account-a',
        resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
        normalizeAbsolutePath: directory => directory.startsWith('/') ? directory : null,
        randomBytes: () => { throw new Error('plain_account_needs_no_keys'); },
        definitions: { get: async () => { throw new Error('Run recovery reads its frozen definition'); } },
        storage: { execute: (operation, options) => workflowStorageResponse(operation, options?.signal) },
        observeRecovery: async ({ index }) => {
            nativeRecoveryReads.push(index.id);
            return nativeRecoveryEvidence.get(index.id) ?? { activity: 'unknown', canReattach: false, canContinueConversation: false };
        },
    });
    const externalActions = await Promise.all((['workflow.run.start', 'workflow.run.resume', 'workflow.run.invocations.retry', 'workflow.run.invocations.get'] as const).map(actionId =>
        createExternalActionAccountHttpBoundary({ serverUrl: 'https://server-a', serverIdentityId, accountId: 'account-a',
            machineId: 'machine-1', actionId, tokenEpoch: 0,
            failure: value => {
                const failure = ActionExecuteFailureSchema.safeParse(value);
                return failure.success ? failure.data : null;
            }, execute: async (input, context) => {
                if (actionId === 'workflow.run.start') {
                    actionTransport(actionId, input, { externalActionTarget: context.target });
                    return startResponse(input);
                }
                if (actionId === 'workflow.run.resume') return detailActions.restoreWorkspace(input, context.target.kind === 'machine' ? context.target.machineId : '', undefined);
                if (actionId === 'workflow.run.invocations.get' && nativeRecoveryFailure)
                    return { ok: false, errorCode: nativeRecoveryFailure, error: nativeRecoveryFailure };
                if (actionId === 'workflow.run.invocations.get') return nativeReader.execute({ actionId,
                    input: { runId: String(fixtureRecord(input).runId), invocationId: String(fixtureRecord(input).invocationId) },
                    context: { surface: 'ui', authority: 'present_user', externalActionTarget: context.target },
                });
                return detailActions.retryInvocation(input);
            } })));
    const credentials = { token: `e30.${Buffer.from(JSON.stringify({ sub: 'account-a', tokenEpoch: 0,
        provenance: AuthTokenProvenanceSchema.parse({ v: 1, kind: 'account', authority: 'present_user' }),
    })).toString('base64url')}.signature` };
    accountConnection = await restoreServerAccountForTest({ serverUrl: 'https://server-a', serverIdentityId, accountId: 'account-a', credentials,
        configureSocket: (socket, serverUrl) => {
            configureConnectedServerSocketBoundary(socket);
            socket.timeout = () => socket;
            socket.emit = vi.fn<typeof socket.emit>((event, payload) => {
                if (event === SOCKET_RPC_EVENTS.CANCEL) socketCancellations.push(fixtureRecord(payload).requestId as string);
                return socket;
            });
            socket.emitWithAck = vi.fn<typeof socket.emitWithAck>(async (event, raw) => {
                if (event !== SOCKET_RPC_EVENTS.CALL) return {};
                const request = fixtureRecord(raw);
                const [machineId, ...parts] = String(request.method).split(':');
                const method = parts.join(':');
                const payload = request.params;
                const auth = fixtureRecord(socket.auth);
                return { ok: true, result: await machineRpcSpy({ machineId, method, payload, serverUrl,
                    accountId: parseToken(String(auth.token)),
                    ...(typeof request.requestId === 'string' ? { requestId: request.requestId } : {}) }) };
            });
        }, request: async (url, init) => {
            const target = new URL(String(url));
            homeRequestPaths.push(target.pathname);
            if (target.pathname === '/v1/artifacts/read') {
                const request = fixtureRecord(JSON.parse(String(init?.body)));
                if (request.projection === 'headers') {
                    sourceHeaderReads.push(request);
                    sourceHeaderSignal = init?.signal;
                    await heldSourceHeaderRead;
                }
            }
            if ((target.pathname === '/v1/machines' || target.pathname.startsWith('/v1/machines/')) && catalogMachineReadUnavailable) {
                return Response.json({ error: 'server_unavailable' }, { status: 503 });
            }
            if ((target.pathname === '/v1/machines' || target.pathname.startsWith('/v1/machines/')) && machinePreparationFailure) {
                const failure = machinePreparationFailure; machinePreparationFailure = undefined; throw failure;
            }
            const computer = await homeComputer?.(target.pathname, init?.body ? JSON.parse(String(init.body)) : undefined);
            if (computer) return Response.json(computer);
            for (const boundary of externalActions) {
                const answer = await boundary.handle(target, init);
                if (answer) return answer;
            }
            if (inlineWorkflow && target.pathname === '/v3/automations/query') return Response.json({ automations: [{
                ...inlineWorkflow, description: null, enabled: true, templateVersion: 1, workflowDefinitionId: null,
                scopeSessionId: null, targetType: null, existingSessionId: null, lastRunAt: null,
                createdAt: 1, updatedAt: 1, assignments: [], triggers: [],
            }], nextCursor: null });
            if (init?.method === 'POST' && target.pathname === '/v1/artifacts') actionTransport('workflow.definition.create', JSON.parse(String(init.body)));
            if (init?.method && init.method !== 'GET' && target.pathname.startsWith('/v3/automations')
                && target.pathname !== '/v3/automations/runs/workflow-storage') actionTransport('workflow.trigger.update', JSON.parse(String(init.body)));
            if (approvalRequired && target.pathname === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {
                actionsSettingsV1: { v: 1, actions: { 'execution.run.permission.respond': { approvalRequiredSurfaces: ['ui'] } } },
            } }, version: 2 });
            if ((approvalRequired || approvalArtifacts.list().length > 0) && target.pathname.startsWith('/v1/artifacts')) {
                const answer = approvalArtifacts.handle(target.pathname + target.search, init);
                if (answer) return answer;
            }
            if (target.pathname === '/v3/automations/runs/workflow-storage') {
                runStorageHomes.push(target.origin);
                const operation = fixtureRecord(JSON.parse(String(init?.body)));
                if (operation.operation === 'get' && supplementalRecoveryLookupPending && supplementalRecoveryLookupFailure) {
                    supplementalRecoveryLookupPending = false;
                    supplementalRecoveryLookupFailures.push(supplementalRecoveryLookupFailure);
                    await supplementalRecoveryLookupEffect?.();
                    return Response.json({ error: supplementalRecoveryLookupFailure === 403 ? 'run_access_denied' : 'storage_unavailable' },
                        { status: supplementalRecoveryLookupFailure });
                }
                try {
                    const response = await workflowStorageResponse(operation, init?.signal);
                    return Response.json(response);
                }
                catch (error) {
                    // A Run refused before it started answers with its sealed failure; the real client opens it.
                    if (error instanceof WorkflowActionError && error.rawDetails) return Response.json(error.rawDetails, { status: 422 });
                    if (error instanceof WorkflowActionError) return Response.json({ error: error.rawCode }, { status: 409 });
                    throw error;
                }
            }
            const grants = /^\/v1\/artifacts\/([^/]+)\/access\/grants$/.exec(target.pathname);
            if (grants) {
                const bearer = new Headers(init?.headers).get('Authorization')?.slice('Bearer '.length);
                const response = fixtureRecord(await sourceAccessResponse({ artifactId: decodeURIComponent(grants[1]!) },
                    { serverId: servedHomeId, accountId: bearer ? parseToken(bearer) : null }));
                return response.ok === true ? Response.json(response.result) : Response.json({ error: response.errorCode }, { status: response.errorCode === 'artifact_not_found' ? 404 : 503 });
            }
            return baseline.fetch(url, init);
        } });
    servedHomeId = accountConnection.home.id;
    Object.assign(appliedRuntime, (await import('@/sync/domains/server/serverRuntime')).getActiveServerSnapshot());
    storeState.reset();
    publishAppliedActiveServerSnapshot(appliedRuntime);
});

afterEach(async () => {
    setScreenSharingPrivacyActive(false);
    await standardCleanup();
    (await import('../library/workflowLibraryReads')).resetWorkflowLibraryReadsForTests();
    (await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs')).clearDaemonMergedProjectionCacheForTests();
    if (accountConnection) clearMachineRequestReachabilityForMachine({ serverId: accountConnection.serverId, accountId: 'account-a' }, 'machine-1');
    await accountConnection?.dispose();
    accountConnection = null;
    restoreRunPopoverGlobals?.();
    restoreRunPopoverGlobals = undefined;
});

describe('WorkflowRunScreen', () => {
    it.each(['session', 'session-disabled', 'detached_run', 'unconfirmed'] as const)('FIN selected hold preserves the prior result while its requested %s generation runs', async executionKind => {
        if (executionKind === 'detached_run') machineRpcSpy.mockImplementation(async ({ method }) =>
            method === RPC_METHODS.CAPABILITIES_DESCRIBE ? EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE : { ok: true });
        const run = createWorkflowRunSummaryFixture({ state: 'running', origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const prior = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, sequence: '1', lifecycle: 'superseded' });
        const current = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555',
            parentRecordId: root.id, sequence: '2', attempt: '1', lifecycle: 'running' });
        routeState.invocationId = current.id;
        const priorDetail = { index: prior, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: prior.attempt,
            logicalInvocationRecordId: prior.id, invocationPath: { blockId: 'analyze', scope: [] },
            result: 'Previously reviewed result', resultContract: { kind: 'text' },
            review: { decision: { kind: 'generate', requestedFromContentRevision: prior.contentRevision } },
        }) };
        const currentDetail = { index: current, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: current.attempt,
            logicalInvocationRecordId: prior.id, previousAttemptRecordId: prior.id,
            invocationPath: { blockId: 'analyze', scope: [] },
            execution: executionKind !== 'detached_run'
                ? { kind: 'session', sessionId: 'generation-session', localInputId: 'generate-input' }
                : { kind: 'detached_run', runId: 'generation-execution', localInputId: 'generate-input', runtimeSelection: {} },
        }) };
        detailActions.getInvocation.mockImplementation(async (input: Readonly<{ invocationId: string }>) => {
            if (executionKind === 'unconfirmed' && input.invocationId === current.id) throw new Error('Selected read unavailable');
            return { invocation: currentDetail };
        });
        keyInvocationReads([root, prior, current], new Map([[prior.id, priorDetail.progress]]));
        if (executionKind === 'session-disabled') {
            const state = getStorage().getState();
            if (!state.profileScope) throw new Error('Missing Account scope');
            state.applySettingsForScope(state.profileScope, { ...state.settings,
                actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.turn.cancel': { enabled: false } } }),
            }, 2);
        }
        const credentials = await TokenStorage.getCredentials();
        const screen = await renderRunScreen({ run, invocations: [root, current], invocationDetails: [currentDetail],
            wrap: () => <InjectedAuthProvider credentials={credentials}>{createRunScreenElement()}</InjectedAuthProvider> });
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowReviewCard)).toHaveLength(1));
        const card = screen.findByType(WorkflowReviewCard);
        await vi.waitFor(() => expect(screen.findByType(WorkflowReviewCard).props.progress.result).toBe('Previously reviewed result'));
        expect(screen.findByType(WorkflowReviewCard).props.generation).toMatchObject({ attempt: '1',
            onStop: executionKind === 'unconfirmed' ? undefined : expect.any(Function) });
        expect(detailActions.getInvocation.mock.calls.filter(([input]) => input.invocationId === prior.id)).toHaveLength(1);
        expect(screen.findHostByTestId('workflow-review-use')).toBeNull();
        if (executionKind === 'session-disabled') {
            const alert = vi.spyOn(Modal, 'alert').mockImplementation(() => {});
            try {
                await screen.pressByTestIdAsync('workflow-review-stop-generation');
                await vi.waitFor(() => expect(alert).toHaveBeenCalled());
                const buttons = alert.mock.lastCall?.[2];
                buttons?.find(button => button.text === 'approvals.technicalDetails')?.onPress?.();
                expect(alert.mock.lastCall?.[1]).toContain('action_disabled');
                expect(detailActions.cancelRun).not.toHaveBeenCalled();
            } finally { alert.mockRestore(); }
        }
        if (executionKind === 'detached_run') {
            await act(async () => { await card.props.generation.onStop(); });
            expect(machineRpcSpy).toHaveBeenCalledWith(expect.objectContaining({
                machineId: run.machineId, method: SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
                payload: { runId: 'generation-execution' },
            }));
            expect(detailActions.cancelRun).not.toHaveBeenCalled();
        }
    });

    it.each(['builtin', 'nested', 'inline', 'off-page', 'off-page-frame'] as const)('FIN selected hold shows second opinion risks for %s Open PR identity', async sourceKind => {
        const { definition } = requireDefined(resolveBuiltinWorkflowDefinitionV1('open-a-pull-request') ?? undefined, 'Expected Open PR builtin');
        const nested = sourceKind === 'nested';
        const authoredDefinition = nested ? createWorkflowDefinitionFixture({ blocks: [{ kind: 'workflow', id: 'open-change',
            workflowRef: 'builtin:open-a-pull-request', input: { base: { kind: 'literal', value: 'main' },
                title: { kind: 'literal', value: 'Ship the change' } } }] }) : definition;
        const source = sourceKind === 'builtin' || sourceKind === 'off-page' || sourceKind === 'off-page-frame'
            ? { kind: 'catalog' as const, ref: 'builtin:open-a-pull-request', version: 1 } : { kind: 'inline' as const };
        const admitted = await materializeWorkflowAcceptedSnapshotV1({ definition: authoredDefinition, admission: { kind: 'user' },
            ingressContext: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
            roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.test/test' },
                availableAgentTargetKeys: ['agent:happier.agent.test/test'] },
            effects: { resolveTargetAvailability: async () => true,
                readActionContract: async actionId => freezeWorkflowActionContractV1(
                    actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(actionId)))),
                readWorkflowDefinition: async () => ({ definition, sourceKey: 'builtin:open-a-pull-request', version: 1 }) },
            context: { ...ACCEPTED_CONTEXT, source, inputs: nested ? {} : { base: 'main', title: 'Ship the change' },
                authorization: { principal: { kind: 'host' } } } });
        if (!admitted.ok) throw new Error(`Open PR fixture admission failed: ${JSON.stringify(admitted.error)}`);
        const run = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const childRun = createWorkflowInvocationIndexFixture({ id: '88888888-8888-4888-8888-888888888888', parentRecordId: root.id, sequence: '1' });
        const opinion = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: nested ? childRun.id : root.id, sequence: '2', lifecycle: 'completed' });
        const condition = createWorkflowInvocationIndexFixture({ id: '66666666-6666-4666-8666-666666666666',
            parentRecordId: nested ? childRun.id : root.id, memberOrdinal: '1', sequence: '3', lifecycle: 'running' });
        const held = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555',
            parentRecordId: condition.id, sequence: '4', lifecycle: 'waiting_for_review' });
        routeState.invocationId = held.id;
        const opinionDetail = { index: opinion, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0', logicalInvocationRecordId: opinion.id,
            execution: { kind: 'detached_run', runId: 'second-opinion-execution', localInputId: 'opinion-input', runtimeSelection: {} },
            invocationPath: { blockId: 'second-opinion', scope: nested ? [{ kind: 'workflow', blockId: 'open-change' }] : [] }, result: { verdict: 'disagree', confidence: 0.8,
                risks: [{ title: 'Missing rollback evidence', severity: 'high', evidence: 'No rollback check was run' }],
                missingEvidence: ['Rollback rehearsal'], nextStep: 'Rehearse rollback before opening' },
            resultContract: definition.blocks[0]?.kind === 'step' ? definition.blocks[0].result : undefined,
        }) };
        const heldDetail = { index: held, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: held.id,
            invocationPath: { blockId: 'confirm-open-pr', scope: nested ? [{ kind: 'workflow', blockId: 'open-change' }] : [] },
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation: heldDetail });
        const invocations = [root, ...(nested ? [childRun] : []),
            ...(sourceKind === 'off-page' || sourceKind === 'off-page-frame' ? [] : [opinion]),
            ...(sourceKind === 'off-page-frame' ? [] : [condition]), held];
        keyInvocationReads([...invocations, condition], new Map([[opinion.id, opinionDetail.progress], [condition.id, WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'if', attempt: condition.attempt, logicalInvocationRecordId: condition.id,
            invocationPath: { blockId: 'second-opinion-disagreed', scope: nested ? [{ kind: 'workflow', blockId: 'open-change' }] : [] },
        })]]));
        const screen = await renderRunScreen({ run, acceptedSnapshot: admitted.snapshot, invocations,
            invocationDetails: [heldDetail], memberInvocationDetails: [opinionDetail] });
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowReviewCard)).toHaveLength(1));
        if (sourceKind !== 'inline') {
            if (sourceKind === 'off-page-frame') await vi.waitFor(() => expect(detailActions.getInvocation.mock.calls.map(([input]) => input.invocationId)).toContain(condition.id));
            await vi.waitFor(() => expect(screen.findByType(WorkflowReviewCard).props.waitIdentity?.previousResult?.value).toEqual(opinionDetail.progress.result));
            expect(screen.findByType(WorkflowReviewCard).props.waitIdentity).toMatchObject({
                title: 'workflows.review.openPrTitle', primaryLabel: 'workflows.review.openPrContinue', onStop: expect.any(Function),
            });
            expect(detailActions.listInvocations.mock.calls.map(([input]) => input)).toContainEqual({
                runId: run.id, parentRecordId: opinion.parentRecordId, memberOrdinal: opinion.memberOrdinal, includeContent: true,
            });
            expect(detailActions.getInvocation.mock.calls.filter(([input]) => input.invocationId === opinion.id)).toHaveLength(0);
            expect(readContentProps()?.selectedRelatedExecution).toEqual({
                execution: opinionDetail.progress.execution, canInspectExecution: run.availability.inspectExecution,
            });
        } else {
            expect(screen.findByType(WorkflowReviewCard).props.waitIdentity?.previousResult).toBeUndefined();
            expect(detailActions.getInvocation.mock.calls.filter(([input]) => input.invocationId === opinion.id)).toHaveLength(0);
            expect(readContentProps()?.selectedRelatedExecution).toBeNull();
        }
    });
    it('opens the exact PR hold on a cold Run link before any Workflow program has been accepted', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const runId = routeState.runId;
        const holdId = workflowAdmissionReviewIdV1(runId);
        const run = createWorkflowRunSummaryFixture({ id: runId, state: 'waiting_for_review', revision: 2, workflowCustodyState: 'pending' });
        const held = createWorkflowInvocationIndexFixture({ id: holdId, runId, ...WORKFLOW_ADMISSION_REVIEW_SLOT_V1,
            lifecycle: 'waiting_for_review' });
        const headSha = 'a'.repeat(40);
        const heldDetail = { index: held, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: held.attempt,
            invocationPath: { blockId: WORKFLOW_PR_ADMISSION_REVIEW_BLOCK_V1, scope: [] },
            logicalInvocationRecordId: held.id,
            wait: { waitKind: WORKFLOW_PR_ADMISSION_REVIEW_BLOCK_V1 },
            input: { occurrenceKey: 'key', headSha, repository: 'acme/widgets', number: 17, author: 'contributor' },
        }) };
        detailActions.getRun.mockRejectedValue(new WorkflowActionError({ message: 'Custody pending', rawCode: 'custody_pending' }));
        detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {},
            heldProgressByRunId: { [runId]: storedInvocation(heldDetail) } });
        detailActions.listInvocations.mockResolvedValue({ invocations: [held], invocationDetails: [heldDetail], parentRevision: run.revision });
        detailActions.getInvocation.mockResolvedValue({ invocation: heldDetail });
        const screen = await renderScreen(createRunScreenElement());
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(holdId));
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowReviewCard)).toHaveLength(1));
        await vi.waitFor(() => expect(screen.findByType(WorkflowReviewCard).props).toMatchObject({ disabled: false, readOnly: false }));
        expect(screen.findByType(WorkflowReviewCard).props.waitIdentity).toMatchObject({
            waitingLabel: `acme/widgets #17 · contributor · ${headSha}`, allowWithdraw: false,
        });
    });

    it('pairs a held Wait-for-you with stopping the run, the decision its prompt offers (U8 R4 A2)', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const held = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555',
            parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_review' });
        const definition = createWorkflowDefinitionFixture({ defaults: {}, blocks: [{ kind: 'wait', id: 'approve',
            name: 'Approve pull request setup',
            document: { text: 'Continue to prepare the PR, or stop this run.', references: [], attachments: [] } }] });
        const heldDetail = { index: held, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: held.id,
            invocationPath: { blockId: 'approve', scope: [] },
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation: heldDetail });
        routeState.invocationId = held.id;
        const screen = await renderRunScreen({ run, definition, invocations: [root, held], invocationDetails: [heldDetail] });
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowReviewCard)).toHaveLength(1));
        const waitIdentity = screen.findByType(WorkflowReviewCard).props.waitIdentity;
        expect(waitIdentity?.onStop).toEqual(expect.any(Function));
        // A generic Wait keeps its own prompt and Continue; only the Open PR gate renames them.
        expect(waitIdentity?.title).toBeUndefined();
        expect(waitIdentity?.primaryLabel).toBeUndefined();
    });

    it('keeps a deep-linked reviewCutover wait loading while Run detail is still in flight instead of showing a dead-end private-content notice', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', revision: 35, origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const held = createWorkflowInvocationIndexFixture({ id: '68f823e0-ed4c-44ac-af88-7b666c2873e8',
            parentRecordId: root.id, sequence: '23', contentRevision: '1', lifecycle: 'waiting_for_review' });
        const definition = createWorkflowDefinitionFixture({ defaults: {}, blocks: [{ kind: 'wait', id: 'reviewCutover',
            name: 'Accept the restore without its integrity check',
            document: { text: 'Choose Continue to go ahead without that check.', references: [], attachments: [] } }] });
        const heldDetail = { index: held, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: held.id,
            invocationPath: { blockId: 'reviewCutover', scope: [] },
        }) };
        const runGet = createDeferred<WorkflowRunGetResultV1>();
        detailActions.getRun.mockReturnValue(runGet.promise);
        detailActions.getInvocation.mockResolvedValue({ invocation: heldDetail });
        detailActions.listInvocations.mockResolvedValue({
            invocations: [root, held], invocationDetails: [heldDetail], parentRevision: run.revision,
        });
        getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, { kind: 'available', value: { title: 'Move database' } })]);
        routeState.invocationId = held.id;
        const screen = await renderScreen(createRunScreenElement());
        await act(async () => {});
        // Exact invocation read settled HTTP 200 before Run detail finished: must stay loading, never show a dead-end private-content notice.
        expect(screen.findByTestId('workflow-run-read-pending')).not.toBeNull();
        expect(screen.getTextContent()).not.toContain(t('workflows.contentUnavailable'));
        runGet.resolve(WorkflowRunGetResultV1Schema.parse({
            run, callerAccess: { canEdit: true }, definition, authoredDefinition: definition,
            acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null,
        }));
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowReviewCard)).toHaveLength(1));
        await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
        expect(screen.findByType(WorkflowReviewCard).props.disabled).toBe(false);
    });

    it('offers actionable recovery instead of a dead-end private-content notice when a deep-linked reviewCutover read is unconfirmed without progress', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', revision: 35, origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const held = createWorkflowInvocationIndexFixture({ id: '68f823e0-ed4c-44ac-af88-7b666c2873e8',
            parentRecordId: root.id, sequence: '23', contentRevision: '1', lifecycle: 'waiting_for_review' });
        const definition = createWorkflowDefinitionFixture({ defaults: {}, blocks: [{ kind: 'wait', id: 'reviewCutover',
            name: 'Accept the restore without its integrity check',
            document: { text: 'Choose Continue to go ahead without that check.', references: [], attachments: [] } }] });
        detailActions.getRun.mockResolvedValue(WorkflowRunGetResultV1Schema.parse({
            run, callerAccess: { canEdit: true }, definition, authoredDefinition: definition,
            acceptedContext: ACCEPTED_CONTEXT, checkpoint: null,
        }));
        detailActions.listInvocations.mockResolvedValue({
            invocations: [root], invocationDetails: [], parentRevision: run.revision,
        });
        // Stale parentRevision (34 < 35) rejected by settleExactInvocation with no progress in history.
        detailActions.getInvocation.mockResolvedValue({ invocation: {
            index: held, parentRevision: 34, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: held.id,
                invocationPath: { blockId: 'reviewCutover', scope: [] },
            }),
        } });
        getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, { kind: 'available', value: { title: 'Move database' } })]);
        routeState.invocationId = held.id;
        const screen = await renderScreen(createRunScreenElement());
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-read-problem')).not.toBeNull());
        expect(screen.findByTestId('workflow-run-read-retry')).not.toBeNull();
    });

    it.each([false, true])('FIX270 native workspace copy respects clipboard Action enabled=%s', async enabled => {
        Object.assign(Platform, { OS: 'ios' });
        Object.assign(platformViewport, { width: 390, height: 844 });
        routeState.invocationId = '44444444-4444-4444-8444-444444444444';
        const root = createWorkflowInvocationIndexFixture({ id: '22222222-2222-4222-8222-222222222222' });
        const step = createWorkflowInvocationIndexFixture({ id: routeState.invocationId, parentRecordId: root.id, sequence: '1' });
        const directory = '/Users/me/project/.worktrees/fix270';
        const invocation = { index: step, parentRevision: 1,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: step.attempt,
                logicalInvocationRecordId: step.id, invocationPath: { blockId: 'analyze', scope: [] },
                workspace: { descriptor: { machineId: 'machine-1', directory, checkoutRootPath: '/Users/me/project',
                    checkout: { kind: 'git_worktree', branchName: 'fix270' } } },
            }),
        };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root, step]);
        const state = getStorage().getState();
        if (!state.profileScope) throw new Error('Missing Account scope');
        state.applySettingsForScope(state.profileScope, { ...state.settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'clipboard.write': { enabled } } }),
        }, 2);
        const screen = await renderRunScreen({ invocations: [root, step], invocationDetails: [invocation] });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationProgress?.workspace?.descriptor?.directory).toBe(directory));
        await vi.waitFor(() => expect(screen.findAllByType(WorkflowInvocationDetail)).toHaveLength(1));
        const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
        await screen.pressByTestIdAsync('workflow-run-copy-workspace');
        await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(enabled ? 'common.copied' : 'common.error',
            enabled ? 'items.copiedToClipboard' : 'items.failedToCopyToClipboard', undefined));
        expect(clipboardWrite.mock.calls).toEqual(enabled ? [[directory]] : []);
        expect(alert).toHaveBeenCalledTimes(1);
    });

    it('shows the opened per-item wait hold Review in the Run hold card', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running', origin: { kind: 'direct' }, heldCount: 1,
            invocationAttentionRequired: true });
        const definition = createWorkflowDefinitionFixture({ defaults: {},
            inputs: [{ name: 'items', valueType: 'json', required: true }],
            blocks: [{ kind: 'loop', id: 'items', repetition: { kind: 'items', items: { kind: 'input', name: 'items' },
                execution: 'parallel', failurePolicy: 'collect_outcomes' }, body: [{ kind: 'wait', id: 'review',
                    document: { text: 'Review this item', references: [], attachments: [] }, result: { kind: 'text' } }] }],
        });
        const held = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            runId: run.id, parentRecordId: '33333333-3333-4333-8333-333333333333', lifecycle: 'waiting_for_review' });
        const invocation = { index: held, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: held.id,
            invocationPath: { blockId: 'review', scope: [{ kind: 'iteration', blockId: 'items', index: 1 }] },
            result: 'Item b result', resultContract: { kind: 'text' },
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        routerSpy.push.mockClear();
        const screen = await renderRunScreen({ run, definition, historyNextCursor: 'history-next',
            attentionInvocations: [held], invocationDetails: [invocation],
            acceptedContext: { ...ACCEPTED_CONTEXT, inputs: { items: ['a', 'b'] } } });
        await vi.waitFor(() => expect(screen.findHostByTestId('workflow-review-use')).not.toBeNull());
        // 4dd99c4935: a text Wait leads with its held result as the editable value it will continue with.
        expect(screen.root.findAll(node => node.props.value === 'Item b result')).not.toHaveLength(0);
        expect(routerSpy.push.mock.calls.some(([href]) => typeof href === 'string' && href.startsWith('/session/'))).toBe(false);
        expect(readContentProps()?.selectedInvocationId).toBe(held.id);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent && input.lifecycles)).toHaveLength(1);
    });

    it('keeps Use available while only another step of the Run moves on, and reads the review again when it changed itself', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running', origin: { kind: 'direct' }, heldCount: 1, invocationAttentionRequired: true });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', runId: run.id, sequence: '0', lifecycle: 'running' });
        const held = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', runId: run.id,
            parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_review', contentRevision: '1' });
        const review = (index: typeof held, parentRevision: number, result: string) => ({ index, parentRevision,
            progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0',
                logicalInvocationRecordId: held.id, invocationPath: { blockId: 'analyze', scope: [] }, result, resultContract: { kind: 'text' } }) });
        detailActions.getInvocation.mockResolvedValue({ invocation: review(held, run.revision, 'First result') });
        routeState.invocationId = held.id;
        const screen = await renderRunScreen({ run, invocations: [root, held], attentionInvocations: [held] });
        const use = () => screen.findHostByTestId('workflow-review-use');
        await vi.waitFor(() => expect(use()?.props.disabled ?? use()?.props['aria-disabled']).toBeFalsy());
        await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
        const read = createDeferred<unknown>();
        detailActions.getInvocation.mockReset();
        detailActions.getInvocation.mockReturnValue(read.promise);
        for (let tick = 1; tick <= 3; tick += 1) {
            const revision = run.revision + tick;
            await act(async () => {
                storeState.state.upsertWorkflowRunInvocation({ runId: run.id, parentRevision: revision, invocation: createWorkflowInvocationIndexFixture({
                    id: `55555555-5555-4555-8555-55555555555${tick}`, runId: run.id, parentRecordId: root.id, sequence: String(tick + 1), lifecycle: 'completed' }) });
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary({ ...run, revision })]);
            });
            expect(readContentProps()?.selectedContentUnavailable).toBe(false);
        }
        expect(detailActions.getInvocation).not.toHaveBeenCalled();

        const changed = { ...held, contentRevision: '2' };
        await act(async () => storeState.state.upsertWorkflowRunInvocation({ runId: run.id, invocation: changed, parentRevision: run.revision + 3 }));
        await vi.waitFor(() => expect(detailActions.getInvocation).toHaveBeenCalledTimes(1));
        expect(readContentProps()?.selectedContentUnavailable).toBe(true);
        await act(async () => read.resolve({ invocation: review(changed, run.revision + 3, 'Second result') }));
        await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
        expect(screen.findByType(WorkflowReviewCard).props.progress.result).toBe('Second result');
    });

    it('opens a collection hold at its exact invocation through the Run owner without acknowledging failure', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', failureUnseen: true, attentionRequired: true,
            finishedAt: '2026-10-23T10:00:00.000Z' });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0' });
        const held = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_approval' });
        detailActions.getInvocation.mockResolvedValue(permissionInvocationResponse({ index: held, requestIds: ['permission-1'] }));
        let open = false;
        const body = () => <AppPaneProvider><ModalProvider><CollectionRequestPeekBody
            request={{ kind: 'workflow_hold', serverId: servedHomeId, runId: run.id, invocationRecordId: held.id }}
            open={open} onDismiss={() => {}} renderState={() => null} />
        </ModalProvider></AppPaneProvider>;
        const screen = await renderRunScreen({ run, invocations: [root, held], wrap: body });
        expect(detailActions.getRun).not.toHaveBeenCalled();
        expect(detailActions.getInvocation).not.toHaveBeenCalled();
        open = true;
        await screen.update(body());
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(held.id));
        expect(detailActions.getInvocation).toHaveBeenCalledWith({ runId: run.id, invocationId: held.id }, expect.anything());
        expect(readContentProps()?.onRespondToRequest).toBeDefined();
        expect(detailActions.markFailureSeen).not.toHaveBeenCalled();
        open = false;
        await screen.update(body());
        expect(readContentProps()).toBeNull();
    });

    it.each(['owner', 'viewer', 'peek'] as const)('acknowledges only an actually opened owner detail (%s)', async audience => {
        const failedAt = '2026-10-23T10:00:00.000Z';
        const run = createWorkflowRunSummaryFixture({ state: 'failed', finishedAt: failedAt,
            failureUnseen: audience !== 'viewer', attentionRequired: audience !== 'viewer',
            ownerAccountId: audience === 'viewer' ? 'another-account' : 'account-a' });
        // Hold the response in flight: detail rendering must not await or fabricate a seen summary.
        detailActions.markFailureSeen.mockImplementation(() => new Promise(() => {}));
        if (audience === 'peek') Object.assign(platformViewport, { width: 1440, height: 900 });
        const screen = await renderRunScreen({ run,
            ...(audience === 'peek' ? { wrap: () => <AppPaneProvider><ModalProvider><LeadRunPeekHost
                home={servedHomeId} runId={run.id} visible /></ModalProvider></AppPaneProvider> } : {}) });
        try {
            if (audience === 'peek') await screen.pressByTestIdAsync('lead-open-workflow');
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('failed'));
            if (audience === 'owner') {
                await vi.waitFor(() => expect(detailActions.markFailureSeen).toHaveBeenCalledWith(
                    { runId: run.id, revision: run.revision, failedAt }, expect.anything()));
            } else expect(detailActions.markFailureSeen).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });
    it.each([false, true])('applies the failure receipt without a summary request (invocation attention: %s)', async invocationAttentionRequired => {
        const failedAt = '2026-10-23T10:00:00.000Z';
        const run = createWorkflowRunSummaryFixture({
            state: 'failed', finishedAt: failedAt, ownerAccountId: 'account-a',
            failureUnseen: true, attentionRequired: true, invocationAttentionRequired,
        });
        const scope = storeState.state.profileScope!;
        const windowId = workflowRunListWindowStoreKey('attention', scope);
        getStorage().getState().applyWorkflowRunListPage({ scope, windowId, runs: [run], nextCursor: null, mode: 'replace' });
        detailActions.markFailureSeen.mockResolvedValue({ runId: run.id, attentionSeenFailureAt: failedAt });
        const screen = await renderRunScreen({ run });
        await vi.waitFor(() => expect(getStorage().getState().workflowRunsById[workflowRunStoreKey(run.id)]?.summary).toMatchObject({
            attentionSeenFailureAt: failedAt, failureUnseen: false,
            attentionRequired: invocationAttentionRequired, invocationAttentionRequired,
        }));
        expect(detailActions.markFailureSeen).toHaveBeenCalledTimes(1);
        expect(detailActions.listRuns).not.toHaveBeenCalled();
        expect(getStorage().getState().workflowRunListWindows[windowId]?.runIds).toEqual(invocationAttentionRequired ? [run.id] : []);
        await screen.unmount();
    });

    it('settles an addressed Run read silently when navigation retires its Home binding', async () => {
        routeState.serverId = servedHomeId;
        let readSignal: AbortSignal | undefined;
        const pending = createDeferred<void>();
        const screen = await renderRunScreen({ wrap: element => {
            detailActions.getRun.mockImplementation(async (_runId: string, signal?: AbortSignal) => {
                readSignal = signal;
                pending.resolve();
                return await new Promise((_, reject) => {
                    if (signal?.aborted) reject(signal.reason);
                    else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
                });
            });
            return element;
        } });
        await pending.promise;
        await screen.unmount();
        expect(readSignal?.aborted).toBe(true);
    });

    it('reads and pauses a retained lead Home Run while another Home is active, including pane reactivation', async () => {
        const home = servedHomeId;
        const runId = routeState.runId;
        const { upsertServerProfileOnly } = await import('@/sync/domains/server/serverRuntime');
        const otherHome = await upsertServerProfileOnly({ serverUrl: 'https://other-run-home.test', name: 'Other Run Home' });
        const run = createWorkflowRunSummaryFixture({ state: 'running', availability: { pause: true, cancel: true } });
        detailActions.pauseRun.mockResolvedValue({ run: { ...run, state: 'pause_requested', revision: 2 }, intent: 'pause_requested' });
        // A colliding opaque id in the ambient Home must never arm this pane's controls.
        accountScopeHarness.switchTo({ serverId: otherHome.id, accountId: 'account-b' });
        storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary({ ...run, ownerAccountId: 'account-b', revision: 99 })]);
        Object.assign(platformViewport, { width: 1440, height: 900 });
        let visible = true;
        const pane = () => <AppPaneProvider><ModalProvider><LeadRunPeekHost home={home} runId={runId} visible={visible} /></ModalProvider></AppPaneProvider>;
        const screen = await renderRunScreen({ run, wrap: pane });
        try {
            await screen.pressByTestIdAsync('lead-open-workflow');
            await vi.waitFor(async () => {
                await act(async () => {});
                expect(readContentProps()?.run).toMatchObject({ id: runId, ownerAccountId: 'account-a', revision: 1 });
            });
            await act(async () => { visible = false; });
            await screen.update(pane());
            await act(async () => { visible = true; });
            await screen.update(pane());
            await vi.waitFor(async () => {
                await act(async () => {});
                expect(readContentProps()?.run.ownerAccountId).toBe('account-a');
            });
            await screen.pressByTestIdAsync('workflow-run-pause');
            await vi.waitFor(async () => {
                await act(async () => {});
                expect(readContentProps()?.run).toMatchObject({ ownerAccountId: 'account-a', revision: 2, state: 'pause_requested' });
            });
            expect(detailActions.pauseRun.mock.calls.map(([input]) => input)).toContainEqual({ runId, expectedRevision: 1 });
            expect(new Set(runStorageHomes)).toEqual(new Set(['https://server-a']));
            expect(storeState.state.workflowRunsById[workflowRunStoreKey(runId)]?.summary).toMatchObject({ ownerAccountId: 'account-b', revision: 99 });
        } finally { await screen.unmount(); }
    });

    it('opens a complete terminal history with one snapshot and one progress page', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const run = createWorkflowRunSummaryFixture({ state: 'succeeded', workflowCustodyState: 'settled', origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const index = createWorkflowInvocationIndexFixture({ runId: run.id, parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const invocation = { index, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: index.attempt,
            logicalInvocationRecordId: index.id, invocationPath: { blockId: 'analyze', scope: [] }, result: 'Ready',
        }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        keyInvocationReads([root, index]);
        await renderRunScreen({ run, invocations: [root, index], invocationDetails: [invocation],
            result: 'Ready', finalOutputInvocationId: index.id });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(index.id));
        await act(async () => {});
        expect(detailActions.getRun).toHaveBeenCalledTimes(1);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent === true)
            .map(([input]) => input.lifecycles ?? null)).toEqual([null]);
    });

    it.each(['succeeded', 'running'] as const)('opens a stale held summary as an exact %s Run without a content-bearing attention request', async state => {
        const run = createWorkflowRunSummaryFixture({ state, revision: 2, heldCount: 0,
            invocationAttentionRequired: false, ...(state === 'succeeded' ? { workflowCustodyState: 'settled' } : {}) });
        const stale = createWorkflowRunSummaryFixture({ ...run, state: 'running', revision: 1, heldCount: 1,
            attentionRequired: true, invocationAttentionRequired: true, workflowCustodyState: 'pending' });
        const exactRead = createDeferred<WorkflowRunGetResultV1>();
        await renderRunScreen({ run, invocationPageParentRevision: run.revision, wrap: element => {
            storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(stale)]);
            detailActions.getRun.mockReturnValue(exactRead.promise);
            return element;
        } });
        expect(readContentProps()?.run).toMatchObject({ revision: stale.revision, heldCount: 1 });

        await act(async () => {
            exactRead.resolve({ run, definition: DEFINITION, authoredDefinition: DEFINITION,
                acceptedContext: ACCEPTED_CONTEXT, checkpoint: null, callerAccess: { canEdit: true } });
        });
        await vi.waitFor(() => expect(readContentProps()?.invocationsLoaded).toBe(true));
        expect(readContentProps()?.run).toMatchObject({ state, revision: run.revision, heldCount: 0 });
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent === true)
            .map(([input]) => input.lifecycles ?? null)).toEqual([null]);
    });
    it('does not eagerly drain off-screen invocation pages for terminal Run usage and totals once loaded (R2-UI-3)', async () => {
        Object.assign(platformViewport, { width: 390, height: 900 });
        const run = createWorkflowRunSummaryFixture({ state: 'succeeded', workflowCustodyState: 'settled', origin: { kind: 'direct' } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const execution = (id: string, sequence: string, tokens: number) => {
            const index = createWorkflowInvocationIndexFixture({ id, runId: run.id, parentRecordId: root.id, sequence, lifecycle: 'completed' });
            return { index, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: index.attempt,
                logicalInvocationRecordId: id, invocationPath: { blockId: 'analyze', scope: [] },
                execution: { kind: 'detached_run', runId: 'usage-execution', localInputId: id, runtimeSelection: {} },
                usage: { inputTokens: tokens, outputTokens: 0 },
            }) };
        };
        const first = execution('88888888-8888-4888-8888-888888888888', '1', 100);
        const second = execution('99999999-9999-4999-8999-999999999999', '2', 50);
        await renderRunScreen({ run, invocations: [root, first.index], invocationDetails: [first],
            attentionInvocations: [], historyNextCursor: 'usage-tail', historyContinuation: async () => ({
                ...invocationPage([second.index]), invocationDetails: [second],
            }) });
        // Cost contract (R2-UI-3): opening a multi-page terminal Run must NOT eagerly fetch off-screen pages.
        expect(detailActions.getRun).toHaveBeenCalledTimes(1);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent === true && !input.lifecycles)
            .map(([input]) => input.cursor ?? null)).toEqual([null]);
        expect(readContentProps()?.run.state).toBe('succeeded');
        expect(readContentProps()?.usageLabel).toBeNull();

        // Once the user loads the remaining page, usage is accumulated from the already-loaded pages with 0 extra reads.
        await act(async () => { await readContentProps()?.onLoadMoreInvocations?.(); });
        await vi.waitFor(() => expect(readContentProps()?.usageLabel).toContain('150'));
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent === true && !input.lifecycles)
            .map(([input]) => input.cursor ?? null)).toEqual([null, 'usage-tail']);
    });
    it('W3U-02: displays pre-aggregated run.usageSummary on multi-page open with 0 extra usage-walk pages', async () => {
        Object.assign(platformViewport, { width: 390, height: 900 });
        const run = createWorkflowRunSummaryFixture({
            state: 'succeeded',
            workflowCustodyState: 'settled',
            origin: { kind: 'direct' },
            usageSummary: { inputTokens: 240, outputTokens: 60, costUsd: 0.12 },
        });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const first = createWorkflowInvocationIndexFixture({ id: '88888888-8888-4888-8888-888888888888', runId: run.id, parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const second = createWorkflowInvocationIndexFixture({ id: '99999999-9999-4999-8999-999999999999', runId: run.id, parentRecordId: root.id, sequence: '2', lifecycle: 'completed' });
        await renderRunScreen({
            run,
            invocations: [root, first],
            attentionInvocations: [],
            historyNextCursor: 'usage-tail',
            historyContinuation: async () => ({ ...invocationPage([second]), invocationDetails: [] }),
        });
        expect(detailActions.getRun).toHaveBeenCalledTimes(1);
        expect(readContentProps()?.usageLabel).toContain('300');
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.includeContent === true && !input.lifecycles)
            .map(([input]) => input.cursor ?? null)).toEqual([null]);
        expect(storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey(run.id)]?.history.nextCursor).toBe('usage-tail');
    });
    it('publishes paged occurrence timing for unselected rows through the shared fact owner', async () => {
        // A phone does not automatically open the terminal Run's final/last step.
        Object.assign(platformViewport, { width: 390, height: 900 });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const index = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, memberOrdinal: '0', sequence: '1', lifecycle: 'completed' });
        const progress: WorkflowInvocationGetResultV1['invocation']['progress'] = {
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: index.attempt,
            logicalInvocationRecordId: index.id, invocationPath: { blockId: 'analyze', scope: [] },
            timing: { startedAt: '2026-10-11T10:00:00.000Z', finishedAt: '2026-10-11T10:02:00.000Z' },
        };
        await renderRunScreen({ invocations: [root, index], invocationDetails: [{ index, progress, parentRevision: 1 }] });
        expect(readContentProps()?.selectedInvocationId).toBeNull();
        expect(readContentProps()?.invocationProgressById?.get(index.id)?.timing).toEqual(progress.timing);
        expect(storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey(index.runId)]?.factsById[index.id]?.opened?.progress.timing).toEqual(progress.timing);
        expect(detailActions.getInvocation).not.toHaveBeenCalled();
    });
    it.each([false, true])('publishes an off-page failed leaf cause through the real Action codec and opening selection (miswired: %s)', async (miswired) => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled' });
        const failed = createWorkflowInvocationIndexFixture({ lifecycle: 'failed', sequence: '90' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: failed.attempt,
            logicalInvocationRecordId: failed.id, invocationPath: { blockId: 'analyze', scope: [] },
            reason: { code: 'session_input_failed', message: 'Turn failed', runtimeIssueV1: {
                v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit', source: 'usage_limit', occurredAt: 100,
                sanitizedPreview: 'Usage limit reached',
                usageLimit: { v: 1, resetAtMs: 1_900_000_000_000, retryAfterMs: null, quotaScope: 'account', recoverability: 'wait' },
            } },
        });
        const screen = await renderRunScreen({ run, invocations: [], failedInvocation: failed,
            failedInvocationDetails: [{ index: miswired ? { ...failed, id: '88888888-8888-4888-8888-888888888888' } : failed,
                progress, parentRevision: run.revision }], historyNextCursor: 'more-history' });
        if (miswired) {
            expect(readContentProps()?.selectedInvocationId).toBeNull();
            expect(readContentProps()?.firstFailedInvocationResolution).toBe('error');
            expect(readContentProps()?.failurePresentation).toBeNull();
            expect(screen.getTextContent()).not.toContain('Usage limit reached');
            return;
        }
        expect(readContentProps()?.invocationProgressById?.get(failed.id)?.reason?.runtimeIssueV1).toEqual(progress.reason?.runtimeIssueV1);
        expect(readContentProps()?.failurePresentation).toMatchObject({ invocationId: failed.id,
            step: { name: expect.any(String), ordinal: '1' },
            recovery: { failureCause: { kind: 'reported_failure', message: 'Usage limit reached', runtimeIssue: progress.reason?.runtimeIssueV1 } } });
        expect(detailActions.getInvocation).toHaveBeenCalledWith({ runId: run.id, invocationId: failed.id }, expect.any(AbortSignal));
        expect(readContentProps()?.selectedInvocationId).toBe(failed.id);
        expect(screen.findAllByType(WorkflowInvocationDetail)[0]?.props.recovery).toBe(readContentProps()?.failurePresentation?.recovery);
    });
    it('opens Debug in editor from a readable saved Team Run failure', async () => {
        const definitionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled',
            sourceArtifactId: definitionId, visibleTeamId: 'team-readable' });
        const failed = createWorkflowInvocationIndexFixture({ runId: run.id, lifecycle: 'failed', sequence: '1' });
        const screen = await renderRunScreen({ run, failedInvocation: failed, canEdit: false,
            failedInvocationDetails: [{ index: failed, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: failed.attempt,
                logicalInvocationRecordId: failed.id, invocationPath: { blockId: 'analyze', scope: [] },
                reason: { code: 'session_input_failed', message: 'Turn failed' },
            }) }] });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(failed.id));
        await act(async () => readContentProps()?.onDebugInEditor?.());
        expect(routerSpy.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/workflows/[id]',
            params: expect.objectContaining({ id: definitionId, debugRunSeedId: expect.any(String) }) }));
        await screen.unmount();
    });
    it('opens the exact off-page failed step in the editor when History requests it on a phone', async () => {
        Object.assign(platformViewport, { width: 390, height: 844 });
        const definitionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled', sourceArtifactId: definitionId });
        const failed = createWorkflowInvocationIndexFixture({ runId: run.id, lifecycle: 'failed', sequence: '90' });
        const fromOccurrencePath = { blockId: 'analyze', scope: [] };
        const replace = vi.fn();
        routeState.editFailedStep = '1';
        try {
            await renderRunScreen({ run, invocations: [], historyNextCursor: 'more-history', failedInvocation: failed,
                failedInvocationDetails: [{ index: failed, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: failed.attempt,
                    logicalInvocationRecordId: failed.id, invocationPath: fromOccurrencePath,
                }) }], wrap: body => <DestinationInstanceHost tabId="history-edit-step"
                    ref={{ kind: 'workflowRun', params: { runId: run.id, editFailedStep: '1' } }}
                    pathname={`/workflows/runs/${run.id}`} focused visible phone navigation={{ ...routerSpy, replace, canGoBack: () => true }}>
                    {body}
                </DestinationInstanceHost> });
            await vi.waitFor(() => expect(readContentProps()?.firstFailedInvocationId).toBe(failed.id), { timeout: 10_000 });
            expect(replace).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/workflows/[id]',
                params: expect.objectContaining({ id: definitionId, debugRunSeedId: expect.any(String) }) }));
            const route = replace.mock.calls[0]?.[0] as { params: { debugRunSeedId: string } };
            const { readWorkflowDebugRunSeed } = await import('@/sync/domains/workflows/workflowDebugRunSeed');
            expect(readWorkflowDebugRunSeed(route.params.debugRunSeedId, storeState.state.profileScope)).toMatchObject({
                sourceRunId: run.id, sourceAttemptId: failed.id, fromOccurrencePath,
            });
            expect(detailActions.getInvocation).toHaveBeenCalledExactlyOnceWith({ runId: run.id, invocationId: failed.id }, expect.any(AbortSignal));
        } finally {
            delete routeState.editFailedStep;
        }
    });
    it('keeps Debug in editor off the failed Run root, which has no authored step', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled',
            sourceArtifactId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
        const root = createWorkflowInvocationIndexFixture({ runId: run.id, lifecycle: 'failed', parentRecordId: null });
        const screen = await renderRunScreen({ run, invocations: [root], failedInvocation: root });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(root.id));
        expect(screen.findByTestId('workflow-run-recovery-debug-in-editor')).toBeNull();
        await screen.unmount();
    });
    it('names the frozen child step in Debug even when the parent reuses its Block ID', async () => {
        const definitionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        const workflowRef = 'builtin:child-review';
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled', sourceArtifactId: definitionId });
        const definition = createWorkflowDefinitionFixture({
            blocks: [{ ...DEFINITION.blocks[0]!, name: 'Parent review' },
                { kind: 'workflow', id: 'child-call', workflowRef, input: {} }],
        });
        const child = createWorkflowDefinitionFixture({ blocks: [{ ...DEFINITION.blocks[0]!, name: 'Child review' }] });
        const admitted = await materializeWorkflowAcceptedSnapshotV1({
            definition,
            admission: { kind: 'user' },
            ingressContext: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
            effects: { resolveTargetAvailability: async () => true,
                readWorkflowDefinition: async () => ({ definition: child, sourceKey: workflowRef, version: 1 }) },
            context: { ...ACCEPTED_CONTEXT, authorization: { principal: { kind: 'host' } } },
        });
        if (!admitted.ok) throw new Error(`Nested Run fixture admission failed: ${JSON.stringify(admitted.error)}`);
        const failed = createWorkflowInvocationIndexFixture({ runId: run.id, lifecycle: 'failed', sequence: '1' });
        const fromOccurrencePath = { blockId: 'analyze', scope: [{ kind: 'workflow', blockId: 'child-call' }] };
        const screen = await renderRunScreen({ run, acceptedSnapshot: admitted.snapshot, failedInvocation: failed,
            failedInvocationDetails: [{ index: failed, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: failed.attempt,
                logicalInvocationRecordId: failed.id, invocationPath: fromOccurrencePath,
            }) }] });
        try {
            await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(failed.id));
            const debug = requireDefined(readContentProps()?.onDebugInEditor, 'Expected Debug for the failed child step');
            await act(async () => debug());
            const route = routerSpy.push.mock.calls.at(-1)?.[0] as { params?: { debugRunSeedId?: string } } | undefined;
            const { readWorkflowDebugRunSeed } = await import('@/sync/domains/workflows/workflowDebugRunSeed');
            const seedId = requireDefined(route?.params?.debugRunSeedId, 'Debug must open the saved Workflow with its Run seed');
            expect(readWorkflowDebugRunSeed(seedId, storeState.state.profileScope)).toMatchObject({
                fromOccurrencePath, sourceAttemptId: failed.id, stepLabel: 'Child review',
            });
        } finally {
            await screen.unmount();
        }
    });
    it('opens the exact detached execution inspector rather than an unclaimed destination', async () => {
        const screen = await renderSelectedPermissionRequests();
        await act(async () => { await readContentProps()?.onOpenExecutionRun?.('exec-exact'); });
        const details = screen.findAllByType(SessionExecutionRunDetailsView);
        expect(details).toHaveLength(1);
        expect(details[0]?.props).toMatchObject({ sessionId: null, serverId: storeState.state.profileScope!.serverId,
            workspace: { machineId: 'machine-1' }, runId: 'exec-exact' });
        expect(routerSpy.push.mock.calls.some(([href]) => String(href).startsWith('/runs?'))).toBe(false);
        await act(async () => readContentProps()?.onOpenSession?.('session-exact'));
        expect(routerSpy.push).toHaveBeenCalledWith(`/session/session-exact?serverId=${storeState.state.profileScope!.serverId}`);
        await screen.unmount();
    });

    it('opens interrupted root attention with its stored cause and an eligible structural retry', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'interrupted', workflowCustodyState: 'pending' });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333',
            parentRecordId: null, lifecycle: 'needs_attention' });
        const completed = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, sequence: '1', lifecycle: 'completed' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'root',
            attempt: root.attempt, logicalInvocationRecordId: root.id, invocationPath: { blockId: '$root', scope: [] },
            reason: { code: 'storage_unavailable', message: 'Workflow storage is temporarily unavailable.',
                failureCause: { phase: 'workflow.storage.invocations.admit', errorClass: 'Error', errorCode: 'database_transaction_timeout', httpStatus: 503 } } });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: root, progress, parentRevision: run.revision } });
        keyInvocationReads([root, completed]);
        detailActions.retryInvocation.mockResolvedValue({ run: { ...run, state: 'running' }, invocation: root, disposition: 'accepted' });
        const screen = await renderRunScreen({ run, invocations: [root, completed], attentionInvocations: [root],
            invocationDetails: [{ index: root, progress, parentRevision: run.revision }] });
        await act(async () => {});
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationRecoveryAvailability?.retry).toMatchObject({ kind: 'available' }));
        expect(readContentProps()?.failurePresentation).toMatchObject({ invocationId: root.id, step: null,
            recovery: { failureCause: { kind: 'reported_failure', code: 'storage_unavailable' }, canRetry: true } });
        expect(readContentProps()?.selectedInvocationId).toBe(root.id);
        expect(readContentProps()?.onRetry).toBeTypeOf('function');
        expect(readContentProps()?.onRetrySameConversation).toBeUndefined();
        expect(screen.findAllByType(WorkflowInvocationDetail)[0]?.props.recovery.canRetry).toBe(true);
        await act(async () => requireDefined(readContentProps()?.onRetry, 'Expected the root Retry handler')());
        await act(async () => {});
        expect(detailActions.retryInvocation).toHaveBeenCalledWith(expect.objectContaining({ invocation: { recordId: root.id },
            causalInvocationIds: [root.id], conversation: 'fresh_agent', input: { kind: 'original' } }));
        await screen.unmount();
    });
    it('opens the failed leaf when failure discovery first finds its structural root', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled' });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const leaf = createWorkflowInvocationIndexFixture({ lifecycle: 'failed', parentRecordId: root.id, sequence: '1' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step',
            attempt: leaf.attempt, logicalInvocationRecordId: leaf.id, invocationPath: { blockId: 'analyze', scope: [] },
            reason: { code: 'step_failed', message: 'The review could not finish.' } });
        const screen = await renderRunScreen({ run, invocations: [root, leaf], failedInvocation: root,
            invocationDetails: [{ index: leaf, progress, parentRevision: run.revision }] });
        expect(readContentProps()?.failurePresentation).toMatchObject({ invocationId: leaf.id, step: { ordinal: '1' },
            recovery: { failureCause: { kind: 'reported_failure', message: 'The review could not finish.' } } });
        expect(readContentProps()?.selectedInvocationId).toBe(leaf.id);
    });
    it.each(['recorded', 'absent', 'miswired'] as const)('keeps R5 failure facts through stored producer → page → opening selection (%s)', async evidence => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled',
            finishedAt: '2026-10-19T04:58:00.000Z' });
        const failed = createWorkflowInvocationIndexFixture({ lifecycle: 'failed', createdAt: '2026-10-19T03:42:00.000Z',
            updatedAt: run.finishedAt! });
        const machine = storeState.state.machines[run.machineId!]!;
        getStorage().setState({ machines: { [machine.id]: { ...machine, active: false,
            activeAt: Date.parse('2026-10-19T10:28:00.000Z') } } });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'root',
            attempt: failed.attempt, logicalInvocationRecordId: failed.id, invocationPath: { blockId: '$root', scope: [] },
            timing: { startedAt: failed.createdAt, finishedAt: run.finishedAt },
            ...(evidence === 'absent' ? {} : { reason: { code: 'plugin_failed', message: 'Review process exited with an error' } }),
        });
        const screen = await renderRunScreen({ run, invocations: [], failedInvocation: failed, failedInvocationDetails: [{
            index: evidence === 'miswired' ? { ...failed, id: '88888888-8888-4888-8888-888888888888' } : failed,
            progress, parentRevision: run.revision,
        }] });
        if (evidence === 'miswired') {
            expect(readContentProps()?.failurePresentation).toBeNull();
            expect(screen.getTextContent()).not.toContain('Review process exited with an error');
            return;
        }
        const cause = evidence === 'absent' ? { kind: 'cause_not_recorded' }
            : { kind: 'reported_failure', code: 'plugin_failed', message: 'Review process exited with an error' };
        expect(readContentProps()?.failurePresentation?.recovery.failureCause).toMatchObject(cause);
        expect(screen.getTextContent()).not.toContain('Lost contact');
        expect(readContentProps()?.selectedInvocationId).toBe(failed.id);
        const inspector = screen.findAllByType(WorkflowInvocationDetail)[0];
        expect(inspector?.props.recovery).toBe(readContentProps()?.failurePresentation?.recovery);
        expect(inspector?.props.recovery.failureCause).toMatchObject(cause);
        expect(screen.getTextContent()).not.toContain('Lost contact');
    });
    it('opens the Run on Map and closes a query-selected step back to that exact Run', async () => {
        Object.assign(platformViewport, { width: 390, height: 844 });
        const replace = vi.fn();
        routeState.invocationId = '44444444-4444-4444-8444-444444444444';
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', parentRecordId: root.id });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: step, parentRevision: 1,
            progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'analyze', scope: [] },
                attempt: '0', logicalInvocationRecordId: step.id, blockKind: 'step' } } });
        const screen = await renderRunScreen({ invocations: [root, step], wrap: screen => <DestinationInstanceHost tabId="hold-tab"
            ref={{ kind: 'workflowRun', params: { runId: '11111111-1111-4111-8111-111111111111', invocationId: '44444444-4444-4444-8444-444444444444' } }}
            pathname="/workflows/runs/11111111-1111-4111-8111-111111111111" focused visible phone navigation={{ ...routerSpy, replace, canGoBack: () => false }}>
            {screen}
        </DestinationInstanceHost> });
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(screen.findByTestId('workflow-run-selected-header.close')).not.toBeNull();
        });
        await screen.pressByTestIdAsync('workflow-run-selected-header.close');
        expect(replace).toHaveBeenCalledWith('/workflows/runs/11111111-1111-4111-8111-111111111111');
        expect(readContentProps()?.view).toBe('flow');
    });

    it('uses the exact Run as the phone step header close fallback', async () => {
        Object.assign(platformViewport, { width: 390, height: 844 });
        const replace = vi.fn();
        routeState.invocationId = '44444444-4444-4444-8444-444444444444';
        const screen = await renderRunScreen({ wrap: body => <DestinationInstanceHost tabId="hold-tab"
            ref={{ kind: 'workflowRun', params: { runId: '11111111-1111-4111-8111-111111111111', invocationId: '44444444-4444-4444-8444-444444444444' } }}
            pathname="/workflows/runs/11111111-1111-4111-8111-111111111111" focused visible phone navigation={{ ...routerSpy, replace, canGoBack: () => false }}>
            {body}
        </DestinationInstanceHost> });
        await screen.pressByTestIdAsync('workflow-run-selected-header.close');
        expect(replace).toHaveBeenCalledWith('/workflows/runs/11111111-1111-4111-8111-111111111111');
    });

    it('has no Back beside the visible Workflows column, which already lists the Runs (as the editor)', async () => {
        const { AppShellColumnContext } = await import('@/components/navigation/shell/appRail/appShellColumnContext');
        const screen = await renderRunScreen({
            getRunFailure: new WorkflowActionError({ message: 'Workflow Run not found', rawCode: 'run_not_found' }),
            wrap: body => <AppShellColumnContext.Provider value={{ present: true, columnVisible: true }}>
                <DestinationInstanceHost tabId="run-tab"
                    ref={{ kind: 'workflowRun', params: { runId: '11111111-1111-4111-8111-111111111111' } }}
                    pathname="/workflows/runs/11111111-1111-4111-8111-111111111111" focused visible
                    navigation={{ ...routerSpy, replace: vi.fn(), canGoBack: () => true }}>
                    {body}
                </DestinationInstanceHost>
            </AppShellColumnContext.Provider>,
        });
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(screen.findByTestId('workflow-run-load-failed')).not.toBeNull();
        });
        expect(screen.findByTestId('workflow-run-back')).toBeNull();
    });

    it('names the computer a missing Agent belongs on and offers setup there while the person manages it', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled' });
        const automationId = '66666666-6666-4666-8666-666666666666';
        const envelope = JSON.stringify(sealAutomationRunFailureDetailStoredEnvelopeV1({ mode: 'plain',
            correspondence: { automationId, runId: run.id }, detail: 'The selected Agent is not installed.',
            failureCause: { phase: 'workflow.trigger_admission', errorClass: 'Error', errorCode: 'target_unavailable', httpStatus: null,
                diagnostic: { reason: 'agent_not_installed', agentId: 'opencode' } } }));
        const screen = await renderRunScreen({ run, getRunFailure: new WorkflowActionError({ message: 'target_unavailable', rawCode: 'target_unavailable',
            rawDetails: { error: 'target_unavailable', preExecutionFailure: { automationId, envelope } } }) });
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('machineAgents.blockNotInstalled'));
        const setUp = screen.tree.root.findAll(node => node.props.accessibilityLabel === 'machineAgents.setUp' && typeof node.props.onPress === 'function')[0];
        await act(async () => { setUp!.props.onPress(); });
        expect(JSON.stringify(routerSpy.push.mock.calls.at(-1))).toContain('agents');
        const machine = storeState.state.machines[run.machineId!]!;
        await act(async () => getStorage().getState().applyMachines([{ ...machine, access: { ...machine.access!, role: 'use' } }],
            true, { sourceServerId: servedHomeId, sourceAccountId: 'account-a' }));
        await vi.waitFor(() => expect(screen.getTextContent()).not.toContain('machineAgents.setUp'));
        expect(screen.getTextContent()).toContain('machineAgents.blockNotInstalled');
    });

    it.each([
        ['the reason Home stored for a Run that ended before it started', null, false],
        ['the same refusal of a Run whose content exists', { kind: 'unavailable', reason: 'content_unavailable' }, true],
    ] as const)('shows why, and offers Retry only when it can help: %s', async (_case, metadata, retry) => {
        const automationId = '66666666-6666-4666-8666-666666666666';
        const run = createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled',
            errorCode: 'target_unavailable', origin: { kind: 'automation', automationId } });
        const envelope = JSON.stringify(sealAutomationRunFailureDetailStoredEnvelopeV1({ mode: 'plain',
            correspondence: { automationId, runId: run.id }, detail: 'The computer could not be checked.',
            failureCause: { phase: 'workflow.trigger_admission', errorClass: 'Error', errorCode: 'target_unavailable', httpStatus: null,
                diagnostic: { reason: 'machine_check_failed' } } }));
        await renderRunScreen({ run, getRunFailure: new WorkflowActionError({ message: 'target_unavailable', rawCode: 'target_unavailable',
            rawDetails: { error: 'target_unavailable', preExecutionFailure: { automationId, envelope } } }),
        wrap: element => {
            detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {},
                ...(metadata === null ? { runIdsWithoutContent: [run.id] } : {}) });
            getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, metadata)]);
            return element;
        } });
        await vi.waitFor(() => expect(readContentProps()?.errorLabel).toBe('workflows.problem.preExecution.machineCheckFailed'));
        expect(readContentProps()?.onReload !== undefined).toBe(retry);
    });

    it('keeps Back in the phone header when the Run no longer exists, even with no history to go back to', async () => {
        Object.assign(platformViewport, { width: 390, height: 844 });
        const screen = await renderRunScreen({
            getRunFailure: new WorkflowActionError({ message: 'Workflow Run not found', rawCode: 'run_not_found' }),
            wrap: body => <DestinationInstanceHost tabId="hold-tab"
                ref={{ kind: 'workflowRun', params: { runId: '11111111-1111-4111-8111-111111111111' } }}
                pathname="/workflows/runs/11111111-1111-4111-8111-111111111111" focused visible phone
                navigation={{ ...routerSpy, replace: vi.fn(), canGoBack: () => false }}>
                {body}
            </DestinationInstanceHost>,
        });
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(screen.findByTestId('workflow-run-load-failed')).not.toBeNull();
        });
        expect(screen.findByTestId('workflow-run-back')).not.toBeNull();
        // The bar already names the page "Run": the body does not say it a second time.
        expect(screen.findHostByTestId('workflow-run-state-header')).toBeNull();
    });

    it('admits an accepted repeat with frozen child and role after their live sources change or disappear', async () => {
        const originalId = '11111111-1111-4111-8111-111111111111';
        const childRef = '22222222-2222-4222-8222-222222222222';
        routeState.runId = originalId;
        const roleId = 'accepted_reviewer';
        const acceptedRole: RoleArtifactV1 = {
            name: 'Accepted reviewer', instructions: roleInstructionsFromTextV1('Review without modifying files'),
            engine: { agentTargetKey: 'agent:happier.agent.test/test' }, runsAs: { kind: 'session' },
            workspaceWrites: 'deny', secondOpinion: 'off', enabled: true,
        };
        let liveRoles: Readonly<Record<string, RoleArtifactV1>> = { [roleId]: acceptedRole };
        const child = createWorkflowDefinitionFixture({ defaults: { roleId: roleId } });
        let liveChild: typeof child | null = child;
        const definition = createWorkflowDefinitionFixture({ blocks: [
            { kind: 'workflow', id: 'nested', workflowRef: childRef, input: {} },
        ] });
        const stored = new Map<string, { run: ReturnType<typeof createWorkflowRunSummaryFixture>; acceptedEnvelope: string }>();
        // Only persistent storage, workspace/Agent availability and mutable source reads
        // are host boundaries; opening, replay, role resolution and admission stay real.
        const owner = createWorkflowAccountRunActionOwner({
            resolveAccountId: async () => 'account-a',
            resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
            normalizeAbsolutePath: (directory) => directory.startsWith('/') ? directory : null,
            randomBytes: () => { throw new Error('plain_account_needs_no_keys'); },
            definitions: { get: async () => { throw new Error('inline_root_has_no_saved_source'); } },
            prepareWorkspace: async () => ({ ok: true, workspaceTarget: ACCEPTED_CONTEXT.workspaceTarget }),
            resolveMaterializationContext: async () => ({ roleSelection: { settingsRoles: liveRoles }, effects: {
                readWorkflowDefinition: async () => liveChild === null ? null : { definition: liveChild, sourceKey: childRef },
                resolveTargetAvailability: async () => true,
            } }),
            storage: { execute: async (operation) => {
                const id = String(operation.runId);
                if (operation.operation === 'get') {
                    const entry = stored.get(id);
                    if (!entry) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
                    return { ...entry, checkpointEnvelope: null, resultEnvelope: null,
                        keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse({
                            runId: id, ownerAccountId: 'account-a', visibleTeamId: null, encryptionMode: 'plain', access: 'owner',
                            ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
                            dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [],
                        }) };
                }
                if (operation.operation === 'admit') {
                    const run = createWorkflowRunSummaryFixture({ id, ownerAccountId: 'account-a', state: 'queued', origin: { kind: 'direct' } });
                    stored.set(id, { run, acceptedEnvelope: String(operation.acceptedEnvelope) });
                    return { kind: 'created', run };
                }
                if (operation.operation === 'invocations.list') return { invocations: [] };
                throw new Error(`unexpected_storage_operation:${operation.operation}`);
            } },
        });
        const context = { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
            externalActionTarget: { kind: 'machine' as const, machineId: 'machine-1',
                project: { machineId: 'machine-1', directory: '/Users/me/project' } } };
        await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
            runId: originalId, source: { kind: 'inline', definition },
        }), context });
        const original = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId: originalId }, context }));
        expect(original.acceptedContext.materializedLeaves).toEqual(expect.arrayContaining([
            expect.objectContaining({ sourceKey: childRef, role: expect.objectContaining({ instructions: acceptedRole.instructions, workspaceWrites: 'deny' }) }),
        ]));
        storedRunAcceptedEnvelopes.set(originalId, requireDefined(stored.get(originalId), 'Expected saved admission').acceptedEnvelope);

        for (const sourceState of ['changed', 'deleted'] as const) {
            liveChild = sourceState === 'changed' ? createWorkflowDefinitionFixture({ blocks: [{ ...child.blocks[0], id: 'replacement' }] }) : null;
            liveRoles = sourceState === 'changed' ? { [roleId]: { ...acceptedRole, instructions: roleInstructionsFromTextV1('New instructions'), workspaceWrites: 'allow' } } : {};
            startResponse.mockImplementation(async (input: unknown) => owner.execute({ actionId: 'workflow.run.start',
                input: WorkflowRunStartRequestV1Schema.parse(input), context }));
            const screen = await renderRunScreen({ run: { ...original.run, state: 'succeeded', workflowCustodyState: 'settled' } });
            const startsBeforeRepeat = runStartCalls().length;
            await screen.pressByTestIdAsync('workflow-run-run-again');
            expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            expect(runStartCalls()).toHaveLength(startsBeforeRepeat + 1);
            const request = WorkflowRunStartRequestV1Schema.parse(runStartCalls().at(-1)?.[1]);
            expect(request.source).toMatchObject({ kind: 'inline', replay: { runId: originalId } });
            const repeat = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId: request.runId }, context }));
            expect(repeat.acceptedContext.frozenChildren).toEqual(original.acceptedContext.frozenChildren);
            expect(repeat.acceptedContext.materializedLeaves).toEqual(original.acceptedContext.materializedLeaves);
            expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/runs/${request.runId}?serverId=${encodeURIComponent(storeState.state.profileScope!.serverId)}`);
            await screen.unmount();
        }
    });

    it('carries frozen participant inputs from stored admission into the real Steps composer', async () => {
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'completed' });
        const step = createWorkflowInvocationIndexFixture({ parentRecordId: root.id, lifecycle: 'completed' });
        const definition = createWorkflowDefinitionFixture({ defaults: {},
            inputs: [{ name: 'reviewer', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } }],
            blocks: [{ kind: 'step', id: 'analyze', document: { text: 'Review', references: [], attachments: [] },
                input: [], result: { kind: 'text' }, execution: { participant: { kind: 'input', name: 'reviewer' } } }] });
        const inputs = { reviewer: { kind: 'model', launch: {
            executionTarget: { serverId: servedHomeId, machineId: 'machine-1' },
            directory: { kind: 'path', path: '/Users/me/project' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey: 'agent:happier.agent.codex/codex',
                providerConnectionId: null, modelId: 'accepted-review-model' } },
        } } };
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step',
            attempt: step.attempt, logicalInvocationRecordId: step.id, invocationPath: { blockId: 'analyze', scope: [] },
            execution: { kind: 'session', sessionId: 'created-reviewer', localInputId: 'review-input' } });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: step, parentRevision: 1, progress } });
        const admitted = await materializeWorkflowAcceptedSnapshotV1({ definition, admission: { kind: 'user' },
            context: { ...ACCEPTED_CONTEXT, inputs, executionTarget: { kind: 'session' },
                authorization: { principal: { kind: 'host' } } }, effects: { resolveTargetAvailability: async () => true } });
        if (!admitted.ok) throw new Error(`Participant admission refused: ${JSON.stringify(admitted.error)}`);
        const screen = await renderRunScreen({ acceptedSnapshot: admitted.snapshot, invocations: [root, step],
            invocationDetails: [{ index: root, parentRevision: 1, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'root', attempt: root.attempt,
                logicalInvocationRecordId: root.id, invocationPath: { blockId: '$root', scope: [] },
            }) }, { index: step, parentRevision: 1, progress }] });
        if (!readContentProps()?.inputs) throw new Error(`Run surface did not open its accepted input: ${screen.getTextContent()}`);
        expect(readContentProps()?.inputs).toEqual(inputs);
        await act(async () => readContentProps()?.onChangeView('steps'));
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const composer = screen.findByTestId('workflow-run-steps-step-analyze-prompt')!.findByType(AgentInput);
        expect(composer.props.agentType).toBe('codex');
        expect(composer.props.modelMode).toBe('accepted-review-model');
    });

    it('names cold participant occurrences through stored admission and refuses a misbound input', async () => {
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'completed' });
        const loop = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', parentRecordId: root.id, memberOrdinal: '0', sequence: '1', lifecycle: 'completed' });
        const frame = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555', parentRecordId: loop.id, memberOrdinal: '1', sequence: '2', lifecycle: 'completed' });
        const leaf = createWorkflowInvocationIndexFixture({ id: '66666666-6666-4666-8666-666666666666', parentRecordId: frame.id, memberOrdinal: '0', sequence: '3', lifecycle: 'completed' });
        const definition = createWorkflowDefinitionFixture({ defaults: {},
            inputs: [{ name: 'participants', valueType: 'json', multiple: true, required: true, inputType: { hostType: 'agentParticipant' } }],
            blocks: [{ kind: 'loop', id: 'opinions', repetition: { kind: 'items', items: { kind: 'input', name: 'participants' }, execution: 'parallel', failurePolicy: 'collect_outcomes' },
                body: [{ kind: 'step', id: 'answer', document: { text: 'Answer', references: [], attachments: [] }, input: [], result: { kind: 'text' },
                    execution: { participant: { kind: 'item', field: 'value' } } }] }] });
        const inputs = { participants: ['Alex', 'Bea'].map(title => ({ kind: 'model', launch: { title,
            executionTarget: { serverId: servedHomeId, machineId: 'machine-1' },
            directory: { kind: 'path', path: '/Users/me/project' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'external.agent', localId: 'reviewer' } },
        } })) };
        const admitted = await materializeWorkflowAcceptedSnapshotV1({ definition, admission: { kind: 'user' },
            context: { ...ACCEPTED_CONTEXT, inputs, executionTarget: { kind: 'session' }, authorization: { principal: { kind: 'host' } } },
            effects: { resolveTargetAvailability: async () => true } });
        if (!admitted.ok) throw new Error('Participant admission was refused');
        const invocationDetails = [root, loop, frame, leaf].map(index => ({ index, parentRevision: 1,
            progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
                blockKind: index === root ? 'root' : index === leaf ? 'step' : 'loop',
                attempt: index.attempt, logicalInvocationRecordId: index.id,
                invocationPath: { blockId: index === root ? '$root' : index === leaf ? 'answer' : 'opinions',
                    scope: index === frame || index === leaf ? [{ kind: 'iteration', blockId: 'opinions', index: 1 }] : [] },
                ...(index === frame ? { frame: { ownerBlockId: 'opinions', source: { kind: 'item', index: '1' } } } : {}),
            }) }));
        await renderRunScreen({ acceptedSnapshot: admitted.snapshot, invocations: [root, loop, frame, leaf], invocationDetails });
        expect(readContentProps()?.invocationStructure?.get(leaf.id)?.occurrence).toEqual([
            { kind: 'item', blockId: 'opinions', index: 1, displayLabel: 'Bea' },
        ]);
        // The same admitted producer output with the consumer's input wire removed cannot invent a participant.
        expect(projectWorkflowInvocationStructure({ definition: admitted.snapshot.definition,
            materializedLeaves: admitted.snapshot.materializedLeaves, invocations: [root, loop, frame, leaf], inputs: {},
            progressByInvocationId: new Map(invocationDetails.map(detail => [detail.index.id, detail.progress])),
        }).get(leaf.id)?.occurrence).toEqual([{ kind: 'item', blockId: 'opinions', index: 1 }]);
    });

    it('FIX249 opens exact caller invitation and removes its row after settlement', async () => {
        const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running',
            workflowCustodyState: 'pending', origin: { kind: 'direct' } });
        const scope = getStorage().getState().profileScope;
        if (!scope) throw new Error('Expected scope');
        const own = createWorkflowPublicationApprovalArtifact({ id: 'own-invitation', runId: run.id, scope, requestKind: 'invitation' });
        const other = createWorkflowPublicationApprovalArtifact({ id: 'other-invitation', runId: 'other-run', scope, requestKind: 'invitation' });
        const foreign = createWorkflowPublicationApprovalArtifact({ id: 'foreign-invitation', runId: run.id,
            scope: { ...scope, serverId: 'foreign-home' }, requestKind: 'invitation' });
        for (const artifact of [own, other, foreign]) approvalArtifacts.replaceStoredRow(createPlainArtifactHttpFixture(artifact, scope.accountId));
        getStorage().setState({ isDataReady: true, artifacts: {} });
        const screen = await renderRunScreen({ run });
        const href = buildApprovalHref(own.id, scope.serverId, createWorkflowRunRoute(run.id, scope.serverId));
        await vi.waitFor(() => expect(readContentProps()?.publicationRequests).toEqual([{ artifactId: own.id, href }]));
        routerSpy.push.mockClear();
        await screen.pressByTestIdAsync(`workflow-run-publication-request-${own.id}.open`);
        expect(routerSpy.push).toHaveBeenCalledWith(href);
        const request = ApprovalRequestV2Schema.parse({ ...JSON.parse(own.body!), status: 'rejected',
            decision: { kind: 'reject', decidedAtMs: 2 }, updatedAtMs: 2 });
        const settled = { ...own, headerVersion: 2, bodyVersion: 2,
            header: buildApprovalRequestArtifactHeaderV1(request), body: JSON.stringify(request) };
        approvalArtifacts.replaceStoredRow(createPlainArtifactHttpFixture(settled, scope.accountId));
        await act(async () => getStorage().getState().updateArtifact(settled));
        expect(readContentProps()?.publicationRequests).toEqual([]);
        expect(screen.findByTestId(`workflow-run-publication-request-${own.id}`)).toBeNull();
    });

    // Owner 12-14: a waiting Run says why it asks, beside the request, for a built-in and a plugin Action alike.
    it.each(['invitation', 'external'] as const)('says on the Run why a request from a trigger that asks first asks, and opens its trigger (%s)', async requestKind => {
        const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running', workflowCustodyState: 'pending',
            origin: { kind: 'automation', automationId: 'automation-1', cause: { kind: 'conversation', triggerId: AutomationTriggerIdSchema.parse('trigger-1'),
                occurrenceKey: AutomationOccurrenceKeyV1Schema.parse('0IOh28L_w40UwLLSnTFvsxJ3cCYhzcMw5wtLlTiupfs'), occurredAt: 1_800_000_000_000 } } });
        const scope = getStorage().getState().profileScope;
        if (!scope) throw new Error('Expected scope');
        const own = createWorkflowPublicationApprovalArtifact({ id: 'own-outside', runId: run.id, scope, requestKind,
            approvalProfileSource: 'trigger', approvalProfileId: 'builtin:external_restricted' });
        approvalArtifacts.replaceStoredRow(createPlainArtifactHttpFixture(own, scope.accountId));
        getStorage().setState({ isDataReady: true, artifacts: {} });
        const screen = await renderRunScreen({ run });
        const reason = `workflow-run-publication-request-${own.id}-reason`;
        await vi.waitFor(() => expect(screen.findHostByTestId(reason)).not.toBeNull(), { timeout: 10_000 });
        expect(screen.getTextContent()).toMatch(/stranger\.asking/u);
        routerSpy.push.mockClear();
        await screen.pressByTestIdAsync(`${reason}-change`);
        expect(routerSpy.push).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ triggerId: 'trigger-1' }) }));
    });

    it.each(['pending', 'settled'] as const)('opens only this Run publication while terminal custody is %s', async workflowCustodyState => {
        const run = createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'succeeded',
            workflowCustodyState, origin: { kind: 'direct' }, availability: { cancel: false, pause: false } });
        const scope = getStorage().getState().profileScope;
        if (!scope) throw new Error('The Run screen harness did not bind an Account scope');
        const own = createWorkflowPublicationApprovalArtifact({ id: 'own-publication', runId: run.id, scope });
        const other = createWorkflowPublicationApprovalArtifact({ id: 'other-publication', runId: '22222222-2222-4222-8222-222222222222', scope });
        for (const artifact of [own, other]) approvalArtifacts.replaceStoredRow(createPlainArtifactHttpFixture(artifact, scope.accountId));
        const beforeRows = approvalArtifacts.list();
        getStorage().setState({ isDataReady: true, artifacts: {} });
        getStorage().getState().applyArtifacts([own, other]);
        const screen = await renderRunScreen({ run });
        const href = buildApprovalHref(own.id, scope.serverId, createWorkflowRunRoute(run.id, scope.serverId));
        if (workflowCustodyState === 'settled') {
            expect(readContentProps()?.publicationRequests).toEqual([]);
            expect(screen.findByTestId(`workflow-run-publication-request-${own.id}.open`)).toBeNull();
            return;
        }
        expect(readContentProps()?.publicationRequests).toEqual([{ artifactId: own.id, href }]);
        // The row names what waits by the request's own title, as its Inbox row does, not a bare "Waiting".
        expect(screen.getTextContent()).toContain('Review result');
        routerSpy.push.mockClear();
        await screen.pressByTestIdAsync(`workflow-run-publication-request-${own.id}.open`);
        expect(routerSpy.push).toHaveBeenCalledTimes(1);
        expect(routerSpy.push).toHaveBeenCalledWith(href);
        // Navigation decides nothing: the approval inventory is untouched and still open.
        expect(approvalArtifacts.list()).toEqual(beforeRows);
        expect(screen.findByTestId(`workflow-run-publication-request-${other.id}.open`)).toBeNull();
    });

    it.each(['target_unavailable', 'agent_signed_out'])('reviews a new Run with one explicit engine replacement after %s', async code => {
        restoreRunPopoverGlobals = withPopoverWebGlobals({ frameScheduler: globalThis.requestAnimationFrame });
        routeState.invocationId = '44444444-4444-4444-8444-444444444444';
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const invocation = { index: step, parentRevision: 1,
            progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'analyze', scope: [] },
                attempt: '0', logicalInvocationRecordId: step.id,
                blockKind: 'step', reason: code === 'target_unavailable' ? { code }
                    : { code: 'spawn_failed', failureCause: { phase: 'dispatch', errorClass: 'Error', errorCode: code, httpStatus: null } } }) };
        detailActions.getInvocation.mockResolvedValue({ invocation });
        const originalAgent = { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } as const;
        const admitted = await materializeWorkflowAcceptedSnapshotV1({ definition: DEFINITION, admission: { kind: 'user' },
            ingressContext: { agentTarget: originalAgent }, effects: { resolveTargetAvailability: async () => true },
            context: { ...ACCEPTED_CONTEXT, authorization: { principal: { kind: 'host' } } } });
        if (!admitted.ok) throw new Error(`Original engine admission failed: ${admitted.error.code}`);
        const screen = await renderRunScreen({ run: createWorkflowRunSummaryFixture({ state: 'failed', workflowCustodyState: 'settled' }),
            acceptedSnapshot: admitted.snapshot, invocations: [root, step], invocationDetails: [invocation] });
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});
        expect(readContentProps()?.selectedInvocationProgress).toMatchObject({ blockKind: 'step', reason: {
            code: code === 'target_unavailable' ? code : 'spawn_failed',
        } });
        expect(readContentProps()?.onRunWithAnotherAgent).toEqual(expect.any(Function));
        await screen.pressByTestIdAsync('workflow-run-run-another-agent');
        expect(runStartCalls()).toHaveLength(0);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync('workflow-run-another-agent-chip');
        const modelSelection = SessionModelSelectionV1Schema.parse({ v: 1,
            ref: { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-6.1-sol' }, updatedAt: 1 });
        const engineField = screen.findAllByType(RoleEngineField).find(field => field.props.testID === 'workflow-run-another-agent-field');
        act(() => invokeTestInstanceHandler(engineField, 'onChangeSelection', {
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            modelSelection,
        }));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));
        const request = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(request.source).toMatchObject({ kind: 'inline', replay: { runId: '11111111-1111-4111-8111-111111111111', agentOverride: {
            sourceKey: '$root', blockId: 'analyze', agentTarget: {
                kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
            }, modelSelection,
        } } });
        expect(request.executionTarget).toEqual(ACCEPTED_CONTEXT.executionTarget);
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();
        expect(admitted.snapshot.materializedLeaves).toEqual([expect.objectContaining({
            blockId: 'analyze', selection: expect.objectContaining({ agentTarget: originalAgent }),
        })]);
        expect(request.runId).not.toBe('11111111-1111-4111-8111-111111111111');
    });

    const sourceArtifactId = '1d7ade5a-0ab4-4fca-b38d-e20261c5beaf';
    it('shows the accepted role changes for this Run without consulting current role defaults', async () => {
        await renderRunScreen({ acceptedContext: { ...ACCEPTED_CONTEXT, roleOverrides: [{ roleId: 'reviewer' }] } });
        expect(readContentProps()?.rolesChangedForRun).toBe(true);
    });
    async function sourceArtifact(access: typeof sourceArtifactAccess = 'owner') {
        sourceArtifactAccess = access;
        const { sync } = await import('@/sync/sync');
        const artifact = requireDefined(await sync.fetchArtifactWithBody(sourceArtifactId) ?? undefined, 'Expected the served source Artifact');
        if (!artifact.isDecrypted) throw new Error('Expected the served source Artifact to be readable');
        return artifact;
    }

    it('opens a cold saved source after one exact header read without grants or inventory', async () => {
        await sourceArtifact('view'); // Persisted HTTP fixture; the client Artifact store remains cold.
        expect(getStorage().getState().artifacts[sourceArtifactId]).toBeUndefined();
        sourceHeaderReads.length = 0;
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        await vi.waitFor(() => expect(readContentProps()?.sourceAction?.kind).toBe('open'));
        expect(sourceHeaderReads).toHaveLength(1);
        expect(sourceHeaderReads[0]).toMatchObject({ projection: 'headers' });
        expect(catalogResponse).not.toHaveBeenCalled();
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });

    it('cancels a departed Run source header demand and does not publish its late response', async () => {
        await sourceArtifact('view');
        const header = createDeferred<void>();
        heldSourceHeaderRead = header.promise;
        const screen = await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        await vi.waitFor(() => expect(sourceHeaderReads).toHaveLength(1));
        expect(readContentProps()?.sourceAction).toBeNull();
        expect(readContentProps()?.sourceActionPending).toBe(true);
        await screen.unmount();
        expect(sourceHeaderSignal?.aborted).toBe(true);
        await act(async () => { header.resolve(); });
        expect(getStorage().getState().artifacts[sourceArtifactId]).toBeUndefined();
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });

    it.each(['owner', 'edit', 'admin'] as const)('uses current source %s access for Edit independently of Run control access', async (access) => {
        const artifact = await sourceArtifact(access);
        getStorage().getState().updateArtifact(artifact);
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ sourceArtifactId }),
            canEdit: false,
        });
        expect(readContentProps()?.hasSource).toBe(true);
        expect(readContentProps()?.sourceAction?.kind).toBe('edit');
        expect(readContentProps()?.onAddTrigger).toBeDefined();
        act(() => readContentProps()?.onAddTrigger?.());
        expect(routerSpy.push).toHaveBeenCalledWith(expect.objectContaining({
            pathname: '/workflows/[id]', params: expect.objectContaining({ id: sourceArtifactId, intent: 'schedule' }),
        }));
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${sourceArtifactId}`);
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });

    it('returns a draft Run to its retained editor when asked to edit the source', async () => {
        const artifact = await sourceArtifact('owner');
        getStorage().getState().updateArtifact(artifact);
        const returnToRetained = vi.fn(() => true);
        const run = createWorkflowRunSummaryFixture({ sourceArtifactId });
        await renderRunScreen({
            run,
            wrap: screen => <DestinationInstanceHost tabId="draft-run-tab"
                ref={{ kind: 'workflowRun', params: { runId: run.id } }}
                pathname={`/workflows/runs/${run.id}`} focused visible phone
                navigation={{ ...routerSpy, replace: vi.fn(), returnToRetained }}>
                {screen}
            </DestinationInstanceHost>,
        });
        expect(readContentProps()?.sourceAction?.kind).toBe('edit');
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(returnToRetained).toHaveBeenCalledOnce();
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('opens a view-only source even when the Run itself can be controlled', async () => {
        const artifact = await sourceArtifact('view');
        getStorage().getState().updateArtifact(artifact);
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        expect(readContentProps()?.sourceAction?.kind).toBe('open');
        expect(readContentProps()?.onAddTrigger).toBeUndefined();
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${sourceArtifactId}`);
    });

    // R12 M3 (FIN ruling): a Run queued on an offline Machine never started, so its exact read answers
    // custody_pending. The page names it by its Workflow, offers its own Stop, and shows no Refresh problem.
    it('names a queued Run by its Workflow and offers Stop without a custody Refresh while its content waits', async () => {
        const artifact = await sourceArtifact('owner');
        getStorage().getState().updateArtifact(artifact);
        const run = createWorkflowRunSummaryFixture({ state: 'queued', workflowCustodyState: 'pending', sourceArtifactId,
            availability: { cancel: true, pause: true } });
        await renderRunScreen({
            run,
            getRunFailure: new WorkflowActionError({ message: 'Custody pending', rawCode: 'custody_pending' }),
            wrap: (element) => {
                getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, null, undefined, { canEdit: true })]);
                return element;
            },
        });
        await vi.waitFor(() => expect(detailActions.getRun).toHaveBeenCalled());
        await act(async () => {});
        expect(readContentProps()?.title).toBe('Source');
        expect(readContentProps()?.errorLabel).toBeNull();
        expect(readContentProps()?.onReload).toBeUndefined();
        expect(readContentProps()?.onCancel).toBeTypeOf('function');
        // Its computer sleeps: the page says what the Run waits for, not only that something is asleep.
        const { t } = await import('@/text');
        const machine = getStorage().getState().machines[run.machineId!]!;
        await act(async () => getStorage().getState().applyMachines([{ ...machine, active: false, activeAt: Date.now(), presenceProtocolVersion: 1 as const,
            managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' } }], false, { sourceServerId: servedHomeId, sourceAccountId: 'account-a' }));
        const { getMachineDisplayName } = await import('@/utils/sessions/machineUtils');
        await vi.waitFor(() => expect(readContentProps()?.computerStart)
            .toBe(t('workflows.run.waitsForMachineOnline', { machine: getMachineDisplayName(machine)! })));
        expect(readContentProps()?.machineStatus).toBeUndefined();
    });

    it('names a claimed scheduled Run, offers Stop and shows no loading map while its Machine accepts custody', async () => {
        getStorage().getState().updateArtifact(await sourceArtifact('owner'));
        const run = createWorkflowRunSummaryFixture({ state: 'claimed', workflowCustodyState: 'pending', sourceArtifactId,
            availability: { cancel: true, pause: true },
            origin: { kind: 'automation', automationId: '66666666-6666-4666-8666-666666666666' } });
        const screen = await renderRunScreen({
            run,
            getRunFailure: new WorkflowActionError({ message: 'Custody pending', rawCode: 'custody_pending' }),
            wrap: (element) => {
                getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, null, undefined, { canEdit: true })]);
                return element;
            },
        });
        await vi.waitFor(() => expect(detailActions.getRun).toHaveBeenCalled());
        await act(async () => {});

        expect.soft(readContentProps()?.title).toBe('Source');
        expect.soft(readContentProps()?.errorLabel).toBeNull();
        // Its computer may never take the start, so the person can end it from here.
        expect.soft(screen.findByTestId('workflow-run-cancel')).not.toBeNull();
        // There is nothing to load yet: the header alone says that it starts.
        expect.soft(screen.findByTestId('workflow-run-header')).not.toBeNull();
        expect.soft(screen.findByTestId('workflow-run-invocations-loading')).toBeNull();
        expect(screen.findHostByTestId('workflow-run-flow-unavailable')).toBeNull();
    });

    // Home names no private content for a Run that ended before anything was sealed, so its exact read has nothing to open.
    it.each([
        ['skipped', null, 'overlap_coalesced', false], ['missed', 'machine-a', 'machine_offline', false],
        // Its cloud computer could not be made, or a person stopped it while it waited.
        ['failed', null, 'provider_unavailable', false], ['failed', 'machine-a', 'workspace_unavailable', false],
        ['cancelled', null, null, false],
        // A Run its computer started and then skipped does have content this device may be unable to open.
        ['skipped', 'machine-a', 'overlap_coalesced', true],
    ] as const)('reports private content only for a %s Run that has some (computer %s, %s: %s)', async (state, machineId, errorCode, reported) => {
        const run = createWorkflowRunSummaryFixture({ state, machineId, workflowCustodyState: 'settled', errorCode,
            ...(state === 'skipped' ? { skippedReason: 'overlap_coalesced' as const } : {}),
            origin: { kind: 'automation', automationId: '66666666-6666-4666-8666-666666666666' } });
        const screen = await renderRunScreen({
            run,
            getRunFailure: new WorkflowActionError({ message: 'Content unavailable', rawCode: 'content_unavailable' }),
            wrap: (element) => {
                if (!reported) detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {}, runIdsWithoutContent: [run.id] });
                getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run,
                    reported ? { kind: 'unavailable', reason: 'content_unavailable' } : null)]);
                return element;
            },
        });
        await vi.waitFor(() => expect(detailActions.getRun).toHaveBeenCalled());
        await act(async () => {});

        if (state === 'failed') expect(screen.findHostByTestId('workflow-run-failure-reason')).not.toBeNull();
        if (state === 'skipped') expect(screen.findHostByTestId('workflow-run-quiet-skipped-summary')).not.toBeNull();
        expect(readContentProps()?.errorLabel != null).toBe(reported);
        expect(screen.findHostByTestId('workflow-run-flow-unavailable') !== null).toBe(reported);
    });

    it('names a skipped time of an inline Workflow as the Run list does', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'skipped', machineId: null, workflowCustodyState: 'settled',
            errorCode: 'bot_paused', origin: { kind: 'automation', automationId: '66666666-6666-4666-8666-666666666666' } });
        inlineWorkflow = { id: '66666666-6666-4666-8666-666666666666', name: 'Weekly report' };
        const screen = await renderRunScreen({
            run,
            getRunFailure: new WorkflowActionError({ message: 'Content unavailable', rawCode: 'content_unavailable' }),
            wrap: (element) => {
                detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {}, runIdsWithoutContent: [run.id] });
                getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run)]);
                return element;
            },
        });
        await vi.waitFor(() => expect(readContentProps()?.title).toBe('Weekly report'));
        expect(screen.getTextContent()).toContain(t('workflows.problem.botPaused'));
    });

    it.each(['named', 'missing'] as const)('keeps the page and workspace on the same Run title with a %s source', async (source) => {
        const namedSource = source === 'named';
        Object.assign(platformViewport, { width: 1440, height: 900 });
        if (namedSource) await sourceArtifact('owner'); // Persisted HTTP fixture; the client Artifact store remains cold.
        const header = createDeferred<void>();
        heldSourceHeaderRead = header.promise;
        const run = createWorkflowRunSummaryFixture({ state: 'queued', workflowCustodyState: 'pending', sourceArtifactId,
            availability: { cancel: true, pause: true } });
        workspaceRoute.pathname = createWorkflowRunRoute(run.id);
        const { JSDOM } = await import('jsdom');
        const browser = new JSDOM('', { pretendToBeVisual: true });
        vi.stubGlobal('document', browser.window.document);
        onTestFinished(() => browser.window.close());
        const catalog = resolveCompactAppDestinations({ pages: [], builtins: {
            externalSessions: false, inbox: false, workflows: true, friends: false,
        } });
        registerWorkspaceRouteContext(() => ({ WorkspaceRouteBody: WorkflowRunScreen }));
        let tabId: string | undefined;
        let groupId: string | undefined;
        const screen = await renderRunScreen({
            run,
            getRunFailure: new WorkflowActionError({ message: 'Custody pending', rawCode: 'custody_pending' }),
            wrap: () => {
                getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run, null, undefined, { canEdit: true })]);
                getStorage().setState({ isDataReady: true });
                return <AppPaneProvider><ModalProvider><WorkspaceProvider enabled catalog={catalog}>{navigation => {
                    groupId = navigation.state.focusedGroupId;
                    tabId = navigation.state.groups[groupId].activeTabId;
                    return <WorkspaceShell catalog={catalog} />;
                }}</WorkspaceProvider></ModalProvider></AppPaneProvider>;
            },
        });
        const expectWorkspaceTitle = (title: string) => {
            const tab = screen.findHostByTestId(`workspace-tab-${tabId}`);
            const panel = screen.findHostByTestId(`workspace-retained-${tabId}`);
            expect(panel).not.toBeNull();
            expect(panel?.props['aria-labelledby']).toBe(tab?.props.nativeID);
            expect(tab?.findAllByProps({ children: title }).length).toBeGreaterThan(0);
            expect(document.title).toBe(title);
        };
        try {
            await act(async () => {
                const slot = screen.findByTestId(`split-canvas-content-slot-${groupId}`);
                expect(slot).not.toBeNull();
                slot?.props.onLayout({ nativeEvent: { layout: { x: 0, y: 32, width: 1440, height: 820 } } });
            });
            await vi.waitFor(() => expect(sourceHeaderReads).toHaveLength(1));
            expect(readContentProps()?.titlePending).toBe(true);
            expect(screen.findHostByTestId('page-header-title-pending')).not.toBeNull();
            expectWorkspaceTitle(t('common.loading'));
        } finally {
            await act(async () => { header.resolve(); });
        }
        const settledTitle = namedSource ? 'Source' : t('workflows.run.untitled');
        await vi.waitFor(() => expect(readContentProps()?.title).toBe(settledTitle));
        expect(readContentProps()?.titlePending).toBe(false);
        expect(screen.findHostByTestId('page-header-title-pending')).toBeNull();
        expectWorkspaceTitle(settledTitle);
        expect(sourceHeaderReads).toHaveLength(1);
    });

    it('keeps a deleted source distinct from a sourceless Run', async () => {
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        expect(readContentProps()?.hasSource).toBe(true);
        expect(readContentProps()?.sourceAction).toBeNull();
    });

    it.each(['saved', 'automation'] as const)('retains the frozen %s source identity when its summary no longer has an Artifact', async (kind) => {
        await renderRunScreen({ acceptedContext: { ...ACCEPTED_CONTEXT, source: {
            kind, definitionId: sourceArtifactId, revision: { headerVersion: 1, bodyVersion: 1 }, savedBy: null,
            ...(kind === 'automation' ? { automationId: 'automation-1' } : {}),
        } } });
        expect(readContentProps()?.hasSource).toBe(true);
        expect(readContentProps()?.sourceAction).toBeNull();
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });

    it.each([false, true])('offers Save as workflow as an unsaved draft retaining the Run Home (qualified=%s)', async (qualified) => {
        if (qualified) routeState.serverId = servedHomeId;
        await renderRunScreen();
        await vi.waitFor(() => expect(readContentProps()?.onSaveAsWorkflow).toBeTypeOf('function'));
        expect(readContentProps()?.hasSource).toBe(false);
        expect(readContentProps()?.sourceAction).toBeNull();
        await act(async () => readContentProps()?.onSaveAsWorkflow?.());
        expect(routerSpy.push).toHaveBeenCalledWith({ pathname: '/workflows/new', params: {
            reviewedRunSeedId: expect.any(String), ...(qualified ? { serverId: servedHomeId } : {}),
        } });
        const route = routerSpy.push.mock.calls.at(-1)?.[0] as { params: { reviewedRunSeedId: string } };
        // The route may use the saved Home alias; the destination rebinds its canonical Account scope.
        expect(readWorkflowReviewedRunSeed(route.params.reviewedRunSeedId,
            qualified ? getStorage().getState().profileScope : undefined)).not.toBeNull();
        if (qualified) expect(readWorkflowReviewedRunSeed(route.params.reviewedRunSeedId,
            { serverId: 'wrong-home', accountId: 'account-a' })).toBeNull();
        expect(sourceAccessResponse).not.toHaveBeenCalled();
        expect(actionTransport.mock.calls.some(([action]) => action === 'workflow.definition.create')).toBe(false);
    });

    function serveCatalogSourceMachine() {
        const machine = createMachineFixture({ id: 'machine-1', storageMode: 'plain', activeAt: Date.now(),
            access: createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-a' }).access,
            daemonState: { status: 'running', pid: 17, contributionRegistryProjectionRevision: 0 } });
        getStorage().getState().applyMachines([machine], true, { sourceServerId: servedHomeId });
        // Plugin catalogs are daemon facts, not Artifact HTTP list fields.
        machineRpcSpy.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE
            ? { protocolVersion: 1, projection: PluginProjectionV2Schema.parse({ v: 2, generation: 1,
                installedPackagesById: { 'com.example': { id: 'com.example', displayName: 'Example', version: '1.0.0',
                    enabled: true, source: { kind: 'path', locator: '/plugins/com.example' } } },
                familiesById: { workflows: { family: 'workflows', entriesById: {
                    'com.example/workflow': { id: 'com.example/workflow', pluginId: 'com.example', pluginVersion: '1.0.0',
                        definition: { id: 'workflow', title: 'Example workflow', definition: DEFINITION } },
                } } },
            }) } : { ok: true });
    }

    it.each(['builtin:review-and-converge', 'plugin:com.example/workflow'])('opens catalog source %s through the existing source route', async (ref) => {
        serveCatalogSourceMachine();
        // The catalog reader consumes this Home's pushed Machine activity.
        await renderRunScreen({ acceptedContext: {
            ...ACCEPTED_CONTEXT, source: { kind: 'catalog', ref, version: 1 },
        } });
        expect(readContentProps()?.hasSource).toBe(true);
        await vi.waitFor(() => expect(readContentProps()?.sourceAction?.kind).toBe('open'));
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${encodeURIComponent(ref)}`);
        expect(sourceAccessResponse).not.toHaveBeenCalled();
        expect(catalogResponse).not.toHaveBeenCalled();
    });

    it('keeps a plugin catalog source unavailable after a source Home request failure despite another Home presence', async () => {
        // A later activity heartbeat cannot clear this Home's failed request verdict.
        catalogMachineReadUnavailable = true;
        serveCatalogSourceMachine();
        const foreignScope = { serverId: 'other-home', accountId: 'account-a' };
        recordMachineRequestFailed({ serverId: servedHomeId, accountId: 'account-a', machineId: 'machine-1' });
        const retained = getStorage().getState().machines['machine-1']!;
        expect(isMachineReachable(foreignScope, retained)).toBe(true);
        expect(isMachineReachable({ serverId: servedHomeId, accountId: 'account-a' }, retained)).toBe(false);
        await renderRunScreen({ acceptedContext: {
            ...ACCEPTED_CONTEXT, source: { kind: 'catalog', ref: 'plugin:com.example/workflow', version: 1 },
        } });
        // Drain the public Action's real saved/plugin phases so an unfinished
        // first page cannot make an incorrectly bound source look unavailable.
        const { listWorkflowDefinitions } = await import('@/sync/domains/workflows/workflowDefinitionActions');
        await act(async () => {
            let page = await listWorkflowDefinitions();
            expect(page.pluginWorkflows ?? []).toEqual([]);
            while (page.nextCursor) {
                page = await listWorkflowDefinitions({ cursor: page.nextCursor });
                expect(page.pluginWorkflows ?? []).toEqual([]);
            }
        });
        expect(readContentProps()?.hasSource).toBe(true);
        expect(readContentProps()?.sourceAction).toBeNull();
        expect(machineRpcSpy.mock.calls.filter(([request]) =>
            request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)).toHaveLength(0);
    });

    it.each(['builtin:removed', 'plugin:com.example/removed'])('hides the action for unavailable catalog source %s', async (ref) => {
        await renderRunScreen({ acceptedContext: {
            ...ACCEPTED_CONTEXT, source: { kind: 'catalog', ref, version: 1 },
        } });
        expect(readContentProps()?.hasSource).toBe(true);
        expect(readContentProps()?.sourceAction).toBeNull();
    });

    it('keeps the saved source action through an ordinary Run refresh without another access read', async () => {
        const artifact = await sourceArtifact();
        getStorage().getState().updateArtifact({ ...artifact, access: 'owner' });
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        expect(readContentProps()?.sourceAction?.kind).toBe('edit');
        detailActions.listInvocations.mockRejectedValue(new Error('offline'));
        await act(async () => publishHomeAccountChange(servedHomeId, ['workflow-run:11111111-1111-4111-8111-111111111111']));
        expect(readContentProps()?.onReload).toBeTypeOf('function');
        await act(async () => readContentProps()?.onReload?.());
        expect(readContentProps()?.sourceAction?.kind).toBe('edit');
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${sourceArtifactId}`);
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });
    it('keeps confirmed source access while the same source revision gains its opened body', async () => {
        const artifact = await sourceArtifact();
        getStorage().getState().updateArtifact(artifact);
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        const edit = readContentProps()?.sourceAction;
        expect(edit?.kind).toBe('edit');
        // Opening/hydrating already-current content does not change the source or its grant.
        await act(async () => getStorage().getState().updateArtifact({ ...artifact, body: 'Opened source body' }));
        expect(readContentProps()?.sourceAction?.kind).toBe('edit');
        act(() => edit?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${sourceArtifactId}`);
        expect(sourceAccessResponse).not.toHaveBeenCalled();
    });
    it('retains source access through Artifact revisions and follows the admitted access fact', async () => {
        const artifact = await sourceArtifact();
        getStorage().getState().updateArtifact(artifact);
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        const edit = readContentProps()?.sourceAction;
        await act(async () => getStorage().getState().updateArtifact({ ...artifact, updatedAt: 2, seq: 2 }));
        expect(readContentProps()?.sourceAction).toBe(edit);
        act(() => edit?.onPress());
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/${sourceArtifactId}`);
        routerSpy.push.mockClear();
        await act(async () => getStorage().getState().updateArtifact({ ...artifact, access: 'view' }));
        await vi.waitFor(() => expect(readContentProps()?.sourceAction?.kind).toBe('open'));
        act(() => edit?.onPress());
        expect(routerSpy.push).not.toHaveBeenCalled();
    });
    it('invalidates source actions on source updates/deletion and rejects retained callbacks', async () => {
        const artifact = await sourceArtifact();
        getStorage().setState({ artifacts: { [sourceArtifactId]: artifact } });
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        const edit = readContentProps()?.sourceAction;
        expect(edit?.kind).toBe('edit');
        await act(async () => getStorage().setState({ artifacts: {
            [sourceArtifactId]: { ...artifact, access: 'view', updatedAt: 2, seq: 2 },
        } }));
        // The Artifact owner publishes the source access change.
        await vi.waitFor(() => expect(readContentProps()?.sourceAction?.kind).toBe('open'));
        act(() => edit?.onPress());
        expect(routerSpy.push).not.toHaveBeenCalled();
        expect(readContentProps()?.sourceAction?.kind).toBe('open');
        const open = readContentProps()?.sourceAction;
        await act(async () => getStorage().setState({ artifacts: {} }));
        await vi.waitFor(() => expect(readContentProps()?.sourceAction).toBeNull());
        act(() => open?.onPress());
        expect(readContentProps()?.hasSource).toBe(true);
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('rejects a retained source callback immediately when its Account lifetime retires', async () => {
        getStorage().getState().updateArtifact(await sourceArtifact());
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ sourceArtifactId }) });
        const edit = readContentProps()?.sourceAction;
        expect(edit?.kind).toBe('edit');
        await act(async () => retireActiveServerAccountScopeLifetime());
        act(() => edit?.onPress());
        expect(routerSpy.push).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(readContentProps()?.sourceAction?.kind).toBe('edit'));
        act(() => readContentProps()?.sourceAction?.onPress());
        expect(routerSpy.push).toHaveBeenCalledOnce();
    });

    it('uses exact terminal queries beyond page one and keeps the bounded authoritative result visible', async () => {
        const failed = createWorkflowInvocationIndexFixture({
            id: '99999999-9999-4999-8999-999999999999', sequence: '90', lifecycle: 'failed',
        });
        // W3U-02: succeeded Runs query off-page lifecycles:['failed'] only when the frozen graph collects outcomes.
        const definition = createWorkflowDefinitionFixture({
            blocks: [
                {
                    kind: 'parallel', id: 'fanout', failurePolicy: 'collect_outcomes',
                    branches: [{
                        id: 'fanout-lane',
                        blocks: [{
                            kind: 'step', id: 'fanout-step',
                            document: { text: 'Inspect', references: [], attachments: [] },
                            input: [], result: { kind: 'text' },
                        }],
                    }],
                },
                {
                    kind: 'step', id: 'publish',
                    document: { text: 'Publish', references: [], attachments: [] },
                    input: [], result: { kind: 'text' },
                },
            ],
            finalOutput: {
                kind: 'result', producer: { blockId: 'publish', scope: { kind: 'current' } }, path: [],
            },
        });
        const longResult = 'x'.repeat(2_100);
        const usageContinuation = createDeferred<ReturnType<typeof invocationPage> & Readonly<{ invocationDetails: readonly WorkflowInvocationGetResultV1['invocation'][] }>>();
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'succeeded' }),
            definition,
            invocations: [createWorkflowInvocationIndexFixture({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sequence: '1' })],
            failedInvocation: failed,
            historyNextCursor: 'more-history',
            historyContinuation: () => usageContinuation.promise,
            result: longResult,
            finalOutputInvocationId: 'final-off-page',
        });

        expect(detailActions.listInvocations).toHaveBeenCalledWith(
            { runId: '11111111-1111-4111-8111-111111111111', lifecycles: ['failed'], limit: 1 },
            expect.any(AbortSignal),
        );
        expect(readContentProps()?.invocationHistoryComplete).toBe(false);
        expect(readContentProps()?.finalOutputInvocationId).toBe('final-off-page');
        expect(readContentProps()?.firstFailedInvocationId).toBe('99999999-9999-4999-8999-999999999999');
        expect(readContentProps()?.resultLabel).toBe('x'.repeat(2_100));
        const loadingMore = act(async () => { await readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => usageContinuation.resolve({ ...invocationPage([]), invocationDetails: [] }));
        await loadingMore;
        await vi.waitFor(() => expect(readContentProps()?.invocationHistoryComplete).toBe(true));
    });

    it('keeps failure discovery unresolved through loading and error without discarding the result preview', async () => {
        const failedPage = createDeferred<ReturnType<typeof invocationPage>>();
        const run = createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'succeeded' });
        const collectDefinition = createWorkflowDefinitionFixture({
            blocks: [{
                kind: 'parallel', id: 'fanout', failurePolicy: 'collect_outcomes',
                branches: [{ id: 'lane', blocks: DEFINITION.blocks }],
            }],
        });
        detailActions.getRun.mockResolvedValue({
            run,
            callerAccess: { canEdit: true },
            definition: collectDefinition,
            authoredDefinition: collectDefinition,
            acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null,
            result: 'Authoritative result preview',
            finalOutputInvocationId: 'inv-final-off-page',
        });
        detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => (
            input.lifecycles?.length === 1 && input.lifecycles[0] === 'failed'
                ? failedPage.promise
                : { ...invocationPage([]), nextCursor: 'more-history' }
        ));

        const { WorkflowRunScreen } = await import('./WorkflowRunScreen');
        await renderScreen(createRunScreenElement());
        await act(async () => {});

        expect(readContentProps()?.firstFailedInvocationResolution).toBe('loading');
        expect(readContentProps()?.resultLabel).toBe('Authoritative result preview');

        failedPage.reject(new Error('offline'));
        await act(async () => {});

        expect(readContentProps()?.firstFailedInvocationResolution).toBe('error');
        expect(readContentProps()?.resultLabel).toBe('Authoritative result preview');
    });

    it('keeps an authoritative JSON null result distinct from no result', async () => {
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'succeeded' }),
            result: null,
            finalOutputInvocationId: 'final-null',
        });

        // The value stays distinct from no result, but a null output has nothing to read: the outcome
        // line never prints "null" and the no-output primary leads (FIN-DESIGN-REVIEW H2(c)).
        expect(readContentProps()?.resultLabel).toBeNull();
        expect(readContentProps()?.result).toBeNull();
        expect(readContentProps()?.finalOutputInvocationId).toBe('final-null');
    });

    /**
     * A direct Run admitted from an unnamed draft has an opened accepted
     * context with no metadata. That is an untitled Run, not private content
     * this device cannot open; only an unopened context is unavailable.
     */
    it('names an opened untitled Run as a workflow run rather than as unavailable private content', async () => {
        // cbe7ee2419: an unnamed Run reads as its first authored prompt in execution order.
        await renderRunScreen({ acceptedContext: ACCEPTED_CONTEXT });
        expect(readContentProps()?.title).toBe('Analyze the repository');
    });

    it('names an opened Run by its authored title', async () => {
        // A separate Run store: one Run id has one frozen accepted context.
        await renderRunScreen({
            acceptedContext: { ...ACCEPTED_CONTEXT, metadata: { title: 'Review 500 files' } },
        });
        expect(readContentProps()?.title).toBe('Review 500 files');
    });

    it('presents aggregate usage through locale-aware token and currency owners', async () => {
        await renderRunScreen({
            usage: { inputTokens: 120, outputTokens: 30, costUsd: 0.04 },
        });

        expect(readContentProps()?.usageLabel).toContain('150');
        expect(readContentProps()?.usageLabel).toContain(new Intl.NumberFormat(undefined, {
            style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4,
        }).format(0.04));
        expect(readContentProps()?.usageLabel).not.toContain(' in');
        expect(readContentProps()?.usageLabel).not.toContain(' out');
    });

    it('renders an accepted Run with zero additional read completions, keeping its map loading until history arrives', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running', revision: 1, heldCount: 1,
            invocationAttentionRequired: true });
        const exactRead = createDeferred<WorkflowRunGetResultV1>();
        const historyRead = createDeferred<unknown>();
        let completedReads = 0;
        const screen = await renderRunScreen({ run, wrap: element => {
            // Start acknowledgement and pushed summaries enter this same Account-scoped store.
            storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(run,
                { kind: 'available', value: { title: 'Review changes' } })]);
            detailActions.getRun.mockImplementation(async () => {
                const reply = await exactRead.promise;
                completedReads += 1;
                return reply;
            });
            detailActions.listInvocations.mockReturnValue(historyRead.promise);
            return element;
        } });
        expect(readContentProps()?.run).toMatchObject({ id: run.id, state: 'running' });
        expect(screen.findByTestId('workflow-run-header')).not.toBeNull();
        expect(readContentProps()?.title).toBe('Review changes');
        expect(completedReads).toBe(0);
        expect(detailActions.listInvocations.mock.calls.map(([input]) => input)).toEqual([
            { runId: run.id, includeContent: true },
        ]);
        expect(detailActions.getInvocation).not.toHaveBeenCalled();
        expect(readContentProps()?.definition).toBeNull();
        expect(screen.findByTestId('workflow-run-invocations-loading')).not.toBeNull();
        expect(detailActions.listRuns).not.toHaveBeenCalled();

        exactRead.resolve({ run, definition: DEFINITION, authoredDefinition: DEFINITION,
            acceptedContext: { ...ACCEPTED_CONTEXT, metadata: { title: 'Review changes' } },
            checkpoint: null, callerAccess: { canEdit: true } });
        await act(async () => {});
        expect(detailActions.listInvocations.mock.calls.map(([input]) => input)).toEqual([
            { runId: run.id, includeContent: true },
            { runId: run.id, includeContent: true, lifecycles: expect.arrayContaining(['waiting_for_approval']) },
        ]);
        expect(screen.findByTestId('workflow-run-invocations-loading')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-flow')).toBeNull();
        const held = createWorkflowInvocationIndexFixture({ lifecycle: 'waiting_for_approval' });
        historyRead.resolve(invocationPage([held]));
        await vi.waitFor(() => expect(readContentProps()?.invocationsLoaded).toBe(true));
        expect(readContentProps()?.invocations).toEqual(expect.arrayContaining([expect.objectContaining(held)]));
        expect(screen.findByTestId('workflow-run-invocations-loading')).toBeNull();
    });

    it('rereads stale cold history before exposing the current History and Attention continuations', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running', revision: 2 });
        const exactRead = createDeferred<WorkflowRunGetResultV1>();
        const freshHistory = createDeferred<unknown>();
        let firstHistoryRead = true;
        await renderRunScreen({ run, wrap: element => {
            storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(run)]);
            detailActions.getRun.mockReturnValue(exactRead.promise);
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ cursor?: string; lifecycles?: readonly string[] }>) => {
                if (input.cursor !== undefined) return { invocations: [], parentRevision: run.revision };
                if (input.lifecycles !== undefined) return { invocations: [], parentRevision: run.revision, nextCursor: 'attention-next' };
                if (!firstHistoryRead) return freshHistory.promise;
                firstHistoryRead = false;
                return { ...invocationPage([]), nextCursor: 'stale-history-next' };
            });
            return element;
        } });

        const firstPages = () => detailActions.listInvocations.mock.calls
            .filter(([input]) => input.cursor === undefined).map(([input]) => input.lifecycles === undefined ? 'history' : 'attention');
        expect(firstPages()).toEqual(['history']);
        await act(async () => {
            exactRead.resolve({ run, definition: DEFINITION, authoredDefinition: DEFINITION,
                acceptedContext: ACCEPTED_CONTEXT, checkpoint: null, callerAccess: { canEdit: true } });
        });
        await vi.waitFor(() => expect(firstPages()).toHaveLength(3));
        expect(firstPages().sort()).toEqual(['attention', 'history', 'history']);
        expect(readContentProps()?.invocationsLoaded).toBe(false);
        expect(readContentProps()?.onLoadMoreInvocations).toBeUndefined();

        await act(async () => {
            freshHistory.resolve({ invocations: [], parentRevision: run.revision, nextCursor: 'history-next' });
        });
        await vi.waitFor(() => expect(readContentProps()?.invocationsLoaded).toBe(true));
        detailActions.listInvocations.mockClear();
        await act(async () => {
            readContentProps()?.onLoadMoreInvocations?.();
            readContentProps()?.onLoadMoreAttention?.();
        });
        expect(detailActions.listInvocations.mock.calls.map(([input]) => input.cursor)).toEqual([
            'history-next', 'attention-next',
        ]);
        expect(detailActions.getInvocation).not.toHaveBeenCalled();
    });

    it('keeps the accepted header and recovery visible when its first private read fails', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running' });
        const screen = await renderRunScreen({ run, getRunFailure: new Error('offline'), wrap: element => {
            storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(run)]);
            return element;
        } });
        await vi.waitFor(() => expect(readContentProps()?.errorLabel).toBeTruthy());
        expect(screen.findByTestId('workflow-run-header')).not.toBeNull();
        expect(readContentProps()?.definition).toBeNull();
        expect(readContentProps()?.onReload).toBeTypeOf('function');
    });

    it('keeps a loaded summary visible and exposes the same loader retry when invocation discovery fails', async () => {
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
        });

        expect(readContentProps()?.run.id).toBe('11111111-1111-4111-8111-111111111111');
        expect(readContentProps()?.errorLabel).toBeNull();
        detailActions.listInvocations.mockRejectedValue(new Error('offline'));
        await act(async () => publishHomeAccountChange(servedHomeId, ['workflow-run:11111111-1111-4111-8111-111111111111']));
        expect(readContentProps()?.run.id).toBe('11111111-1111-4111-8111-111111111111');
        expect(readContentProps()?.errorLabel).toBeTruthy();
        expect(readContentProps()?.errorSemantics).toBe('alert');
        const reload = readContentProps()?.onReload;
        expect(reload).toBeTypeOf('function');
        detailActions.listInvocations.mockResolvedValue(invocationPage([]));
        await act(async () => reload?.());
        await act(async () => {});

        expect(readContentProps()?.onReload).toBeUndefined();
        expect(readContentProps()?.errorLabel).toBeNull();
        expect(readContentProps()?.invocationsLoaded).toBe(true);
    });

    it('submits the accepted Run identity for a confirmed repeat rather than only its flattened definition', async () => {
        const screen = await renderRunScreen();
        await reviewRunAgain(screen);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));
        const request = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(request.source).toMatchObject({ kind: 'inline', replay: { runId: '11111111-1111-4111-8111-111111111111' } });
    });

    it('starts Another round directly with the accepted inputs only when the definition takes the previous round', async () => {
        const plain = await renderRunScreen();
        expect(plain.findByTestId('workflow-run-another-round')).toBeNull();
        await plain.unmount();
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const screen = await renderRunScreen({ definition: rounds, acceptedContext: { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } } });
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));
        // No review form: the same participants and inputs, with the owner supplying the prior round.
        expect(screen.findByTestId('workflow-run-inputs-run')).toBeNull();
        const request = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(request.runId).not.toBe('11111111-1111-4111-8111-111111111111');
        expect(request.source).toMatchObject({ kind: 'inline',
            replay: { runId: '11111111-1111-4111-8111-111111111111', intent: 'another_round' } });
    });

    it('shows a typed Another round target refusal on the Run page without replacing the accepted target', async () => {
        startResponse.mockResolvedValue({ ok: false, errorCode: 'target_unavailable', error: 'Target is unavailable' });
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const screen = await renderRunScreen({ definition: rounds, acceptedContext: { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } } });
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(screen.findHostByTestId('workflow-run-again-refused')).not.toBeNull());
        expect(screen.getTextContent()).toContain('workflows.problem.targetUnavailable');
        expect(routerSpy.push).not.toHaveBeenCalled();
        expect(screen.findByTestId('workflow-run-inputs-run')).toBeNull();
        expect(runStartCalls()).toHaveLength(1);
        const request = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(request.source).toMatchObject({ kind: 'inline',
            replay: { runId: '11111111-1111-4111-8111-111111111111', intent: 'another_round' } });
        expect(runStartCalls()[0]?.[2]).toMatchObject({ externalActionTarget: {
            kind: 'machine', machineId: ACCEPTED_CONTEXT.machineId,
            project: { machineId: ACCEPTED_CONTEXT.machineId, directory: '/Users/me/project' },
        } });
        expect(request.executionTarget).toEqual(ACCEPTED_CONTEXT.executionTarget);
    });

    it('reuses an unresolved Another round identity after progress has stopped', async () => {
        startResponse.mockRejectedValue(new Error('Start response lost'));
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const screen = await renderRunScreen({ definition: rounds, acceptedContext: { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } } });
        const readRun = detailActions.getRun.getMockImplementation()!;
        detailActions.getRun.mockImplementation(async (id, signal) => {
            if (id !== routeState.runId) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return readRun(id, signal);
        });
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(screen.findHostByTestId('workflow-run-again-refused')).not.toBeNull());
        expect(screen.findHostByTestId('workflow-run-again-pending')).toBeNull();
        const original = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(4));
        expect(runStartCalls().map(([, input]) => WorkflowRunStartRequestV1Schema.parse(input))).toEqual([
            original, original, original, original,
        ]);
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it.each([false, true])('retains Another round across Run A to B to A and a remount without merging B intent (addressed: %s)', async (addressed) => {
        routeState.serverId = addressed ? servedHomeId : undefined;
        startResponse.mockRejectedValue(new Error('Start response lost'));
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const acceptedContext = { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } };
        const screen = await renderRunScreen({ definition: rounds, acceptedContext });
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-another-round')).not.toBeNull());
        const runA = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
        const runB = createWorkflowRunSummaryFixture({ id: '22222222-2222-4222-8222-222222222222', state: 'succeeded', origin: { kind: 'direct' } });
        detailActions.getRun.mockImplementation(async (id) => {
            const run = id === runA.id ? runA : id === runB.id ? runB : null;
            if (!run) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return { run, definition: rounds, authoredDefinition: rounds, acceptedContext, checkpoint: null, callerAccess: { canEdit: true } };
        });
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(screen.findHostByTestId('workflow-run-again-refused')).not.toBeNull());
        const original = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        routeState.runId = runB.id;
        await screen.update(createRunScreenElement());
        await act(async () => {});
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(4));
        const fromB = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[2]?.[1]);
        expect(fromB.runId).not.toBe(original.runId);
        expect(fromB.source).toMatchObject({ replay: { runId: runB.id } });
        routeState.runId = runA.id;
        await screen.update(createRunScreenElement());
        await act(async () => {});
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(6));
        expect(WorkflowRunStartRequestV1Schema.parse(runStartCalls()[4]?.[1])).toEqual(original);
        await screen.unmount();
        const remounted = await renderRunScreen({ run: runA, definition: rounds, acceptedContext });
        await vi.waitFor(() => expect(remounted.findByTestId('workflow-run-another-round')).not.toBeNull());
        detailActions.getRun.mockImplementation(async (id) => {
            if (id !== runA.id) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return { run: runA, definition: rounds, authoredDefinition: rounds, acceptedContext, checkpoint: null, callerAccess: { canEdit: true } };
        });
        await remounted.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(8));
        expect(WorkflowRunStartRequestV1Schema.parse(runStartCalls()[6]?.[1])).toEqual(original);
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('retains addressed Another round when its binding unmounts before rejoin settles', async () => {
        routeState.serverId = servedHomeId;
        const rejoin = createDeferred<unknown>();
        startResponse.mockRejectedValue(new Error('Start response lost'))
            .mockRejectedValueOnce(new Error('Start response lost')).mockReturnValueOnce(rejoin.promise);
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const acceptedContext = { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } };
        const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
        const readRun = async (id: string) => {
            if (id !== run.id) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return { run, definition: rounds, authoredDefinition: rounds, acceptedContext, checkpoint: null, callerAccess: { canEdit: true } };
        };
        const screen = await renderRunScreen({ run, definition: rounds, acceptedContext });
        detailActions.getRun.mockImplementation(readRun);
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-another-round')).not.toBeNull());
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(2));
        const original = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        await screen.unmount();
        const remounted = await renderRunScreen({ run, definition: rounds, acceptedContext });
        detailActions.getRun.mockImplementation(readRun);
        await act(async () => { rejoin.reject(new Error('Rejoin response lost')); });
        await vi.waitFor(() => expect(remounted.findHostByTestId('workflow-run-again-refused')).not.toBeNull());
        expect(remounted.findHostByTestId('workflow-run-again-pending')).toBeNull();
        expect(routerSpy.push).not.toHaveBeenCalled();
        await remounted.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(4));
        expect(runStartCalls().map(([, input]) => WorkflowRunStartRequestV1Schema.parse(input))).toEqual([
            original, original, original, original,
        ]);
    });

    it('reviews an unresolved Run again as the request it re-sends, read-only, across leaving and returning to the Run', async () => {
        startResponse.mockRejectedValue(new Error('Start response lost'));
        const briefed = { ...DEFINITION, inputs: [{ name: 'brief', valueType: 'string' as const, required: true }] };
        const acceptedContext = { ...ACCEPTED_CONTEXT, inputs: { brief: 'Accepted brief' } };
        const runA = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'succeeded', origin: { kind: 'direct' } });
        const runB = createWorkflowRunSummaryFixture({ id: '22222222-2222-4222-8222-222222222222', state: 'succeeded', origin: { kind: 'direct' } });
        const readRun = async (id: string) => {
            const run = id === runA.id ? runA : id === runB.id ? runB : null;
            if (!run) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return { run, definition: briefed, authoredDefinition: briefed, acceptedContext, checkpoint: null, callerAccess: { canEdit: true } };
        };
        const screen = await renderRunScreen({ run: runA, definition: briefed, acceptedContext });
        detailActions.getRun.mockImplementation(readRun);
        await screen.pressByTestIdAsync('workflow-run-run-again');
        act(() => screen.changeTextByTestId('new-session-composer-input', 'Reviewed brief'));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.retry.action'));
        const original = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(original.inputs).toEqual({ brief: 'Reviewed brief' });
        // What the review shows is what Try again sends: an edit cannot silently diverge from it.
        act(() => screen.changeTextByTestId('new-session-composer-input', 'Edited after the lost reply'));
        expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Reviewed brief');
        expect(screen.findByTestId('workflow-run-inputs-reason-text')?.props.children).toBe('workflows.start.retry.runAgain');
        await screen.unmount();
        // Another Run is its own intent, reviewed with its own editable values.
        routeState.runId = runB.id;
        const other = await renderRunScreen({ run: runB, definition: briefed, acceptedContext });
        detailActions.getRun.mockImplementation(readRun);
        await other.pressByTestIdAsync('workflow-run-run-again');
        expect(other.findByTestId('new-session-composer-input')?.props.value).toBe('Accepted brief');
        expect(other.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.start');
        await other.unmount();
        routeState.runId = runA.id;
        const returned = await renderRunScreen({ run: runA, definition: briefed, acceptedContext });
        detailActions.getRun.mockImplementation(readRun);
        await returned.pressByTestIdAsync('workflow-run-run-again');
        expect(returned.findByTestId('new-session-composer-input')?.props.value).toBe('Reviewed brief');
        const sent = runStartCalls().length;
        await returned.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls().length).toBeGreaterThan(sent));
        expect(WorkflowRunStartRequestV1Schema.parse(runStartCalls()[sent]?.[1])).toEqual(original);
        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('keeps Another round its own request while an ordinary Run again is unresolved', async () => {
        startResponse.mockRejectedValue(new Error('Start response lost'));
        const rounds = { ...DEFINITION, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false, default: null }] };
        const acceptedContext = { ...ACCEPTED_CONTEXT, inputs: { previousRoundContext: null } };
        const screen = await renderRunScreen({ definition: rounds, acceptedContext });
        const readRun = detailActions.getRun.getMockImplementation()!;
        detailActions.getRun.mockImplementation(async (id, signal) => {
            if (id !== routeState.runId) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
            return readRun(id, signal);
        });
        await reviewRunAgain(screen);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.accessibilityLabel).toBe('workflows.start.retry.action'));
        const ordinary = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]);
        expect(ordinary.source).not.toMatchObject({ replay: { intent: 'another_round' } });
        const sent = runStartCalls().length;
        await screen.pressByTestIdAsync('workflow-run-another-round');
        await vi.waitFor(() => expect(runStartCalls().length).toBeGreaterThan(sent));
        // The pressed control names Another round, so Another round is what is sent, under its own id.
        const round = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[sent]?.[1]);
        expect(round.source).toMatchObject({ replay: { intent: 'another_round' } });
        expect(round.runId).not.toBe(ordinary.runId);
    });

    it('does not let a late Run-again completion navigate after this mounted screen changes Runs', async () => {
        const admission = createDeferred<WorkflowRunStartResultV1>();
        startResponse.mockImplementationOnce(async () => admission.promise);
        const screen = await renderRunScreen();
        await reviewRunAgain(screen);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));

        routeState.runId = '22222222-2222-4222-8222-222222222222';
        const runB = createWorkflowRunSummaryFixture({
            id: '22222222-2222-4222-8222-222222222222', state: 'running', origin: { kind: 'direct' },
        });
        detailActions.getRun.mockResolvedValue({
            run: runB,
            callerAccess: { canEdit: true },
            definition: DEFINITION,
            authoredDefinition: DEFINITION,
            acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null,
        });
        detailActions.listInvocations.mockResolvedValue(invocationPage([]));
        await screen.update(createRunScreenElement());
        await act(async () => {});
        expect(readContentProps()?.run.id).toBe('22222222-2222-4222-8222-222222222222');

        admission.resolve({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: '55555555-5555-4555-8555-555555555555' }) });
        await act(async () => {});

        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it.each([1440, 390])('opens Save as workflow in the real editor under StrictMode at %i without writing', async (width) => {
        platformViewport.width = width;
        const screen = await renderRunScreen({ acceptedContext: { ...ACCEPTED_CONTEXT, metadata: { title: 'Release review', description: 'Accepted description' } } });
        const saveAsWorkflow = readContentProps()?.onSaveAsWorkflow;

        act(() => { saveAsWorkflow?.(); });
        await act(async () => {});
        const route = routerSpy.push.mock.calls.at(-1)?.[0] as {
            pathname: string; params: { reviewedRunSeedId: string };
        } | undefined;
        expect(route).toEqual({ pathname: '/workflows/new', params: { reviewedRunSeedId: expect.any(String) } });
        if (route === undefined) throw new Error('Expected the unsaved review route');
        expect(machineRpcSpy).not.toHaveBeenCalled();
        expect(readContentProps()?.saveAsWorkflowPending).toBe(false);
        await openEditorAfterRouteHydration(screen, { kind: 'new', reviewedRunSeedId: route.params.reviewedRunSeedId });
        expect(screen.findByTestId('workflow-editor-reviewed-run-missing') === null).toBe(true);
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ name: 'Release review', blocks: DEFINITION.blocks });
        expect(screen.findByType(WorkflowEditorBody).props).toMatchObject({
            description: 'Accepted description',
            projectTarget: ACCEPTED_CONTEXT.workspaceTarget.project,
        });
        expect(readWorkflowReviewedRunSeed(route.params.reviewedRunSeedId)).toBeNull();
        expect(actionTransport.mock.calls.some(([id]) => id === 'workflow.definition.create')).toBe(false);
    });

    it.each(['new-session', 'trigger', 'definition-copy', 'reviewed-run'] as const)('adopts the next %s seed on the same mounted editor', async (kind) => {
        const screen = await renderRunScreen();
        const first = createUnsavedEditorSource(kind, 'First draft');
        const second = createUnsavedEditorSource(kind, 'Second draft');
        const draw = (source: WorkflowEditorSource) => <AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>;
        await screen.update(draw(first));
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].name).toBe('First draft');
        await screen.update(draw(second));
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].name).toBe('Second draft');
        // A committed intake consumes B's original handle, not the already-consumed A handle.
        if (second.kind !== 'new') throw new Error('Expected the unsaved replacement source');
        const secondId = second.reviewedRunSeedId ?? second.newSessionDraftSeedId ?? second.triggerWorkflowSeedId ?? second.definitionDraftSeedId;
        if (secondId === undefined) throw new Error('Expected the replacement seed handle');
        const read = kind === 'new-session' ? readNewSessionAutomationHandoffSeed : kind === 'trigger' ? readTriggerWorkflowSeed
            : kind === 'definition-copy' ? readWorkflowDefinitionDraftSeed : readWorkflowReviewedRunSeed;
        expect(read(secondId)).toBeNull();
    });

    it.each(['new-session', 'trigger', 'definition-copy', 'reviewed-run'] as const)('withdraws the mounted %s seed on same-Account lifetime retirement', async (kind) => {
        const screen = await renderRunScreen();
        const source = createUnsavedEditorSource(kind, 'Private draft');
        await screen.update(<AppPaneProvider><WorkflowEditorHostScreen source={source} /></AppPaneProvider>);
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get().blocks[0].name).toBe('Private draft');
        await act(async () => retireActiveServerAccountScopeLifetime());
        expect(screen.findByTestId('workflow-editor-account-changed')).not.toBeNull();
        expect(actionTransport.mock.calls.some(([id]) => id === 'workflow.definition.create' || id === 'workflow.trigger.update')).toBe(false);
    });

    it('retains a definition copy through speculative editor rendering and refuses reuse after commit', async () => {
        const screen = await renderRunScreen();
        const seedId = storeWorkflowDefinitionDraftSeed({
            name: 'Copied workflow', description: 'Copied description', definition: DEFINITION,
        });
        await openEditorAfterRouteHydration(screen, { kind: 'new', definitionDraftSeedId: seedId });
        expect(screen.findByTestId('workflow-editor-draft-unavailable') === null).toBe(true);
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ name: 'Copied workflow', blocks: DEFINITION.blocks });
        expect(screen.findByType(WorkflowEditorBody).props).toMatchObject({ description: 'Copied description' });
        expect(readWorkflowDefinitionDraftSeed(seedId)).toBeNull();
        await screen.unmount();
        const reopened = await renderScreen(<AppPaneProvider>
            <WorkflowEditorHostScreen source={{ kind: 'new', definitionDraftSeedId: seedId }} />
        </AppPaneProvider>);
        expect(reopened.findByTestId('workflow-editor-draft-unavailable')).not.toBeNull();
        expect(actionTransport.mock.calls.some(([id]) => id === 'workflow.definition.create')).toBe(false);
    });

    it.each(['new-session', 'trigger'] as const)('retains the %s unsaved seed through speculative editor rendering', async (kind) => {
        const screen = await renderRunScreen();
        const seedId = kind === 'new-session'
            ? storeNewSessionAutomationHandoffSeed({
                name: 'Captured session', description: 'Session description', enabled: true,
                draft: buildWorkflowEditorDraftFromDefinition({ draftId: 'captured-session', name: 'Captured session', definition: DEFINITION }),
                project: ACCEPTED_CONTEXT.workspaceTarget.project, triggers: [],
            })
            : storeTriggerWorkflowSeed({
                definition: DEFINITION,
                retarget: { scope: 'account', automationId: 'automation-1', expectedRevision: 1 },
            });
        const source: WorkflowEditorSource = kind === 'new-session'
            ? { kind: 'new', newSessionDraftSeedId: seedId }
            : { kind: 'new', triggerWorkflowSeedId: seedId };
        await openEditorAfterRouteHydration(screen, source);
        expect(screen.findByType(WorkflowEditorBody).props.draftStore.get().blocks).toEqual(DEFINITION.blocks);
        if (kind === 'new-session') {
            expect(screen.findByType(WorkflowEditorBody).props.draftStore.get()).toMatchObject({ name: 'Captured session' });
            expect(screen.findByType(WorkflowEditorBody).props).toMatchObject({
                description: 'Session description',
                projectTarget: ACCEPTED_CONTEXT.workspaceTarget.project,
            });
            expect(readNewSessionAutomationHandoffSeed(seedId)).toBeNull();
        } else {
            expect(readTriggerWorkflowSeed(seedId)).toBeNull();
        }
        expect(actionTransport.mock.calls.some(([id]) => id === 'workflow.definition.create' || id === 'workflow.trigger.update')).toBe(false);
    });

    it.each(['new-session', 'trigger'] as const)('refuses the %s handoff after its Account lifetime retires', async (kind) => {
        await renderRunScreen();
        const seedId = kind === 'new-session'
            ? storeNewSessionAutomationHandoffSeed({
                name: 'Captured session', description: null, enabled: true,
                draft: buildWorkflowEditorDraftFromDefinition({ draftId: 'captured-session', name: 'Captured session', definition: DEFINITION }),
                project: null, triggers: [],
            })
            : storeTriggerWorkflowSeed({
                definition: DEFINITION, retarget: { scope: 'account', automationId: 'automation-1', expectedRevision: 1 },
            });
        const read = kind === 'new-session' ? readNewSessionAutomationHandoffSeed : readTriggerWorkflowSeed;
        expect(readWorkflowReviewedRunSeed(seedId)).toBeNull();
        await act(async () => retireActiveServerAccountScopeLifetime());
        expect(read(seedId) === null).toBe(true);
    });

    /**
     * Leaving the Run detail is the same question as changing Runs on it.
     *
     * The repeat was admitted, so it is never discarded; but this screen is gone
     * and pushing its route would take over whatever the person opened instead.
     */
    it('does not let a late Run-again completion navigate after this screen closes', async () => {
        const admission = createDeferred<WorkflowRunStartResultV1>();
        startResponse.mockImplementationOnce(async () => admission.promise);
        const screen = await renderRunScreen();
        await reviewRunAgain(screen);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));

        await screen.unmount();

        admission.resolve({ admission: 'created', run: createWorkflowRunSummaryFixture({ id: '66666666-6666-4666-8666-666666666666' }) });
        await act(async () => {});

        expect(routerSpy.push).not.toHaveBeenCalled();
    });

    it('keeps Run history until its destructive confirmation is accepted', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'succeeded', workflowCustodyState: 'settled',
            availability: { cancel: false, pause: false } });
        const screen = await renderRunScreen({ run });
        act(() => { readContentProps()?.onDelete?.(); });
        await act(async () => {});
        expect(detailActions.deleteRun).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(screen.findByTestId('actions.confirmation-review.decision-reject')).not.toBeNull());
        await screen.pressByTestIdAsync('actions.confirmation-review.decision-reject');
        expect(detailActions.deleteRun).not.toHaveBeenCalled();
        expect(storeState.state.workflowRunsById[workflowRunStoreKey(run.id)]).toBeDefined();
        expect(routerSpy.back).not.toHaveBeenCalled();
    });

    /**
     * A destructive control is held to the same fence as navigation: once the
     * screen is gone, the deletion it was collecting consent for neither retires
     * the shared row nor pops a route this screen no longer owns.
     */
    it('does not let a late delete completion retire the shared row or navigate back after this screen closes', async () => {
        const deletion = createDeferred<Readonly<{ deleted: true; runId: string }>>();
        detailActions.deleteRun.mockImplementationOnce(async () => deletion.promise);
        const screen = await renderRunScreen({
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111',
                state: 'succeeded',
                origin: { kind: 'direct' },
                workflowCustodyState: 'settled',
                availability: { cancel: false, pause: false },
            }),
        });
        const onDelete = readContentProps()?.onDelete;
        expect(onDelete).toBeTypeOf('function');

        act(() => { onDelete?.(); });
        await act(async () => {});
        await screen.pressByTestIdAsync('actions.confirmation-review.decision-approve');
        await vi.waitFor(() => expect(detailActions.deleteRun).toHaveBeenCalledTimes(1));

        await screen.unmount();

        deletion.resolve({ deleted: true, runId: '11111111-1111-4111-8111-111111111111' });
        await act(async () => {});

        expect(routerSpy.back).not.toHaveBeenCalled();
        expect(storeState.state.workflowRunsById[workflowRunStoreKey('11111111-1111-4111-8111-111111111111')]).toBeDefined();
    });

    it('repeats a Run under exactly the execution target its accepted context froze', async () => {
        const screen = await renderRunScreen();
        expect(readContentProps()?.onRunAgain).toBeTypeOf('function');
        await reviewRunAgain(screen);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        await vi.waitFor(() => expect(runStartCalls()).toHaveLength(1));
        expect(runStartCalls()[0]?.[1]).toMatchObject({
            executionTarget: { kind: 'detached_run' },
        });
        expect(runStartCalls()[0]?.[2]).toMatchObject({
            externalActionTarget: { kind: 'machine', machineId: 'machine-1', project: { directory: '/Users/me/project' } },
        });
        const admittedId = WorkflowRunStartRequestV1Schema.parse(runStartCalls()[0]?.[1]).runId;
        expect(storeState.state.workflowRunsById[workflowRunStoreKey(admittedId)]?.summary).toMatchObject({ id: admittedId, state: 'queued' });
        expect(routerSpy.push).toHaveBeenCalledWith(`/workflows/runs/${admittedId}?serverId=${encodeURIComponent(storeState.state.profileScope!.serverId)}`);
    });

    it('supplies the derived structural identity of unopened rows to the shared Run body', async () => {
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running', origin: { kind: 'direct' } }),
            invocations: [
                createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
                createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1' }),
            ],
        });

        expect(readContentProps()?.invocationStructure?.get('44444444-4444-4444-8444-444444444444')).toMatchObject({
            nodeId: 'analyze',
            blockId: 'analyze',
        });
    });

    it('projects an opened participant Session title into Map occurrence names through the real paged read', async () => {
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
        const session = createSessionFixture({ id: 'panel-reviewer', serverId: servedHomeId,
            metadata: { path: '/project', host: 'reviewer', summary: { text: 'Release reviewer', updatedAt: 1 } } });
        getStorage().getState().applySessions([session]);
        expect(readSessionDisplayTitle({ serverId: servedHomeId, sessionId: session.id })).toBe('Release reviewer');
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, sequence: '0' });
        const loop = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', parentRecordId: root.id, memberOrdinal: '0', sequence: '1' });
        const frame = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555', parentRecordId: loop.id, memberOrdinal: '0', sequence: '2' });
        const leaf = createWorkflowInvocationIndexFixture({ id: '66666666-6666-4666-8666-666666666666', parentRecordId: frame.id, memberOrdinal: '0', sequence: '3' });
        const definition = createWorkflowDefinitionFixture({ blocks: [{ kind: 'loop', id: 'panel', repetition: { kind: 'items',
            items: { kind: 'literal', value: [] }, execution: 'parallel', failurePolicy: 'collect_outcomes' }, body: [{
                kind: 'step', id: 'review', execution: { participant: { kind: 'item', field: 'value' } },
                document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' },
            }] }] });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'step',
            attempt: leaf.attempt, logicalInvocationRecordId: leaf.id,
            invocationPath: { blockId: 'review', scope: [{ kind: 'iteration', blockId: 'panel', index: 0 }] },
            execution: { kind: 'session', sessionId: session.id, localInputId: 'review-input' } });
        await renderRunScreen({ definition, invocations: [root, loop, frame, leaf],
            invocationDetails: [{ index: leaf, progress, parentRevision: 1 }] });
        await vi.waitFor(() => {
            expect(readContentProps()?.sessionDisplayLabelsById?.get(session.id)).toBe('Release reviewer');
            expect(readContentProps()?.invocationStructure?.get(leaf.id)?.occurrence).toEqual([
                { kind: 'item', blockId: 'panel', index: 0, displayLabel: 'Release reviewer' },
            ]);
        });
        await act(async () => {
            getStorage().getState().applySettingsLocal({ sessionListHiddenTagIdsWhileRecording: { [servedHomeId]: ['private'] } });
            getStorage().getState().setSessionTagAssignmentsOptimistic(servedHomeId, session.id, ['private']);
            setScreenSharingPrivacyActive(true);
        });
        expect((await import('@/sync/store/sessionRecordingVisibility')).readSessionRecordingVisibility()({ serverId: servedHomeId, sessionId: session.id })).toBe(false);
        expect(readContentProps()?.sessionDisplayLabelsById?.get(session.id)).toBe('message.sessionReferenceUnavailable');
        expect(readContentProps()?.invocationStructure?.get(leaf.id)?.occurrence).toEqual([
            { kind: 'item', blockId: 'panel', index: 0, displayLabel: 'message.sessionReferenceUnavailable' },
        ]);
        await act(async () => setScreenSharingPrivacyActive(false));
        expect(readContentProps()?.sessionDisplayLabelsById?.get(session.id)).toBe('Release reviewer');

    });

    it.each([
        'workspace_unavailable',
        'conversation_workspace_mismatch',
        'source_workspace_unavailable',
        'committed_revision_unavailable',
        'workspace_conflict',
        'scm_unavailable',
    ] as const)('offers a reviewed new Run — never a silent repeat — for %s', async (code) => {
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
            createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'needs_attention',
            }),
        ];
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1',
                    invocationPath: { blockId: 'analyze', scope: [] },
                    blockKind: 'step',
                    attempt: '0',
                    logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                    reason: { code },
                },
            },
        });
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', origin: { kind: 'direct' },
                // Nothing is waiting for a stop to be confirmed, so the reviewed
                // new Run is genuinely reachable rather than blocked behind
                // `workflow_outcome_unresolved`.
                workflowCustodyState: 'settled',
                availability: { cancel: false, pause: false },
            }),
            invocations,
        });
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});

        expect(readContentProps()?.onStartReviewedNewRun).toBeTypeOf('function');
        // Exactly one D4 arm: no restoration producer exists here, so the screen
        // hands down no restore handler either.
        expect(readContentProps()?.onRestoreWorkspace).toBeUndefined();
        await act(async () => requireDefined(
            readContentProps()?.onStartReviewedNewRun,
            'Expected a reviewed-new-Run handler',
        )());
        await act(async () => {});

        // When exact restoration is unavailable, D4 opens a reviewed new Run.
        // Nothing may be admitted before the person presses Run there.
        expect(runStartCalls()).toHaveLength(0);
        const route = routerSpy.push.mock.calls.at(-1)?.[0] as {
            pathname: string; params: { reviewedRunSeedId: string };
        } | undefined;
        expect(route).toMatchObject({ pathname: '/workflows/new', params: { reviewedRunSeedId: expect.any(String) } });
        if (route === undefined) throw new Error('Expected the reviewed Run route');
        expect(readWorkflowReviewedRunSeed(route.params.reviewedRunSeedId)).toMatchObject({
            definition: DEFINITION, supersededRunId: '11111111-1111-4111-8111-111111111111',
        });
    });

    it('restores the selected invocation workspace on the Run Machine without silently starting a new Run', async () => {
        // The native boundary confirms this constructed failed input has stopped.
        nativeRecoveryEvidence.set('44444444-4444-4444-8444-444444444444',
            { activity: 'not_active', canReattach: false, canContinueConversation: false });
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
            createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'failed',
            }),
        ];
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'analyze', scope: [] },
                    blockKind: 'step', attempt: '0', logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                    reason: { code: 'workspace_unavailable' },
                    recovery: {
                        conversation: 'fresh_agent',
                        input: {
                            kind: 'replacement',
                            value: {
                                document: { text: 'work', references: [], attachments: [] },
                                input: ['recorded context'],
                            },
                        },
                    },
                    workspace: {
                        creationIntent: {
                            kind: 'git_worktree', sourceDirectory: '/Users/me/project', baseRef: 'a'.repeat(40),
                            displayName: 'workflow-analyze', branchMode: 'new',
                        },
                        descriptor: {
                            machineId: 'machine-1', directory: '/Users/me/project/.worktrees/workflow-analyze',
                            checkoutRootPath: '/Users/me/project/.worktrees/workflow-analyze',
                            checkout: { kind: 'git_worktree', branchName: 'workflow-analyze' },
                        },
                    },
                },
                recoveryAvailability: {
                    reattach: { kind: 'unavailable', reason: 'execution_not_admitted' },
                    retry: { kind: 'unavailable', reason: 'workspace_unavailable' },
                    continueSameConversation: { kind: 'unavailable', reason: 'workspace_unavailable' },
                    continueFreshAgent: { kind: 'unavailable', reason: 'workspace_unavailable' },
                    restoreWorkspace: { kind: 'available' },
                },
            },
        });
        keyInvocationReads(invocations);
        const run = createWorkflowRunSummaryFixture({ sourceArtifactId: null, ownerAccountId: 'account-1', visibleTeamId: null,
            id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', revision: 1, machineId: 'machine-1', origin: { kind: 'direct' },
            workflowCustodyState: 'settled',
            availability: { cancel: false, pause: false, restoreWorkspace: true },
        });
        detailActions.restoreWorkspace.mockResolvedValue({ run: { ...run, state: 'running', revision: 2 }, intent: 'resumed' });
        await renderRunScreen({ run, invocations });
        await vi.waitFor(() => expect(readContentProps()?.invocationsLoaded).toBe(true));
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await vi.waitFor(() => expect(readContentProps()?.onRestoreWorkspace).toBeTypeOf('function'));
        // Restoration resumes this Run, so the arm that would repeat its
        // completed work is not offered beside it.
        expect(readContentProps()?.onStartReviewedNewRun).toBeUndefined();
        await act(async () => readContentProps()?.onRestoreWorkspace?.());
        await act(async () => {});

        expect(detailActions.restoreWorkspace).toHaveBeenCalledWith({
            mode: 'recover', runId: '11111111-1111-4111-8111-111111111111', expectedRevision: 1,
            invocations: [{
                kind: 'restore_workspace', invocation: { recordId: '44444444-4444-4444-8444-444444444444' },
                conversation: 'fresh_agent',
                input: {
                    kind: 'replacement',
                    value: {
                        document: { text: 'work', references: [], attachments: [] },
                        input: ['recorded context'],
                    },
                },
            }],
        }, 'machine-1', undefined);
        expect(runStartCalls()).toHaveLength(0);
        expect(routerSpy.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/workflows/new' }));
    });

    it('requires acknowledgement of an uncertain prior attempt before it will submit a retry', async () => {
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'needs_attention',
            }),
        ];
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1',
                    invocationPath: { blockId: 'analyze', scope: [] },
                    blockKind: 'step',
                    attempt: '0',
                    logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                    uncertainPriorEffects: { activity: 'stopped' },
                    execution: { kind: 'detached_run', runId: 'retained-retry-execution', localInputId: 'retained-retry-input', runtimeSelection: {} },
                },
                recoveryAvailability: {
                    reattach: { kind: 'unavailable', reason: 'invocation_not_recoverable' },
                    retry: { kind: 'available', causalInvocationIds: ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'] },
                    continueSameConversation: { kind: 'available' },
                    continueFreshAgent: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                    restoreWorkspace: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                },
            },
        });
        detailActions.retryInvocation.mockResolvedValue({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
            invocation: invocations[1], disposition: 'accepted',
        });
        nativeRecoveryEvidence.set(invocations[1]!.id, { activity: 'not_active', canReattach: true, canContinueConversation: true });
        keyInvocationReads(invocations);
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', origin: { kind: 'direct' },
                availability: { cancel: false, pause: false },
            }),
            invocations,
        });
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});

        const replacement = {
            conversation: 'same_conversation' as const,
            document: { text: 'Retry the reviewed objective', references: [], attachments: [] },
            input: ['reviewed context'],
        };
        expect(nativeRecoveryReads).toContain(invocations[1]!.id);
        await act(async () => requireDefined(
            readContentProps()?.onRetryWithReplacement,
            'Expected a same-conversation replacement retry handler',
        )(replacement));
        await act(async () => {});
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();

        await act(async () => requireDefined(
            readContentProps()?.onAcknowledgeUncertainPriorEffects,
            'Expected an uncertain-effects acknowledgement handler',
        )());
        await act(async () => requireDefined(
            readContentProps()?.onRetryWithReplacement,
            'Expected a same-conversation replacement retry handler',
        )(replacement));
        await act(async () => {});
        await vi.waitFor(() => expect(detailActions.retryInvocation).toHaveBeenCalledTimes(1));
        expect(detailActions.retryInvocation.mock.calls[0]?.[0]).toMatchObject({
            acknowledgeUncertainPriorEffects: true,
            causalInvocationIds: ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'],
            conversation: 'same_conversation',
            input: {
                kind: 'replacement',
                value: { document: replacement.document, input: replacement.input },
            },
        });
    });

    it.each(['action', 'if', 'loop'] as const)('retries a recoverable %s with the owner\'s causal set, its original input and no replacement', async (blockKind) => {
        const rootId = '66666666-6666-4666-8666-666666666666';
        const selectedId = '44444444-4444-4444-8444-444444444444';
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: rootId, sequence: '0', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({ id: selectedId, parentRecordId: rootId, sequence: '1', lifecycle: 'failed' }),
        ];
        const causalInvocationIds = [rootId, selectedId];
        const notPrepared = { kind: 'unavailable' as const, reason: 'recovery_not_prepared' as const };
        nativeRecoveryEvidence.set(selectedId, { activity: 'not_active', canReattach: false, canContinueConversation: false });
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'projector', scope: [] },
                    blockKind, attempt: '0', logicalInvocationRecordId: selectedId,
                },
                recoveryAvailability: {
                    reattach: { kind: 'unavailable', reason: 'invocation_not_recoverable' },
                    retry: { kind: 'available', causalInvocationIds },
                    continueSameConversation: notPrepared, continueFreshAgent: notPrepared, restoreWorkspace: notPrepared,
                },
            },
        });
        detailActions.retryInvocation.mockResolvedValue({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
            invocation: invocations[1], disposition: 'accepted',
        });
        keyInvocationReads(invocations);
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', origin: { kind: 'direct' },
                availability: { cancel: false, pause: false },
            }),
            invocations,
        });
        await act(async () => readContentProps()?.onSelectInvocation(selectedId));
        await act(async () => {});

        // No Agent conversation belongs to this invocation, so none of its handlers is wired.
        expect(readContentProps()?.onRetrySameConversation).toBeUndefined();
        expect(readContentProps()?.onRetryFreshAgent).toBeUndefined();
        expect(readContentProps()?.onRetryWithReplacement).toBeUndefined();
        await act(async () => requireDefined(readContentProps()?.onRetry, 'Expected a plain Retry handler')());
        await act(async () => {});
        expect(detailActions.retryInvocation).toHaveBeenCalledTimes(1);
        expect(detailActions.retryInvocation.mock.calls[0]?.[0]).toMatchObject({
            runId: '11111111-1111-4111-8111-111111111111',
            expectedRevision: 1,
            invocation: { recordId: selectedId },
            causalInvocationIds,
            conversation: 'fresh_agent',
            input: { kind: 'original' },
        });
    });

    it('says that the computer the Home made for only this paused Run keeps using hours', async () => {
        const { answerHomeProvidedComputer } = await import('@/dev/testkit/fixtures/homeProvidedComputerFixture');
        const run = createWorkflowRunSummaryFixture({ state: 'paused', origin: { kind: 'direct' }, workflowCustodyState: 'settled' });
        const computer = answerHomeProvidedComputer({ homeId: 'srv_workflow_run_screen', custodianAccountId: 'account-a',
            enrollmentAccountId: 'account-a', enrolledMachineId: run.machineId!, homePower: undefined, homeStop: true, creationRequestId: run.id });
        homeComputer = path => path === '/v1/machines/managed/actions/list' ? { machines: [computer] } : undefined;
        const screen = await renderRunScreen({ run });
        await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
        const machine = { ...getStorage().getState().machines[run.machineId!]!,
            managedMachineRef: { homeId: computer.machine.homeId, managedId: computer.machine.id } };
        await vi.waitFor(async () => {
            // The page's own Machine list read can still answer after this record and replace it.
            await act(async () => getStorage().getState().applyMachines([machine], false,
                { sourceServerId: servedHomeId, sourceAccountId: 'account-a' }));
            expect(screen.findHostByTestId('workflow-run-computer-hours')?.props.children).toBe('cloudComputers.staysOnForRun');
        });
    });

    it.each([
        { width: 'phone', press: true }, { width: 'desktop', press: true }, { width: 'desktop', press: false },
    ] as const)('goes on with an interrupted Run on a sleeping computer with one press on Retry ($width, pressed here: $press)', async ({ width, press }) => {
        if (width === 'phone') Object.assign(platformViewport, { width: 390, height: 844 });
        const { ManagedMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { t } = await import('@/text');
        const run = createWorkflowRunSummaryFixture({ state: 'interrupted', origin: { kind: 'direct' }, workflowCustodyState: 'settled',
            availability: { cancel: true, pause: false } });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'needs_attention' });
        const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, sequence: '1', lifecycle: 'failed' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'action', attempt: '0',
            logicalInvocationRecordId: step.id, invocationPath: { blockId: 'analyze', scope: [] },
            execution: { kind: 'action', actionId: 'machine.command.run', actionRequestId: 'request', localInputId: 'command', input: {} },
            reason: { code: 'command_failed', message: 'The command failed.' } });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: step, parentRevision: run.revision, progress } });
        keyInvocationReads([root, step]);
        let answerRetry: () => void = () => {};
        detailActions.retryInvocation.mockImplementation(() => new Promise(resolve => {
            answerRetry = () => resolve({ run: { ...run, state: 'running', revision: run.revision + 1 }, invocation: step, disposition: 'accepted' });
        }));
        const provider = { pluginId: 'happier.machine.e2b', localId: 'e2b' };
        const asleep = ManagedMachineV1Schema.parse({ id: 'cloud-machine', homeId: 'srv_workflow_run_screen', custodianAccountId: 'account-a',
            enrolledMachineId: run.machineId, launch: { provider, schemaVersion: 1, name: 'B cloud', choices: {} }, homePower: true,
            resource: { contributionRef: provider, schemaVersion: 1, value: { sandboxId: 'sandbox' } },
            allocation: 'bound', creationState: 'active', desired: 'suspend', desiredWhen: 'now', intentRevision: 2,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
            observation: { availability: 'present', power: 'suspended', storage: 'retained', observedAt: 1 } });
        const started: unknown[] = [];
        homeComputer = (path, input) => {
            if (path === '/v1/machines/managed/actions/list') return { machines: [asleep] };
            if (path === '/v1/machines/managed/actions/get') return 'managedIds' in fixtureRecord(input)
                ? { items: [{ managedId: asleep.id, read: asleep }] } : asleep;
            if (path.startsWith('/v1/machines/managed/') || path.includes('power.set')) {
                started.push(input);
                return { kind: 'accepted', managedId: asleep.id, intentRevision: 3 };
            }
            return undefined;
        };
        // The computer is what knows whether the step still runs, so it can't be asked while it sleeps.
        nativeRecoveryFailure = 'target_unavailable';
        const source = { sourceServerId: servedHomeId, sourceAccountId: 'account-a' };
        const recorded = getStorage().getState().machines[run.machineId!]!;
        const machine = { ...recorded, presenceProtocolVersion: 1 as const, metadata: { ...recorded.metadata!, displayName: undefined, host: 'e2b.local' },
            managedMachineRef: { homeId: asleep.homeId, managedId: asleep.id } };
        const screen = await renderRunScreen({ run, invocations: [root, step], failedInvocation: step,
            failedInvocationDetails: [{ index: step, parentRevision: run.revision, progress }] });
        await vi.waitFor(() => expect(readContentProps()).toBeTruthy());
        await act(async () => recordMachineRequestFailed({ serverId: servedHomeId, accountId: 'account-a', machineId: run.machineId! }));
        await vi.waitFor(async () => {
            // The page's own Machine list read can still answer after this record and replace it.
            await act(async () => getStorage().getState().applyMachines([{ ...machine, active: false, activeAt: machine.activeAt + 4000,
                managedInputRuntime: { nativeReady: false, wakeState: 'asleep', state: 'asleep' as const } }], false, source));
            expect(readContentProps()?.waitingMachine?.action?.label).toBe(t('workflows.recovery.retry'));
            // The person's name for the computer, never the host its provider gave it.
            expect(readContentProps()?.machineName).toBe('B cloud');
        });
        // One way on: the page's Retry, and no line that says the choices come later.
        expect(readContentProps()?.failurePresentation?.recovery.canRetry).toBe(false);
        expect(screen.getTextContent()).not.toContain(t('workflows.recovery.choicesOnReconnect', { machine: readContentProps()!.machineName! }));
        if (press) {
            await screen.pressByTestIdAsync('workflow-run-machine-start');
            await vi.waitFor(() => expect(started).toHaveLength(1));
            expect(started[0]).toMatchObject({ action: 'machines.managed.power.set', input: { managedId: asleep.id, intent: 'resume' } });
        }
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();

        nativeRecoveryFailure = null;
        nativeRecoveryEvidence.set(step.id, { activity: 'not_active', canReattach: false, canContinueConversation: false });
        nativeRecoveryEvidence.set(root.id, { activity: 'not_active', canReattach: false, canContinueConversation: false });
        await act(async () => {
            getStorage().getState().applyMachines([{ ...machine, active: true, activeAt: machine.activeAt + 8000,
                managedInputRuntime: { nativeReady: true, wakeState: null, state: 'ready' as never } }], false, source);
            clearMachineRequestReachabilityForMachine({ serverId: servedHomeId, accountId: 'account-a' }, run.machineId!);
        });
        await vi.waitFor(async () => {
            await act(async () => {});
            if (press) expect(detailActions.retryInvocation).toHaveBeenCalledOnce();
            // Started elsewhere: the open step now has its own Retry, and nothing is retried unasked.
            else expect(readContentProps()?.onRetry).toBeTypeOf('function');
        });
        if (!press) return expect(detailActions.retryInvocation).not.toHaveBeenCalled();
        expect(detailActions.retryInvocation.mock.calls[0]?.[0]).toMatchObject({ runId: run.id, invocation: { recordId: step.id },
            input: { kind: 'original' } });
        // Until the computer answers, the pressed Retry stays, busy, and nothing says to stop the Run instead.
        expect(screen.findByTestId('workflow-run-machine-start')).not.toBeNull();
        expect(readContentProps()?.waitingMachine?.action).toBeUndefined();
        expect(screen.getTextContent()).not.toContain(t('workflows.recovery.nextStop'));
        await act(async () => answerRetry());
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('running'));
        // The failed attempt is still open here; the Run already goes on with a new one.
        expect(screen.getTextContent()).not.toContain(t('workflows.recovery.nextStop'));
        expect(screen.findByTestId('workflow-run-machine-start')).toBeNull();
    });

    it('wires no plain Retry for an Agent step', async () => {
        const rootId = '66666666-6666-4666-8666-666666666666';
        const selectedId = '44444444-4444-4444-8444-444444444444';
        nativeRecoveryEvidence.set(selectedId, { activity: 'not_active', canReattach: false, canContinueConversation: false });
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: rootId, sequence: '0', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({ id: selectedId, parentRecordId: rootId, sequence: '1', lifecycle: 'failed' }),
        ];
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'analyze', scope: [] },
                    blockKind: 'step', attempt: '0', logicalInvocationRecordId: selectedId,
                },
                recoveryAvailability: {
                    reattach: { kind: 'unavailable', reason: 'invocation_not_recoverable' },
                    retry: { kind: 'available', causalInvocationIds: [rootId, selectedId] },
                    continueSameConversation: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                    continueFreshAgent: { kind: 'available' },
                    restoreWorkspace: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                },
            },
        });
        keyInvocationReads(invocations);
        await renderRunScreen({
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', origin: { kind: 'direct' },
                availability: { cancel: false, pause: false },
            }),
            invocations,
        });
        await act(async () => readContentProps()?.onSelectInvocation(selectedId));
        await act(async () => {});
        expect(readContentProps()?.onRetry).toBeUndefined();
        expect(readContentProps()?.onRetryFreshAgent).toBeDefined();
    });

    it.each([
        { state: 'interrupted', machineProjection: 'present' },
        { state: 'interrupted', machineProjection: 'missing' },
        { state: 'interrupted', machineProjection: 'stale' },
        { state: 'cancelled', machineProjection: 'missing' },
    ] as const)(
        'presents canonical detached execution recovery after no_eligible_member ($state, Machine projection $machineProjection)', async ({ state, machineProjection }) => {
        const root = createWorkflowInvocationIndexFixture({
            id: '33333333-3333-4333-8333-333333333333', lifecycle: 'running', contentRevision: '16',
        });
        const completed = createWorkflowInvocationIndexFixture({
            id: '55555555-5555-4555-8555-555555555555', parentRecordId: root.id,
            sequence: '1', memberOrdinal: '0', lifecycle: 'completed', contentRevision: '9',
        });
        const step = createWorkflowInvocationIndexFixture({
            id: '44444444-4444-4444-8444-444444444444', parentRecordId: root.id,
            sequence: '2', memberOrdinal: '1', lifecycle: 'failed', contentRevision: '5',
        });
        detailActions.getInvocation.mockResolvedValue({ invocation: {
            index: step, parentRevision: 7,
            progress: {
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0',
                logicalInvocationRecordId: step.id, invocationPath: { blockId: 'detached-positive', scope: [] },
                reason: { code: 'no_eligible_member' },
                execution: { kind: 'detached_run', runId: 'failed-detached-execution',
                    localInputId: 'failed-detached-input', runtimeSelection: {} },
            },
        } });
        keyInvocationReads([root, completed, step], new Map([[completed.id, WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: completed.attempt,
            logicalInvocationRecordId: completed.id, invocationPath: { blockId: 'session-positive', scope: [] },
            execution: { kind: 'session', sessionId: 'completed-session', localInputId: 'completed-session-input' },
        })]]));
        // Stored progress contains no stopped-effects witness. Only the real
        // native recovery owner at the external Action boundary can offer fresh.
        nativeRecoveryEvidence.set(step.id, {
            activity: 'not_active', canReattach: false, canContinueConversation: false,
        });
        const screen = await renderRunScreen({
            run: createWorkflowRunSummaryFixture({ state, revision: 7, origin: { kind: 'direct' },
                workflowCustodyState: 'settled', availability: { cancel: false, pause: false } }),
            definition: createWorkflowDefinitionFixture({ blocks: [
                { ...DEFINITION.blocks[0]!, id: 'session-positive' },
                { ...DEFINITION.blocks[0]!, id: 'detached-positive' },
            ] }),
            invocations: [root, completed, step],
        });
        if (machineProjection === 'missing') await act(async () => {
            // Cold Run history can precede the Machine list. The real exact
            // Machine HTTP boundary above remains available in this Account.
            getStorage().setState({ machines: {}, machineListByServerId: {} });
        });
        if (machineProjection === 'stale') await act(async () => {
            recordMachineRequestFailed({ serverId: requireDefined(accountConnection ?? undefined, 'Account').serverId,
                accountId: 'account-a', machineId: 'machine-1' });
        });
        await act(async () => readContentProps()?.onSelectInvocation(step.id));
        await act(async () => {});
        const availability = readContentProps()?.selectedInvocationRecoveryAvailability;
        if (state === 'interrupted') {
            expect(availability?.retry).toEqual({ kind: 'available', causalInvocationIds: [step.id] });
            expect(availability?.continueFreshAgent).toEqual({ kind: 'available' });
            expect(nativeRecoveryReads).toContain(step.id);
            expect(readContentProps()?.onRetryFreshAgent).toBeTypeOf('function');
            expect(screen.findByTestId('workflow-run-retry-fresh')).not.toBeNull();
            if (machineProjection === 'present') {
                const scope = requireDefined(getStorage().getState().profileScope ?? undefined, 'Account scope');
                const observed = getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(step.runId, scope)];
                const opened = requireDefined(observed?.factsById[step.id]?.opened, 'Exact recovery content');
                // A history response issued before the exact read may settle afterwards.
                // Its content carries no recovery decision and must not withdraw the offered choice.
                await act(async () => getStorage().getState().applyWorkflowRunInvocationPage({
                    runId: step.runId, scope, invocations: [step], invocationDetails: [{ ...opened, parentRevision: 6 }],
                    parentRevision: 6, nextCursor: null, mode: 'refresh',
                }));
                expect(readContentProps()?.onRetryFreshAgent).toBeTypeOf('function');
                expect(screen.findByTestId('workflow-run-retry-fresh')).not.toBeNull();
            }
        } else {
            expect(availability?.continueFreshAgent).toEqual({ kind: 'unavailable', reason: 'run_not_interrupted' });
            expect(readContentProps()?.onRetryFreshAgent).toBeUndefined();
            expect(screen.findByTestId('workflow-run-retry-fresh')).toBeNull();
        }
        expect(readContentProps()?.selectedInvocationProgress?.reason?.code).toBe('no_eligible_member');
        expect(readContentProps()?.onRetrySameConversation).toBeUndefined();
        expect(readContentProps()?.onReattach).toBeUndefined();
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();
    });

    it.each(['unknown', 'not_active', 'misbound', 'offline'] as const)(
        'uses the execution owner recovery projection before offering a failed-before-admission leaf (%s)', async (activity) => {
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, sequence: '1', lifecycle: 'failed' });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: step, parentRevision: 1,
            progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0', logicalInvocationRecordId: step.id,
                invocationPath: { blockId: 'analyze', scope: [] }, reason: { code: 'target_unavailable' } },
        } });
        keyInvocationReads([root, step]);
        if (activity === 'not_active' || activity === 'misbound') nativeRecoveryEvidence.set(
            activity === 'misbound' ? root.id : step.id,
            { activity: 'not_active', canReattach: false, canContinueConversation: false },
        );
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ state: 'interrupted', origin: { kind: 'direct' },
            workflowCustodyState: 'settled', availability: { cancel: false, pause: false } }), invocations: [root, step] });
        if (activity === 'offline') await act(async () => {
            nativeRecoveryFailure = 'target_unavailable';
            recordMachineRequestFailed({ serverId: requireDefined(accountConnection ?? undefined, 'Account').serverId,
                accountId: 'account-a', machineId: 'machine-1' });
        });
        await act(async () => readContentProps()?.onSelectInvocation(step.id));
        await act(async () => {});
        const availability = readContentProps()?.selectedInvocationRecoveryAvailability;
        expect(availability?.continueFreshAgent.kind).toBe(activity === 'not_active' ? 'available' : 'unavailable');
        expect(readContentProps()?.onRetryFreshAgent === undefined).toBe(activity !== 'not_active');
        expect(readContentProps()?.onRetrySameConversation).toBeUndefined();
        expect(readContentProps()?.onReattach).toBeUndefined();
        expect(readContentProps()?.selectedInvocationProgress?.reason?.code).toBe('target_unavailable');
        expect(readContentProps()?.selectedInvocationProgress?.execution).toBeUndefined();
        if (activity === 'offline') expect(nativeRecoveryReads).toEqual([]);
        else {
            expect(nativeRecoveryReads).toContain(step.id);
            expect(nativeRecoveryReads.every(id => id === step.id)).toBe(true);
        }
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();
    });

    it.each(['unknown', 'offline', 'unavailable', 'denied', 'supplemental503', 'supplemental403', 'supplementalCancelled', 'supplementalRetired', 'supplementalFocusRetired'] as const)('keeps recovery content readable without inventing native continuation evidence (%s)', async (state) => {
        // This probe starts in the phone overview, then explicitly selects or reads the step.
        Object.assign(platformViewport, { width: 390, height: 844 });
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id, sequence: '1', lifecycle: 'needs_attention' });
        detailActions.getInvocation.mockResolvedValue({ invocation: { index: step, parentRevision: 1,
            progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0', logicalInvocationRecordId: step.id,
                invocationPath: { blockId: 'analyze', scope: [] }, uncertainPriorEffects: { activity: 'stopped' },
                execution: { kind: 'detached_run', runId: 'unobserved-execution', localInputId: 'unobserved-input', runtimeSelection: {} },
                recovery: { conversation: 'same_conversation', input: { kind: 'replacement', value: {
                    document: { text: 'Retained objective', references: [], attachments: [] }, input: [],
                } } },
            },
            // Stored availability is deliberately optimistic: it is never native evidence.
            recoveryAvailability: { retry: { kind: 'available', causalInvocationIds: [root.id, step.id] },
                reattach: { kind: 'available' }, continueSameConversation: { kind: 'available' },
                continueFreshAgent: { kind: 'available' }, restoreWorkspace: { kind: 'unavailable', reason: 'workspace_unavailable' } },
        } });
        keyInvocationReads([root, step]);
        nativeRecoveryFailure = state === 'unavailable' ? 'target_unavailable' : state === 'denied' ? 'run_access_denied' : null;
        supplementalRecoveryLookupFailure = state === 'supplemental403' ? 403 : state.startsWith('supplemental') ? 503 : null;
        await renderRunScreen({ run: createWorkflowRunSummaryFixture({ state: 'interrupted', origin: { kind: 'direct' },
            availability: { cancel: false, pause: false } }), invocations: [root, step] });
        if (state === 'offline') await act(async () => {
            nativeRecoveryFailure = 'target_unavailable';
            recordMachineRequestFailed({ serverId: requireDefined(accountConnection ?? undefined, 'Expected the restored Account').serverId,
                accountId: 'account-a', machineId: 'machine-1' });
        });
        if (state === 'offline') {
            const machine = requireDefined(getStorage().getState().machines['machine-1'], 'Expected the Run Machine');
            const retainedRoot = getStorage().getState();
            const activeAt = machine.activeAt + 1;
            await act(async () => {
                getStorage().getState().applyMachineActivityUpdates([
                    { id: machine.id, active: true, activeAt },
                ], { sourceServerId: requireDefined(accountConnection ?? undefined, 'Expected the restored Account').serverId,
                    sourceAccountId: 'account-a' });
                // Measure heartbeat ingress before pending Sync work can advance lastSyncAt.
                expect(getStorage().getState()).toBe(retainedRoot);
            });
            // Fresh activity remains online even though its failed request blocks reads.
            expect(readContentProps()?.machineLastSeenAt).toBeNull();
            expect(readContentProps()?.machineReachable).toBe(false);
            expect(machine.activeAt).toBe(activeAt - 1);
        }
        if (state === 'supplemental503' || state === 'supplemental403' || state === 'supplementalCancelled' || state === 'supplementalRetired' || state === 'supplementalFocusRetired') {
            const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
            const { createUiWorkflowAction } = await import('@/sync/ops/actions/workflowActionDeps');
            const account = await captureLazyActionAccountContext(servedHomeId);
            const controller = new AbortController();
            supplementalRecoveryLookupPending = true;
            supplementalRecoveryLookupEffect = state === 'supplementalCancelled'
                ? () => controller.abort()
                : state === 'supplementalFocusRetired' ? () => retireActiveServerAccountScopeLifetime()
                : state === 'supplementalRetired' ? () => TokenStorage.removeCredentialsForServerUrl('https://server-a', { serverId: servedHomeId })
                : undefined;
            try {
                await act(async () => {
                    const response = createUiWorkflowAction({ account })({ actionId: 'workflow.run.invocations.get',
                        input: { runId: step.runId, invocationId: step.id }, signal: controller.signal,
                        context: { surface: 'ui', authority: 'present_user', serverId: servedHomeId, runtimeAccountId: 'account-a' } });
                    if (state === 'supplementalCancelled') await expect(response).rejects.toBeInstanceOf(Error);
                    else if (state === 'supplemental403') await expect(response).rejects.toMatchObject({ status: 403 });
                    // Explicit Home Actions survive focused Sync retirement, and 503 preserves Account history.
                    else if (state === 'supplementalFocusRetired' || state === 'supplemental503') {
                        await expect(response).resolves.toMatchObject({ invocation: { index: { id: step.id },
                            progress: { recovery: { input: { value: { document: { text: 'Retained objective' } } } } } } });
                    }
                    else await expect(response).resolves.toEqual({ ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' });
                });
                expect(supplementalRecoveryLookupFailures).toEqual([state === 'supplemental403' ? 403 : 503]);
                expect(nativeRecoveryReads).toEqual([]);
            } finally { account.dispose(); }
            return;
        }
        await act(async () => readContentProps()?.onSelectInvocation(step.id));
        await act(async () => {});
        expect(readContentProps()?.selectedInvocationProgress?.recovery).toMatchObject({ input: { value: {
            document: { text: 'Retained objective' },
        } } });
        expect(readContentProps()?.selectedInvocationRecoveryAvailability?.continueSameConversation.kind).toBe('unavailable');
        if (state === 'unknown') expect(nativeRecoveryReads).toContain(step.id);
        else expect(nativeRecoveryReads).toEqual([]);
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();
    });

    it('submits a prepared continuation with every reviewed causal row and replacement input', async () => {
        const rootId = '66666666-6666-4666-8666-666666666666';
        const groupId = '33333333-3333-4333-8333-333333333333';
        const branchA = '55555555-5555-4555-8555-555555555555';
        const branchB = '99999999-9999-4999-8999-999999999999';
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: rootId, sequence: '0', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({ id: groupId, parentRecordId: rootId, sequence: '1', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({ id: branchA, parentRecordId: groupId, sequence: '2', lifecycle: 'failed' }),
            createWorkflowInvocationIndexFixture({ id: branchB, parentRecordId: groupId, memberOrdinal: '1', sequence: '3', lifecycle: 'cancelled' }),
            createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: branchA, memberOrdinal: '0', sequence: '4', lifecycle: 'failed',
            }),
            createWorkflowInvocationIndexFixture({
                id: '88888888-8888-4888-8888-888888888888', parentRecordId: branchB, memberOrdinal: '0', sequence: '5', lifecycle: 'cancelled',
            }),
        ];
        const causalInvocationIds = [groupId, branchA, branchB, invocations[4]!.id, invocations[5]!.id];
        const branchScope = (branchId: string) => [{ kind: 'branch' as const, blockId: 'panel', branchId }];
        const progressById = new Map(invocations.map(index => [index.id, WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', attempt: index.attempt, logicalInvocationRecordId: index.id,
            ...(index.id === rootId ? { blockKind: 'root', invocationPath: { blockId: '$root', scope: [] } }
                : index.id === groupId ? { blockKind: 'parallel', invocationPath: { blockId: 'panel', scope: [] },
                    container: { kind: 'parallel', nextBranchOrdinal: '2' } }
                : index.id === branchA || index.id === branchB ? { blockKind: 'parallel',
                    invocationPath: { blockId: 'panel', scope: branchScope(index.id === branchA ? 'analysis' : 'migration-lane') },
                    frame: { ownerBlockId: 'panel', source: { kind: 'branch', branchId: index.id === branchA ? 'analysis' : 'migration-lane' } },
                    container: { kind: 'body', nextBlockOrdinal: '0' },
                    ...(index.id === branchB ? { reason: { code: `container_fail_stop:${groupId}` } } : {}) }
                : { blockKind: 'step', invocationPath: { blockId: 'migration', scope: branchScope('migration-lane') },
                    reason: { code: `container_fail_stop:${groupId}` },
                    execution: { kind: 'detached_run', runId: 'retained-migration-execution', localInputId: 'retained-migration-input', runtimeSelection: {} } }),
        })]));
        const definition = createWorkflowDefinitionFixture({ blocks: [{
            kind: 'parallel', id: 'panel', failurePolicy: 'fail_stop', branches: [
                { id: 'analysis', blocks: DEFINITION.blocks },
                { id: 'migration-lane', blocks: [{ ...DEFINITION.blocks[0]!, id: 'migration' }] },
            ],
        }] });
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[4],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1',
                    invocationPath: { blockId: 'analyze', scope: branchScope('analysis') },
                    blockKind: 'step',
                    attempt: '0',
                    logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                    execution: { kind: 'detached_run', runId: 'retained-prepared-execution', localInputId: 'retained-prepared-input', runtimeSelection: {} },
                    recovery: {
                        conversation: 'same_conversation',
                        input: {
                            kind: 'replacement',
                            value: {
                                document: { text: 'Continue the prepared objective', references: [], attachments: [] },
                                input: ['recorded context'],
                            },
                        },
                    },
                },
                recoveryAvailability: {
                    reattach: { kind: 'unavailable', reason: 'invocation_not_recoverable' },
                    retry: { kind: 'available', causalInvocationIds },
                    continueSameConversation: { kind: 'available' },
                    continueFreshAgent: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                    restoreWorkspace: { kind: 'unavailable', reason: 'recovery_not_prepared' },
                },
            },
        });
        detailActions.resumeRun.mockResolvedValue({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
            intent: 'resumed',
        });
        detailActions.retryInvocation.mockResolvedValue({
            run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
            invocation: invocations[4], disposition: 'accepted',
        });
        for (const index of invocations.slice(4)) nativeRecoveryEvidence.set(index.id,
            { activity: 'not_active', canReattach: true, canContinueConversation: true });
        keyInvocationReads(invocations, progressById);
        const screen = await renderRunScreen({
            definition,
            run: createWorkflowRunSummaryFixture({
                id: '11111111-1111-4111-8111-111111111111', state: 'interrupted', origin: { kind: 'direct' },
                availability: { cancel: false, pause: false },
            }),
            invocations,
        });
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});

        expect(readContentProps(), screen.getTextContent()).not.toBeNull();
        expect(readContentProps()?.selectedInvocationRecoveryAvailability).toMatchObject({ continueSameConversation: { kind: 'available' } });
        expect(readContentProps()?.preparedRecovery).toMatchObject({ conversation: 'same_conversation' });
        await act(async () => requireDefined(
            readContentProps()?.onContinuePrepared,
            'Expected a prepared-continuation handler',
        )({
            conversation: 'same_conversation',
            document: { text: 'Continue, but skip the migration step', references: [], attachments: [] },
            input: ['recorded context'],
        }));
        await act(async () => {});

        expect(detailActions.resumeRun).not.toHaveBeenCalled();
        expect(detailActions.retryInvocation).toHaveBeenCalledTimes(1);
        expect(detailActions.retryInvocation.mock.calls[0]?.[0]).toMatchObject({
            runId: '11111111-1111-4111-8111-111111111111',
            expectedRevision: 1,
            invocation: { recordId: '44444444-4444-4444-8444-444444444444' },
            causalInvocationIds,
            conversation: 'same_conversation',
            input: {
                kind: 'replacement',
                value: {
                    document: { text: 'Continue, but skip the migration step' },
                    input: ['recorded context'],
                },
            },
        });
    });

    /**
     * Every durable Run operation carries `expectedRevision`, so two in flight
     * at once are a currentness race the person did not ask for. One Run-scoped
     * mutex at this command owner admits exactly one at a time; the others are
     * refused at issuance, not merely greyed out after a render.
     */
    it.each([false, true])('rereads and retries Stop once on a revision conflict (second conflict: %s)', async (again) => {
        const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running', revision: 3 });
        await renderRunScreen({ run });
        const reply = await detailActions.getRun.mock.results[0]!.value;
        detailActions.getRun.mockResolvedValue({ ...reply, run: { ...run, revision: 4 } });
        detailActions.cancelRun.mockResolvedValue({ run: { ...run, revision: 5 }, intent: 'cancel_requested' });
        detailActions.cancelRun.mockRejectedValueOnce(new WorkflowActionError({ message: 'Moved', rawCode: 'currentness_conflict' }));
        if (again) detailActions.cancelRun.mockRejectedValueOnce(new WorkflowActionError({ message: 'Moved again', rawCode: 'currentness_conflict' }));
        await act(async () => readContentProps()?.onCancel?.());
        await vi.waitFor(() => expect(detailActions.cancelRun.mock.calls.map(([input]) => input.expectedRevision)).toEqual([3, 4]));
        await act(async () => {});
        expect(readContentProps()?.pendingControl).toBeNull();
        expect(again ? readContentProps()?.errorLabel : readContentProps()?.cancelRequested).toBeTruthy();
    });
    it.each(['cancelled', 'outcome_uncertain'] as const)('lets confirmed Delete rejoin pending %s custody without removing history', async (state) => {
        const run = createWorkflowRunSummaryFixture({ state, workflowCustodyState: 'pending',
            availability: { cancel: false, pause: false } });
        detailActions.deleteRun.mockRejectedValueOnce(new WorkflowActionError({ message: 'Recovery pending', rawCode: 'custody_pending' }));
        const screen = await renderRunScreen({ run });
        expect(readContentProps()?.onDelete).toBeDefined();
        if (state === 'cancelled') expect(readContentProps()?.onRunAgain).toBeUndefined();
        act(() => { readContentProps()?.onDelete?.(); });
        await act(async () => {});
        expect(detailActions.deleteRun).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('actions.confirmation-review.decision-approve');
        await vi.waitFor(() => expect(detailActions.deleteRun).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(readContentProps()?.pendingControl).toBeNull());
        expect(storeState.state.workflowRunsById[workflowRunStoreKey(run.id)]).toBeDefined();
        expect(routerSpy.back).not.toHaveBeenCalled();
        if (state === 'cancelled') expect(readContentProps()?.onRunAgain).toBeUndefined();
        await act(async () => getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary({ ...run,
            revision: run.revision + 1, workflowCustodyState: 'settled' })]));
        expect(readContentProps()?.onRunAgain).toBeDefined();
        expect(readContentProps()?.onDelete).toBeDefined();
    });
    it('does not retry Stop when the Account retires during its conflict reread', async () => {
        const run = createWorkflowRunSummaryFixture({ id: routeState.runId, state: 'running', revision: 3 });
        await renderRunScreen({ run });
        const reply = await detailActions.getRun.mock.results[0]!.value;
        const reread = createDeferred<typeof reply>();
        detailActions.getRun.mockImplementationOnce(() => reread.promise);
        detailActions.cancelRun.mockRejectedValueOnce(new WorkflowActionError({ message: 'Moved', rawCode: 'currentness_conflict' }));
        let stopping: void | undefined;
        await act(async () => { stopping = readContentProps()?.onCancel?.(); });
        await vi.waitFor(() => expect(detailActions.getRun).toHaveBeenCalledTimes(2));
        await act(async () => retireActiveServerAccountScopeLifetime());
        await act(async () => { reread.resolve({ ...reply, run: { ...run, revision: 4 } }); await stopping; });
        expect(detailActions.cancelRun.mock.calls.map(([input]) => input.expectedRevision)).toEqual([3]);
    });
    it('pauses after two Resume cycles using a pushed revision before its rendered control catches up', async () => {
        let current = createWorkflowRunSummaryFixture({ state: 'waiting_for_review', revision: 1, origin: { kind: 'direct' },
            availability: { pause: true, cancel: true, resumeBoundary: false } });
        const transition = async (input: Readonly<{ expectedRevision: number }>, paused: boolean) => {
            if (input.expectedRevision !== current.revision) {
                throw new WorkflowActionError({ message: 'Moved', rawCode: 'currentness_conflict' });
            }
            current = { ...current, state: paused ? 'paused' : 'queued', revision: current.revision + 1,
                availability: { ...current.availability, pause: !paused, resumeBoundary: paused } };
            return { run: current, intent: paused ? 'pause_requested' as const : 'resumed' as const };
        };
        detailActions.pauseRun.mockImplementation(input => transition(input, true));
        detailActions.resumeRun.mockImplementation(input => transition(input, false));
        const screen = await renderRunScreen({ run: current });
        const initialDetail = await detailActions.getRun.mock.results[0]!.value;
        detailActions.getRun.mockImplementation(async () => ({ ...initialDetail, run: current }));
        detailActions.listRuns.mockImplementation(async () => ({ runs: [current], metadataByRunId: {} }));
        for (const [ordinal, control] of ['pause', 'resume', 'pause', 'resume'].entries()) {
            await screen.pressByTestIdAsync(`workflow-run-${control}`);
            await vi.waitFor(() => expect(readContentProps()?.run.revision).toBe(ordinal + 2));
        }

        const pause = screen.findByTestId('workflow-run-pause');
        const pressPause: unknown = pause?.props.onPress;
        if (typeof pressPause !== 'function') throw new Error('Expected the rendered Pause control');
        let pressed = false;
        // Model the next worker publication arriving before React commits it. The
        // real push reader and store merge publish the row; the still-rendered
        // button is pressed synchronously at that publication boundary.
        current = { ...current, state: 'waiting_for_review', revision: current.revision + 1 };
        const unsubscribe = getStorage().subscribe(state => {
            if (state.workflowRunsById[workflowRunStoreKey(current.id)]?.summary?.revision !== 6) return;
            unsubscribe();
            pressPause();
            pressed = true;
        });
        try {
            await act(async () => {
                publishHomeAccountChange(servedHomeId, [`workflow-run:${current.id}`]);
            });
            await vi.waitFor(() => expect(pressed).toBe(true));
            await vi.waitFor(() => expect(detailActions.pauseRun.mock.calls.map(([input]) => input.expectedRevision)).toEqual([1, 3, 6]));
            expect(detailActions.resumeRun.mock.calls.map(([input]) => input.expectedRevision)).toEqual([2, 4]);
            await vi.waitFor(() => expect(readContentProps()?.run).toMatchObject({ state: 'paused', revision: 7 }));
        } finally { unsubscribe(); }
    });
    it('shows the managed Pause policy refusal with technical details and no retry', async () => {
        const run = createWorkflowRunSummaryFixture({ state: 'running', availability: { pause: true, cancel: true } });
        const screen = await renderRunScreen({ run });
        const state = getStorage().getState();
        if (!state.profileScope) throw new Error('Missing Account scope');
        state.applySettingsForScope(state.profileScope, { ...state.settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'workflow.run.pause': { enabled: false } } }),
        }, 2);
        act(() => { readContentProps()?.onPause?.(); });
        await vi.waitFor(() => expect(readContentProps()?.errorLabel).toBe('actionConfirmations.turnedOffUnnamedMessage'));
        expect(readContentProps()?.onReload).toBeUndefined();
        expect(detailActions.pauseRun).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('workflow-run-error-details');
        expect(screen.getTextContent()).toContain('action_disabled');
    });

    it('issues exactly one durable Run operation at a time and refuses the rest until it settles', async () => {
        const invocations = [
            createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
            createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'failed',
            }),
        ];
        detailActions.getInvocation.mockResolvedValue({
            invocation: {
                index: invocations[1],
                parentRevision: 1,
                progress: {
                    kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'analyze', scope: [] },
                    blockKind: 'step', attempt: '0', logicalInvocationRecordId: '44444444-4444-4444-8444-444444444444',
                },
            },
        });
        const run = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111', state: 'running', revision: 1, origin: { kind: 'direct' },
            availability: { pause: true, cancel: true },
        });
        const pause = createDeferred<Readonly<{ run: typeof run; intent: 'pause_requested' }>>();
        detailActions.pauseRun.mockImplementationOnce(() => pause.promise);
        detailActions.cancelRun.mockResolvedValue({ run: { ...run, state: 'cancelled', revision: 3 }, intent: 'cancelled' });
        detailActions.retryInvocation.mockResolvedValue({ run: { ...run, revision: 3 }, invocation: invocations[1], disposition: 'accepted' });
        await renderRunScreen({ run, invocations });
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});

        act(() => { readContentProps()?.onPause?.(); });
        await vi.waitFor(() => expect(detailActions.pauseRun).toHaveBeenCalledTimes(1));
        expect(readContentProps()?.pendingControl).toBe('pause');

        // While Pause is unsettled, Cancel and Retry are conflicting durable
        // operations against the same revision: none may issue.
        act(() => {
            readContentProps()?.onCancel?.();
            readContentProps()?.onCancel?.();
            readContentProps()?.onRetrySameConversation?.();
            readContentProps()?.onRetrySameConversation?.();
        });
        await act(async () => {});
        expect(detailActions.cancelRun).not.toHaveBeenCalled();
        expect(detailActions.retryInvocation).not.toHaveBeenCalled();

        pause.resolve({ run: { ...run, state: 'pause_requested', revision: 2 }, intent: 'pause_requested' });
        await act(async () => {});
        expect(readContentProps()?.pendingControl).toBeNull();
        expect(readContentProps()?.run.revision).toBe(2);

        // Two presses in one frame: the ref, not the rendered state, is the gate.
        act(() => {
            readContentProps()?.onCancel?.();
            readContentProps()?.onCancel?.();
        });
        await act(async () => {});
        expect(detailActions.cancelRun).toHaveBeenCalledTimes(1);
        expect(detailActions.cancelRun.mock.calls[0]?.[0]).toMatchObject({ expectedRevision: 2 });
        expect(readContentProps()?.run.revision).toBe(3);
    });

    it('lets a durable operation that outlives a Run change neither settle this screen nor overwrite the new Run', async () => {
        const runA = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111', state: 'running', revision: 1, origin: { kind: 'direct' }, availability: { cancel: true },
        });
        const cancel = createDeferred<Readonly<{ run: typeof runA; intent: 'cancelled' }>>();
        detailActions.cancelRun.mockImplementationOnce(() => cancel.promise);
        const screen = await renderRunScreen({ run: runA });
        act(() => { readContentProps()?.onCancel?.(); });
        expect(readContentProps()?.pendingControl).toBe('cancel');

        routeState.runId = '22222222-2222-4222-8222-222222222222';
        const runB = createWorkflowRunSummaryFixture({
            id: '22222222-2222-4222-8222-222222222222', state: 'running', revision: 5, origin: { kind: 'direct' }, availability: { cancel: true },
        });
        detailActions.listRuns.mockResolvedValue({ runs: [runB], metadataByRunId: {} });
        detailActions.getRun.mockResolvedValue({
            run: runB, definition: DEFINITION, authoredDefinition: DEFINITION, acceptedContext: ACCEPTED_CONTEXT, checkpoint: null,
            callerAccess: { canEdit: true },
        });
        detailActions.listInvocations.mockResolvedValue(invocationPage([]));
        await screen.update(createRunScreenElement());
        await act(async () => {});
        expect(readContentProps()?.run.id).toBe('22222222-2222-4222-8222-222222222222');
        // The new Run starts with no operation in flight; A's cancel is not its business.
        expect(readContentProps()?.pendingControl).toBeNull();

        const cancelledB = { ...runB, state: 'cancelled' as const, revision: 6 };
        detailActions.listRuns.mockResolvedValue({ runs: [cancelledB], metadataByRunId: {} });
        detailActions.getRun.mockResolvedValue({
            run: cancelledB, definition: DEFINITION, authoredDefinition: DEFINITION, acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null, callerAccess: { canEdit: true },
        });
        detailActions.cancelRun.mockResolvedValueOnce({ run: cancelledB, intent: 'cancelled' });
        act(() => { readContentProps()?.onCancel?.(); });
        await act(async () => {});
        expect(detailActions.cancelRun).toHaveBeenCalledTimes(2);
        expect(readContentProps()?.run.revision).toBe(6);

        cancel.resolve({ run: { ...runA, state: 'cancelled', revision: 2 }, intent: 'cancelled' });
        await act(async () => {});
        expect(readContentProps()?.run.id).toBe('22222222-2222-4222-8222-222222222222');
        expect(readContentProps()?.run.revision).toBe(6);
        expect(storeState.state.workflowRunsById[workflowRunStoreKey('11111111-1111-4111-8111-111111111111')]).toMatchObject({ revision: 1 });
    });

    it('keeps both permission controls withdrawn until the exact canonical reread removes the request', async () => {
        const decision = createDeferred<Readonly<{ ok: boolean }>>();
        const reconciliation = createDeferred<ReturnType<typeof permissionInvocationResponse>>();
        machineRpcSpy.mockImplementationOnce(async () => {
            return decision.promise;
        });
        await renderSelectedPermissionRequests();

        expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        const exactReadsBeforeDecision = detailActions.getInvocation.mock.calls.length;
        detailActions.getInvocation.mockImplementationOnce(async () => reconciliation.promise);
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: true }); });
        await act(async () => {});

        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
        expect(machineRpcSpy.mock.calls[0]?.[0]).toMatchObject({
            machineId: 'machine-1',
            payload: { runId: 'exec-1', requestId: 'permission-1', approved: true },
        });
        // Only the answered request is withdrawn; the other stays decidable.
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);

        // The opposite press must not race a competing response for the same request.
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);

        decision.resolve({ ok: true });
        await act(async () => {});

        await vi.waitFor(() => expect(detailActions.getInvocation).toHaveBeenCalledTimes(exactReadsBeforeDecision + 1));
        // An acknowledgement is not settlement. The request stays withdrawn
        // while the exact canonical content read is unresolved.
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);

        reconciliation.resolve(permissionInvocationResponse({
            index: createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'running',
            }),
            requestIds: ['permission-2'],
        }));
        await act(async () => {});

        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual([]);
    });

    it('keeps an issued permission decision pending when reconciliation returns an older row token', async () => {
        await renderSelectedPermissionRequests('2');
        machineRpcSpy.mockImplementationOnce(async () => {
            return { ok: true };
        });
        detailActions.getInvocation.mockResolvedValueOnce(permissionInvocationResponse({
            index: createWorkflowInvocationIndexFixture({
                id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1',
                lifecycle: 'running', contentRevision: '1',
            }),
            requestIds: [],
        }));

        await act(async () => { await respondToRequest({ requestId: 'permission-1', approved: true }); });

        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        expect(storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey('11111111-1111-4111-8111-111111111111')]?.factsById['44444444-4444-4444-8444-444444444444']?.contentRevision).toBe('2');
    });

    it('sends structured question answers through the discoverable Action and exact detached-run request writer', async () => {
        await renderSelectedPermissionRequests();

        expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        await act(async () => { await respondToRequest({
            requestId: 'permission-1',
            answers: { branch: ['dev'] },
        })?.catch(() => {}); });

        expect(machineRpcSpy).toHaveBeenCalledWith(expect.objectContaining({
            machineId: 'machine-1',
            method: RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND,
            serverUrl: 'https://server-a', accountId: 'account-a', requestId: expect.any(String),
            payload: {
                runId: 'exec-1',
                requestId: 'permission-1',
                answers: { branch: ['dev'] },
            },
        }));
    });

    it('keeps a structured question answerable when the Run rejects the answer before applying it', async () => {
        await renderSelectedPermissionRequests();
        machineRpcSpy.mockImplementationOnce(async () => ({
            ok: false, errorCode: 'execution_run_invalid_question_answer', error: 'Invalid structured question answer',
        }));

        let failure: unknown;
        await act(async () => {
            await respondToRequest({ requestId: 'permission-1', answers: { stale: ['dev'] } })
                ?.catch(error => { failure = error; });
        });

        expect(failure).toBeInstanceOf(Error);
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual([]);
    });

    it('retains the applied native Run answer when its offered catalog follow-up fails', async () => {
        const followUp = { actionId: 'mcp.servers.tools.set', input: { serverId: 'missing-catalog-server', tools: { write: 'allow' } } };
        const nativeChoices = { requirementId: 'run-offer', source: 'agent', choices: [{
            id: 'remember', label: 'Remember', decision: 'approved', scope: 'session',
            response: { approved: true }, followUp,
        }] };
        machineRpcSpy.mockImplementation(async ({ method }) => {
            if (method === RPC_METHODS.CAPABILITIES_DESCRIBE) return EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE;
            if (method === SESSION_RPC_METHODS.EXECUTION_RUN_GET) return { run: {
                runId: 'exec-1', callId: 'call-1', sidechainId: 'sidechain-1', intent: 'task',
                backendTarget: { kind: 'builtInAgent', agentId: 'fixture-agent' }, permissionMode: 'default',
                retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response',
                status: 'running', startedAtMs: 1,
                attention: { kind: 'permission_required', requestIds: ['permission-1'],
                    requests: [{ requestId: 'permission-1', createdAt: 1, nativeChoices }] },
            } };
            return { ok: true };
        });
        await renderSelectedPermissionRequests();

        let failure: unknown;
        await act(async () => { await respondToRequest({ requestId: 'permission-1',
            nativeChoice: { requirementId: 'run-offer', choiceId: 'remember' },
        })?.catch(error => { failure = error; }); });

        expect(failure, JSON.stringify(machineRpcSpy.mock.calls)).toMatchObject({ details: { answered: true, followUp } });
        expect(machineRpcSpy.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND))
            .toEqual([[expect.objectContaining({ payload: { runId: 'exec-1', requestId: 'permission-1',
                nativeChoice: { requirementId: 'run-offer', choiceId: 'remember' } } })]]);
    });

    it.each([false, true])('honors native confirmation=%s for a person\'s permission decision with Account Ask', async (confirmed) => {
        const screen = await renderSelectedPermissionRequests();
        approvalRequired = true;
        const state = getStorage().getState();
        if (!state.profileScope) throw new Error('Expected the restored Account scope');
        state.applySettingsForScope(state.profileScope, { ...state.settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'execution.run.permission.respond': { approvalRequiredSurfaces: ['ui'] } } }),
        }, 2);

        // Saved UI Ask now uses the native presenter (Actions a4a360ea3c).
        // Starting the answer must not await the dialog it asks the person to answer.
        let answer: Promise<void> | undefined;
        await act(async () => { answer = respondToRequest({ requestId: 'permission-1', approved: true }); });
        await vi.waitFor(() => expect(screen.findHostByTestId('actions.confirmation-review.decision-approve')).not.toBeNull());
        const permissionResponses = () => machineRpcSpy.mock.calls
            .map(([request]) => request)
            .filter(request => request.method === RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND);
        expect(permissionResponses()).toHaveLength(0);
        expect(approvalArtifacts.list()).toHaveLength(0);

        await screen.pressByTestIdAsync(confirmed ? 'actions.confirmation-review.decision-approve' : 'actions.confirmation-review.decision-reject');
        await act(async () => { await answer?.catch(() => {}); });

        expect(permissionResponses()).toEqual(confirmed ? [expect.objectContaining({
            method: RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND,
            payload: { runId: 'exec-1', requestId: 'permission-1', approved: true },
        })] : []);
        expect(approvalArtifacts.list()).toHaveLength(0);
        // An issued answer remains pending until exact content confirms it;
        // canceling before dispatch leaves the person's request answerable.
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(confirmed ? ['permission-1'] : []);
        await screen.unmount();
    });

    it('reconciles a not-found response and suppresses the opposite answer while canonical content still has the request', async () => {
        machineRpcSpy.mockImplementationOnce(async () => {
            return { ok: false, errorCode: 'permission_request_not_found' };
        });
        await renderSelectedPermissionRequests();
        const exactReadsBeforeDecision = detailActions.getInvocation.mock.calls.length;

        let answer: Promise<void> | undefined;
        await act(async () => { answer = respondToRequest({ requestId: 'permission-1', approved: true }); });
        await act(async () => {});

        expect(detailActions.getInvocation).toHaveBeenCalledTimes(exactReadsBeforeDecision + 1);
        // The failure is the answering card's to show, once — not a second screen error.
        await expect(answer).rejects.toThrow();
        expect(readContentProps()?.errorLabel ?? null).toBeNull();
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
    });

    it('reconciles an issued timeout without making the request retryable from an unknown outcome', async () => {
        machineRpcSpy.mockImplementationOnce(async () => {
            throw new Error('machine timed out');
        });
        await renderSelectedPermissionRequests();
        const exactReadsBeforeDecision = detailActions.getInvocation.mock.calls.length;

        let answer: Promise<void> | undefined;
        await act(async () => { answer = respondToRequest({ requestId: 'permission-1', approved: true }); });
        await act(async () => {});

        expect(detailActions.getInvocation).toHaveBeenCalledTimes(exactReadsBeforeDecision + 1);
        // The failure is the answering card's to show, once — not a second screen error.
        await expect(answer).rejects.toThrow();
        expect(readContentProps()?.errorLabel ?? null).toBeNull();
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
    });

    it.each(['succeeds', 'fails'])('permits retry when transport never issued and reconciliation %s', async reconciliationOutcome => {
        const reconciliation = createDeferred<ReturnType<typeof permissionInvocationResponse>>();
        await renderSelectedPermissionRequests();
        const machine = requireDefined(getStorage().getState().machines['machine-1'], 'Expected the admitted Machine');
        // A hydrated Sync projection needs no HTTP preparation. Model a cold
        // Machine so the real scoped transport reaches the failing HTTP boundary.
        act(() => getStorage().setState({ machines: {} }));
        machinePreparationFailure = new Error('scope unavailable before emission');
        detailActions.getInvocation.mockImplementationOnce(async () => reconciliation.promise);

        act(() => { void respondToRequest({ requestId: 'permission-1', approved: true }); });
        await act(async () => {});

        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        if (reconciliationOutcome === 'fails') {
            reconciliation.reject(new Error('Home unavailable during reconciliation'));
        } else {
            reconciliation.resolve(permissionInvocationResponse({
                index: createWorkflowInvocationIndexFixture({
                    id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'waiting_for_approval',
                }),
                requestIds: ['permission-1', 'permission-2'],
            }));
        }
        await act(async () => {});

        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual([]);
        expect(machinePreparationFailure).toBeUndefined();
        expect(machineRpcSpy).not.toHaveBeenCalled();
        act(() => getStorage().setState({ machines: { [machine.id]: machine } }));
        await act(async () => { await respondToRequest({ requestId: 'permission-1', approved: false })?.catch(() => {}); });
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
    });

    it('keeps an unchanged invalid response withdrawn after canonical content confirms the request is still open', async () => {
        machineRpcSpy.mockImplementationOnce(async () => {
            return { ok: false, errorCode: 'execution_run_invalid_action_input' };
        });
        await renderSelectedPermissionRequests();

        await act(async () => { await respondToRequest({ requestId: 'permission-1', approved: true })?.catch(() => {}); });
        await act(async () => {});

        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
    });

    it('retires the exact Account operation so an A to B to A completion cannot touch the replacement request', async () => {
        const decision = createDeferred<Readonly<{ ok: boolean }>>();
        const replacementDecision = createDeferred<Readonly<{ ok: boolean }>>();
        machineRpcSpy
            .mockImplementationOnce(async () => {
                return decision.promise;
            })
            .mockImplementationOnce(async () => {
                return replacementDecision.promise;
            });
        const screen = await renderSelectedPermissionRequests();
        const readAccountARun = requireDefined(detailActions.getRun.getMockImplementation(), 'Expected Account A Run reader');
        const readAccountAInvocations = requireDefined(detailActions.listInvocations.getMockImplementation(), 'Expected Account A invocation reader');
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: true }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(1);
        const firstRequestId = machineRpcSpy.mock.calls[0]?.[0].requestId;
        expect(firstRequestId).toBeTypeOf('string');
        expect(socketCancellations).not.toContain(firstRequestId);

        act(() => accountScopeHarness.switchTo({ serverId: 'server-b', accountId: 'account-b' }));
        const runB = createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running', machineId: 'machine-1' });
        detailActions.getRun.mockResolvedValue({
            run: runB,
            callerAccess: { canEdit: true },
            definition: DEFINITION,
            authoredDefinition: DEFINITION,
            acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null,
        });
        detailActions.listInvocations.mockResolvedValue(invocationPage([]));
        await screen.update(createRunScreenElement());
        await act(async () => {});
        expect(socketCancellations).toContain(firstRequestId);

        // Returning to A restores its public history, including the request's row.
        detailActions.getRun.mockImplementation(readAccountARun);
        detailActions.listInvocations.mockImplementation(readAccountAInvocations);
        act(() => accountScopeHarness.switchTo({ serverId: 'server-a', accountId: 'account-a' }));
        await screen.update(createRunScreenElement());
        await act(async () => {});
        await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
        await act(async () => {});
        await vi.waitFor(() => expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function'));
        act(() => { void respondToRequest({ requestId: 'permission-1', approved: false }); });
        await act(async () => {});
        expect(machineRpcSpy).toHaveBeenCalledTimes(2);
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);

        decision.reject(new Error('machine unreachable'));
        await act(async () => {});

        expect(readContentProps()?.errorLabel ?? null).toBeNull();
        expect([...(readContentProps()?.pendingRequestIds ?? [])]).toEqual(['permission-1']);

        replacementDecision.reject(new Error('replacement machine unreachable'));
        await act(async () => {});
    });

    /**
     * A Run whose public history and attention windows each report another page.
     *
     * Both are answered by the same canonical reader the screen really calls,
     * distinguished only by the lifecycle filter the attention query carries, so
     * these cases exercise the real two-window paging the screen owns.
     */
    async function renderPagedRunScreen(overrides: Readonly<{
        history?: readonly unknown[];
        historyNextCursor?: string;
        attention?: readonly unknown[];
        attentionNextCursor?: string;
    }> = {}) {
        const run = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111', state: 'running', origin: { kind: 'direct' },
        });
        const screen = await renderRunScreen({
            run, invocations: overrides.history ?? [], historyNextCursor: overrides.historyNextCursor,
            attentionInvocations: overrides.attention ?? [], attentionNextCursor: overrides.attentionNextCursor,
        });
        await vi.waitFor(() => {
            const windows = getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(run.id)];
            expect(windows?.history.loaded).toBe(true);
            expect(windows?.attention.loaded).toBe(true);
        });
        return screen;
    }

    it('keeps the loaded history and its cursor when a continuation fails, and clears that failure only once a retry succeeds', async () => {
        const first = createWorkflowInvocationIndexFixture({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', memberOrdinal: '0', sequence: '0' });
        const second = createWorkflowInvocationIndexFixture({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', memberOrdinal: '1', sequence: '1' });
        await renderPagedRunScreen({ history: [first], historyNextCursor: 'history-2' });
        expect(readContentProps()?.invocations.map((entry) => entry.id)).toEqual(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);

        detailActions.listInvocations.mockRejectedValueOnce(new Error('offline'));
        await act(async () => { readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => {});

        // A page that did not arrive is not a durable Run operation failure, so
        // it must not claim the outcome region's error voice.
        expect(readContentProps()?.errorLabel ?? null).toBeNull();
        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(true);
        // The rows already read and the cursor Retry needs both survive.
        expect(readContentProps()?.invocations.map((entry) => entry.id)).toEqual(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);
        expect(readContentProps()?.onLoadMoreInvocations).toBeTypeOf('function');

        detailActions.listInvocations.mockRejectedValueOnce(new Error('offline again'));
        await act(async () => { readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => {});
        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(true);

        detailActions.listInvocations.mockImplementationOnce(async () => invocationPage([second]));
        await act(async () => { readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => {});

        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(false);
        expect(readContentProps()?.invocations.map((entry) => entry.id)).toEqual(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc']);
        expect(readContentProps()?.onLoadMoreInvocations).toBeUndefined();
        expect(readContentProps()?.errorLabel ?? null).toBeNull();
    });

    it('issues one attention continuation for two presses in the same frame and releases the guard when it settles', async () => {
        const attentionRow = createWorkflowInvocationIndexFixture({
            id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', memberOrdinal: '0', sequence: '0', lifecycle: 'waiting_for_approval',
        });
        await renderPagedRunScreen({ attention: [attentionRow], attentionNextCursor: 'attention-2' });
        expect(readContentProps()?.onLoadMoreAttention).toBeTypeOf('function');
        const callsBefore = detailActions.listInvocations.mock.calls.length;

        const page = createDeferred<unknown>();
        detailActions.listInvocations.mockImplementationOnce(async () => page.promise);
        act(() => {
            readContentProps()?.onLoadMoreAttention?.();
            readContentProps()?.onLoadMoreAttention?.();
        });
        await act(async () => {});

        expect(detailActions.listInvocations.mock.calls.length).toBe(callsBefore + 1);

        page.resolve({ ...invocationPage([]), nextCursor: 'attention-3' });
        await act(async () => {});
        await vi.waitFor(() => expect(readContentProps()?.loadingMoreAttention).toBe(false));
        await act(async () => { readContentProps()?.onLoadMoreAttention?.(); });
        await act(async () => {});

        // The guard withdraws only the duplicate, never the next honest ask.
        expect(detailActions.listInvocations.mock.calls.length).toBe(callsBefore + 2);
    });

    it.each([false, true, undefined] as const)('replays expanded Attention only on relevant or unknown wakes (%s)', async attentionChanged => {
        const runId = '11111111-1111-4111-8111-111111111111';
        const attentionRow = createWorkflowInvocationIndexFixture({ runId, lifecycle: 'waiting_for_approval' });
        await renderPagedRunScreen({ attention: [attentionRow], attentionNextCursor: 'attention-2' });
        detailActions.listInvocations.mockImplementation(async (input: Readonly<{ cursor?: string; lifecycles?: readonly string[] }>) => {
            if (!input.lifecycles) return invocationPage([]);
            if (!input.cursor) return { ...invocationPage([attentionRow]), nextCursor: 'attention-2' };
            return { ...invocationPage([]), nextCursor: input.cursor === 'attention-2' ? 'attention-3' : undefined };
        });
        for (let index = 0; index < 2; index++) {
            await act(async () => { await readContentProps()?.onLoadMoreAttention?.(); });
        }
        detailActions.listInvocations.mockClear();
        const { applyPlannedChangeActions } = await import('@/sync/runtime/orchestration/changesApplier');
        const { planSyncActionsFromChanges } = await import('@/sync/runtime/orchestration/changesPlanner');
        const changes = [{
            cursor: 2, changedAt: 1, kind: 'account' as const, entityId: `workflow-run:${runId}`,
            hint: attentionChanged === undefined ? undefined : { workflowRun: { summary: null, attentionChanged, previousCursor: 1 } },
        }];
        await act(async () => {
            await applyPlannedChangeActions({
                planned: planSyncActionsFromChanges(changes, { afterCursor: 1 }), credentials: { token: 'fixture' },
                refreshWorkflowRuns: async () => {}, isSessionMessagesLoaded: () => false, invalidate: {},
                publishAccountChanges: (page, options) => publishHomeAccountChange('server-a', page.map(change => change.entityId), options),
                invalidateMessagesForSession: async () => {}, invalidateScmStatusForSession: () => {},
                applyTodoSocketUpdates: async () => {}, kvBulkGet: async () => ({ values: [] }),
            });
        });
        await vi.waitFor(() => expect(detailActions.listInvocations).toHaveBeenCalled());
        const attentionCursors = detailActions.listInvocations.mock.calls
            .filter(([request]) => request.lifecycles).map(([request]) => request.cursor);
        expect(attentionCursors).toEqual(attentionChanged === false ? [] : [undefined, 'attention-2', 'attention-3']);
        expect(detailActions.listInvocations.mock.calls.filter(([request]) => !request.lifecycles)).toHaveLength(1);
    });

    it('retires a continuation failure and its late response when this mounted screen changes Runs', async () => {
        const first = createWorkflowInvocationIndexFixture({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', memberOrdinal: '0', sequence: '0' });
        const screen = await renderPagedRunScreen({ history: [first], historyNextCursor: 'history-2' });

        detailActions.listInvocations.mockRejectedValueOnce(new Error('offline'));
        await act(async () => { readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => {});
        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(true);

        const stale = createDeferred<unknown>();
        detailActions.listInvocations.mockImplementationOnce(async () => stale.promise);
        act(() => { readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => {});

        routeState.runId = '22222222-2222-4222-8222-222222222222';
        const runB = createWorkflowRunSummaryFixture({ id: '22222222-2222-4222-8222-222222222222', state: 'running', origin: { kind: 'direct' } });
        detailActions.getRun.mockResolvedValue({
            run: runB,
            callerAccess: { canEdit: true },
            definition: DEFINITION,
            authoredDefinition: DEFINITION,
            acceptedContext: ACCEPTED_CONTEXT,
            checkpoint: null,
        });
        detailActions.listInvocations.mockImplementation(async () => invocationPage([]));
        await screen.update(createRunScreenElement());
        await act(async () => {});
        expect(readContentProps()?.run.id).toBe('22222222-2222-4222-8222-222222222222');
        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(false);

        stale.reject(new Error('offline'));
        await act(async () => {});

        // Run A's lost page belongs to nobody on screen once Run B is mounted.
        expect(readContentProps()?.loadMoreInvocationsFailed).toBe(false);
        expect(readContentProps()?.errorLabel ?? null).toBeNull();
    });

    /**
     * Exact reread evidence for the selected invocation.
     *
     * The last-known private content stays visible while it is re-asked for,
     * but no permission or recovery callback may act on it until a response
     * for this exact Run, record, revision and attempt confirms it. A response
     * that lost its race is ignored rather than published.
     */
    describe('Run summary freshness on an invocation wake', () => {
        it.each(['run', 'source', 'teams'] as const)('updates mounted caller access at the same Run revision on Account grant changes, including revocation (%s)', async signal => {
            const sourceArtifactId = '99999999-9999-4999-8999-999999999999';
            const run = createWorkflowRunSummaryFixture({ ownerAccountId: 'workflow-owner', state: 'running', revision: 1,
                sourceArtifactId, origin: { kind: 'direct' } });
            const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
            const step = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
                parentRecordId: root.id, lifecycle: 'waiting_for_review' });
            const definition = createWorkflowDefinitionFixture({ defaults: {}, blocks: [{ kind: 'wait', id: 'review',
                document: { text: 'Enter the reviewed value', references: [], attachments: [] }, result: { kind: 'text' } }] });
            const invocation = { index: step, parentRevision: run.revision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: step.id,
                invocationPath: { blockId: 'review', scope: [] }, result: 'Review this draft', resultContract: { kind: 'text' },
            }) };
            detailActions.getInvocation.mockResolvedValue({ invocation });
            routeState.invocationId = step.id;
            const screen = await renderRunScreen({ run, definition, canEdit: false, invocations: [root, step], invocationDetails: [invocation] });
            expect(readContentProps()).not.toBeNull();
            expect(readContentProps()?.onPause).toBeUndefined();
            expect(screen.findHostByTestId('workflow-review-editor')).toBeNull();
            expect(screen.findHostByTestId('workflow-review-use')).toBeNull();
            const priorDetail = await detailActions.getRun.mock.results[0]!.value;
            const wake = () => publishHomeAccountChange('server-a', [signal === 'run' ? `workflow-run:${run.id}`
                : signal === 'source' ? sourceArtifactId : 'teams'], { changeKinds: [signal === 'source' ? 'artifact' : 'account'] });
            detailActions.listRuns.mockClear();
            await act(async () => {
                for (let index = 0; index < 100; index++) publishHomeAccountChange('server-a', [`unrelated-${index}`], { changeKinds: ['artifact'] });
            });
            expect(detailActions.listRuns).not.toHaveBeenCalled();
            for (const canEdit of [true, false]) {
                detailActions.getRun.mockResolvedValue({ ...priorDetail, callerAccess: { canEdit } });
                await act(async () => wake());
                await vi.waitFor(() => expect(typeof readContentProps()?.onPause).toBe(canEdit ? 'function' : 'undefined'));
                await vi.waitFor(() => {
                    expect(screen.findHostByTestId('workflow-review-editor') !== null).toBe(canEdit);
                    expect(screen.findHostByTestId('workflow-review-use') !== null).toBe(canEdit);
                });
                expect(readContentProps()?.run.revision).toBe(run.revision);
            }
            // Selected-invocation admission also reads its parent at this storage
            // boundary; the lean refresh's no-history cost is asserted at its HTTP owner.
            detailActions.listRuns.mockResolvedValue({ runs: [], metadataByRunId: {} });
            await act(async () => wake());
            await vi.waitFor(() => expect(readContentProps()).toBeNull());
            // The same mounted destination must observe a returned grant even
            // though revocation removed its cached private content and summary.
            detailActions.listRuns.mockResolvedValue({ runs: [run], metadataByRunId: {} });
            detailActions.getRun.mockResolvedValue({ ...priorDetail, callerAccess: { canEdit: true } });
            await act(async () => wake());
            await vi.waitFor(() => expect(readContentProps()?.run.id).toBe(run.id));
            expect(readContentProps()?.onPause).toBeTypeOf('function');
        });
        it.each(['terminal', 'invocation-only', 'unbound-invalidation'] as const)('consumes a held Account catch-up Run refresh once for detail and rail (%s)', async change => {
            const run = createWorkflowRunSummaryFixture({ state: 'running', revision: 1, origin: { kind: 'direct' } });
            const invocation = createWorkflowInvocationIndexFixture({ runId: run.id });
            await renderRunScreen({ run, invocations: [invocation] });
            const { renderHook } = await import('@/dev/testkit/hooks/renderHook');
            const { useWorkflowRunRows } = await import('@/sync/store/hooks');
            const { planSyncActionsFromChanges } = await import('@/sync/runtime/orchestration/changesPlanner');
            const { applyPlannedChangeActions } = await import('@/sync/runtime/orchestration/changesApplier');
            const { refreshWorkflowRunsByIds } = await import('@/sync/engine/workflows/refreshWorkflowRun');
            const rail = await renderHook(() => useWorkflowRunRows([run.id]));
            const priorDetail = await detailActions.getRun.mock.results[0]!.value;
            const changed = change === 'terminal'
                ? { ...run, state: 'failed' as const, revision: 11, workflowCustodyState: 'settled' as const } : run;
            detailActions.getRun.mockResolvedValue({ ...priorDetail, run: changed });
            const completed = { ...invocation, lifecycle: 'completed' as const, contentRevision: '1' };
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => ({
                invocations: input.lifecycles === undefined ? [completed] : [], parentRevision: changed.revision,
            }));
            const readGate = createDeferred<void>();
            let requested = false;
            detailActions.listRuns.mockClear();
            detailActions.listRuns.mockImplementation(async () => {
                requested = true;
                await readGate.promise;
                return { runs: [changed], metadataByRunId: {} };
            });
            const changes = [{ cursor: 1, changedAt: 1, kind: 'account' as const, entityId: `workflow-run:${run.id}`, hint: { revision: changed.revision } }];
            const catchUp = applyPlannedChangeActions({ planned: planSyncActionsFromChanges(changes), credentials: { token: 'fixture' },
                isSessionMessagesLoaded: () => false, invalidate: {}, refreshWorkflowRuns: refreshWorkflowRunsByIds,
                // Negative wiring control: the same parent revision cannot wake
                // invocation readers if the materialized notification is unbound.
                publishAccountChanges: change === 'unbound-invalidation' ? undefined : (page, materialization) => publishHomeAccountChange('server-a', page.map(change => change.entityId), {
                    changeKinds: page.map(change => change.kind), entityRevisions: { [`workflow-run:${run.id}`]: changed.revision },
                    ...materialization,
                }), invalidateMessagesForSession: async () => {}, invalidateScmStatusForSession: () => {},
                applyTodoSocketUpdates: async () => {}, kvBulkGet: async () => ({ values: [] }),
            });
            try {
                await vi.waitFor(() => expect(requested).toBe(true));
                await act(async () => {
                    for (let index = 0; index < 100; index++) publishHomeAccountChange('server-a', undefined, { source: 'catch-up-pending' });
                });
                expect(readContentProps()?.run).toMatchObject({ state: 'running', revision: 1 });
                await act(async () => { readGate.resolve(); expect(await catchUp).toMatchObject({ status: 'complete' }); });
                await vi.waitFor(() => expect(readContentProps()?.run).toMatchObject({ state: changed.state, revision: changed.revision }));
                if (change === 'unbound-invalidation') {
                    expect(readContentProps()?.invocations.find(row => row.id === invocation.id))
                        .toMatchObject({ lifecycle: 'running', contentRevision: '0' });
                } else {
                    await vi.waitFor(() => expect(readContentProps()?.invocations.find(row => row.id === invocation.id))
                        .toMatchObject({ lifecycle: 'completed', contentRevision: '1' }));
                }
                expect(rail.getCurrent()[0]?.summary).toMatchObject({ state: changed.state, revision: changed.revision });
                expect(detailActions.listRuns.mock.calls.map(([request]) => request)).toEqual([
                    expect.objectContaining({ runIds: [run.id] }),
                ]);
            } finally { readGate.resolve(); await catchUp; await rail.unmount(); }
        });

        it('refreshes invocation membership and opens only the changed progress body', async () => {
            const run = createWorkflowRunSummaryFixture({ state: 'running', revision: 1, origin: { kind: 'direct' } });
            const root = createWorkflowInvocationIndexFixture({ runId: run.id, id: '33333333-3333-4333-8333-333333333333', parentRecordId: null });
            const retained = createWorkflowInvocationIndexFixture({ runId: run.id, id: '44444444-4444-4444-8444-444444444444',
                parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_review' });
            const removed = createWorkflowInvocationIndexFixture({ runId: run.id, id: '55555555-5555-4555-8555-555555555555',
                parentRecordId: root.id, sequence: '2', lifecycle: 'waiting_for_review' });
            const open = (index: WorkflowInvocationGetResultV1['invocation']['index'], parentRevision: number) => ({
                index, parentRevision, progress: WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1', blockKind: 'root', attempt: index.attempt,
                    logicalInvocationRecordId: index.id, invocationPath: { blockId: '$root', scope: [] },
                }),
            });
            const invocations = [root, retained, removed];
            await renderRunScreen({ run, invocations, invocationDetails: invocations.map(index => open(index, 1)),
                attentionInvocations: [retained, removed] });
            const completed = { ...removed, lifecycle: 'completed' as const, contentRevision: '1' };
            const updated = [root, retained, completed];
            await vi.waitFor(() => expect(readContentProps()?.invocationsLoaded).toBe(true));
            disclosedProgressIds.length = 0;
            detailActions.listInvocations.mockClear();
            detailActions.listRuns.mockResolvedValue({ runs: [{ ...run, revision: 2 }], metadataByRunId: {} });
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => {
                const rows = input.lifecycles ? [retained] : updated;
                return { invocations: rows, parentRevision: 2, invocationDetails: rows.map(index => open(index, 2)) };
            });
            await act(async () => publishHomeAccountChange('server-a', [`workflow-run:${run.id}`], { changeKinds: ['account'] }));
            await vi.waitFor(() => expect(storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey(run.id)]
                ?.factsById[completed.id]?.opened?.index.contentRevision).toBe('1'));
            const loaded = storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey(run.id)]!;
            expect(loaded.history.invocationIds).toEqual(updated.map(index => index.id));
            expect(loaded.attention.invocationIds).toEqual([retained.id]);
            expect(loaded.factsById[retained.id]?.opened?.progress).toEqual(open(retained, 1).progress);
            expect(disclosedProgressIds).toEqual([completed.id]);
            expect(detailActions.listInvocations).toHaveBeenCalledTimes(2);
        });

        it('shows current held work when the opened admission detail still records queued revision zero', async () => {
            const queued = createWorkflowRunSummaryFixture({ state: 'queued', revision: 0, origin: { kind: 'direct' } });
            const definition = createWorkflowDefinitionFixture({ defaults: {}, blocks: [{ kind: 'wait', id: 'confirm',
                document: { text: 'Enter READY, then continue.', references: [], attachments: [] }, result: { kind: 'text' } }] });
            await renderRunScreen({ run: queued, definition });
            expect(readContentProps()?.run.state).toBe('queued');
            const waiting = { ...queued, state: 'waiting_for_review' as const, revision: 12 };
            const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null });
            const held = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444',
                parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_review', contentRevision: '1' });
            detailActions.listRuns.mockResolvedValue({ runs: [waiting], metadataByRunId: {} });
            detailActions.listInvocations.mockResolvedValue({ invocations: [root, held], parentRevision: 12,
                invocationDetails: [{ index: held, parentRevision: 12, progress: {
                    kind: 'happier.workflow-progress.v1', blockKind: 'wait', invocationPath: { blockId: 'confirm', scope: [] },
                    attempt: '0', logicalInvocationRecordId: held.id, resultContract: { kind: 'text' },
                } }] });

            await act(async () => publishHomeAccountChange('server-a', [`workflow-run:${queued.id}`]));
            await act(async () => {});

            expect(storeState.state.workflowRunDetailsById[workflowRunStoreKey(queued.id)]?.run.revision).toBe(0);
            expect(readContentProps()?.run.state).toBe('waiting_for_review');
            expect(readContentProps()?.run.revision).toBe(12);
            expect(readContentProps()?.invocationProgressById?.get(held.id)?.resultContract).toEqual({ kind: 'text' });
        });
        it('opens current detail when an interrupted Run is later stopped', async () => {
            const interrupted = createWorkflowRunSummaryFixture({ state: 'interrupted', revision: 17, workflowCustodyState: 'pending', origin: { kind: 'direct' } });
            await renderRunScreen({ run: interrupted });
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('interrupted'));
            const earlierDetail = await detailActions.getRun.mock.results[0]!.value;
            const stopped = { ...interrupted, state: 'cancelled' as const, revision: 19,
                workflowCustodyState: 'settled' as const };
            detailActions.listRuns.mockResolvedValue({ runs: [stopped], metadataByRunId: {} });
            detailActions.getRun.mockResolvedValue({ ...earlierDetail, run: stopped });

            await act(async () => publishHomeAccountChange('server-a', [`workflow-run:${interrupted.id}`]));
            await act(async () => {});

            expect(readContentProps()?.run.state).toBe('cancelled');
            expect(storeState.state.workflowRunDetailsById[workflowRunStoreKey(interrupted.id)]?.run.revision).toBe(19);
            expect(storeState.state.workflowRunDetailsById[workflowRunStoreKey(interrupted.id)]?.run.workflowCustodyState).toBe('settled');
        });
        it('renews exact detail and its wake subscription on same-Account restore', async () => {
            const run = createWorkflowRunSummaryFixture({ state: 'claimed', revision: 1 });
            await renderRunScreen({ run });
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('claimed'));
            const reply = await detailActions.getRun.mock.results[0]!.value;
            const restored = { ...run, state: 'succeeded' as const, revision: 2 };
            detailActions.getRun.mockResolvedValue({ ...reply, run: restored });
            detailActions.listRuns.mockResolvedValue({ runs: [restored], metadataByRunId: {} });
            await act(async () => { retireActiveServerAccountScopeLifetime(); });
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('succeeded'));
            const changed = { ...restored, state: 'interrupted' as const, revision: 3 };
            detailActions.getRun.mockResolvedValue({ ...reply, run: changed });
            detailActions.listRuns.mockResolvedValue({ runs: [changed], metadataByRunId: {} });
            await act(async () => { publishHomeAccountChange('server-a', [`workflow-run:${run.id}`]); });
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('interrupted'));
        });
        it.each(['waiting_for_review', 'succeeded', 'claimed'] as const)('refreshes a claimed Run to authoritative %s without waiting for Account catch-up', async (state) => {
            const runId = '11111111-1111-4111-8111-111111111111';
            const invocationId = '22222222-2222-4222-8222-222222222222';
            routeState.runId = runId;
            const claimed = createWorkflowRunSummaryFixture({ id: runId, state: 'claimed', revision: 1, origin: { kind: 'direct' } });
            await renderRunScreen({ run: claimed });
            expect(readContentProps()?.run.state).toBe('claimed');

            const current = { ...claimed, state, revision: 2 };
            detailActions.listRuns.mockResolvedValue({ runs: [current], metadataByRunId: {} });
            detailActions.getRun.mockResolvedValue({
                run: current, callerAccess: { canEdit: true }, definition: DEFINITION,
                authoredDefinition: DEFINITION, acceptedContext: ACCEPTED_CONTEXT, checkpoint: null,
                ...(state === 'succeeded' ? { result: 'Release notes are ready', finalOutputInvocationId: invocationId } : {}),
            });
            const invocation = createWorkflowInvocationIndexFixture({
                id: invocationId, runId, lifecycle: state === 'waiting_for_review' ? 'waiting_for_review' : 'completed',
            });
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => ({
                invocations: input.lifecycles === undefined || input.lifecycles.includes(invocation.lifecycle) ? [invocation] : [],
                parentRevision: 2,
            }));

            await act(async () => publishHomeAccountChange('server-a', [`workflow-run:${runId}`]));
            await act(async () => {});

            expect(readContentProps()?.run.state).toBe(state);
            expect(storeState.state.workflowRunsById[workflowRunStoreKey(runId)]?.summary?.revision).toBe(2);
            expect(readContentProps()?.invocations.some(row => row.id === invocation.id)).toBe(true);
            if (state === 'succeeded') {
                expect(readContentProps()?.resultLabel).toBe('Release notes are ready');
                expect(readContentProps()?.finalOutputInvocationId).toBe(invocationId);
            }
        });
    });

    it('shows replay provenance from accepted Run detail and opens its source Run', async () => {
        const runId = routeState.runId;
        const runHomeScopeId = resolveServerProfileScopeId(requireDefined(accountConnection?.home, 'Missing restored Run Home'));
        const sourceRunId = '66666666-6666-4666-8666-666666666666';
        const definition = createWorkflowDefinitionFixture({ blocks: [DEFINITION.blocks[0]!, { ...DEFINITION.blocks[0]!, id: 'finish' }] });
        const root = createWorkflowInvocationIndexFixture({
            id: '77777777-7777-4777-8777-777777777777', runId, parentRecordId: null,
            sequence: '0', contentRevision: '1', lifecycle: 'running',
        });
        const sourceRoot = createWorkflowInvocationIndexFixture({ id: '88888888-8888-4888-8888-888888888888',
            runId: sourceRunId, parentRecordId: null, sequence: '0', lifecycle: 'failed' });
        const reused = createWorkflowInvocationIndexFixture({ id: '99999999-9999-4999-8999-999999999999',
            runId: sourceRunId, parentRecordId: sourceRoot.id, memberOrdinal: '0', sequence: '1', lifecycle: 'completed' });
        const cut = createWorkflowInvocationIndexFixture({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            runId: sourceRunId, parentRecordId: sourceRoot.id, memberOrdinal: '1', sequence: '2', lifecycle: 'failed' });
        const run = createWorkflowRunSummaryFixture({ id: runId, state: 'running', revision: 1 });
        const executionSeed: WorkflowRunExecutionSeedV1 = { kind: 'replay', fromOccurrencePath: { blockId: 'finish', scope: [] }, source: {
            seededFromRunId: sourceRunId, sourceAttemptId: cut.id, definition, frozenChildren: {}, inputs: {},
            facts: [
                { index: sourceRoot, progress: { blockKind: 'root', invocationPath: { blockId: '$root', scope: [] }, attempt: sourceRoot.attempt } },
                { index: reused, progress: { blockKind: 'step', invocationPath: { blockId: 'analyze', scope: [] }, attempt: reused.attempt, result: 'Reused output' } },
                { index: cut, progress: { blockKind: 'step', invocationPath: { blockId: 'finish', scope: [] }, attempt: cut.attempt } },
            ],
        } };
        const screen = await renderRunScreen({ run, definition, invocations: [root], executionSeed });
        await vi.waitFor(() => expect(readContentProps()?.replay).toEqual({ sourceRunId, reused: [{ blockId: 'analyze', scope: [] }] }));
        routerSpy.push.mockClear();
        const sourceLink = screen.findByTestId('workflow-run-replayed')?.findAll(node =>
            node.props.accessibilityRole === 'link' && typeof node.props.onPress === 'function').at(0);
        expect(sourceLink).toBeDefined();
        await act(async () => { invokeTestInstanceHandler(sourceLink, 'onPress'); });
        expect(getStorage().getState().profileScope).toEqual({ serverId: runHomeScopeId, accountId: 'account-a' });
        expect(routerSpy.push).toHaveBeenCalledWith(createWorkflowRunRoute(sourceRunId, runHomeScopeId));
        await screen.unmount();
    });

    it('reconciles a failed Run list observation with an already mounted Wait peek', async () => {
        const runId = routeState.runId;
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', sequence: '0', contentRevision: '3', lifecycle: 'waiting_for_review' });
        const wait = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', sequence: '1', parentRecordId: root.id,
            contentRevision: '1', lifecycle: 'waiting_for_review' });
        const definition = createWorkflowDefinitionFixture({ blocks: [{ id: 'review-ready', kind: 'wait',
            document: { text: 'Confirm readiness', references: [], attachments: [] } }] });
        const held = createWorkflowRunSummaryFixture({ id: runId, state: 'waiting_for_review', revision: 12 });
        const screen = await renderRunScreen({ run: held, definition, invocations: [root, wait] });
        expect(screen.findByTestId(`workflow-run-needs-you-${wait.id}`)).not.toBeNull();
        // Only the Run's canonical list observation advances; delayed page and
        // exact responses still carry the pre-Continue hold throughout this test.
        const failed = createWorkflowRunSummaryFixture({ ...held, state: 'failed', revision: 19, attentionRequired: false,
            stepProgressCurrentness: { recordId: root.id, attempt: '0', contentRevision: '5' },
            stepProgress: { completed: 1, total: 1, destinations: [{ sourceKey: '$root', blockId: 'review-ready', ordinal: 1,
                sessionIds: [], observation: { recordId: wait.id, sequence: wait.sequence, attempt: wait.attempt,
                    contentRevision: '2', lifecycle: 'completed', blockKind: 'wait' } }] },
        });
        await act(async () => getStorage().getState().applyWorkflowRunListPage({ windowId: 'all', runs: [failed], nextCursor: null, mode: 'replace' }));
        expect(readContentProps()?.run.state).toBe('failed');
        expect(readContentProps()?.invocations.find((row) => row.id === wait.id)).toMatchObject({ contentRevision: '2', lifecycle: 'completed' });
        expect(screen.findByTestId(`workflow-run-needs-you-${wait.id}`)).toBeNull();
    });

    describe('selected invocation evidence', () => {
        function selectedRows() {
            return [
                createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', parentRecordId: null, memberOrdinal: '0', sequence: '0' }),
                createWorkflowInvocationIndexFixture({
                    id: '44444444-4444-4444-8444-444444444444', parentRecordId: '33333333-3333-4333-8333-333333333333', memberOrdinal: '0', sequence: '1', lifecycle: 'waiting_for_approval',
                }),
            ];
        }

        function openRequestResponse(index: ReturnType<typeof createWorkflowInvocationIndexFixture>, parentRevision: number) {
            return permissionInvocationResponse({ index, requestIds: ['permission-1'], parentRevision });
        }

        it('keeps page-opened content while the first exact read is pending', async () => {
            const invocations = selectedRows();
            const response = openRequestResponse(invocations[1]!, 1);
            const exactRead = createDeferred<unknown>();
            detailActions.getInvocation.mockReturnValue(exactRead.promise);
            const screen = await renderRunScreen({
                run: createWorkflowRunSummaryFixture({ state: 'running', revision: 1 }),
                invocations,
                invocationDetails: [response.invocation],
            });
            await act(async () => readContentProps()?.onSelectInvocation(invocations[1]!.id));
            expect(readContentProps()?.selectedInvocationProgress).toEqual(response.invocation.progress);
            expect(screen.findByTestId('workflow-run-read-pending')).toBeNull();
            // A read in flight is not stale evidence: no warning beside a hold that just opened (DESIGN-15 R7).
            expect(screen.findByTestId('workflow-run-read-freshness')).toBeNull();
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();
            exactRead.resolve(response);
            await act(async () => {});
            expect(readContentProps()?.selectedContentUnavailable).toBe(false);
            expect(screen.findByTestId('workflow-run-read-freshness')).toBeNull();
        });

        it('does not confirm a stale row blob when its parent revision is unchanged', async () => {
            const invocations = selectedRows();
            invocations[1] = { ...invocations[1]!, contentRevision: '2' };
            detailActions.getInvocation.mockResolvedValue(openRequestResponse({ ...invocations[1]!, contentRevision: '1' }, 1));
            await renderRunScreen({
                run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running', revision: 1 }),
                invocations,
            });
            const pageProgress = readContentProps()?.invocationProgressById?.get(invocations[1]!.id);
            expect(pageProgress).toBeDefined();
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.selectedInvocationProgress).toEqual(pageProgress);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();
        });

        it('refreshes selected evidence on a row token change without a timestamp or parent change', async () => {
            const invocations = selectedRows();
            const newer = { ...invocations[1]!, contentRevision: '1' };
            const refreshedRead = createDeferred<unknown>();
            detailActions.getInvocation.mockResolvedValueOnce(openRequestResponse(invocations[1]!, 1));
            detailActions.getInvocation.mockReturnValueOnce(refreshedRead.promise);
            const { getStorage } = await import('@/sync/domains/state/storage');
            await renderRunScreen({
                run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running', revision: 1 }),
                invocations,
            });
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
            act(() => getStorage().getState().upsertWorkflowRunInvocation({
                runId: '11111111-1111-4111-8111-111111111111', invocation: newer, parentRevision: 1,
            }));
            await act(async () => {});
            await vi.waitFor(() => expect(detailActions.getInvocation).toHaveBeenCalledTimes(2));
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();
            refreshedRead.resolve(openRequestResponse(newer, 1));
            await act(async () => {});
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
            expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        });

        it('refreshes row-only attention and the exact selection while visible, and reads current facts on reopening', async () => {
            const invocations = selectedRows();
            let destinationVisible = true;
            const wrap = (screen: React.ReactElement) => React.createElement(DestinationInstanceHost, {
                tabId: 'workflow-run-tab',
                ref: { kind: 'workflowRun', params: { runId: '11111111-1111-4111-8111-111111111111' } },
                pathname: '/workflows/runs/11111111-1111-4111-8111-111111111111',
                focused: destinationVisible,
                visible: destinationVisible,
                navigation: { ...routerSpy, replace: vi.fn() },
                children: screen,
            });
            detailActions.getInvocation.mockResolvedValue(openRequestResponse(invocations[1]!, 1));
            const screen = await renderRunScreen({
                run: createWorkflowRunSummaryFixture({ id: '11111111-1111-4111-8111-111111111111', state: 'running' }),
                invocations,
                wrap,
            });
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));

            const refreshedRead = createDeferred<unknown>();
            detailActions.getInvocation.mockReturnValueOnce(refreshedRead.promise);
            const offPageApproval = createWorkflowInvocationIndexFixture({
                id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', sequence: '99', parentRecordId: '33333333-3333-4333-8333-333333333333', lifecycle: 'waiting_for_approval',
            });
            detailActions.listInvocations.mockImplementation(async (input: Readonly<{ lifecycles?: readonly string[] }>) => (
                invocationPage(input.lifecycles === undefined ? invocations : [offPageApproval])
            ));
            await act(async () => publishHomeAccountChange('server-a', ['workflow-run:11111111-1111-4111-8111-111111111111']));
            expect(readContentProps()?.invocations.some((row) => row.id === offPageApproval.id)).toBe(true);
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.selectedInvocationProgress).not.toBeNull();
            expect(readContentProps()?.run.revision).toBe(1);
            expect(readContentProps()?.selectedInvocationId).toBe(invocations[1]!.id);
            refreshedRead.resolve(openRequestResponse(invocations[1]!, 1));
            await act(async () => {});
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));

            // A retained workspace tab is hidden even while the host remains visible.
            destinationVisible = false;
            await screen.update(wrap(createRunScreenElement()));
            detailActions.listInvocations.mockClear();
            detailActions.getInvocation.mockClear();
            await act(async () => publishHomeAccountChange('server-a', ['workflow-run:11111111-1111-4111-8111-111111111111']));
            expect(detailActions.listInvocations).not.toHaveBeenCalled();
            expect(detailActions.getInvocation).not.toHaveBeenCalled();

            destinationVisible = true;
            await screen.update(wrap(createRunScreenElement()));
            expect(detailActions.listInvocations).toHaveBeenCalled();
            expect(detailActions.getInvocation).toHaveBeenCalled();
        });

        it('withholds selected callbacks while the exact re-read is in flight but keeps last-known content visible', async () => {
            const invocations = selectedRows();
            const firstRead = createDeferred<unknown>();
            const secondRead = createDeferred<unknown>();
            let reads = 0;
            detailActions.getInvocation.mockImplementation(async () => {
                reads += 1;
                return reads === 1 ? firstRead.promise : secondRead.promise;
            });
            const { getStorage } = await import('@/sync/domains/state/storage');
            const screen = await renderRunScreen({
                run: createWorkflowRunSummaryFixture({
                    id: '11111111-1111-4111-8111-111111111111', state: 'running', machineId: 'machine-1', origin: { kind: 'direct' },
                }),
                invocations,
            });
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});
            expect(detailActions.getInvocation).toHaveBeenCalledTimes(1);

            firstRead.resolve(openRequestResponse(invocations[1]!, 1));
            await act(async () => {});
            // The matching first read confirms the evidence its callbacks act on.
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
            expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');

            // A newer index row for the same selection re-asks for it. The
            // evidence is unconfirmed before that request answers, while
            // everything the last confirmed read established stays on screen.
            const newerIndex = { ...invocations[1]!, contentRevision: '1', updatedAt: '2026-09-08T11:00:00.000Z' };
            act(() => {
                getStorage().getState().applyWorkflowRunInvocationPage({
                    runId: '11111111-1111-4111-8111-111111111111',
                    invocations: [newerIndex],
                    nextCursor: null,
                    parentRevision: 1,
                    mode: 'replace',
                });
            });
            await act(async () => {});
            await vi.waitFor(() => expect(detailActions.getInvocation).toHaveBeenCalledTimes(2));
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();
            expect(readContentProps()?.run.id).toBe('11111111-1111-4111-8111-111111111111');
            expect(readContentProps()?.selectedInvocationProgress).toMatchObject({
                execution: { kind: 'detached_run', runId: 'exec-1' },
            });
            expect(screen.findByTestId('workflow-run-read-pending')).toBeNull();
            expect(screen.findByTestId('workflow-run-read-freshness')).toBeNull();

            secondRead.resolve(openRequestResponse(newerIndex, 1));
            await act(async () => {});
            await vi.waitFor(() => expect(readContentProps()?.selectedContentUnavailable).toBe(false));
            expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        });

        it('ignores an exact response for another record instead of publishing it under the selection', async () => {
            const invocations = selectedRows();
            detailActions.getInvocation.mockResolvedValue({
                invocation: {
                    index: createWorkflowInvocationIndexFixture({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', sequence: '9' }),
                    parentRevision: 1,
                    progress: {
                        kind: 'happier.workflow-progress.v1',
                        invocationPath: { blockId: 'analyze', scope: [] },
                        blockKind: 'step', attempt: '0',
                        logicalInvocationRecordId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
                    },
                },
            });
            await renderRunScreen({
                run: createWorkflowRunSummaryFixture({
                    id: '11111111-1111-4111-8111-111111111111', state: 'running', machineId: 'machine-1', origin: { kind: 'direct' },
                }),
                invocations,
            });
            const pageProgress = readContentProps()?.invocationProgressById?.get(invocations[1]!.id);
            expect(pageProgress).toBeDefined();
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});

            // Keep only the matching page evidence; another record's exact
            // answer cannot replace it or arm the selected callbacks.
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.selectedInvocationProgress).toEqual(pageProgress);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();
        });

        it('confirms only on a response at least as fresh as the issued revision', async () => {
            const invocations = selectedRows();
            const staleRead = createDeferred<unknown>();
            const freshRead = createDeferred<unknown>();
            let reads = 0;
            detailActions.getInvocation.mockImplementation(async () => {
                reads += 1;
                return reads === 1 ? staleRead.promise : freshRead.promise;
            });
            await renderRunScreen({
                run: createWorkflowRunSummaryFixture({
                    id: '11111111-1111-4111-8111-111111111111', state: 'running', revision: 2, machineId: 'machine-1', origin: { kind: 'direct' },
                }),
                invocations,
            });
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});

            staleRead.resolve(openRequestResponse(invocations[1]!, 1));
            await act(async () => {});
            // Issued at revision 2, answered from revision 1: superseded.
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();

            // Re-asking re-arms the flight; the answer from revision 2 matches.
            await act(async () => requireDefined(
                readContentProps()?.onDeselectInvocation,
                'Expected an invocation deselection handler',
            )());
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});
            expect(detailActions.getInvocation).toHaveBeenCalledTimes(2);
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();

            freshRead.resolve(openRequestResponse(invocations[1]!, 2));
            await act(async () => {});
            expect(readContentProps()?.selectedContentUnavailable).toBe(false);
            expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        });

        it('re-arms selected callbacks once a matching read succeeds after a failure', async () => {
            const invocations = selectedRows();
            const retryRead = createDeferred<unknown>();
            let reads = 0;
            detailActions.getInvocation.mockImplementation(async () => {
                reads += 1;
                return reads === 1 ? Promise.reject(new Error('offline')) : retryRead.promise;
            });
            await renderRunScreen({
                run: createWorkflowRunSummaryFixture({
                    id: '11111111-1111-4111-8111-111111111111', state: 'running', machineId: 'machine-1', origin: { kind: 'direct' },
                }),
                invocations,
            });
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();

            // Leaving and returning to the row re-asks for it. The evidence
            // stays unconfirmed through that flight — every effect run marks
            // it so before requesting — and only the matching answer re-arms
            // the callbacks the failure withdrew.
            await act(async () => requireDefined(
                readContentProps()?.onDeselectInvocation,
                'Expected an invocation deselection handler',
            )());
            await act(async () => readContentProps()?.onSelectInvocation('44444444-4444-4444-8444-444444444444'));
            await act(async () => {});
            expect(detailActions.getInvocation).toHaveBeenCalledTimes(2);
            expect(readContentProps()?.selectedContentUnavailable).toBe(true);
            expect(readContentProps()?.onRespondToRequest).toBeUndefined();

            retryRead.resolve(openRequestResponse(invocations[1]!, 1));
            await act(async () => {});
            expect(readContentProps()?.selectedContentUnavailable).toBe(false);
            expect(readContentProps()?.onRespondToRequest).toBeTypeOf('function');
        });
    });

    it('NDP-04: gates coldAttention on heldCount/invocationAttentionRequired, skips redundant getInvocation, routes interrupted directly, and scopes review buffer selector', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        // 1) Running Run with heldCount: 0 & invocationAttentionRequired: false skips coldAttention,
        // and unrelated workflowRunReviewBuffers changes cause 0 commits on WorkflowRunScreen.
        const runningZeroHold = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111',
            state: 'running',
            revision: 3,
            heldCount: 0,
            invocationAttentionRequired: false,
            origin: { kind: 'direct' },
        });
        let screenCommits = 0;
        const screen = await renderRunScreen({
            run: runningZeroHold,
            invocations: [createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' })],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(runningZeroHold)]);
                return <React.Profiler id="run-screen" onRender={() => { screenCommits += 1; }}>{content}</React.Profiler>;
            },
        });
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles !== undefined)).toHaveLength(0);

        screenCommits = 0;
        await act(async () => {
            getStorage().setState((state) => {
                const next = new Map(state.workflowRunReviewBuffers);
                next.set('unrelated-run', { drafts: new Map([['inv-x', { text: 'draft', contentRevision: '1' }]]), readings: new Map() });
                return { workflowRunReviewBuffers: next };
            });
        });
        expect(screenCommits).toBe(0);
        await screen.unmount();

        // 2) Interrupted Run opening failure uses direct Machine routing once (no second selection getInvocation),
        // and avoids Account workflow-storage invocations.get + readRunSummary pre-round-trips.
        for (const action of Object.values(detailActions)) action.mockReset();
        homeRequestPaths.length = 0;
        nativeRecoveryReads.length = 0;
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', lifecycle: 'failed' });
        const failedStep = createWorkflowInvocationIndexFixture({
            id: '44444444-4444-4444-8444-444444444444',
            parentRecordId: root.id,
            sequence: '1',
            lifecycle: 'failed',
        });
        const interruptedRun = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111',
            state: 'interrupted',
            revision: 5,
            machineId: 'machine-1',
            heldCount: 0,
            invocationAttentionRequired: false,
            origin: { kind: 'direct' },
            availability: { cancel: false, pause: false },
        });
        const failedStepDetail = {
            index: failedStep,
            parentRevision: interruptedRun.revision,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1',
                blockKind: 'step',
                attempt: '0',
                logicalInvocationRecordId: failedStep.id,
                invocationPath: { blockId: 'analyze', scope: [] },
                reason: { code: 'step_failed', message: 'Failed' },
                execution: { kind: 'session', sessionId: 'sess-1', localInputId: 'in-1' },
            }),
        };
        detailActions.getInvocation.mockResolvedValue({ invocation: failedStepDetail });
        keyInvocationReads([root, failedStep]);
        const interruptedScreen = await renderRunScreen({
            run: interruptedRun,
            invocations: [root, failedStep],
            failedInvocation: failedStep,
            failedInvocationDetails: [failedStepDetail],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(interruptedRun)]);
                return content;
            },
        });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(failedStep.id));
        await act(async () => {});
        // Only failedPromise ran 1 getInvocation for failedStep (selectedInvocation effect reused it;
        // getRun runs once for screen getRun and once inside the direct Machine owner's openAccepted — 0 Account pre-reads).
        expect(detailActions.getInvocation.mock.calls.filter(([input]) => input.invocationId === failedStep.id)).toHaveLength(1);
        expect(detailActions.getRun).toHaveBeenCalledTimes(2);
        expect(nativeRecoveryReads).toEqual([failedStep.id]);
        await interruptedScreen.unmount();

        // 3) Terminal Run with routeState.invocationId hydrated by coldHistory makes 0 getInvocation calls.
        for (const action of Object.values(detailActions)) action.mockReset();
        const terminalRun = createWorkflowRunSummaryFixture({
            id: '11111111-1111-4111-8111-111111111111',
            state: 'succeeded',
            revision: 7,
            heldCount: 0,
            invocationAttentionRequired: false,
            origin: { kind: 'direct' },
        });
        const doneStep = createWorkflowInvocationIndexFixture({
            id: '55555555-5555-4555-8555-555555555555',
            parentRecordId: root.id,
            sequence: '1',
            lifecycle: 'completed',
        });
        const doneDetail = {
            index: doneStep,
            parentRevision: 8,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1',
                blockKind: 'step',
                attempt: '0',
                logicalInvocationRecordId: doneStep.id,
                invocationPath: { blockId: 'analyze', scope: [] },
                result: 'Finished',
            }),
        };
        routeState.invocationId = doneStep.id;
        detailActions.getInvocation.mockResolvedValue({ invocation: doneDetail });
        const terminalScreen = await renderRunScreen({
            run: terminalRun,
            invocations: [root, doneStep],
            invocationPageParentRevision: terminalRun.revision,
            invocationDetails: [doneDetail],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(terminalRun)]);
                return content;
            },
        });
        await vi.waitFor(() => expect(readContentProps()?.selectedInvocationId).toBe(doneStep.id));
        await act(async () => {});
        expect(detailActions.getInvocation).toHaveBeenCalledTimes(0);
        await terminalScreen.unmount();
    });

    it('keeps W3U-02 Run query counts bounded, commits usage continuation pages, and forwards externalActionTarget on interrupted related reads', async () => {
        // 1) Plain succeeded Run skips lifecycles:['failed'] and /v1/reviews/list when neither collect_outcomes nor review actions exist.
        homeRequestPaths.length = 0;
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333' });
        const execution = (id: string, sequence: string, tokens: number) => {
            const index = createWorkflowInvocationIndexFixture({ id, runId: '11111111-1111-4111-8111-111111111111', parentRecordId: root.id, sequence, lifecycle: 'completed' });
            return { index, parentRevision: 1, progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: index.attempt,
                logicalInvocationRecordId: id, invocationPath: { blockId: 'analyze', scope: [] },
                execution: { kind: 'detached_run', runId: 'usage-execution', localInputId: id, runtimeSelection: {} },
                usage: { inputTokens: tokens, outputTokens: 0 },
            }) };
        };
        const first = execution('88888888-8888-4888-8888-888888888888', '1', 100);
        const second = execution('99999999-9999-4999-8999-999999999999', '2', 50);
        const pagedScreen = await renderRunScreen({
            invocations: [root, first.index],
            invocationDetails: [first],
            attentionInvocations: [],
            historyNextCursor: 'usage-page-2',
            historyContinuation: async () => ({ ...invocationPage([second.index]), invocationDetails: [second] }),
        });
        // Multi-page terminal Runs do not eagerly drain off-screen pages; loading the remaining page totals usage.
        await act(async () => { await readContentProps()?.onLoadMoreInvocations?.(); });
        await vi.waitFor(() => expect(readContentProps()?.usageLabel).toContain('150'));
        await act(async () => {});
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles?.includes('failed'))).toHaveLength(0);
        expect(homeRequestPaths.filter(pathname => pathname === '/v1/reviews/list')).toHaveLength(0);
        const storedAfterUsage = storeState.state.workflowRunInvocationsByRunId[workflowRunStoreKey('11111111-1111-4111-8111-111111111111')];
        expect(storedAfterUsage?.history.invocationIds).toContain(second.index.id);
        expect(storedAfterUsage?.history.nextCursor).toBeNull();
        expect(storedAfterUsage?.factsById[second.index.id]?.opened?.progress.usage).toEqual({ inputTokens: 50, outputTokens: 0 });
        await pagedScreen.unmount();

        // 2) Interrupted Open PR Run forwards externalActionTarget on related condition read.
        for (const action of Object.values(detailActions)) action.mockReset();
        homeRequestPaths.length = 0;
        machineRpcSpy.mockClear();
        nativeRecoveryReads.splice(0);
        const { definition: openPrDef } = requireDefined(resolveBuiltinWorkflowDefinitionV1('open-a-pull-request') ?? undefined, 'Expected Open PR builtin');
        const source = { kind: 'catalog' as const, ref: 'builtin:open-a-pull-request', version: 1 };
        const admitted = await materializeWorkflowAcceptedSnapshotV1({
            definition: openPrDef,
            admission: { kind: 'user' },
            ingressContext: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
            roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.test/test' }, availableAgentTargetKeys: ['agent:happier.agent.test/test'] },
            effects: {
                resolveTargetAvailability: async () => true,
                readActionContract: async actionId => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(actionId)))),
                readWorkflowDefinition: async () => ({ definition: openPrDef, sourceKey: 'builtin:open-a-pull-request', version: 1 }),
            },
            context: { ...ACCEPTED_CONTEXT, source, inputs: { base: 'main', title: 'Ship the change' }, authorization: { principal: { kind: 'host' } } },
        });
        if (!admitted.ok) throw new Error(`Open PR fixture admission failed: ${JSON.stringify(admitted.error)}`);
        const interruptedRun = createWorkflowRunSummaryFixture({ state: 'interrupted', machineId: 'machine-1', origin: { kind: 'direct' } });
        const condition = createWorkflowInvocationIndexFixture({ id: '66666666-6666-4666-8666-666666666666', parentRecordId: root.id, memberOrdinal: '1', sequence: '3', lifecycle: 'running' });
        const held = createWorkflowInvocationIndexFixture({ id: '55555555-5555-4555-8555-555555555555', parentRecordId: condition.id, sequence: '4', lifecycle: 'waiting_for_review' });
        const heldDetail = {
            index: held, parentRevision: interruptedRun.revision,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0',
                logicalInvocationRecordId: held.id, invocationPath: { blockId: 'confirm-open-pr', scope: [] },
            }),
            recoveryAvailability: {
                reattach: { kind: 'unavailable' as const, reason: 'invocation_not_recoverable' as const },
                retry: { kind: 'unavailable' as const, reason: 'invocation_not_recoverable' as const },
                continueSameConversation: { kind: 'unavailable' as const, reason: 'recovery_not_prepared' as const },
                continueFreshAgent: { kind: 'unavailable' as const, reason: 'recovery_not_prepared' as const },
                restoreWorkspace: { kind: 'unavailable' as const, reason: 'workspace_unavailable' as const },
            },
        };
        routeState.invocationId = held.id;
        detailActions.getInvocation.mockResolvedValue({ invocation: heldDetail });
        keyInvocationReads([root, condition, held], new Map([[condition.id, WorkflowProgressEnvelopeV1Schema.parse({
            kind: 'happier.workflow-progress.v1', blockKind: 'if', attempt: condition.attempt,
            logicalInvocationRecordId: condition.id, invocationPath: { blockId: 'second-opinion-disagreed', scope: [] },
        })]]));
        const interruptedScreen = await renderRunScreen({
            run: interruptedRun,
            acceptedSnapshot: admitted.snapshot,
            invocations: [root, held],
            invocationDetails: [heldDetail],
        });
        await vi.waitFor(() => expect(detailActions.getInvocation.mock.calls.map(([input]) => input.invocationId)).toContain(condition.id));
        expect(homeRequestPaths.filter(pathname => pathname === '/v1/actions/workflow.run.invocations.get')).toHaveLength(2);
        await interruptedScreen.unmount();

        // 3) Review-producing Run still queries /v1/reviews/list once.
        homeRequestPaths.length = 0;
        routeState.invocationId = undefined;
        for (const action of Object.values(detailActions)) action.mockReset();
        const heldReviewRoot = createWorkflowInvocationIndexFixture({
            id: root.id, lifecycle: 'waiting_for_review',
        });
        const reviewScreen = await renderRunScreen({
            definition: DEFINITION,
            invocations: [heldReviewRoot],
        });
        await vi.waitFor(() => expect(homeRequestPaths.filter(pathname => pathname === '/v1/reviews/list')).toHaveLength(1));
        await reviewScreen.unmount();
    });

    it('W3-04 + W3-05 + W3-08: avoids active-run step getInvocation storms, overlaps live wake reads, skips single-page failed list, and forwards knownProgressRevisions', async () => {
        Object.assign(platformViewport, { width: 1440, height: 900 });
        const runId = '11111111-1111-4111-8111-111111111111';
        const root = createWorkflowInvocationIndexFixture({ id: '33333333-3333-4333-8333-333333333333', runId, sequence: '0', lifecycle: 'running', contentRevision: '1' });
        const step1 = createWorkflowInvocationIndexFixture({ id: '44444444-4444-4444-8444-444444444444', runId, parentRecordId: root.id, sequence: '1', lifecycle: 'completed', contentRevision: '1' });
        const makeDetail = (index: ReturnType<typeof createWorkflowInvocationIndexFixture>, parentRevision: number) => ({
            index,
            parentRevision,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1',
                blockKind: 'step',
                attempt: index.attempt,
                logicalInvocationRecordId: index.id,
                invocationPath: { blockId: 'analyze', scope: [] },
                result: `rev-${index.contentRevision}`,
            }),
        });
        const step1Detail = makeDetail(step1, 1);

        // 1) W3-04: Active running Run with completed Step 1 selected & hydrated from listInvocations:
        //    5 unrelated step arrivals cause 0 getInvocation calls and 0 selectedContentUnavailable flashes;
        //    advancing Step 1's own contentRevision immediately triggers getInvocation.
        let run = createWorkflowRunSummaryFixture({
            id: runId, state: 'running', revision: 1, heldCount: 0, invocationAttentionRequired: false, origin: { kind: 'direct' },
        });
        const unavailableSamples: boolean[] = [];
        const activeScreen = await renderRunScreen({
            run,
            invocations: [root, step1],
            invocationDetails: [step1Detail],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(run)]);
                return content;
            },
        });
        await act(async () => readContentProps()?.onSelectInvocation(step1.id));
        await act(async () => {});
        expect(detailActions.getInvocation).toHaveBeenCalledTimes(0);
        expect(readContentProps()?.selectedContentUnavailable).toBe(false);

        const allSteps = [root, step1];
        for (let tick = 2; tick <= 6; tick += 1) {
            const nextStep = createWorkflowInvocationIndexFixture({
                id: `44444444-4444-4444-8444-44444444440${tick}`,
                runId,
                parentRecordId: root.id,
                sequence: String(tick),
                lifecycle: 'completed',
                contentRevision: '1',
            });
            allSteps.push(nextStep);
            run = { ...run, revision: tick };
            const nextDetail = makeDetail(nextStep, tick);
            detailActions.listRuns.mockResolvedValue({ runs: [run], nextCursor: undefined });
            detailActions.listInvocations.mockResolvedValue({
                invocations: [...allSteps],
                invocationDetails: [nextDetail],
                parentRevision: tick,
            });
            await act(async () => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(run)]);
                publishHomeAccountChange('server-a', [`workflow-run:${runId}`]);
            });
            unavailableSamples.push(Boolean(readContentProps()?.selectedContentUnavailable));
        }
        expect(detailActions.getInvocation).toHaveBeenCalledTimes(0);
        expect(unavailableSamples).toEqual([false, false, false, false, false]);

        // Now advance Step 1's own contentRevision without pre-hydrating opened content -> getInvocation fires immediately.
        const step1Updated = { ...step1, contentRevision: '2' };
        detailActions.getInvocation.mockResolvedValueOnce({ invocation: makeDetail(step1Updated, 6) });
        await act(async () => {
            storeState.state.upsertWorkflowRunInvocation({ runId, invocation: step1Updated, parentRevision: 6 });
        });
        await vi.waitFor(() => expect(detailActions.getInvocation).toHaveBeenCalledTimes(1));
        expect(detailActions.getInvocation).toHaveBeenCalledWith({ runId, invocationId: step1.id }, expect.any(AbortSignal));

        // 2) W3-05 (wake overlap): Background refresh dispatches refreshWorkflowRunById (listRuns) and listInvocations concurrently.
        detailActions.listInvocations.mockClear();
        detailActions.listRuns.mockClear();
        const deferredSummary = createDeferred<{ runs: [typeof run]; nextCursor: undefined }>();
        const nextRun = { ...run, revision: 7 };
        detailActions.listRuns.mockReturnValueOnce(deferredSummary.promise);
        detailActions.listInvocations.mockResolvedValue({
            invocations: [...allSteps],
            invocationDetails: [],
            parentRevision: 7,
        });
        await act(async () => {
            publishHomeAccountChange('server-a', [`workflow-run:${runId}`]);
        });
        expect(detailActions.listRuns).toHaveBeenCalledTimes(1);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles === undefined)).toHaveLength(1);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles !== undefined)).toHaveLength(1);
        deferredSummary.resolve({ runs: [nextRun], nextCursor: undefined });
        await act(async () => {});
        await activeScreen.unmount();

        // 3) W3-05 (single-page failed Run): Cold open of a single-page failed Run makes 1 listInvocations call (0 lifecycles:['failed'] calls).
        for (const action of Object.values(detailActions)) action.mockReset();
        storeState.reset();
        const failedStep = createWorkflowInvocationIndexFixture({
            id: '55555555-5555-4555-8555-555555555555', runId, parentRecordId: root.id, sequence: '1', lifecycle: 'failed', contentRevision: '1',
        });
        const failedRun = createWorkflowRunSummaryFixture({
            id: runId, state: 'failed', revision: 4, heldCount: 0, invocationAttentionRequired: false, origin: { kind: 'direct' },
        });
        const failedDetail = makeDetail(failedStep, failedRun.revision);
        const failedScreen = await renderRunScreen({
            run: failedRun,
            invocations: [{ ...root, lifecycle: 'failed' }, failedStep],
            invocationPageParentRevision: failedRun.revision,
            invocationDetails: [failedDetail],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(failedRun)]);
                return content;
            },
        });
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('failed'));
        await act(async () => {});
        expect(detailActions.listInvocations).toHaveBeenCalledTimes(1);
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles?.includes('failed'))).toHaveLength(0);
        await failedScreen.unmount();

        // 4) W3-08 (knownProgressRevisions on loadMoreInvocations & loadMoreAttention):
        for (const action of Object.values(detailActions)) action.mockReset();
        storeState.reset();
        const heldStep = createWorkflowInvocationIndexFixture({
            id: '66666666-6666-4666-8666-666666666666', runId, parentRecordId: root.id, sequence: '1', lifecycle: 'waiting_for_approval', contentRevision: '3',
        });
        const heldDetail = makeDetail(heldStep, 1);
        const pagingRun = createWorkflowRunSummaryFixture({
            id: runId, state: 'running', revision: 1, heldCount: 1, invocationAttentionRequired: true, origin: { kind: 'direct' },
        });
        const pagingScreen = await renderRunScreen({
            run: pagingRun,
            invocations: [root, heldStep],
            invocationDetails: [heldDetail],
            attentionInvocations: [heldStep],
            historyNextCursor: 'hist-2',
            attentionNextCursor: 'attn-2',
            historyContinuation: async () => ({ invocations: [], invocationDetails: [], parentRevision: 1 }),
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(pagingRun)]);
                return content;
            },
        });
        detailActions.listInvocations.mockClear();
        await act(async () => { await readContentProps()?.onLoadMoreInvocations?.(); });
        await act(async () => { await readContentProps()?.onLoadMoreAttention?.(); });
        const historyCall = detailActions.listInvocations.mock.calls.find(([input]) => input.cursor === 'hist-2')?.[0];
        const attentionCall = detailActions.listInvocations.mock.calls.find(([input]) => input.cursor === 'attn-2')?.[0];
        expect(historyCall?.knownProgressRevisions).toMatchObject({ [heldStep.id]: '3' });
        expect(attentionCall?.knownProgressRevisions).toMatchObject({ [heldStep.id]: '3' });
        await pagingScreen.unmount();
    });

    it('does not re-fetch terminal Run Detail on primary-Home reconnect or unrelated /v2/changes while still reflecting real changes to that Run (W7-07)', async () => {
        const runId = '11111111-1111-4111-8111-111111111111';
        const root = createWorkflowInvocationIndexFixture({
            id: '77777777-7777-4777-8777-777777777777', runId, parentRecordId: null, sequence: '0', lifecycle: 'completed', contentRevision: '1',
        });
        const step1 = createWorkflowInvocationIndexFixture({
            id: '88888888-8888-4888-8888-888888888888', runId, parentRecordId: root.id, sequence: '1', lifecycle: 'completed', contentRevision: '1',
        });
        const terminalRun = createWorkflowRunSummaryFixture({
            id: runId, state: 'succeeded', revision: 4, heldCount: 0, invocationAttentionRequired: false, origin: { kind: 'direct' },
        });
        const makeDetail = (index: ReturnType<typeof createWorkflowInvocationIndexFixture>, parentRevision: number) => ({
            index,
            parentRevision,
            progress: WorkflowProgressEnvelopeV1Schema.parse({
                kind: 'happier.workflow-progress.v1',
                blockKind: 'step',
                attempt: index.attempt,
                logicalInvocationRecordId: index.id,
                invocationPath: { blockId: 'analyze', scope: [] },
                result: `rev-${index.contentRevision}`,
            }),
        });
        const screen = await renderRunScreen({
            run: terminalRun,
            invocations: [root, step1],
            invocationPageParentRevision: terminalRun.revision,
            invocationDetails: [makeDetail(root, 4), makeDetail(step1, 4)],
            wrap: content => {
                storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(terminalRun)]);
                return content;
            },
        });
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('succeeded'));
        await vi.waitFor(() => expect(readContentProps()?.invocations).toHaveLength(2));
        await act(async () => {});

        detailActions.listInvocations.mockClear();
        detailActions.listRuns.mockClear();
        detailActions.getRun.mockClear();

        // 1) Primary-Home reconnect catch-up and unrelated /v2/changes pushes must NOT re-fetch an already-loaded terminal Run.
        await act(async () => {
            publishHomeAccountChange('server-a', undefined, { source: 'connected', changesCatchUp: true });
            publishHomeAccountChange('server-a', ['workflow-run:unrelated-run'], { feedPageConsumed: true, changeKinds: ['account'] });
            publishHomeAccountChange('server-a', ['self'], { feedPageConsumed: true, changeKinds: ['account'] });
        });
        await act(async () => {});
        expect(detailActions.listRuns).toHaveBeenCalledTimes(0);
        expect(detailActions.listInvocations.mock.calls).toEqual([]);
        expect(detailActions.getRun).toHaveBeenCalledTimes(0);

        // 2) A real change naming this Run with a newer revision STILL refreshes it.
        const updatedRun = { ...terminalRun, revision: 5 };
        detailActions.listRuns.mockResolvedValueOnce({ runs: [updatedRun], nextCursor: undefined });
        detailActions.listInvocations.mockResolvedValue({
            invocations: [root, step1],
            invocationDetails: [],
            parentRevision: 5,
        });
        await act(async () => {
            publishHomeAccountChange('server-a', [`workflow-run:${runId}`], { feedPageConsumed: true, changeKinds: ['account'] });
        });
        await vi.waitFor(() => expect(detailActions.listRuns).toHaveBeenCalledTimes(1));
        expect(detailActions.listInvocations).toHaveBeenCalledTimes(1);
        // Terminal Run never fires a speculative attention lifecycles query on refresh.
        expect(detailActions.listInvocations.mock.calls.filter(([input]) => input.lifecycles !== undefined)).toHaveLength(0);
        await screen.unmount();
    });

    it('L11(a): skips redundant refreshWorkflowRunById before getRun when a running Run already transitioned to terminal in the shared store', async () => {
        const runId = '11111111-1111-4111-8111-111111111111';
        const root = createWorkflowInvocationIndexFixture({
            id: '77777777-7777-4777-8777-777777777777', runId, parentRecordId: null, sequence: '0', lifecycle: 'running', contentRevision: '1',
        });
        const runningRun = createWorkflowRunSummaryFixture({
            id: runId, state: 'running', revision: 2, heldCount: 0, invocationAttentionRequired: false, origin: { kind: 'direct' },
        });
        const finishedRun = createWorkflowRunSummaryFixture({
            id: runId, state: 'succeeded', revision: 3, heldCount: 0, invocationAttentionRequired: false, origin: { kind: 'direct' },
        });
        let destinationVisible = true;
        const wrap = (element: React.ReactElement) => React.createElement(DestinationInstanceHost, {
            tabId: 'workflow-run-tab',
            ref: { kind: 'workflowRun', params: { runId } },
            pathname: `/workflows/runs/${runId}`,
            focused: destinationVisible,
            visible: destinationVisible,
            navigation: { ...routerSpy, replace: vi.fn() },
            children: element,
        });
        const screen = await renderRunScreen({
            run: runningRun,
            invocations: [root],
            invocationDetails: [{
                index: root,
                parentRevision: runningRun.revision,
                progress: WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1',
                    blockKind: 'root',
                    attempt: root.attempt,
                    logicalInvocationRecordId: root.id,
                    invocationPath: { blockId: '$root', scope: [] },
                }),
            }],
            invocationPageParentRevision: runningRun.revision,
            wrap,
        });
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('running'));
        const priorDetail = await detailActions.getRun.mock.results[0]!.value;

        // Tab goes hidden; Run finishes and shared summary updates in the store while hidden.
        destinationVisible = false;
        await screen.update(wrap(createRunScreenElement()));
        await act(async () => {
            storeState.state.upsertWorkflowRuns([workflowRunRowFromSummary(finishedRun)]);
        });

        detailActions.listRuns.mockClear();
        detailActions.getRun.mockClear();
        detailActions.listInvocations.mockClear();
        detailActions.listRuns.mockResolvedValue({ runs: [finishedRun], nextCursor: undefined });
        detailActions.getRun.mockResolvedValue({ ...priorDetail, run: finishedRun });
        const completedRoot = { ...root, lifecycle: 'completed' as const, contentRevision: '2' };
        detailActions.listInvocations.mockResolvedValue({
            invocations: [completedRoot],
            invocationDetails: [{
                index: completedRoot,
                parentRevision: finishedRun.revision,
                progress: WorkflowProgressEnvelopeV1Schema.parse({
                    kind: 'happier.workflow-progress.v1',
                    blockKind: 'root',
                    attempt: completedRoot.attempt,
                    logicalInvocationRecordId: completedRoot.id,
                    invocationPath: { blockId: '$root', scope: [] },
                }),
            }],
            parentRevision: finishedRun.revision,
        });

        // Returning to the tab should dispatch getRun directly without a sequential refreshWorkflowRunById (listRuns) round-trip.
        destinationVisible = true;
        await screen.update(wrap(createRunScreenElement()));
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('succeeded'));
        expect(detailActions.listRuns).toHaveBeenCalledTimes(0);
        expect(detailActions.getRun).toHaveBeenCalled();
        await screen.unmount();
    });

    it('wires onRunAgainAnyway for skipped runs (Plan D.1 P1 #5)', async () => {
        const runId = '11111111-1111-4111-8111-111111111111';
        const skippedRoot = createWorkflowInvocationIndexFixture({
            id: '77777777-7777-4777-8777-777777777777', runId, parentRecordId: null, sequence: '0', lifecycle: 'skipped', contentRevision: '1',
        });
        const skippedRun = createWorkflowRunSummaryFixture({
            id: runId,
            state: 'skipped',
            skippedReason: 'no_work',
            errorCode: 'no_work',
            revision: 2,
            origin: { kind: 'direct' },
        });
        const skippedScreen = await renderRunScreen({
            run: skippedRun,
            invocations: [skippedRoot],
        });
        await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('skipped'));
        expect(typeof readContentProps()?.onRunAgainAnyway).toBe('function');
        await skippedScreen.unmount();
    });

    it.each([false, true])('admits failed Run Side Chat against the current Action policy (enabled=%s)', async (enabled) => {
        // Supply browser events without replacing the test Account's storage backend.
        vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 1440, innerHeight: 900 }));
        const runId = '11111111-1111-4111-8111-111111111111';
        const wrap = (element: React.ReactElement) => <KeyboardShortcutProvider handlers={{}}>
            <SideChatHost enabled>{element}</SideChatHost>
        </KeyboardShortcutProvider>;
        const failedRoot = createWorkflowInvocationIndexFixture({
            id: '77777777-7777-4777-8777-777777777778', runId, parentRecordId: null, sequence: '0', lifecycle: 'failed', contentRevision: '1',
        });
        const failedRun = createWorkflowRunSummaryFixture({
            id: runId,
            state: 'failed',
            errorCode: 'reported_failure',
            revision: 2,
            origin: { kind: 'direct' },
        });
        if (!enabled) {
            const state = getStorage().getState();
            if (!state.profileScope) throw new Error('Missing Account scope');
            state.applySettingsForScope(state.profileScope, { ...state.settings,
                actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { [SIDE_CHAT_ACTION_IDS.open]: { enabled: false } } }),
            }, 2);
        }
        const screen = await renderRunScreen({ run: failedRun, invocations: [failedRoot], wrap });
        try {
            await vi.waitFor(() => expect(readContentProps()?.run.state).toBe('failed'));
            await screen.pressByTestIdAsync('workflow-run-open-failure-side-chat');
            if (!enabled) {
                expect(screen.findByTestId('side-chat-window-header')).toBeNull();
                return;
            }
            const readPin = () => screen.findByType(SideChatContextChip).props.recordPin;
            const record = { kind: 'workflowRun', id: failedRun.id };
            expect(readPin()).toEqual(record);
            const pressWindowControl = async (label: string) => {
                const control = screen.findAllByProps({ accessibilityLabel: label })
                    .find(node => typeof node.props.onPress === 'function');
                if (!control) throw new Error(`Missing Side Chat control ${label}`);
                await act(async () => { control.props.onPress(); });
            };
            await pressWindowControl('sideChat.minimize');
            expect(screen.findByTestId('side-chat-collapsed-bar')).not.toBeNull();
            await pressWindowControl('sideChat.restore');
            expect(readPin()).toEqual(record);
        } finally {
            await screen.unmount();
        }
    });
});
