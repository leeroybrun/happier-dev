import * as React from 'react';
import { act } from 'react-test-renderer';
import { tryWriteServerEnabledBitInPlace } from '@happier-dev/protocol/features/serverEnabledBit';
import { ActivityPersonalSessionMembershipProvider } from '@/activity/source/activityPersonalSessionMembership';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createPlainSessionByIdResponseFixture, createPlainSessionCurrentProjectionRecordFixture, createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { ResolveSessionAccessPrincipalsRequestV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { SessionReadBatchRequestV1Schema } from '@happier-dev/protocol/sessions/read/sessionReadBatchV1';
import { ExecutionRunPublicStateSchema, ExecutionRunListResponseSchema, ExecutionRunGetResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ListAccountSessionFollowsResponseV1Schema } from '@happier-dev/protocol/sessions/follow/api';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { PluginProjectedResourceV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { PluginDynamicResourceContributionV2Schema } from '@happier-dev/protocol/plugins/contributions/v2';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { RpcError, RPC_ERROR_CODES, readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { notifyExecutionRunActivity, notifyExecutionRunActivityReconnect } from '@/sync/runtime/executionRuns/executionRunActivityBus';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { SetSessionAttentionStandingRequestSchema, SetSessionAttentionStandingResponseSchema } from '@happier-dev/protocol/sessions/organization/standings';
import { SessionReadStateSetResultV1Schema } from '@happier-dev/protocol/sessions/readState/actions';
import { SessionQuestionContextV1Schema } from '@happier-dev/protocol/sessions/permissions/v1';
import { ACCOUNT_SIGN_INS_LIST_HTTP_PATH_V1, ACCOUNT_SIGN_INS_REVOKE_HTTP_PATH_V1,
    AccountSignInsRevokeInputSchema, type AccountSignIn } from '@happier-dev/protocol/auth/accountSignIns';
import { MANAGED_MACHINE_SIGN_IN_OCCURRENCES_PATH_V1, type ManagedMachineSignInOccurrenceV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';

import { createDeferred, createMachineFixture, createPlainAccountEncryptionCurrentnessFixture, createSessionFixture, createSessionViewerFixture, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { buildSessionOrganizationSessionKey } from '@/sync/domains/session/organization/keys';
import { sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { FeaturesResponseSchema} from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { deriveArtifactCoarseKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { clearPluginAccountAvailabilityProjection } from '@/sync/domains/plugins/availability/projection';
import { createActionExecutor } from '@happier-dev/protocol/actions';
import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { getMountedWorkReadAddresses, invokeMountedWorkRead, subscribeMountedWorkReadOwners } from '@/sync/ops/actions/mountedWorkReadAction';
import { deleteServerFeaturesSnapshot, primeServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { createAutomationRunFixture, createWorkflowRunSummaryFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { storage } from '@/sync/domains/state/storageStore';
import type { Session } from '@/sync/domains/state/storageTypes';
import { buildSessionListRenderableFromSession } from '@/sync/domains/session/listing/sessionListRenderable';
import type { WorkflowRunListPage } from '@/sync/domains/workflows/workflowRunListActions';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { useSessionManagedWorkflowRuns, type SessionManagedWorkflowRunsState } from '@/components/workflows/run/useContextManagedWorkflowRuns';
import { projectWork, resolveWorkReadPresentation } from '@/components/sessions/work/workProjection';
import type { Artifact, DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { createAccountNoticeArtifactFixture, createServiceHealthNoticeArtifactFixture, createUsageNoticeArtifactFixture, usageNoticeFixture } from '@/dev/testkit/fixtures/usageNoticeFixtures';
import { AutomationSourceSelectorIdV1Schema } from '@happier-dev/protocol/automations/automationEventJsonBoundsV1';
import { AutomationOccurrenceKeyV1Schema } from '@happier-dev/protocol/automations/automationOccurrenceKeyV1';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationDefinitionListItemSchema } from '@happier-dev/protocol/automations/automationApiV3';
import { createAutomationDefinitionSummary } from '@/sync/domains/automations/automationDefinitionProjection';
import { buildVoiceBrief, type VoiceBriefItem } from '@/voice/context/buildVoiceBrief';
import { VoiceBriefList } from '@/components/voice/brief/VoiceBrief';
import { Item } from '@/components/ui/lists/Item';
import { DiscussionSummaryV1Schema, DiscussionMessageV1Schema } from '@happier-dev/protocol/discussions/models';
import { DiscussionReadResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import { clearDiscussionRepositoryRegistryForTests, readRegisteredDiscussionRepository } from '@/sync/ops/discussions/discussionRepositoryRegistry';

import { t } from '@/text';
import { Modal, ModalProvider } from '@/modal';
import { InboxModelProvider, useInboxModel, type InboxModel } from './useInboxModel';
import { useInboxExecutionRunCount } from './useInboxExecutionRunSource';
import { useInboxDiscussionSource } from './useInboxDiscussionSource';
import { AppShellPluginUiProjectionValueProvider, type AppShellPluginUiProjectionValue } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { EMPTY_PLUGIN_UI_PROJECTION } from '@/sync/domains/plugins/ui/projection';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { createExecutionRunHeaderDemand } from '@/sync/runtime/executionRuns/executionRunHeaderReads';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { InboxSummaryProvider, useSharedInboxSummary, type InboxSummary } from './useInboxSummary';
import { countInbox, countInboxNeedsYou } from '@/components/inbox/inboxCounts';
import { KeyboardShortcutProvider } from '@/keyboard/KeyboardShortcutProvider';
import { useInboxItemNavigation } from './useInboxItemNavigation';
import { createInboxItemTriageActions } from '@/components/inbox/inboxItemTriage';
import { useInboxItemResolved } from './useInboxItemResolved';
import { createInboxItemRoute, type InboxItemFocus } from '@/components/inbox/inboxItemFocus';
import { buildSessionActivityAttention } from '@/activity/attention/buildSessionActivityAttention';
import { readAccountNoticeArtifactHeader } from '@/sync/domains/artifacts/usageNoticeArtifacts';
import { workflowRunRowFromSummary } from '@/sync/store/domains/workflowRuns';
import { InboxPluginSessionLines } from '@/components/inbox/InboxPluginSessionLines';
import { InboxContent } from '@/components/inbox/InboxContent';
import { InboxDismissRowMenu } from '@/components/inbox/InboxRowMenu';
import * as inboxItemProjection from '@/components/inbox/inboxItems';
import { useActivityAttentionSource } from '@/activity/source/useActivityAttentionSource';
import { createSessionMessagesFixture } from '@/dev/testkit/fixtures/transcriptFixtures';
import { createArtifactReadBatchHttpResponse, createArtifactStoreBoundary, createPlainArtifactHttpFixture, seedAdmittedArtifactRows } from '@/dev/testkit/harness/artifactStoreBoundary';
import { isArtifactInventoryReady } from '@/sync/domains/artifacts/artifactInventory';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { createPluginSurfaceActionFailureError, projectPluginActionFailure } from '@/components/plugins/surfaces/actionFailure';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { actionOperationStore } from '@/sync/domains/actionOperations/actionOperationStore';
import { actionOperationAddressKey } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { recordMachineRequestFailed, recordMachineRequestSucceeded } from '@/sync/domains/machines/reachability/machineReachability';
import { ManagedMachineV1Schema, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { TRIAGE_PLUGIN } from '@happier-dev/plugins-triage';
import { REVIEW_TRIAGE_SOURCE_V1, TRIAGE_APP_PAGE_LOCAL_ID_V1, reviewTriageRouteV1,
    TriageGetResultV1Schema, TriageReadAttentionResultV1Schema } from '@happier-dev/triage-protocol/v1';

vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The Inbox model groups by work root over the real classifier and the real workflow window.
 * Only HTTP, Socket.IO and device credentials are boundaries; the Action front door stays real.
 */
const listRuns = vi.hoisted(() => vi.fn<(params: { filter?: Record<string, unknown> }) => Promise<WorkflowRunListPage>>());
const executed = vi.hoisted(() => [] as Array<{ actionId: string; input: unknown }>);
const automationBoundary = vi.hoisted((): { request: ReturnType<typeof vi.fn<typeof fetch>>;
    definition?: (path: string, init?: RequestInit) => Response } => ({ request: vi.fn() }));
const resourceBoundary = vi.hoisted(() => ({ request: vi.fn() }));
// The daemon network is the boundary; Resource admission, shared stores and Inbox remain real.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({
    machineRpcWithServerScope: (request: unknown) => resourceBoundary.request(request),
}));
const discussionBoundary = vi.hoisted(() => ({ request: vi.fn() }));
const artifactReadBoundary = vi.hoisted(() => ({ request: vi.fn() }));
const reviewReadBoundary = vi.hoisted(() => ({ request: vi.fn() }));
const executionRunBoundary = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), follows: vi.fn(), rules: vi.fn() }));
let executionRunRelay: Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>> | undefined;
let artifactStore = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
let attentionConflict = false;
let accountSignInRows: readonly AccountSignIn[] = [];
const accountSignInListQueries: string[] = [];
let advertiseSignInChangeFeed = false;
let refuseAccountSignInList = false;
function seedArtifacts(artifacts: Record<string, DecryptedArtifact>, opaqueRows: readonly Artifact[] = []) {
    artifactStore.clear();
    for (const artifact of Object.values(artifacts)) {
        const stored = artifact.isDecrypted ? createPlainArtifactHttpFixture(artifact, 'account-a')
            : opaqueRows.find(row => row.id === artifact.id);
        if (!stored) throw new Error('Seed opaque HTTP bytes explicitly for a locked fixture');
        artifactStore.replaceStoredRow(stored);
        if (stored.ownerAccountId !== 'account-a' && stored.access !== 'owner') {
            if (stored.access === 'comment') throw new Error('Artifact fixture grants do not support comment access');
            artifactStore.seedAccountGrant(stored.id, 'account-a', stored.access);
        }
    }
    seedAdmittedArtifactRows(Object.values(artifacts), storage);
}
let appliedSnapshot: typeof import('@/sync/domains/server/serverRuntime')['getActiveServerSnapshot'];
let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
let disposeActionLoader: (() => void) | undefined;
installDisconnectedServerSocketBoundary();
vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

function page(runs: ReturnType<typeof createWorkflowRunSummaryFixture>[]): WorkflowRunListPage {
    return { runs, metadataByRunId: {}, nextCursor: undefined };
}

let model: InboxModel | null = null;
let executionRunCount: number | null = null;
let managedMachines: ManagedMachineV1[] = [];
let readPersonalSessions: (() => Promise<Response>) | undefined;
let readInboxFeatures: (() => Promise<Response>) | undefined;
let inboxHomeFeatures: ReturnType<typeof createRootLayoutFeaturesResponse>;
const pendingCensusSessions = new Map<string, ReturnType<typeof createSessionFixture>>();
const pendingCensusBatches: string[][] = [];
const pendingCensusQueueReads: string[] = [];
const pendingCensusListReads: string[] = [];
let managedMachineReads = 0;
let exactManagedMachineReads: unknown[] = [];
let managedSignInOccurrences: ManagedMachineSignInOccurrenceV1[] = [];
let pendingSignInMachine: ManagedMachineV1 | null = null;
const readExecutor = createActionExecutor(createActionExecutorBoundaryFixture({ appShellAction: invokeMountedWorkRead }));
function readInbox(accountId = 'account-a') {
    return readExecutor.execute('inbox.get', {}, { surface: 'agent', authority: 'account_automation',
        serverId: appliedSnapshot().serverId, runtimeAccountId: accountId });
}
function Probe(): null {
    model = useInboxModel();
    executionRunCount = useInboxExecutionRunCount();
    return null;
}

function CountInboxRenders({ onRender }: Readonly<{ onRender: () => void }>): null {
    useInboxModel();
    onRender();
    return null;
}

function MountedInboxContent(props: Readonly<{ view?: 'needs_you' | 'updates' | 'mentions' }>) {
    return <InboxContent model={useInboxModel()} view={props.view} />;
}

function MountedPluginSessionControls(): React.ReactNode {
    const inbox = useInboxModel();
    const row = inbox.items.find(item => item.focus.id === 'external-session-0');
    return <InboxPluginSessionLines rows={row?.pluginSessionRows ?? []}
        invoke={inbox.invokePluginSessionControl} testID="external-plugin-controls" />;
}

function BriefRows(props: Readonly<{ onOpen: (item: VoiceBriefItem) => void }>) {
    const inbox = useInboxModel();
    const brief = buildVoiceBrief({ inbox, settings: storage.getState().settings });
    return <VoiceBriefList brief={brief} onOpen={props.onOpen} />;
}

async function renderModel(children?: React.ReactNode) {
    const screen = await renderScreen(<InboxModelProvider><Probe />{children}</InboxModelProvider>);
    await act(async () => {});
    // These legacy scenarios vary other producers; the real HTTP inventory still has to settle.
    await vi.waitFor(() => expect(isArtifactInventoryReady(storage.getState(), 'inboxOpen')).toBe(true));
    return screen;
}

function enableDiscussionReads() {
    const base = createRootLayoutFeaturesResponse();
    const features = FeaturesResponseSchema.parse({ ...base, features: { ...base.features,
        sharing: { ...base.features.sharing, session: { enabled: true } },
        sessions: { ...base.features.sessions, conversations: { enabled: true } } } });
    primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features } });
}

describe('useInboxModel work groups (ORC R-10)', () => {
    it.each([
        { availability: 'ready', status: 'ready' },
        { availability: 'unavailable', status: 'unavailable' },
    ])('advertises the Voice Inbox read without starting its Home sources until a tool call ($availability)', async ({ availability, status }) => {
        listRuns.mockResolvedValue(page([]));
        const { VoiceSessionRuntimeHost } = await import('@/voice/session/VoiceSessionRuntimeHost');
        const { acquireVoiceProviderRuntimeDemand } = await import('@/voice/session/voiceProviderRuntimeDemand');
        const { createVoiceToolHandlers } = await import('@/voice/tools/handlers');
        const { loadVitestModuleForNodeRequire } = await import('@/dev/vitestRnShim');
        const bridge = await loadVitestModuleForNodeRequire(
            new URL('../../voice/session/VoiceSessionRuntime.tsx', import.meta.url),
            () => import('@/voice/session/VoiceSessionRuntime'),
        );
        const { AppShellPluginUiProjectionProvider } = await import('@/components/appShell/plugins/AppShellPluginUiProjection');
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { failPluginAccountAvailabilityProjection, replacePluginAccountAvailabilityProjection } =
            await import('@/sync/domains/plugins/availability/projection');
        const {
            buildDeferredDaemonProjectionSections, DaemonContributionRegistryProjectionDescribeRequestSchema,
            DaemonContributionRegistryProjectionDescribeResponseSchema,
        } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
        const serverId = appliedSnapshot().serverId;
        const scope = { serverId, accountId: 'account-a' };
        const machineId = 'voice-inbox-machine';
        await publishMachineInventoryForTest(scope, [createMachineFixture({
            id: machineId, activeAt: Date.now(), active: true, storageMode: 'plain', daemonStateVersion: 1,
            daemonState: { status: 'running', contributionRegistryProjectionRevision: 0 },
        })]);
        if (availability === 'unavailable') {
            failPluginAccountAvailabilityProjection({ scope, code: 'plugin_availability_unavailable' });
        } else {
            replacePluginAccountAvailabilityProjection({ scope, snapshot: {
                availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [],
            } });
        }
        const projection = buildDeferredDaemonProjectionSections(DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
            protocolVersion: 1, projectionDigest: 'a'.repeat(64), projection: {
                v: 2, generation: 1, installedPackagesById: {}, agentsById: {}, actionsById: {},
                resourcesById: {}, settingsById: {}, familiesById: {}, diagnostics: [],
            },
        }));
        const described: Array<ReturnType<typeof DaemonContributionRegistryProjectionDescribeRequestSchema.parse>> = [];
        const held = createDeferred<void>();
        resourceBoundary.request.mockImplementation(async ({ method, payload }) => {
            if (method !== RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
                throw new Error(`Unexpected daemon method: ${method}`);
            }
            const request = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(payload);
            described.push(request);
            await held.promise;
            const section = request.selection === undefined ? request.sectionRead : undefined;
            return section ? projection.read(section.digest, section.offset, section.includeDigests) : projection.manifest;
        });
        const lifetime = new AbortController();
        const readerLifetime = new AbortController();
        const demand = acquireVoiceProviderRuntimeDemand('happier.test.voice', lifetime.signal);
        try {
            const screen = await renderScreen(<AppShellPluginUiProjectionProvider>
                <VoiceSessionRuntimeHost />
            </AppShellPluginUiProjectionProvider>);
            try {
                const methods = () => getMountedWorkReadAddresses().filter(({ actionId }) => actionId === 'inbox.get');
                // The Voice runtime loads when it is first demanded.
                await vi.waitFor(() => expect(methods()).toEqual([{ actionId: 'inbox.get', scope: { serverId, accountId: 'account-a' } }]), { timeout: 20_000 });
                expect({ managedMachineReads, describes: described.length }).toEqual({ managedMachineReads: 0, describes: 0 });
                expect(isArtifactInventoryReady(storage.getState(), 'inboxOpen')).toBe(false);

                const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
                const cancelled = new AbortController();
                let settled = false;
                const startReads = () => ({
                    cancelledRead: handlers.inbox_get!({}, { serverId, turnOrigin: 'person', signal: cancelled.signal }),
                    read: handlers.inbox_get!({}, { serverId, turnOrigin: 'person', signal: readerLifetime.signal }).then(result => {
                        settled = true;
                        return JSON.parse(result);
                    }),
                });
                let reads: ReturnType<typeof startReads> | undefined;
                await act(async () => {
                    reads = startReads();
                });
                if (!reads) throw new Error('Inbox reads did not start');
                const { cancelledRead, read } = reads;
                await vi.waitFor(() => expect(described).toHaveLength(1));
                expect(described[0]).toMatchObject({
                    machineId, sectionDemand: ['resourcesById', 'actionsById', 'familiesById.pluginUi'],
                });
                expect(settled).toBe(false);
                await act(async () => cancelled.abort());
                await cancelledRead;
                expect(settled).toBe(false);
                await act(async () => held.resolve());
                await vi.waitFor(() => expect(settled).toBe(true));
                expect(await read).toMatchObject({ ok: true, status });
                expect(described.filter(request => request.selection !== undefined || !request.sectionRead)).toHaveLength(1);
                expect(managedMachineReads).toBe(1);
                expect(methods()).toHaveLength(1);
            } finally {
                readerLifetime.abort();
                held.resolve();
                await screen.unmount();
            }
        } finally { demand.release(); bridge.dispose(); }
    });

    it('serves the real Voice agent Inbox Action from the mounted canonical owner', async () => {
        listRuns.mockResolvedValue(page([]));
        const advertised: boolean[] = [];
        const unsubscribe = subscribeMountedWorkReadOwners(() => {
            advertised.push(getMountedWorkReadAddresses().some(address => address.actionId === 'inbox.get'));
        });
        try {
            const screen = await renderModel();
            try {
                const { createVoiceToolHandlers } = await import('@/voice/tools/handlers');
                const serverId = appliedSnapshot().serverId;
                const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
                const result = JSON.parse(await handlers.inbox_get!({}, { serverId, turnOrigin: 'person' }));
                expect(result).toMatchObject({ ok: true, status: 'ready' });
            } finally { await screen.unmount(); }
            expect(advertised).toEqual([true, false]);
        } finally { unsubscribe(); }
    });

    it('keeps Home summary and open Inbox hook order and commit and read cost stable across unrelated Home updates', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const machine = createMachineFixture({ id: 'deletion-reachability', installationId: 'installation-a', activeAt: Date.now() });
        storage.getState().applyMachines([machine], true, { sourceServerId: serverId });
        recordMachineRequestFailed({ serverId, accountId: 'account-a', machineId: machine.id });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [{
            version: 1, operationId: 'deletion-reachability-reboot', revision: 1, actionId: 'machines.reboot', state: 'running',
            scope: { accountId: 'account-a', machineId: machine.id }, title: 'Reboot', createdAt: Date.now(), cancellation: 'unsupported',
            domainRef: { kind: 'machineReboot', serverId, machineId: machine.id, installationId: 'installation-a',
                task: { id: 'reboot-task', taskKind: 'machine.reboot.v1' },
                basis: { dispatchStarted: true, bootedAt: 1, expectedRunningServiceIds: [], expectedRunningServicesKnown: true } },
        }] });
        managedMachines = [ManagedMachineV1Schema.parse({ id: 'cost-deletion-box', homeId: 'srv_inbox_home', custodianAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Cost build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native-box' } },
            allocation: 'bound', creationState: 'active', desired: 'stop', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: Date.now(), availability: 'present', power: 'stopped', storage: 'retained',
                deletionNotices: [{ kind: 'stopped-storage', at: Date.now() + 86_400_000,
                    rule: { kind: 'after-stop', afterMs: 14 * 86_400_000 }, consequence: 'disk-deleted' }] },
        })];
        const hookErrors: string[] = [];
        const reportError = console.error;
        const errorSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            const message = args.map(String).join(' ');
            if (/order of Hooks|Rendered (?:more|fewer) hooks|Maximum update depth/i.test(message)) hookErrors.push(message);
            reportError(...args);
        });
        let commits = 0;
        function Surface({ open }: Readonly<{ open: boolean }>) {
            return <InboxSummaryProvider>{open ? <InboxModelProvider><Probe />
                <MountedInboxContent /><MountedInboxContent view="updates" />
            </InboxModelProvider> : null}</InboxSummaryProvider>;
        }
        const view = (open: boolean) => <React.Profiler id="inbox-machines" onRender={() => { commits += 1; }}>
            <Surface open={open} />
        </React.Profiler>;
        const screen = await renderScreen(view(false));
        try {
            await screen.update(view(true));
            await vi.waitFor(() => expect(isArtifactInventoryReady(storage.getState(), 'inboxOpen')).toBe(true));
            await vi.waitFor(() => expect(screen.findByTestId('inbox.machine-deletion.cost-deletion-box')).not.toBeNull());
            expect(screen.findByTestId(`inbox.machine.${machine.id}`)).not.toBeNull();
            const settledCommits = commits;
            const settledMachineReads = managedMachineReads;
            // Real publications from another Home must cost zero commits in these owners.
            for (let update = 0; update < 8; update += 1) {
                await act(async () => storage.getState().applyMachines([
                    createMachineFixture({ id: `other-home-${update}`, activeAt: Date.now() }),
                ], false, { sourceServerId: 'unrelated-home' }));
            }
            expect(storage.getState().machineListByServerId['unrelated-home']).toHaveLength(8);
            expect(commits - settledCommits).toBe(0);
            expect(managedMachineReads - settledMachineReads).toBe(0);
            managedMachines = managedMachines.map(row => ({ ...row, observation: { ...row.observation!, deletionNotices: [] } }));
            await act(async () => publishHomeAccountChange(serverId));
            await vi.waitFor(() => expect(screen.findByTestId('inbox.machine-deletion.cost-deletion-box')).toBeNull());
            expect(managedMachineReads).toBeGreaterThan(settledMachineReads);
            expect(commits).toBeGreaterThan(settledCommits);
            await screen.update(view(false));
            await screen.update(view(true));
            expect(hookErrors).toEqual([]);
        } finally { await screen.unmount(); errorSpy.mockRestore(); }
    });

    it('reads the addressed sign-in Machine even when it is outside the deletion inventory', async () => {
        listRuns.mockResolvedValue(page([]));
        pendingSignInMachine = ManagedMachineV1Schema.parse({ id: 'guest-box', homeId: 'srv_inbox_home',
            custodianAccountId: 'other-account', enrollmentAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native-box' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        managedSignInOccurrences = [{ homeId: pendingSignInMachine.homeId, managedId: pendingSignInMachine.id,
            requesterAccountId: 'account-a', operationId: 'guest-operation', taskId: 'guest-task',
            promptKind: 'auth.approveRemoteProvisioning', state: 'pending' }];
        await renderModel();
        await vi.waitFor(() => expect(model!.items.find(item => item.source.kind === 'managed_machine_sign_in'))
            .toMatchObject({ sourceLabel: 'Guest box' }));
        expect(exactManagedMachineReads).toEqual([{ homeId: 'srv_inbox_home', managedId: 'guest-box' }]);
        expect(managedMachineReads).toBe(1); // The deletion reminder still owns its inventory demand.
    });

    it('renders a due provider deletion reminder from the pushed managed inventory and removes a withdrawn deadline', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const deletionAt = Date.now() + 86_400_000;
        managedMachines = [ManagedMachineV1Schema.parse({ id: 'deletion-box', homeId: 'srv_inbox_home', custodianAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native-box' } },
            allocation: 'bound', creationState: 'active', desired: 'stop', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: Date.now(), availability: 'present', power: 'stopped', storage: 'retained',
                deletionNotices: [{ kind: 'stopped-storage', at: deletionAt,
                    rule: { kind: 'after-stop', afterMs: 14 * 86_400_000 }, consequence: 'disk-deleted' }] },
        })];
        const screen = await renderModel(<MountedInboxContent />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('inbox.machine-deletion.deletion-box')).not.toBeNull());
            expect(screen.getTextContent()).toContain('Build box');
            expect(model!.hasPrimaryAttention).toBe(true);
            const reminderItems = model!.items.filter(item => item.focus.kind === 'managed_machine');
            expect(reminderItems).toHaveLength(1);
            expect(countInboxNeedsYou(model!)).toBe(1);
            expect(reminderItems[0]!.context).toContain(formatAsOfTime(deletionAt));
            expect(reminderItems[0]).toMatchObject({ view: 'needs_you',
                focus: { kind: 'managed_machine', id: 'deletion-box', serverId },
                pageRoute: `/settings/machines/managed/deletion-box?serverId=${serverId}` });
            const actionRead = await readInbox();
            expect(actionRead.ok).toBe(true);
            if (actionRead.ok) expect(actionRead.result).toMatchObject({ items: expect.arrayContaining([
                expect.objectContaining({ focus: reminderItems[0]!.focus, context: reminderItems[0]!.context }),
            ]) });
            managedMachines = managedMachines.map(machine => ({ ...machine, observation: { ...machine.observation!, deletionNotices: [] } }));
            await act(async () => publishHomeAccountChange(appliedSnapshot().serverId));
            await vi.waitFor(() => expect(screen.findByTestId('inbox.machine-deletion.deletion-box')).toBeNull());
            expect(model!.items.filter(item => item.focus.kind === 'managed_machine')).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([
        ['reboot', 'blocked', 'machines.reboot'],
        ['backup', 'blocked', 'deployments.backups.run'],
        ['deploy', 'update', 'deployments.deploy'],
    ] as const)('adds and removes expected downtime for a readable %s and a %s C1 notice', async (kind, type, actionId) => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const artifact = createServiceHealthNoticeArtifactFixture(serverId, { header: { type } });
        const unaffected = createAccountNoticeArtifactFixture({ id: 'unrelated-update' });
        seedArtifacts({ [artifact.id]: artifact, [unaffected.id]: unaffected });
        const operation: ActionOperationSnapshotV1 = {
            version: 1, operationId: `health-${kind}`, revision: 1, actionId, state: 'running',
            scope: { accountId: 'account-a', machineId: 'machine' }, title: 'Maintenance', createdAt: Date.now(),
            cancellation: 'unsupported', domainRef: kind === 'reboot' ? { kind: 'machineReboot', serverId, machineId: 'machine',
                installationId: 'installation-a', task: { id: 'task', taskKind: 'machine.reboot.v1' },
                basis: { dispatchStarted: true, bootedAt: 1, expectedRunningServiceIds: ['instance/web'], expectedRunningServicesKnown: true } } : { kind: 'deployment', serverId, environmentId: 'environment', deploymentId: 'deployment',
                expectedDown: { operation: kind, targetLinkId: 'link', machineId: 'machine', installationId: 'installation-a',
                    serviceIds: ['instance/web'], domains: [] } },
        };
        const renders = new Map<string, number>();
        const RowProbe = React.memo(function RowProbe({ item }: { item: InboxModel['items'][number] }) {
            renders.set(item.source.id, (renders.get(item.source.id) ?? 0) + 1);
            return null;
        });
        function NoticeRows() {
            return useInboxModel().items.filter(item => item.producer === 'notice')
                .map(item => <RowProbe key={item.key} item={item} />);
        }
        const screen = await renderModel(<><MountedInboxContent view="updates" /><NoticeRows /></>);
        const label = t('inbox.actionOperations.expectedDuring', { operation: kind });
        try {
            const rows = () => model!.items.filter(item => item.source.id === artifact.id);
            const restingView = type === 'blocked' ? 'needs_you' : 'updates';
            expect(rows()).toEqual([expect.objectContaining({ view: restingView, type })]);
            expect(rows()[0]!.expectedDuring).toBeUndefined();
            expect(screen.getTextContent()).not.toContain(label);
            expect(renders.get(artifact.id)).toBeGreaterThan(0);
            expect(renders.get(unaffected.id)).toBeGreaterThan(0);
            renders.clear();

            for (let arrival = 0; arrival < 4; arrival += 1) {
                await act(async () => actionOperationStore.mergeSnapshots({ serverId, snapshots: [{
                    ...operation, operationId: `unrelated-${arrival}`, domainRef: undefined,
                }] }));
            }
            expect(renders.size).toBe(0);

            await act(async () => actionOperationStore.mergeSnapshots({ serverId, snapshots: [operation] }));
            expect(rows()).toEqual([expect.objectContaining({ view: 'updates', expectedDuring: {
                kind, operation: { serverId, machineId: 'machine', operationId: `health-${kind}` },
            } })]);
            expect(screen.getTextContent()).toContain(label);
            expect([...renders]).toEqual([[artifact.id, 1]]);
            expect(await readInbox()).toMatchObject({ ok: true, result: { items: expect.arrayContaining([
                expect.objectContaining({ expectedDuring: { kind, operation: {
                    serverId, machineId: 'machine', operationId: `health-${kind}`,
                } } }),
            ]) } });
            await act(async () => model!.markItemOpened(rows()[0]!));
            expect(model!.accountNotices.find(entry => entry.artifact.id === artifact.id)?.header).toMatchObject({ healthPhase: 'open', resolved: false });
            await act(async () => actionOperationStore.mergeSnapshots({ serverId, snapshots: [{ ...operation,
                revision: 2, state: 'failed', settledAt: Date.now() }] }));
            expect(rows()).toEqual([expect.objectContaining({ view: restingView, type })]);
            expect(rows()[0]!.expectedDuring).toBeUndefined();
            expect(screen.getTextContent()).not.toContain(label);
            expect(readAccountNoticeArtifactHeader(storage.getState().artifacts[artifact.id]!, 'account-a'))
                .toMatchObject({ type, healthPhase: 'open', resolved: false });
        } finally { await screen.unmount(); actionOperationStore.reset(); }
    });

    it('exposes exact readable reboot downtime in Updates and returns to actual presence after settlement', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const machine = createMachineFixture({ id: 'inbox-reboot-target', installationId: 'installation-a', activeAt: Date.now() });
        storage.getState().applyMachines([machine], true, { sourceServerId: serverId });
        const reboot: ActionOperationSnapshotV1 = {
            version: 1, operationId: 'inbox-reboot', revision: 1, actionId: 'machines.reboot', state: 'running',
            scope: { accountId: 'account-a', machineId: machine.id }, title: 'Reboot', createdAt: Date.now(),
            cancellation: 'unsupported', domainRef: { kind: 'machineReboot', serverId, machineId: machine.id,
                installationId: 'installation-a', task: { id: 'reboot-task', taskKind: 'machine.reboot.v1' },
                basis: { dispatchStarted: true, bootedAt: 1, expectedRunningServiceIds: [], expectedRunningServicesKnown: true } },
        };
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [reboot] });
        const screen = await renderModel();
        try {
            // The Machine stops answering after the App has read it; an older failure ends with a newer answer.
            await act(async () => recordMachineRequestFailed({ serverId, accountId: 'account-a', machineId: machine.id }));
            expect(model!.machineReachabilityEntries).toEqual([expect.objectContaining({
                serverId, accountId: 'account-a', machineId: machine.id, installationId: 'installation-a',
                view: 'updates', reachability: 'unreachable', expectedDuring: 'reboot',
                operation: expect.objectContaining({ snapshot: reboot }),
            })]);
            const before = model!.machineReachabilityEntries;
            await act(async () => storage.getState().applyMachines([createMachineFixture({ id: 'unrelated-machine', activeAt: Date.now() })], false,
                { sourceServerId: serverId }));
            expect(model!.machineReachabilityEntries).toBe(before);
            await act(async () => actionOperationStore.mergeSnapshots({ serverId, snapshots: [{ ...reboot,
                revision: 2, state: 'failed', settledAt: Date.now(), error: { errorCode: 'action_outcome_unknown', error: 'Unknown' } }] }));
            expect(model!.machineReachabilityEntries).toEqual([expect.objectContaining({
                reachability: 'unreachable', expectedDuring: null, operation: expect.objectContaining({ snapshot: expect.objectContaining({ state: 'failed' }) }),
            })]);
            await act(async () => recordMachineRequestSucceeded({ serverId, accountId: 'account-a', machineId: machine.id }));
            expect(model!.machineReachabilityEntries).toEqual([expect.objectContaining({ reachability: 'reachable', expectedDuring: null })]);
        } finally { await screen.unmount(); actionOperationStore.reset(); }
    });

    it('never infers expected downtime from cancelled, undispatched, stale or uncertain reboot custody', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const machine = createMachineFixture({ id: 'inbox-reboot-invalid', installationId: 'installation-a', activeAt: Date.now() });
        storage.getState().applyMachines([machine], true, { sourceServerId: serverId });
        const reboot: ActionOperationSnapshotV1 = {
            version: 1, operationId: 'inbox-reboot-invalid', revision: 1, actionId: 'machines.reboot', state: 'running',
            scope: { accountId: 'account-a', machineId: machine.id }, title: 'Reboot', createdAt: Date.now(),
            cancellation: 'unsupported', domainRef: { kind: 'machineReboot', serverId, machineId: machine.id,
                installationId: 'installation-a', task: { id: 'reboot-task', taskKind: 'machine.reboot.v1' },
                basis: { dispatchStarted: true, bootedAt: 1, expectedRunningServiceIds: [], expectedRunningServicesKnown: true } },
        };
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [reboot] });
        const screen = await renderModel();
        try {
            // The Machine stops answering after the App has read it; an older failure ends with a newer answer.
            await act(async () => recordMachineRequestFailed({ serverId, accountId: 'account-a', machineId: machine.id }));
            expect(model!.machineReachabilityEntries[0]?.expectedDuring).toBe('reboot');
            const attachment = reboot.domainRef!;
            if (attachment.kind !== 'machineReboot') throw new Error('Expected reboot fixture');
            const invalid: readonly ActionOperationSnapshotV1[] = [
                { ...reboot, state: 'cancelled', settledAt: Date.now() },
                { ...reboot, state: 'failed', settledAt: Date.now(), error: { errorCode: 'permission_denied', error: 'Rejected' } },
                { ...reboot, state: 'accepted', domainRef: { ...attachment, basis: undefined } },
                { ...reboot, observation: { kind: 'outcome_uncertain', code: 'action_outcome_unknown' } },
                { ...reboot, domainRef: { ...attachment, installationId: 'old-installation' } },
                { ...reboot, domainRef: { ...attachment, serverId: 'different-home' } },
                { ...reboot, domainRef: { ...attachment, machineId: 'different-machine' } },
            ];
            for (const snapshot of invalid) {
                await act(async () => { actionOperationStore.reset(); actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] }); });
                expect(model!.machineReachabilityEntries[0]).toMatchObject({ reachability: 'unreachable', expectedDuring: null });
            }
            await act(async () => {
                actionOperationStore.reset(); actionOperationStore.mergeSnapshots({ serverId, snapshots: [reboot] });
                actionOperationStore.reconcileMachineProjection({ serverId, accountId: 'account-a', machineId: machine.id,
                    snapshots: [], knownOperationKeys: new Set([actionOperationAddressKey({ serverId, operationId: reboot.operationId })]) });
            });
            expect(model!.machineReachabilityEntries[0]).toMatchObject({ expectedDuring: null,
                operation: { isUnavailableProjection: true, observation: 'unavailable' } });
            for (const input of [
                { serverId: 'different-home', snapshots: [reboot] },
                { serverId, snapshots: [{ ...reboot, scope: { ...reboot.scope, accountId: 'different-account' } }] },
            ]) {
                await act(async () => { actionOperationStore.reset(); actionOperationStore.mergeSnapshots(input); });
                expect(model!.machineReachabilityEntries).toEqual([]);
            }
        } finally { await screen.unmount(); actionOperationStore.reset(); }
    });

    it('does not revisit requested Activity detail addresses for unrelated transcript changes and follows requested content', async () => {
        const serverId = appliedSnapshot().serverId;
        const session = createSessionFixture({ id: 'keyed-detail', serverId });
        const transcript = createSessionMessagesFixture({ isLoaded: true, messagesVersion: 1 });
        storage.setState({ sessions: { [session.id]: session }, sessionMessages: { [session.id]: transcript } });
        let addressReads = 0;
        const address = { serverId, sessionId: session.id };
        Object.defineProperty(address, 'sessionId', { get: () => { addressReads++; return session.id; } });
        const detailAddresses = [address];
        const hook = await renderHook(() => useActivityAttentionSource({ detailAddresses }));
        try {
            expect(hook.getCurrent().sessionMessagesById?.[session.id]).toBe(transcript);
            const source = hook.getCurrent();
            addressReads = 0;
            await act(async () => storage.setState(state => ({ sessionMessages: { ...state.sessionMessages,
                unrelated: createSessionMessagesFixture({ messagesVersion: 2 }),
            } })));
            expect(hook.getCurrent()).toBe(source);
            expect(addressReads).toBe(0);
            const updated = { ...transcript, messagesVersion: 2 };
            await act(async () => storage.setState(state => ({ sessionMessages: { ...state.sessionMessages, [session.id]: updated } })));
            expect(hook.getCurrent().sessionMessagesById?.[session.id]).toBe(updated);
            expect(addressReads).toBeGreaterThan(0);
        } finally { await hook.unmount(); }
    });

    it('keeps a list-only lead title current and private without reading transcript bodies on unrelated arrivals', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const lead = createSessionListRenderableSessionFixture({ id: 'list-only-lead', serverId,
            metadata: { name: 'Payments rollout', path: '/project', host: 'qa-host' } });
        const worker = createSessionFixture({ id: 'list-only-worker', serverId, active: true,
            manager: { sessionId: lead.id }, pendingPermissionRequestCount: 1, pendingRequestObservedAt: Date.now() });
        storage.setState({ sessions: { [worker.id]: worker }, sessionMessages: {},
            sessionListRowsByServerId: { [serverId]: {
                [lead.id]: lead,
                [worker.id]: createSessionListRenderableSessionFixture({ ...worker, hasPendingPermissionRequests: true }),
            } }, ordinarySessionListMembershipByServerId: { [serverId]: [lead.id, worker.id] } });
        const renders = vi.fn();
        const screen = await renderModel(<><MountedInboxContent /><CountInboxRenders onRender={renders} /></>);
        try {
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)?.reportsTo)
                .toEqual({ address: { serverId, sessionId: lead.id }, title: 'Payments rollout' }));
            expect(screen.getTextContent()).toContain('Reports to Payments rollout');
            const row = model!.items.find(item => item.focus.id === worker.id);
            const projectItems = vi.spyOn(inboxItemProjection, 'buildInboxItems');
            renders.mockClear();
            let bodyReads = 0;
            const messages = Array.from({ length: 1_000 }, (_, index): import('@happier-dev/session-core/raw').NormalizedMessage => ({
                id: `unrelated-${index}`, seq: index + 1, localId: null, createdAt: index + 1, role: 'user', isSidechain: false,
                content: { type: 'text', text: 'Unrelated work' },
            }));
            await act(async () => { storage.getState().applyMessages('unrelated-session', messages); });
            expect(projectItems).not.toHaveBeenCalled();
            const transcript = storage.getState().sessionMessages['unrelated-session']!;
            for (const message of Object.values(transcript.messagesById)) {
                const kind = message.kind;
                Object.defineProperty(message, 'kind', { configurable: true, enumerable: true,
                    get: () => { bodyReads++; return kind; } });
            }
            await act(async () => storage.setState(state => ({ sessionMessages: { ...state.sessionMessages,
                'unrelated-session': { ...transcript, messagesVersion: transcript.messagesVersion + 1 },
            } })));
            expect(model!.items.find(item => item.focus.id === worker.id)).toBe(row);
            expect(bodyReads).toBe(0);
            expect(projectItems).not.toHaveBeenCalled();
            expect(renders).not.toHaveBeenCalled();
            const appearanceKey = buildSessionOrganizationSessionKey(serverId, worker.id);
            await act(async () => { storage.getState().setSessionAppearanceOptimistic(serverId, worker.id, {
                sessionId: worker.id, display: { t: 'plain', v: { color: { kind: 'accent', key: 'purple' } } },
                displayState: { status: 'available', value: null }, updatedAt: Date.now(),
            }); });
            await vi.waitFor(() => expect(model?.sessionPresentation.sessionsNeedingAttention.find(entry => entry.candidate.sessionId === worker.id)?.appearanceColor)
                .toEqual({ kind: 'accent', key: 'purple' }));
            expect(projectItems).toHaveBeenCalled();
            projectItems.mockRestore();
            expect(model?.items.find(item => item.focus.id === worker.id)).toHaveProperty('appearanceColor', { kind: 'accent', key: 'purple' });
            expect(storage.getState().sessionOrganizationAppearancesBySessionKey[appearanceKey]).toBeDefined();
            await act(async () => { storage.getState().setSessionAppearanceOptimistic(serverId, worker.id, null); });
            await vi.waitFor(() => expect(model?.sessionPresentation.sessionsNeedingAttention.find(entry => entry.candidate.sessionId === worker.id)?.appearanceColor).toBeNull());
            expect(model?.items.find(item => item.focus.id === worker.id)).toHaveProperty('appearanceColor', null);
            await act(async () => storage.setState(state => ({ sessionListRowsByServerId: {
                ...state.sessionListRowsByServerId, [serverId]: { ...state.sessionListRowsByServerId[serverId],
                    [lead.id]: { ...lead, metadata: { ...lead.metadata!, name: 'Revised lead' } },
                },
            } })));
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)?.reportsTo?.title).toBe('Revised lead'));
            await act(async () => storage.setState(state => ({ sessionListRowsByServerId: {
                ...state.sessionListRowsByServerId, [serverId]: { ...state.sessionListRowsByServerId[serverId],
                    [lead.id]: { ...lead, encryptedContentAvailability: 'encrypted_content_unavailable' },
                },
            } })));
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)?.reportsTo?.title).toBeNull());
            expect(screen.getTextContent()).not.toContain('Payments rollout');
            expect(screen.getTextContent()).not.toContain('Revised lead');
        } finally { await screen.unmount(); }
    });

    it('groups a background-Home list-only worker under its lead, and a focused-Home worker likewise', async () => {
        listRuns.mockResolvedValue(page([]));
        const focusedHome = appliedSnapshot().serverId;
        const backgroundHome = 'background-home';
        const rowsFor = (serverId: string, prefix: string) => {
            const lead = createSessionListRenderableSessionFixture({ id: `${prefix}-lead`, serverId,
                metadata: { name: `${prefix} rollout`, path: '/project', host: 'qa-host' } });
            const worker = createSessionFixture({ id: `${prefix}-worker`, serverId, active: true,
                manager: { sessionId: lead.id }, pendingPermissionRequestCount: 1, pendingRequestObservedAt: Date.now() });
            return { lead, worker, rows: {
                [lead.id]: lead,
                [worker.id]: createSessionListRenderableSessionFixture({ ...worker, hasPendingPermissionRequests: true }),
            } };
        };
        const focused = rowsFor(focusedHome, 'focused');
        const background = rowsFor(backgroundHome, 'background');
        storage.setState({ sessions: {}, sessionMessages: {},
            sessionListRowsByServerId: { [focusedHome]: focused.rows, [backgroundHome]: background.rows },
            ordinarySessionListMembershipByServerId: {
                [focusedHome]: [focused.lead.id, focused.worker.id], [backgroundHome]: [background.lead.id, background.worker.id],
            } });
        const screen = await renderModel();
        try {
            await vi.waitFor(() => expect(model?.workGroups.flatMap(group => group.items.map(item => item.kind === 'session'
                ? item.entry.candidate.sessionId : null))).toEqual(expect.arrayContaining([focused.worker.id, background.worker.id])));
            expect(model!.workGroups.map(group => ({
                root: group.root.kind === 'lead' ? group.root.sessionId : group.root.kind,
                workers: group.items.flatMap(item => item.kind === 'session' ? [item.entry.candidate.sessionId] : []),
            }))).toEqual(expect.arrayContaining([
                { root: focused.lead.id, workers: [focused.worker.id] },
                { root: background.lead.id, workers: [background.worker.id] },
            ]));
            expect(model!.workGroups.some(group => group.root.kind === 'other')).toBe(false);
        } finally { await screen.unmount(); }
    });

    it('reads separate equal-id leads and workers on different Homes through inbox.get', async () => {
        listRuns.mockResolvedValue(page([]));
        const homes = [appliedSnapshot().serverId, 'background-home'];
        const rows = Object.fromEntries(homes.map(serverId => [serverId, {
            lead: createSessionListRenderableSessionFixture({ id: 'lead', serverId }),
            worker: createSessionListRenderableSessionFixture({ id: 'worker', serverId, active: true,
                manager: { sessionId: 'lead' }, hasPendingPermissionRequests: true }),
        }]));
        storage.setState({ sessions: {}, sessionMessages: {}, sessionListRowsByServerId: rows,
            ordinarySessionListMembershipByServerId: Object.fromEntries(homes.map(home => [home, ['lead', 'worker']])) });
        const screen = await renderModel();
        try {
            await vi.waitFor(() => expect(model?.sessionPresentation.sessionsNeedingAttention).toHaveLength(2));
            const response = await readInbox();
            expect(response).toMatchObject({ ok: true, result: { status: 'ready', groups: expect.arrayContaining(homes.map(serverId => expect.objectContaining({
                root: { kind: 'lead', serverId, sessionId: 'lead' },
                items: [expect.objectContaining({ kind: 'session', serverId, sessionId: 'worker' })],
            }))) } });
            expect(model!.workGroups).toHaveLength(2);
            expect(new Set(model!.workGroups.map(group => group.key)).size).toBe(2);
        } finally { await screen.unmount(); }
    });

    it('keeps a background same-id snooze beside focused-Home attention through inbox.get', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const background = createSessionFixture({ id: 'same-worker', serverId: 'background-home',
            manager: { sessionId: 'lead' } });
        const remindAt = Date.now() + 60_000;
        storage.setState({ sessions: { [background.id]: background }, sessionMessages: {},
            sessionListRowsByServerId: { [serverId]: {
                [background.id]: createSessionListRenderableSessionFixture({ id: background.id, serverId,
                    active: true, manager: { sessionId: 'lead' }, hasPendingPermissionRequests: true }),
            } }, ordinarySessionListMembershipByServerId: { [serverId]: [background.id] },
            sessionOrganizationAttentionStandingsBySessionKey: {
                [buildSessionOrganizationSessionKey('background-home', background.id)]: {
                    sessionId: background.id, standing: true, remindAt, updatedAt: 1,
                },
            } });
        const screen = await renderModel();
        try {
            await vi.waitFor(() => expect(model?.sessionPresentation.sessionsNeedingAttention).toHaveLength(1));
            expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready', groups: [
                { root: { kind: 'lead', serverId, sessionId: 'lead' },
                    items: [{ kind: 'session', serverId, sessionId: background.id }] },
                { root: { kind: 'lead', serverId: 'background-home', sessionId: 'lead' },
                    items: [{ kind: 'snoozed', serverId: 'background-home', sessionId: background.id, remindAt }] },
            ] } });
        } finally { await screen.unmount(); }
    });

    it('does not borrow a hydrated foreign ancestor for a missing background lead in inbox.get', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const ancestor = createSessionFixture({ id: 'missing-lead', serverId, manager: { sessionId: 'foreign-root' } });
        const worker = createSessionListRenderableSessionFixture({ id: 'background-worker', serverId: 'background-home',
            active: true, manager: { sessionId: ancestor.id }, hasPendingPermissionRequests: true });
        storage.setState({ sessions: { [ancestor.id]: ancestor }, sessionMessages: {},
            sessionListRowsByServerId: { 'background-home': { [worker.id]: worker } },
            ordinarySessionListMembershipByServerId: { 'background-home': [worker.id] } });
        const screen = await renderModel();
        try {
            await vi.waitFor(() => expect(model?.sessionPresentation.sessionsNeedingAttention).toHaveLength(1));
            expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready', groups: [
                { root: { kind: 'lead', serverId: 'background-home', sessionId: ancestor.id },
                    items: [{ kind: 'session', serverId: 'background-home', sessionId: worker.id }] },
            ] } });
            expect(model!.workGroups[0]?.root).toEqual({ kind: 'lead', serverId: 'background-home',
                sessionId: ancestor.id, session: null });
        } finally { await screen.unmount(); }
    });

    it('carries loaded lead and WorkerUpdate facts through message-only updates', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const lead = createSessionFixture({ id: 'report-lead', serverId,
            metadata: { name: 'Payments rollout', path: '/project', host: 'qa-host' } });
        const worker = createSessionFixture({ id: 'report-worker', serverId, active: true,
            manager: { sessionId: lead.id }, pendingPermissionRequestCount: 1, pendingRequestObservedAt: Date.now() });
        const otherLead = createSessionFixture({ id: 'other-report-lead', serverId,
            metadata: { name: 'Next lead', path: '/project', host: 'qa-host' } });
        const notice = (seq: number, headline: string): import('@happier-dev/session-core/raw').NormalizedMessage => ({
            id: `worker-update-${seq}`, seq, localId: null, createdAt: seq, role: 'event', isSidechain: false,
            content: { type: 'worker-update', update: { v: 1, workerKind: 'session', workerId: worker.id,
                ownerState: 'settled', wake: 'finished', headline, canInspect: true } },
        });
        storage.setState({ sessions: { [lead.id]: lead, [worker.id]: worker, [otherLead.id]: otherLead },
            sessionListRowsByServerId: { [serverId]: {
                [lead.id]: createSessionListRenderableSessionFixture(lead),
                [worker.id]: createSessionListRenderableSessionFixture({ ...worker, hasPendingPermissionRequests: true }),
            } }, ordinarySessionListMembershipByServerId: { [serverId]: [lead.id, worker.id] }, sessionMessages: {} });
        storage.getState().applyMessages(lead.id, [notice(1, 'Runbook drafted')]);
        const screen = await renderModel();
        try {
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)).toMatchObject({
                reportsTo: { address: { serverId, sessionId: lead.id }, title: 'Payments rollout' },
                workerUpdateHeadline: expect.stringContaining('Runbook drafted'),
            }));
            await act(async () => { storage.getState().applyMessages(lead.id, [notice(2, 'Runbook revised')]); });
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)?.workerUpdateHeadline)
                .toContain('Runbook revised'));
            const row = model!.items.find(item => item.focus.id === worker.id);
            await act(async () => { storage.getState().applyMessages(otherLead.id, [
                { id: 'unrelated-prompt', seq: 1, localId: null, createdAt: 1, role: 'user', isSidechain: false,
                    content: { type: 'text', text: 'Unrelated work' } },
            ]); });
            expect(model!.items.find(item => item.focus.id === worker.id)).toBe(row);
            await act(async () => storage.setState(state => ({ sessions: { ...state.sessions,
                [worker.id]: { ...state.sessions[worker.id]!, manager: { sessionId: otherLead.id } },
            } })));
            await vi.waitFor(() => expect(model?.items.find(item => item.focus.id === worker.id)?.reportsTo)
                .toEqual({ address: { serverId, sessionId: otherLead.id }, title: 'Next lead' }));
        } finally { await screen.unmount(); }
    });

    it('keeps the Triage PR landing current while unrelated plugin sections are still establishing', async () => {
        listRuns.mockResolvedValue(page([]));
        const lifetime = captureActiveServerAccountScopeLifetime()!;
        const serverId = lifetime.scope.serverId;
        const { PLUGIN_MANIFEST } = await import('@happier-dev/plugins-triage/manifest');
        const { activate } = await import('@happier-dev/plugins-triage/happier-plugin-ui/triage-account-runtime');
        const { CHANNELS_PLUGIN } = await import('@happier-dev/plugins-channels/manifest');
        const { GITHUB_PLUGIN } = await import('../../../../../packages/plugins/scm-github/src/manifest');
        const { channelsProviderDescriptorFixture } =
            await import('../../../../../packages/plugins/channels/src/testkit/operationOnlyTargetedContributionsFixture');
        const { createPluginTestkit } = await import('@happier-dev/plugin-sdk/testing');
        const { observeSessionPullRequestWatchAction } = await import('../../../../../packages/plugins/channels/src/sessionPullRequestWatch');
        const { MemoryCollection } = await import('../../../../../packages/plugins/channels/src/testkit/memoryCollection');
        const { CHANNEL_STATE_COLLECTION } = await import('../../../../../packages/plugins/channels/src/collections');
        const { withChannelStateSessionIdentity } = await import('../../../../../packages/plugins/channels/src/collectionMigrations');
        const { sessionPullRequestBindingFixture } =
            await import('../../../../../packages/plugins/channels/src/testkit/sessionPullRequestBindingFixture');
        const state = new MemoryCollection();
        for (const [id, number] of [['one', 1], ['two', 2]] as const) {
            const binding = sessionPullRequestBindingFixture(id, 'linked-session', number, 'open');
            await state.put(withChannelStateSessionIdentity(binding, binding.payload.target), { expectedRevision: 'absent' });
        }
        // Only persistent Data, Settings IO and host Session discovery are boundaries; both plugin owners stay real.
        const services = {
            targetedContributions: channelsProviderDescriptorFixture(GITHUB_PLUGIN.manifest),
            storage: {
                // The real testkit accepts the full host service; this fixture admits Account Data only.
                get ephemeral(): never { throw new Error('Watch metadata must not acquire ephemeral storage'); },
                get daemonSession(): never { throw new Error('Watch metadata must not acquire daemon Session storage'); },
                get daemon(): never { throw new Error('Watch metadata must not acquire daemon storage'); },
                ...({ account: { collection: (definition: { id: string }) => {
                    if (definition.id !== CHANNEL_STATE_COLLECTION.id) throw new Error('Unexpected Collection');
                    return state;
                } } } as unknown as import('@happier-dev/plugin-sdk/actions').PluginAccountActionContext['services']['storage']),
            },
            actions: { execute: async (id: string, input: unknown) => {
                if (id !== 'session.targets.resolve' || !input || typeof input !== 'object' || !('target' in input)
                    || typeof input.target !== 'string') {
                    throw new Error('Watch metadata must not acquire native status');
                }
                return { coverage: 'complete', addresses: [{ sessionId: input.target, serverId }], error: null };
            } } as unknown as import('@happier-dev/plugin-sdk').PluginServices['actions'],
            settings: { forScope: () => ({ snapshot: async () => ({ scope: { kind: 'account' as const }, revision: '1', values: {} }),
                get: async () => null, describe: () => [], watch: () => ({ dispose() {} }),
                set: async () => { throw new Error('Read only'); }, reset: async () => { throw new Error('Read only'); } }) },
        } satisfies Pick<import('@happier-dev/plugin-sdk').PluginServices, 'storage' | 'actions' | 'settings' | 'targetedContributions'>;
        const channels = await createPluginTestkit({ manifest: CHANNELS_PLUGIN.manifest, module: CHANNELS_PLUGIN, services });
        const session = createSessionFixture({ id: 'linked-session', serverId, updatedAt: 123,
            metadataLayoutVersion: 1, metadata: null,
            ownerMetadataView: { name: 'Payments rollout', path: '/project', host: 'qa-host' } });
        storage.setState({ sessions: {},
            sessionListRowsByServerId: { [serverId]: { [session.id]: buildSessionListRenderableFromSession(session) } },
            ordinarySessionListMembershipByServerId: { [serverId]: [session.id] } });
        const pluginId = PLUGIN_MANIFEST.id;
        const resources = (PLUGIN_MANIFEST.contributes?.resources ?? [])
            .filter(resource => resource.source === 'dynamic').map(resource => PluginDynamicResourceContributionV2Schema.parse(resource));
        const index = resources.find(resource => resource.sessionInbox);
        expect(index).toBeDefined();
        if (!index) throw new Error('Expected the Triage Session Inbox index');
        const detailId = index.sessionInbox!.detailResourceId;
        const hostAccountOrigin = { ...lifetime.scope, custodyId: 'triage-inbox-custody',
            sourceCustody: { kind: 'bundled_first_party' as const, packagedRuntime: {
                kind: 'source_declaration' as const, packageName: '@happier-dev/plugins-triage' } } };
        const declarations = resources.filter(resource => resource.id === index.id || resource.id === detailId)
            .map(resource => ({ ...PluginProjectedResourceV2Schema.parse({ id: resource.id, pluginId,
                occurrenceId: hostAccountOrigin.custodyId, resourceKind: resource.kind, scope: resource.scope,
                contentType: resource.contentType, execution: resource.execution,
                ...(resource.sessionInbox ? { sessionInbox: resource.sessionInbox } : {}) }), hostAccountOrigin }));
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [pluginId]: {
            id: pluginId, displayName: 'Triage', enabled: true, occurrenceId: hostAccountOrigin.custodyId,
            source: { kind: 'local', locator: '/triage/inbox' } } },
            resourcesById: Object.fromEntries(declarations.map(resource => [`${pluginId}/${resource.id}`, resource])) };
        const { publishCommittedAppShellPluginUiProjection } = await import('@/components/appShell/plugins/committedPluginUiProjection');
        const unpublish = publishCommittedAppShellPluginUiProjection(() => projection);
        const { createPluginReactNativeBundleCache } = await import('@/components/plugins/reactNative/bundleCache');
        const { getInstalledPluginUiClientExecutableComposition } = await import('@/components/plugins/reactNative/clientExecutableContributions');
        const composition = getInstalledPluginUiClientExecutableComposition();
        if (index.execution?.target !== 'account') throw new Error('Expected the portable Triage index');
        const target = { realm: 'account' as const, ...index.execution.account, platform: 'web' as const };
        const cache = createPluginReactNativeBundleCache();
        const identity = { pluginId, contributionId: `resources/${index.id}`, artifactId: target.artifactId,
            artifactDigest: `sha256:${'a'.repeat(64)}` as const, platform: 'web' as const };
        cache.putInstalledArtifact({ identity, format: 'plainJs', bytes: new TextEncoder().encode('exports.activate = function() {};') });
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        const queries = vi.spyOn(state, 'query');
        const watchReads: import('@happier-dev/plugin-sdk').JsonValue[] = [];
        const activationErrors: string[] = [];
        try {
            const attempts = await composition.reconcile([{ pluginId, contributes: PLUGIN_MANIFEST.contributes ?? {},
                target, executionOrigin: null,
                occurrenceId: hostAccountOrigin.custodyId, pluginVersion: PLUGIN_MANIFEST.version, accountLifetime: lifetime,
                hostUiApiRange: '^1.0.0', cache, identity, moduleReference: { exportName: 'activate' },
                // Cross-plugin transport invokes the real registered Channels Action; no metadata assembler is mocked.
                backend: { backendId: 'commonJs', available: true, diagnostics: [], loadInstalledBundle: async () =>
                    (api: import('@happier-dev/plugin-sdk').PluginAccountApi) => {
                        try { return activate({ ...api, resources: {
                        registerDynamicResource: (id, runtime) => api.resources.registerDynamicResource(id, {
                            read: options => runtime.read({ ...options, readAction: async (ref, input, readOptions) => {
                                if (ref.pluginId !== 'happier.channels' || ref.localId !== 'session-pull-request-watch-v1') {
                                    throw new Error('Index must only read the public Watch metadata Action');
                                }
                                watchReads.push(input);
                                return { ok: true, result: await channels.invokeAction(ref.localId, input,
                                    { surface: 'ui', signal: readOptions?.signal }) };
                            } }),
                            observe: (invalidate, options) => runtime.observe(invalidate, { ...options,
                                observeAction: async (ref, input, notify, readOptions) => {
                                    if (ref.pluginId !== 'happier.channels' || ref.localId !== 'session-pull-request-watch-v1') {
                                        throw new Error('Index must only observe the public Watch metadata Action');
                                    }
                                    return observeSessionPullRequestWatchAction(input, notify,
                                        { services, invokedAtMs: Date.now(), signal: readOptions?.signal ?? options.signal });
                                } }),
                        }),
                        } }); } catch (error) {
                            activationErrors.push(error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown activation exception');
                            throw error;
                        }
                    },
                }, authority: { kind: 'account', ...lifetime.scope, custodyId: hostAccountOrigin.custodyId },
                isCurrent: lifetime.isCurrent }]);
            expect(activationErrors).toEqual([]);
            expect(attempts.map(attempt => attempt.result)).toEqual([{ ok: true }]);
            const value: AppShellPluginUiProjectionValue = { pluginUiProjection: projection, pluginBrowserProjection: null,
                phase: 'establishing', interactionEnabled: false, machineId: null, serverId, platform: 'web', accountLifetime: lifetime,
                reloadConnectedAccountProjection: () => {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables: () => {} };
            const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
            const view = (active: boolean) => <PluginSurfaceFocusEligibilityProvider active={active}>
                <AppShellPluginUiProjectionValueProvider value={value}><InboxModelProvider><Probe /><MountedInboxContent view="updates" /></InboxModelProvider>
                </AppShellPluginUiProjectionValueProvider></PluginSurfaceFocusEligibilityProvider>;
            screen = await renderScreen(view(false));
            expect(queries).not.toHaveBeenCalled();
            await screen.update(view(true));
            await vi.waitFor(() => expect(model?.items.filter(item => item.focus.kind === 'session')).toHaveLength(1));
            expect(model!.workGroups.flatMap(group => group.items)).toEqual([
                expect.objectContaining({ kind: 'landing', session: expect.objectContaining({ id: session.id }),
                    link: expect.objectContaining({ number: 1, url: 'https://github.com/acme/widgets/pull/1', state: 'open', observedAt: 10 }) }),
            ]);
            expect(screen.findHostByTestId(`inbox.landing.${session.id}`)).not.toBeNull();
            expect(screen.findHostByTestId(`inbox.landing.${session.id}.settle`)).not.toBeNull();
            expect(screen.getTextContent()).toContain('Payments rollout');
            expect(model!.items[0]!.title).toBe('Payments rollout');
            const read = await readInbox();
            expect(read).toMatchObject({ ok: true, result: { groups: [expect.objectContaining({ items: [expect.objectContaining({
                kind: 'landing', sessionId: session.id, pullRequestUrl: 'https://github.com/acme/widgets/pull/1', pullRequestState: 'open',
            })] })] } });
            expect(model!.items[0]).toMatchObject({ producer: 'live', type: 'update', createdAt: 123,
                focus: { kind: 'session', id: session.id, serverId }, pluginSessionRows: [expect.objectContaining({ pluginId })] });
            expect(model!.items[0]!.pluginSessionRows![0]!.detailBinding).toMatchObject({ machineId: null,
                context: { kind: 'session', sessionId: session.id }, accountResource: { id: detailId } });
            expect(watchReads.length).toBeGreaterThan(0);
            expect(watchReads.every(input => input !== null && typeof input === 'object' && 'kind' in input && input.kind === 'list')).toBe(true);
            const initialReads = watchReads.length;
            const unchangedLanding = model!.workGroups;
            await act(async () => { storage.setState({ machines: {} }); });
            expect(model!.workGroups).toBe(unchangedLanding);
            const now = Date.now();
            const requested = createSessionFixture({ ...session, active: true, pendingUserActionRequestCount: 1,
                pendingRequestObservedAt: now, agentState: { requests: { question: { tool: 'AskUserQuestion', kind: 'user_action',
                    arguments: { questions: [{ question: 'Continue?' }] }, createdAt: now,
                    questionV1: SessionQuestionContextV1Schema.parse({ mode: 'continue', assumption: 'Keep working', lasting: false, type: 'blocked' }) } } } });
            await act(async () => { storage.setState({ sessions: { [session.id]: requested },
                sessionListRowsByServerId: { [serverId]: { [session.id]: createSessionListRenderableSessionFixture({ ...requested,
                    hasPendingUserActionRequests: true }) } }, sessionOrganizationAttentionStandingsBySessionKey: {
                    [buildSessionOrganizationSessionKey(serverId, session.id)]: { sessionId: session.id, standing: false, updatedAt: now },
                } }); });
            await vi.waitFor(() => expect(model?.items.filter(item => item.focus.id === session.id))
                .toEqual([expect.objectContaining({ type: 'blocked', pluginSessionRows: [expect.objectContaining({ pluginId })] })]));
            await act(async () => { storage.setState({ sessions: { [session.id]: session },
                sessionListRowsByServerId: { [serverId]: { [session.id]: createSessionListRenderableSessionFixture(session) } } }); });
            await vi.waitFor(() => expect(model?.items.filter(item => item.focus.id === session.id)).toEqual([]));
            await act(async () => { storage.setState({ sessionOrganizationAttentionStandingsBySessionKey: {} }); });
            await vi.waitFor(() => expect(model?.items.filter(item => item.focus.id === session.id)).toHaveLength(1));
            expect(watchReads).toHaveLength(initialReads); // Session/request/standing changes never reread retained PR metadata.
            await act(async () => {
                const binding = sessionPullRequestBindingFixture('one', session.id, 1, 'merged');
                await state.put(withChannelStateSessionIdentity(binding, binding.payload.target), { expectedRevision: 1 });
            });
            await vi.waitFor(() => expect(model!.workGroups.flatMap(group => group.items))
                .toEqual([expect.objectContaining({ kind: 'landing', link: expect.objectContaining({ number: 2, state: 'open' }) })]));
            await screen.pressByTestIdAsync(`inbox.landing.${session.id}.settle`);
            expect(executed).toEqual([
                { actionId: 'session.attention.set', input: { sessionId: session.id, standing: false } },
                { actionId: 'session.read_state.set', input: { sessionId: session.id, state: 'read' } },
            ]);
            await vi.waitFor(() => expect(model!.workGroups.flatMap(group => group.items)).toEqual([]));
            await act(async () => { for (const id of ['one', 'two']) await state.delete(id, { expectedRevision: id === 'one' ? 2 : 1 }); });
            await vi.waitFor(() => expect(model?.items.filter(item => item.focus.id === session.id)).toEqual([]));
            expect(resourceBoundary.request).not.toHaveBeenCalled();
        } finally { await screen?.unmount(); unpublish(); await composition.invalidatePlugin(pluginId); await channels.dispose(); }
    });

    it('derives external Resource Session rows without Channels, hidden reads or unrelated-arrival rereads', async () => {
        listRuns.mockResolvedValue(page([]));
        const lifetime = captureActiveServerAccountScopeLifetime()!;
        const serverId = lifetime.scope.serverId;
        const pluginId = 'acme.live-inbox';
        const question = SessionQuestionContextV1Schema.parse({ mode: 'continue', assumption: 'Keep working',
            lasting: false, type: 'blocked' });
        const observedAt = Date.now();
        const session = createSessionFixture({ id: 'external-session-0', serverId, active: true,
            pendingPermissionRequestCount: 0, pendingUserActionRequestCount: 1, pendingRequestObservedAt: observedAt,
            agentState: { requests: { 'external-question': { tool: 'AskUserQuestion', kind: 'user_action',
                arguments: { questions: [{ question: 'Which direction?' }] }, createdAt: observedAt, questionV1: question } } } });
        const landingSession = createSessionFixture({ id: 'external-session-1', serverId });
        storage.setState({ sessions: { [session.id]: session },
            sessionListRowsByServerId: { [serverId]: { [session.id]: createSessionListRenderableSessionFixture({ ...session,
                hasPendingUserActionRequests: true }), [landingSession.id]: createSessionListRenderableSessionFixture(landingSession) } },
            ordinarySessionListMembershipByServerId: { [serverId]: [session.id] } });
        const index = PluginProjectedResourceV2Schema.parse({ id: 'inbox', pluginId, occurrenceId: 'external-1',
            resourceKind: 'config', scope: 'surface', contentType: 'application/json', sessionInbox: { detailResourceId: 'detail' } });
        const detail = PluginProjectedResourceV2Schema.parse({ id: 'detail', pluginId, occurrenceId: 'external-1',
            resourceKind: 'config', scope: 'session', contentType: 'application/json' });
        const rows = Array.from({ length: 1_000 }, (_, i) => ({ id: `row-${i}`,
            session: { serverId, sessionId: `external-session-${i}` }, title: `External ${i}`, detail: null,
            ...(i === 1 ? { landing: { number: 42, url: 'https://forge.example/owner/repo/pulls/42', state: 'open', observedAt: 10 } } : {}),
            detailResource: { pluginId, resourceId: 'detail' }, ...(i < 2 ? { controls: [
                { id: 'See / details', label: { key: 'details', fallback: 'See details' },
                    effect: { kind: 'open', page: { pageId: 'review', subPath: 'items/42' } } },
                ...['review', 'disabled', 'absent'].map(localId => ({ id: localId, label: 'Review this',
                    effect: { kind: 'action', invocation: { action: { pluginId: 'acme.other', localId }, input: { expectedRevision: 1 } } } })),
            ] } : {}) }));
        const [{ PluginProjectedActionV2Schema}, { formatQualifiedPluginActionId}, { normalizeActionsSettingsV1}] = await Promise.all([import('@happier-dev/protocol/daemon/contributionRegistryProjection'), import('@happier-dev/protocol/plugins/actions/qualifiedActionId'), import('@happier-dev/protocol/actions/actionSettings')]);
        const reviewAction = PluginProjectedActionV2Schema.parse({ id: 'review', pluginId: 'acme.other', occurrenceId: 'other-1',
            title: 'Current catalog title', icon: 'checkmark', scopes: ['global'], surfaces: ['ui'],
            execution: { target: 'daemon' }, dangerLevel: 'safe', available: true });
        const reads: unknown[] = [];
        const detailReads: unknown[] = [];
        const watches: string[] = [];
        let indexUnavailable = false;
        let indexChanged = false;
        resourceBoundary.request.mockImplementation(async (request: { method: string; payload: Record<string, unknown>; signal?: AbortSignal }) => {
            if (request.method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) {
                const ref = request.payload.resource as { localId: string };
                const context = request.payload.context as { kind: string; sessionId?: string; launchInput?: { cursor: string | null } };
                if (ref.localId === 'detail') {
                    detailReads.push(context);
                    return { ok: true, resource: request.payload.resource, kind: 'config', contentType: 'application/json',
                        digest: `sha256:${'b'.repeat(64)}`, bytesBase64: Buffer.from(JSON.stringify({ sessionId: context.sessionId })).toString('base64') };
                }
                reads.push(request.payload);
                const second = context.launchInput?.cursor === 'second';
                return { ok: true, resource: request.payload.resource, kind: 'config', contentType: 'application/json',
                    digest: `sha256:${(indexUnavailable ? 'c' : indexChanged ? 'd' : 'a').repeat(64)}`, bytesBase64: Buffer.from(JSON.stringify(indexUnavailable
                        ? { kind: 'unavailable', reason: 'denied' }
                        : { kind: 'ready', rows: second ? rows.slice(500) : rows.slice(0, 500), nextCursor: second ? null : 'second' })).toString('base64') };
            }
            if (request.method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN) {
                const ref = request.payload.resource as { localId: string };
                watches.push(ref.localId);
                return { ok: true, subscriptionId: request.payload.subscriptionId,
                    digest: `sha256:${(ref.localId === 'detail' ? 'b' : 'a').repeat(64)}` };
            }
            if (request.method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_CLOSE) return { ok: true };
            return new Promise((_resolve, reject) => request.signal?.addEventListener('abort',
                () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
        });
        const value: AppShellPluginUiProjectionValue = { pluginUiProjection: { ...EMPTY_PLUGIN_UI_PROJECTION,
            installedPackagesById: { [pluginId]: { id: pluginId, displayName: 'External Inbox', enabled: true,
                occurrenceId: 'external-1', source: { kind: 'local', locator: '/external/inbox' } } },
            resourcesById: { [`${pluginId}/inbox`]: index, [`${pluginId}/detail`]: detail },
            actionsById: { 'acme.other/review': reviewAction,
                'acme.other/disabled': { ...reviewAction, id: 'disabled', available: false } } },
            pluginBrowserProjection: null, phase: 'current', interactionEnabled: true, machineId: 'external-machine',
            serverId, platform: 'web', accountLifetime: lifetime,
            reloadConnectedAccountProjection: () => {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables: () => {} };
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
        const navigation = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
        const render = (active: boolean, projected = value, children?: React.ReactNode) => <DestinationInstanceHost
            tabId="external-inbox" ref={{ kind: 'inbox', params: {} }} pathname="/inbox" focused visible navigation={navigation}>
            <PluginSurfaceFocusEligibilityProvider active={active}>
            <AppShellPluginUiProjectionValueProvider value={projected}><InboxModelProvider><Probe />{children}</InboxModelProvider>
            </AppShellPluginUiProjectionValueProvider></PluginSurfaceFocusEligibilityProvider></DestinationInstanceHost>;
        const screen = await renderScreen(render(false));
        expect(reads).toEqual([]);
        expect(watches).toEqual([]);
        await screen.update(render(true));
        await vi.waitFor(() => expect(model?.items.filter(item => item.source.kind === 'session')).toHaveLength(1_000));
        expect(model!.workGroups.flatMap(group => group.items).filter(item => item.kind === 'landing')).toEqual([
            expect.objectContaining({ session: expect.objectContaining({ id: landingSession.id }),
                link: expect.objectContaining({ number: 42, url: 'https://forge.example/owner/repo/pulls/42', state: 'open' }) }),
        ]);
        expect(reads).toHaveLength(2);
        expect(detailReads).toEqual([]);
        expect(reads[0]).toMatchObject({ context: { kind: 'surface',
            launchInput: { serverId, cursor: null } } });
        await vi.waitFor(() => expect(watches).toEqual(['inbox', 'inbox']));
        const first = model!.items.find(item => item.focus.id === 'external-session-0');
        expect(first?.pageRoute).toContain('external-session-0');
        expect(model!.items.filter(item => item.focus.id === session.id)).toHaveLength(1);
        expect(first).toMatchObject({ type: 'blocked', question: { requestId: 'external-question' },
            pluginSessionRows: [expect.objectContaining({ pluginId })] });
        const controlRow = first!.pluginSessionRows![0]!;
        expect(controlRow.controls?.map(control => control.id)).toEqual(['See / details', 'review']);
        expect(controlRow.controls?.[1]?.action).toMatchObject({ title: 'Current catalog title', icon: 'checkmark', enabled: true,
            identity: { pluginId: 'acme.other', localId: 'review' }, occurrenceId: 'other-1' });
        await screen.update(render(true, value, <MountedPluginSessionControls />));
        const { router } = await import('expo-router');
        vi.mocked(router.push).mockClear();
        await screen.pressByTestIdAsync('external-plugin-controls.control.See / details');
        expect(vi.mocked(router.push).mock.calls.length + navigation.push.mock.calls.length).toBe(1);
        expect(navigation.push).toHaveBeenCalledExactlyOnceWith(`/plugins/${pluginId}/review/items/42?serverId=${encodeURIComponent(serverId)}`);
        expect(router.push).not.toHaveBeenCalled();
        for (let i = 0; i < 20; i++) await act(async () => publishHomeAccountChange(
            serverId, [`unrelated-${i}`], { changeKinds: ['artifact'] }));
        expect(reads).toHaveLength(2);
        expect(model!.items.find(item => item.focus.id === 'external-session-0')).toBe(first);
        await act(async () => storage.setState(state => ({ settingsScope: lifetime.scope, settings: { ...state.settings,
            actionsSettingsV1: normalizeActionsSettingsV1({ v: 1, actions: {
                [formatQualifiedPluginActionId({ pluginId: 'acme.other', localId: 'review' })]: { enabled: false },
            } }),
        } })));
        const disabledControlRow = model!.items.find(item => item.focus.id === 'external-session-0')!.pluginSessionRows![0]!;
        expect(disabledControlRow.controls?.map(control => control.id)).toEqual(['See / details']);
        await expect(model!.invokePluginSessionControl(controlRow, 'review')).resolves.toEqual({ kind: 'unavailable' });
        expect(reads).toHaveLength(2);
        expect(detailReads).toEqual([]);
        const { acquirePluginContextualResourceStore, PluginContextualResourceState, PluginContextualResourceStoreProvider } = await import('@/components/plugins/surfaces/PluginContextualResourceStoreProvider');
        const binding = first!.pluginSessionRows![0]!.detailBinding!;
        const detailValues: unknown[] = [];
        const detailBody = (active: boolean) => <PluginContextualResourceStoreProvider>{[0, 1].map(key =>
            <PluginContextualResourceState key={key} binding={binding} resource="detail" active={active}>
                {snapshot => { if (snapshot?.value) detailValues.push(JSON.parse(new TextDecoder().decode(snapshot.value.bytes))); return null; }}
            </PluginContextualResourceState>)}</PluginContextualResourceStoreProvider>;
        await screen.update(render(true, value, detailBody(false)));
        expect(detailReads).toEqual([]);
        await screen.update(render(true, value, detailBody(true)));
        await vi.waitFor(() => expect(detailValues).toContainEqual({ sessionId: 'external-session-0' }));
        expect(detailReads).toEqual([{ kind: 'session', sessionId: 'external-session-0' }]);
        expect(watches.filter(id => id === 'detail')).toHaveLength(1);
        expect(reads).toHaveLength(2);
        await act(async () => { storage.setState({ sessions: {}, sessionListRowsByServerId: {}, ordinarySessionListMembershipByServerId: {} }); });
        const indexLease = acquirePluginContextualResourceStore({ pluginId, machineId: 'external-machine', serverId,
            expectedCallerOccurrenceId: 'external-1', accountLifetime: lifetime,
            context: { kind: 'surface', mountInstanceKey: 'happier:session-inbox', launchInput: { cursor: null, serverId } } })!;
        try {
            const unchanged = model!.items.find(item => item.focus.id === 'external-session-1')!.pluginSessionRows![0]!;
            rows[0]!.title = 'Updated external 0';
            indexChanged = true;
            await act(async () => { await indexLease.store.getEntry('inbox').refresh(); });
            expect(model!.items.find(item => item.focus.id === 'external-session-1')!.pluginSessionRows![0]).toBe(unchanged);
            indexUnavailable = true;
            await act(async () => { await indexLease.store.getEntry('inbox').refresh(); });
            expect(model!.items.some(item => item.focus.id.startsWith('external-session-'))).toBe(false);
            expect(model!.showCaughtUp).toBe(false); // A denied producer is not a successful empty page.
            expect(model!.isComplete).toBe(false);
            indexUnavailable = false;
            await act(async () => { await indexLease.store.getEntry('inbox').refresh(); });
            await vi.waitFor(() => expect(model?.items.filter(item => item.source.kind === 'session')).toHaveLength(1_000));
        } finally { indexLease.dispose(); }
        await screen.update(render(true, { ...value, pluginUiProjection: { ...value.pluginUiProjection!, resourcesById: {} } }));
        expect(model!.items.some(item => item.focus.id.startsWith('external-session-'))).toBe(false);
        await screen.update(render(true, { ...value, pluginUiProjection: { ...value.pluginUiProjection!,
            resourcesById: { [`${pluginId}/inbox`]: index } } }));
        expect(model!.showCaughtUp).toBe(false); // Missing declared detail is unavailable, not an empty producer.
        expect(model!.isComplete).toBe(false);
        await act(async () => (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime());
        expect(model!.items.some(item => item.focus.id.startsWith('external-session-'))).toBe(false);
        await screen.unmount();
    });

    beforeAll(async () => {
        await loadSyncSingletonForTests();
        disposeActionLoader = await installRealActionExecutorModuleLoader();
    });
    afterAll(() => disposeActionLoader?.());
    beforeEach(async () => {
        managedMachines = [];
        pendingCensusSessions.clear();
        readPersonalSessions = undefined;
        readInboxFeatures = undefined;
        pendingCensusBatches.length = 0;
        pendingCensusQueueReads.length = 0;
        pendingCensusListReads.length = 0;
        managedMachineReads = 0;
        exactManagedMachineReads = [];
        managedSignInOccurrences = [];
        pendingSignInMachine = null;
        clearPluginAccountAvailabilityProjection();
        const runtime = await import('@/sync/domains/server/serverRuntime');
        appliedSnapshot = runtime.getActiveServerSnapshot;
        (await import('@/components/workflows/library/workflowLibraryReads')).resetWorkflowLibraryReadsForTests();
        model = null;
        executionRunCount = null;
        executed.length = 0;
        attentionConflict = false;
        accountSignInRows = [];
        accountSignInListQueries.length = 0;
        advertiseSignInChangeFeed = false;
        refuseAccountSignInList = false;
        listRuns.mockReset();
        automationBoundary.request.mockReset();
        resourceBoundary.request.mockReset();
        discussionBoundary.request.mockReset().mockResolvedValue(null);
        artifactReadBoundary.request.mockReset().mockResolvedValue(null);
        reviewReadBoundary.request.mockReset().mockResolvedValue(null);
        artifactStore = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
        executionRunBoundary.list.mockReset().mockResolvedValue({ runs: [] });
        executionRunBoundary.get.mockReset();
        executionRunBoundary.follows.mockReset().mockResolvedValue({ follows: [] });
        executionRunBoundary.rules.mockReset().mockResolvedValue({ rules: [] });
        executionRunRelay = undefined;
        automationBoundary.request.mockImplementation(async () => new Response(JSON.stringify({ runs: [], nextCursor: null }), { status: 200 }));
        const base = createRootLayoutFeaturesResponse();
        const features = FeaturesResponseSchema.parse({
            ...base, features: { ...base.features, workflows: { enabled: true }, automations: { ...base.features.automations, enabled: true },
                sessions: { ...base.features.sessions, enabled: true, following: { enabled: true } },
                social: { ...base.features.social, friends: { enabled: false } } },
        });
        inboxHomeFeatures = features;
        const readSessions = createSessionReadBatchFetchBoundary;
        connection = await restoreServerAccountForTest({ serverUrl: 'http://inbox-home.test',
            additionalRequestOrigins: ['http://inbox-offline-home.test'], serverIdentityId: 'srv_inbox_home', accountId: 'account-a',
            credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
            configureSocket: socket => {
                configureConnectedServerSocketBoundary(socket);
                socket.emitWithAck = vi.fn(async (event: string, payload: unknown) => {
                    if (event !== SOCKET_RPC_EVENTS.CALL || !payload || typeof payload !== 'object'
                        || !('method' in payload) || typeof payload.method !== 'string' || !('params' in payload)) {
                        throw new Error('Expected Session RPC wire request');
                    }
                    const request = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, payload.params, payload.method);
                    if (payload.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET)) return { ok: true,
                        result: await socketRpcCodec.encodeResponse({ mode: 'plain' },
                            ExecutionRunGetResponseSchema.parse(await executionRunBoundary.get()), request.callId) };
                    if (!payload.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_LIST)) throw new Error('Unexpected Session RPC');
                    return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' },
                        ExecutionRunListResponseSchema.parse(await executionRunBoundary.list(payload.method)), request.callId) };
                });
            }, request: ((request: ReturnType<typeof createSessionReadBatchFetchBoundary<Response | null>>): typeof request => async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (pendingCensusSessions.size > 0) {
                if (path === '/v2/sessions' && (init?.method ?? 'GET') === 'GET') pendingCensusListReads.push(path);
                if (path === '/v2/sessions/read-batch') {
                    const batch = SessionReadBatchRequestV1Schema.parse(JSON.parse(String(init?.body)));
                    const ids = batch.sessionIds.filter(id => pendingCensusSessions.has(id));
                    if (ids.length > 0) pendingCensusBatches.push(ids);
                }
                if (path.endsWith('/pending') && pendingCensusSessions.has(path.split('/').at(-2)!)) {
                    pendingCensusQueueReads.push(path);
                }
            }
            return request(url, init);
        })(readSessions(async (url, init): Promise<Response | null> => {
            const requestUrl = new URL(String(url));
            const { pathname: path, hostname } = requestUrl;
            if (hostname === 'inbox-offline-home.test') throw new TypeError('Fixture Home is offline');
            if (path === '/v2/sessions/query' && readPersonalSessions) return readPersonalSessions();
            if (readPersonalSessions && ['/v2/sessions', '/v2/sessions/active', '/v2/sessions/archived'].includes(path)
                && (init?.method ?? 'GET') === 'GET') {
                return Response.json({ sessions: [], hasNext: false, nextCursor: null,
                    attentionHasNext: false, attentionNextCursor: null });
            }
            const relayed = await executionRunRelay?.handle(requestUrl, init);
            if (relayed) return relayed;
            if ((path === '/v1/features' || path === '/v1/features/authenticated') && readInboxFeatures) return readInboxFeatures();
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({
                ...features, features: { ...features.features, account: {
                    publicProfiles: features.features.account.publicProfiles,
                    ...(advertiseSignInChangeFeed ? { signInsChangeFeed: { enabled: true } } : {}),
                } },
            });
            if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
            if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 0 });
            if (path === ACCOUNT_SIGN_INS_LIST_HTTP_PATH_V1) {
                accountSignInListQueries.push(new URL(String(url)).search);
                if (refuseAccountSignInList) return Response.json({ error: 'unavailable' }, { status: 503 });
                return Response.json({ signIns: accountSignInRows, legacySignIns: 'none' });
            }
            if (path === ACCOUNT_SIGN_INS_REVOKE_HTTP_PATH_V1) {
                const input = AccountSignInsRevokeInputSchema.parse(JSON.parse(String(init?.body)));
                executed.push({ actionId: ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1, input });
                return Response.json({ status: 'signed_out' });
            }
            if (path === MANAGED_MACHINE_SIGN_IN_OCCURRENCES_PATH_V1) {
                return Response.json({ occurrences: managedSignInOccurrences });
            }
            if (path === '/v1/machines/managed/actions/get') {
                exactManagedMachineReads.push(JSON.parse(String(init?.body)));
                return pendingSignInMachine ? Response.json(pendingSignInMachine) : new Response(null, { status: 404 });
            }
            if (path === '/v1/machines/managed/actions/list') {
                managedMachineReads += 1;
                return Response.json({ machines: managedMachines });
            }
            if (path === '/v2/account/session-follows') return Response.json(
                ListAccountSessionFollowsResponseV1Schema.parse(await executionRunBoundary.follows()));
            if (path === '/v2/account/session-follow-rules') return Response.json(await executionRunBoundary.rules());
            const pendingCensusSession = pendingCensusSessions.get(path.split('/').at(-1)!);
            if (pendingCensusSession && path.startsWith('/v2/sessions/')) {
                const { session } = createPlainSessionByIdResponseFixture(pendingCensusSession);
                return Response.json({ session: { ...session, viewer: pendingCensusSession.viewer } });
            }
            if (path === '/v2/sessions/run-session') return Response.json({
                session: createPlainSessionCurrentProjectionRecordFixture({ id: 'run-session', active: true }),
            });
            if (path === '/v2/sessions/shared-session') {
                // A Session another Account shared with this one (view access).
                const { ownerMetadata: _ownerMetadata, ...recipient } = createPlainSessionCurrentProjectionRecordFixture({ id: 'shared-session', active: true });
                const { projectLegacySessionAccessCapabilitiesV1 } = await import('@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1');
                return Response.json({ session: { ...recipient, share: { accessLevel: 'view', canApprovePermissions: false },
                    effectiveAccess: { v: 1, level: 'view', sources: [{ kind: 'direct', shareId: 'share-1' }],
                        capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'view', canApprovePermissions: false }) } } });
            }
            if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {
                experiments: true, featureToggles: { automations: true },
            } }, version: 1 });
            if (path === '/v3/automations/runs') return (await automationBoundary.request(url, init)) ?? null;
            if (automationBoundary.definition && (path === '/v3/automations/query' || path === '/v3/automations/automation-1')) return (await automationBoundary.definition(path, init)) ?? null;
            if (path === '/v3/automations/runs/workflow-storage') {
                const body = JSON.parse(String(init?.body)) as { request: Record<string, unknown> };
                const result = await listRuns({ filter: body.request });
                return Response.json({ runs: result.runs, acceptedEnvelopesByRunId: {}, keyCensusByRunId: {}, nextCursor: result.nextCursor });
            }
            if (path === '/v2/session-organization/batch') {
                const batch = JSON.parse(String(init?.body)) as { sessionIds: string[]; op: { kind: string; request: unknown } };
                expect(batch.op.kind).toBe('attentionStanding');
                const request = SetSessionAttentionStandingRequestSchema.parse(batch.op.request);
                return Response.json({ results: batch.sessionIds.map((sessionId) => {
                    executed.push({ actionId: 'session.attention.set', input: { sessionId, ...request } });
                    if (attentionConflict) return { sessionId, ok: false, error: 'session_attention_changed' };
                    return { sessionId, ok: true, result: SetSessionAttentionStandingResponseSchema.parse({ standing:
                        request.standing === null || request.remindAt === null ? null : {
                            sessionId, standing: request.standing ?? false, updatedAt: 1,
                            ...(typeof request.remindAt === 'number' ? { remindAt: request.remindAt } : {}),
                        },
                    }) };
                }) });
            }
            if (path.endsWith('/read-state')) {
                const sessionId = decodeURIComponent(path.split('/').at(-2)!);
                const request = JSON.parse(String(init?.body)) as { state: 'read' | 'unread' };
                executed.push({ actionId: 'session.read_state.set', input: { sessionId, ...request } });
                return Response.json({ success: true, ...SessionReadStateSetResultV1Schema.parse({
                    state: request.state, lastViewedSessionSeq: 1, didChange: true,
                }) });
            }
            if (path.startsWith('/v1/discussions')) return (await discussionBoundary.request(path + requestUrl.search, init)) ?? null;
            if (path.startsWith('/v1/reviews/') || path === '/v1/session-access/principals/resolve') {
                return (await reviewReadBoundary.request(path, init)) ?? null;
            }
            if (path === '/v1/artifacts/read') {
                const response = await artifactReadBoundary.request(path, init);
                if (response) return response;
            }
            const artifactUrl = new URL(String(url));
            const artifactResponse = artifactStore.handle(`${artifactUrl.pathname}${artifactUrl.search}`, init);
            if (artifactResponse) return artifactResponse;
            return null;
        })) });
        publishAppliedActiveServerSnapshot(appliedSnapshot());
        primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features } });
        storage.setState({
            settings: { ...storage.getState().settings, experiments: true, featureToggles: { ...storage.getState().settings.featureToggles, automations: true } },
            profileScope: { serverId: runtime.getActiveServerSnapshot().serverId, accountId: 'account-a' },
            friends: {},
            sessions: {},
            sessionListRowsByServerId: {},
            ordinarySessionListMembershipByServerId: {},
            artifacts: {},
            automations: {},
            isDataReady: true,
            workflowRunsById: {},
            workflowRunListWindows: {},
            sessionOrganizationAttentionStandingsBySessionKey: {},
        } as never);
    });

    afterEach(async () => {
        standardCleanup();
        await connection?.dispose();
        connection = undefined;
        clearPluginAccountAvailabilityProjection();
        deleteServerFeaturesSnapshot();
        (await import('@/components/workflows/library/workflowLibraryReads')).resetWorkflowLibraryReadsForTests();
        (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime();
    });

    it.each([
        { observation: { phase: 'offline', lastSuccessAt: 1_000 }, reasonKey: 'session.homeFreshness.offline' },
        { observation: { phase: 'error', lastSuccessAt: 1_000, failure: { reason: 'network', code: null } },
            reasonKey: 'session.homeFreshness.stale' },
    ] as const)('disables single and bulk read writes for an unavailable Home ($observation.phase), then recovers from the existing Home observation', async ({ observation, reasonKey }) => {
        listRuns.mockResolvedValue(page([]));
        // Retained Home rows remain visible while that Home has no active query/connection.
        const serverId = 'retained-offline-home';
        const session = createSessionFixture({ id: 'offline-ready', serverId, active: false, seq: 3, latestReadyEventSeq: 3,
            viewer: createSessionViewerFixture({ readState: { state: 'tracking', lastViewedSessionSeq: 0, unreadSince: 1_000 },
                relevance: { relevant: true, reasons: ['owned_by_me'] },
                attention: { needsAttention: true, reasons: ['unread'], primary: 'unread', presentation: 'full' } }) });
        storage.setState({ sessions: { [session.id]: session }, ordinarySessionListMembershipByServerId: { [serverId]: [session.id] },
            sessionListRowsByServerId: { [serverId]: { [session.id]: buildSessionListRenderableFromSession(session) } },
            concurrentSessionListCacheByServerId: { [serverId]: { serverName: 'Personal Home',
                listObservation: observation } } });
        await renderModel();
        const targets = model!.sessionPresentation.markAllReadTargets;
        expect(targets).toHaveLength(1);
        const reason = (await import('@/text')).t(reasonKey);
        expect(model!.readUnavailableReasonBySessionAddress.get(targets[0]!.key)).toBe(reason);
        expect(model!.markAllReadUnavailableReason).toBe(reason);
        await act(async () => {
            await model!.markRead([targets[0]!]);
            await model!.markRead(targets);
        });
        expect(executed.filter(entry => entry.actionId === 'session.read_state.set')).toHaveLength(0);
        expect(model!.pendingReadKeys.size).toBe(0);

        await act(async () => {
            storage.setState({ concurrentSessionListCacheByServerId: { [serverId]: { serverName: 'Personal Home',
                listObservation: { phase: 'ready', lastSuccessAt: 2_000 } } } });
        });
        expect(model!.readUnavailableReasonBySessionAddress.has(targets[0]!.key)).toBe(false);
        expect(model!.markAllReadUnavailableReason).toBeNull();
        // Availability recovery does not replay either previously refused intent.
        expect(executed.filter(entry => entry.actionId === 'session.read_state.set')).toHaveLength(0);
    });

    it('keeps the complete Workflow attention census asleep while the Inbox is hidden', async () => {
        listRuns.mockResolvedValue(page([]));
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const view = (active: boolean) => <PluginSurfaceFocusEligibilityProvider active={active}>
            <InboxModelProvider><Probe /></InboxModelProvider>
        </PluginSurfaceFocusEligibilityProvider>;
        const screen = await renderScreen(view(false));
        const readCount = (headersOnly: boolean) => listRuns.mock.calls.filter(([{ filter }]) =>
            filter?.attention === 'required' && (filter.projection === 'membership') === headersOnly).length;
        try {
            await vi.waitFor(() => expect(readCount(true) + readCount(false)).toBeGreaterThan(0));
            expect.soft(readCount(false)).toBe(0);
            await screen.update(view(true));
            await vi.waitFor(() => expect(readCount(false)).toBe(1));
        } finally { await screen.unmount(); }
    });

    it('reads all newly visible Inbox permission details in one Session batch and withdraws on hide', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = captureActiveServerAccountScopeLifetime()!.scope.serverId;
        const now = Date.now();
        const sessions = Array.from({ length: 11 }, (_, i) => createSessionFixture({
            id: `pending-census-${i}`, serverId, encryptionMode: 'plain', active: true,
            ownerAccountId: 'account-a', createdAt: now, updatedAt: now, activeAt: now,
            pendingPermissionRequestCount: 1, pendingRequestObservedAt: now,
            viewer: createSessionViewerFixture({ relevance: { relevant: true, reasons: ['owned_by_me'] },
                attention: { needsAttention: true, reasons: ['permission_required'], primary: 'permission_required', presentation: 'full' } }),
            agentState: { controlledByUser: false,
                requests: { [`permission-${i}`]: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: now } } },
        }));
        for (const session of sessions) pendingCensusSessions.set(session.id, session);
        storage.setState({
            ordinarySessionListMembershipByServerId: { [serverId]: sessions.map(({ id }) => id) },
            sessionListRowsByServerId: { [serverId]: Object.fromEntries(sessions.map(session => [session.id,
                buildSessionListRenderableFromSession({ ...session, agentState: null })])) },
        });
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const view = (active: boolean) => <PluginSurfaceFocusEligibilityProvider active={active}>
            <InboxModelProvider><Probe /></InboxModelProvider>
        </PluginSurfaceFocusEligibilityProvider>;
        const screen = await renderScreen(view(false));
        try {
            const ids = sessions.map(({ id }) => id).sort();
            const readPermissions = () => model?.sessionPresentation.sessionsNeedingAttention
                .filter(row => row.candidate.sessionId.startsWith('pending-census-') && row.pendingPermissions.length === 1);
            const readWorkGroupPermissions = () => model?.workGroups.flatMap(group => group.items
                .flatMap(item => item.kind === 'session' && item.entry.candidate.sessionId.startsWith('pending-census-')
                    ? item.entry.pendingPermissions.map(request => request.id) : []));
            await vi.waitFor(() => expect(model?.sessionPresentation.pendingRequestHydrationTargets).toHaveLength(11));
            expect.soft(pendingCensusBatches).toEqual([]);
            const listReadsBeforePresentation = pendingCensusListReads.length;
            await screen.update(view(true));
            await vi.waitFor(() => expect([...new Set(pendingCensusBatches.flat())].sort()).toEqual(ids));
            await vi.waitFor(() => expect(readPermissions()).toHaveLength(11));
            expect(readWorkGroupPermissions()).toHaveLength(11);
            expect.soft(pendingCensusBatches).toEqual([expect.arrayContaining(ids)]);
            expect.soft(pendingCensusQueueReads).toEqual([]);
            expect.soft(pendingCensusListReads).toHaveLength(listReadsBeforePresentation);
            await screen.update(view(false));
            expect(readPermissions()).toHaveLength(0);
            expect(pendingCensusBatches).toHaveLength(1);
            await screen.update(view(true));
            await vi.waitFor(() => expect(readPermissions()).toHaveLength(11));
            expect(pendingCensusBatches).toEqual([expect.arrayContaining(ids), expect.arrayContaining(ids)]);
            const previous = sessions[0]!;
            const changed = { ...previous, agentStateVersion: previous.agentStateVersion + 1,
                pendingRequestObservedAt: now + 1,
                agentState: { controlledByUser: false,
                    requests: { replacement: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: now + 1 } } } };
            pendingCensusSessions.set(changed.id, changed);
            await act(async () => {
                storage.setState({ sessionListRowsByServerId: { [serverId]: {
                    ...storage.getState().sessionListRowsByServerId[serverId],
                    [changed.id]: buildSessionListRenderableFromSession({ ...changed, agentState: null }),
                } } });
            });
            await vi.waitFor(() => expect(readPermissions()?.find(row => row.candidate.sessionId === changed.id)
                ?.pendingPermissions[0]?.id).toBe('replacement'));
            expect(readPermissions()).toHaveLength(11);
            expect(readWorkGroupPermissions()?.at(-1)).toBe('replacement');
            expect(pendingCensusBatches.slice(2)).toEqual([[changed.id]]);
        } finally {
            await screen.unmount();
        }
    });

    it('exposes notice investigation eligibility through the mounted Account lifetime', async () => {
        await renderModel();
        const artifact = createAccountNoticeArtifactFixture({ header: { investigation: {
            kind: 'alertEntry', entry: {
                entryRef: { source: { pluginId: 'acme.review', localId: 'issues' },
                    kindId: 'issue', collisionScope: 'project', entryId: '42' },
                sourceInstanceId: '11111111-1111-4111-8111-111111111111',
            },
        } } });
        const entry = { artifact, header: readAccountNoticeArtifactHeader(artifact, 'account-a')! };
        const investigation = model!.noticeInvestigation;
        expect(investigation.isEligible(entry)).toBe(true);
        (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime();
        // A new press re-admits the same Account after reconnect. Only an
        // actual Account change must retire this captured facade.
        expect(investigation.isEligible(entry)).toBe(true);
        await act(async () => {
            storage.setState({ profileScope: { serverId: appliedSnapshot().serverId, accountId: 'other-account' } });
        });
        expect(investigation.isEligible(entry)).toBe(false);
    });

    it('keeps Inbox readiness truthful while a followed Run baseline or empty refresh is unavailable', async () => {
        listRuns.mockResolvedValue(page([]));
        const base = createRootLayoutFeaturesResponse();
        primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features: FeaturesResponseSchema.parse({ ...base,
            features: { ...base.features, sessions: { ...base.features.sessions, enabled: true, following: { enabled: true } } },
        }) } });
        executionRunBoundary.follows.mockResolvedValue({ follows: [{
            source: { kind: 'execution_run', sessionId: 'run-session', runId: 'followed-run' },
            following: true, persistent: true, policy: { preset: 'important' },
        }] });
        const baseline = createDeferred<{ runs: [] }>();
        executionRunBoundary.list.mockReturnValueOnce(baseline.promise);
        await renderModel();
        await vi.waitFor(() => expect(executionRunBoundary.list).toHaveBeenCalledTimes(1));
        expect(model!.isLoading).toBe(true);
        expect(model!.showCaughtUp).toBe(false);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'loading' } });

        await act(async () => { baseline.reject(new Error('offline')); });
        await vi.waitFor(() => expect(model!.isLoading).toBe(false));
        expect(model!.showCaughtUp).toBe(false);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });

        const serverId = appliedSnapshot().serverId;
        executionRunBoundary.list.mockResolvedValue({ runs: [] });
        await act(async () => notifyExecutionRunActivityReconnect(serverId));
        await vi.waitFor(() => expect(model!.showCaughtUp).toBe(true));
        executionRunBoundary.list.mockRejectedValue(new Error('offline again'));
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: 'run-session' }));
        await vi.waitFor(() => expect(executionRunBoundary.list).toHaveBeenCalledTimes(3));
        await vi.waitFor(() => expect(model!.showCaughtUp).toBe(false));
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
    });

    it('derives one followed Execution Run row from live Run facts and clears it on settle without notices', async () => {
        listRuns.mockResolvedValue(page([]));
        const base = createRootLayoutFeaturesResponse();
        primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features: FeaturesResponseSchema.parse({ ...base,
            features: { ...base.features, sessions: { ...base.features.sessions, enabled: true, following: { enabled: true } } },
        }) } });
        const serverId = appliedSnapshot().serverId;
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'followed-run', callId: 'call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, display: { title: 'Review the changes' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
            status: 'running', startedAtMs: 100 });
        executionRunBoundary.follows.mockResolvedValue({ follows: [{ source: { kind: 'execution_run', sessionId: 'run-session', runId: run.runId },
            following: true, persistent: true, policy: { preset: 'important' } }] });
        executionRunBoundary.list.mockResolvedValue({ runs: [run, { ...run, runId: 'unfollowed-run' }] });
        const summary: { current: InboxSummary | null } = { current: null };
        let summaryRenders = 0;
        function SummaryProbe() { summary.current = useSharedInboxSummary(); summaryRenders += 1; return null; }
        await renderScreen(<InboxSummaryProvider><SummaryProbe /><InboxModelProvider><Probe /></InboxModelProvider></InboxSummaryProvider>);
        await vi.waitFor(() => expect(executionRunBoundary.follows).toHaveBeenCalled());
        await vi.waitFor(() => expect(executionRunBoundary.list).toHaveBeenCalled());
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toHaveLength(1));
        const row = model!.items.find(item => item.source.kind === 'execution_run')!;
        expect(row).toMatchObject({ producer: 'live', type: 'update', view: 'updates', title: 'Review the changes',
            focus: { kind: 'execution_run', serverId, id: run.runId, sessionId: 'run-session' } });
        expect(row.pageRoute).toContain('/session/run-session/runs/followed-run');
        expect(model!.accountNotices).toEqual([]);
        expect(await readInbox()).toMatchObject({ ok: true, result: { items: [expect.objectContaining({
            focus: { kind: 'execution_run', serverId, id: run.runId, sessionId: 'run-session' }, producer: 'live',
        })] } });
        expect(countInbox(model!)).toBe(1);
        expect(summary.current!.count).toBe(1);
        // Connecting while the first read is open reads once more; Run activity after that reads no follows.
        const followReads = executionRunBoundary.follows.mock.calls.length;
        expect(executionRunBoundary.rules).not.toHaveBeenCalled();
        executionRunBoundary.list.mockRejectedValueOnce(new Error('offline refresh'));
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: 'run-session' }));
        await vi.waitFor(() => expect(executionRunBoundary.list).toHaveBeenCalledTimes(2));
        expect(model!.items.find(item => item.source.kind === 'execution_run')).toBe(row);
        expect(model!.executionRunAttention.failed).toBe(true);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'partial', refreshFailed: true,
            coverage: { sources: expect.arrayContaining([{ source: 'live_items', status: 'partial', reason: 'content_unavailable' }]) } } });
        await act(async () => {
            for (let index = 0; index < 1_000; index++) publishHomeAccountChange(serverId, undefined, { source: 'catch-up-pending' });
        });
        expect(executionRunBoundary.follows).toHaveBeenCalledTimes(followReads);
        expect(executionRunBoundary.rules).not.toHaveBeenCalled();
        const rendersBeforePermission = summaryRenders;
        expect(summary.current!.needsYouCount).toBe(0);
        executionRunBoundary.list.mockResolvedValue({ runs: [{ ...run,
            attention: { kind: 'permission_required', requestIds: ['permission-a'] } }] });
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: 'run-session' }, { runId: run.runId }));
        await vi.waitFor(() => expect(model!.items.find(item => item.source.kind === 'execution_run')).toMatchObject({
            type: 'approval', view: 'needs_you', key: row.key,
        }));
        expect(summary.current!.count).toBe(1);
        expect(summary.current!.needsYouCount).toBe(1);
        expect(summaryRenders).toBeGreaterThan(rendersBeforePermission);
        executionRunBoundary.list.mockResolvedValue({ runs: [{ ...run, status: 'succeeded', finishedAtMs: 200 }] });
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: 'run-session' }, { runId: run.runId }));
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toEqual([]));
        expect(model!.accountNotices).toEqual([]);
        expect(countInbox(model!)).toBe(0);
        expect(summary.current!.count).toBe(0);
        executionRunBoundary.list.mockResolvedValue({ runs: [run] });
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: 'run-session' }, { runId: run.runId }));
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toHaveLength(1));
        executionRunBoundary.follows.mockResolvedValue({ follows: [] });
        const { ACCOUNT_SESSION_FOLLOW_CHANGE_ENTITY_ID } = await import('@happier-dev/protocol/sessions/follow/changes');
        await act(async () => publishHomeAccountChange(serverId, [ACCOUNT_SESSION_FOLLOW_CHANGE_ENTITY_ID], { changeKinds: ['account'] }));
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toEqual([]));
        expect(summary.current!.count).toBe(0);
    });

    it('updates a collaborator\'s followed Run row from a published Session page, since the Home sends collaborators no live Run hints', async () => {
        listRuns.mockResolvedValue(page([]));
        const base = createRootLayoutFeaturesResponse();
        primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features: FeaturesResponseSchema.parse({ ...base,
            features: { ...base.features, sessions: { ...base.features.sessions, enabled: true, following: { enabled: true } } },
        }) } });
        const serverId = appliedSnapshot().serverId;
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'shared-run', callId: 'call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, display: { title: 'Review the shared changes' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
            status: 'running', startedAtMs: 100 });
        // A Session shared with this Account: no owner row is known locally, so
        // nothing proves this reader receives `execution-run-updated`.
        executionRunBoundary.follows.mockResolvedValue({ follows: [{ source: { kind: 'execution_run', sessionId: 'shared-session', runId: run.runId },
            following: true, persistent: true, policy: { preset: 'important' } }] });
        executionRunBoundary.list.mockResolvedValue({ runs: [run] });
        function SummaryProbe() { useSharedInboxSummary(); return null; }
        await renderScreen(<InboxSummaryProvider><SummaryProbe /><InboxModelProvider><Probe /></InboxModelProvider></InboxSummaryProvider>);
        await vi.waitFor(() => expect(executionRunBoundary.follows).toHaveBeenCalled());
        await vi.waitFor(() => expect(executionRunBoundary.list).toHaveBeenCalled());
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toHaveLength(1));
        const reads = executionRunBoundary.list.mock.calls.length;
        executionRunBoundary.list.mockResolvedValue({ runs: [{ ...run, status: 'succeeded', finishedAtMs: 200 }] });
        // The Run's output is published to the collaborator as an ordinary Session content page.
        await act(async () => { publishHomeAccountChange(serverId, ['shared-session'], { feedPageConsumed: true, changeKinds: ['session'] }); });
        await vi.waitFor(() => expect(model!.items.filter(item => item.source.kind === 'execution_run')).toEqual([]));
        expect(executionRunBoundary.list.mock.calls.length - reads).toBe(1);
    });

    it('reads a delivered terminal Run only while its Inbox details can be shown', async () => {
        listRuns.mockResolvedValue(page([]));
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'settled-run', callId: 'call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, display: { title: 'Review changes' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
            status: 'succeeded', startedAtMs: 100, finishedAtMs: 200 });
        const source = { kind: 'execution_run', sessionId: 'run-session', runId: run.runId } as const;
        executionRunBoundary.follows.mockResolvedValue({ follows: [{ source, following: false, persistent: false,
            policy: { preset: 'custom', events: {} }, once: null,
            onceDeliveries: [{ original: { source, terminalEventId: 'terminal-one' }, event: { kind: 'finished' } }],
        }] });
        executionRunBoundary.get.mockResolvedValue({ run });
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const view = (active: boolean) => <PluginSurfaceFocusEligibilityProvider active={active}>
            <InboxModelProvider><Probe /></InboxModelProvider>
        </PluginSurfaceFocusEligibilityProvider>;
        const screen = await renderScreen(view(false));
        try {
            await vi.waitFor(() => expect(executionRunCount).toBe(1));
            await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
            expect.soft(executionRunBoundary.get.mock.calls.length).toBe(0);
            await screen.update(view(true));
            await vi.waitFor(() => expect(model!.items.some(item => item.focus.id === run.runId)).toBe(true));
            expect(executionRunBoundary.get.mock.calls.length).toBe(1);
        } finally { await screen.unmount(); }
    });

    it.each(['target_unavailable', RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE, 'server_error', 'malformed'])(
        'keeps a delivered terminal Run through %s and recovers its cold projection', async errorCode => {
        const degradedNotice = errorCode === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE;
        const sourceFailed = errorCode !== 'target_unavailable';
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        // Session RPC and the retained Account relay are independent network routes.
        // An outage of both must retain the same typed failure at the real read owner.
        executionRunRelay = await createExternalActionAccountHttpBoundary({ serverUrl: 'http://inbox-home.test',
            serverIdentityId: 'srv_inbox_home', accountId: 'account-a', machineId: 'machine-1',
            actionId: 'execution.run.get', tokenEpoch: 0,
            execute: async () => {
                try { return ExecutionRunGetResponseSchema.parse(await executionRunBoundary.get()); }
                catch (error) { const code = readRpcErrorCode(error) ?? 'content_unavailable';
                    return { ok: false, errorCode: code, error: code }; }
            },
            failure: result => result && typeof result === 'object' && 'ok' in result && result.ok === false
                && 'errorCode' in result && typeof result.errorCode === 'string'
                ? { errorCode: result.errorCode, error: result.errorCode } : null,
        });
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'settled-run', callId: 'call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, display: { title: 'Review changes' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
            status: 'succeeded', startedAtMs: 100, finishedAtMs: 200 });
        const source = { kind: 'execution_run', sessionId: 'run-session', runId: run.runId } as const;
        executionRunBoundary.follows.mockResolvedValue({ follows: [{ source, following: false, persistent: false,
            policy: { preset: 'custom', events: {} }, once: null,
            onceDeliveries: [{ original: { source, terminalEventId: 'terminal-one' }, event: { kind: 'finished' } }],
        }] });
        executionRunBoundary.get.mockResolvedValue({ run });
        const malformed = createUsageNoticeArtifactFixture({ id: 'unreadable-notice', body: '{}' });
        if (degradedNotice) seedArtifacts({ [malformed.id]: malformed });
        const screen = await renderModel(<MountedInboxContent view="updates" />);
        await vi.waitFor(() => expect(model!.items.filter(item => item.focus.id === run.runId)).toHaveLength(1));
        expect(screen.findByTestId(`inbox.run.${run.runId}`)).not.toBeNull();
        await vi.waitFor(() => expect(model!.artifactSource.phase).toBe(degradedNotice ? 'partial' : 'current'));
        expect(model!.openAccountNotices).toEqual([]);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: degradedNotice ? 'partial' : 'ready', refreshFailed: degradedNotice,
            items: [expect.objectContaining({ producer: 'live', view: 'updates', read: false,
                focus: { kind: 'execution_run', serverId, sessionId: source.sessionId, id: run.runId } })] } });
        const admitted = model!.items.find(item => item.focus.id === run.runId);
        if (errorCode === 'malformed') executionRunBoundary.get.mockResolvedValue({ malformed: true });
        else executionRunBoundary.get.mockRejectedValue(new RpcError('Run read failed', errorCode));
        expect(await createFrontDoorActionExecute()('execution.run.get', { sessionId: source.sessionId, runId: run.runId },
            { surface: 'ui', serverId })).toMatchObject({ ok: false });
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: source.sessionId }, { runId: run.runId }));
        const headers = createExecutionRunHeaderDemand(captureActiveServerAccountScopeLifetime()!, () => {});
        headers.update([{ source, demanded: false, refreshKey: '' }]);
        await vi.waitFor(() => expect(headers.read(source)).toMatchObject({ loading: false, failed: sourceFailed }));
        expect(headers.read(source).unavailable).toBe(sourceFailed ? undefined : 'target_unavailable');
        headers.dispose();
        await vi.waitFor(() => expect(model!.executionRunAttention.failed).toBe(sourceFailed));
        const retained = errorCode === 'target_unavailable' || errorCode === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE;
        expect(model!.items.filter(item => item.focus.id === run.runId)).toEqual(retained ? [admitted] : []);
        if (retained) expect(model!.items.find(item => item.focus.id === run.runId)).toBe(admitted);
        if (retained) expect(await readInbox()).toMatchObject({ ok: true,
            result: { status: sourceFailed ? 'partial' : 'ready', refreshFailed: sourceFailed } });
        const reads = executionRunBoundary.get.mock.calls.length;
        await act(async () => { for (let index = 0; index < 100; index++)
            storage.getState().addArtifact({ ...malformed, id: `unrelated-${index}`, header: { kind: 'markdown', title: 'Document' } }); });
        expect(executionRunBoundary.get).toHaveBeenCalledTimes(reads);
        expect(model!.items.filter(item => item.focus.id === run.runId)).toHaveLength(retained ? 1 : 0);
        await screen.unmount();

        // A cold mount has the private occurrence identity, not a copied Run header.
        const cold = await renderModel(<MountedInboxContent view="updates" />);
        await vi.waitFor(() => expect(model!.executionRunAttention.failed).toBe(sourceFailed));
        expect(model!.isLoading).toBe(false);
        expect(model!.showCaughtUp).toBe(!sourceFailed);
        expect(model!.items.filter(item => item.focus.id === run.runId)).toEqual([]);
        expect(cold.findByTestId(`inbox.run.${run.runId}`)).toBeNull();
        expect(executionRunCount).toBe(0);
        const followReads = executionRunBoundary.follows.mock.calls.length;
        const sourceReads = executionRunBoundary.get.mock.calls.length;
        executionRunBoundary.get.mockResolvedValue({ run });
        await act(async () => notifyExecutionRunActivityReconnect(serverId));
        await vi.waitFor(() => expect(model!.items.filter(item => item.focus.id === run.runId)).toHaveLength(1));
        expect(model!.executionRunAttention.failed).toBe(false);
        expect(cold.findByTestId(`inbox.run.${run.runId}`)).not.toBeNull();
        expect(executionRunBoundary.get).toHaveBeenCalledTimes(sourceReads + 1);
        expect(executionRunBoundary.follows).toHaveBeenCalledTimes(followReads);
        executionRunBoundary.get.mockRejectedValue(new RpcError('Access revoked', 'run_access_denied'));
        await act(async () => notifyExecutionRunActivity({ serverId, sessionId: source.sessionId }, { runId: run.runId }));
        await vi.waitFor(() => expect(model!.executionRunAttention.failed).toBe(true));
        expect(model!.items.filter(item => item.focus.id === run.runId)).toEqual([]);
        expect(cold.findByTestId(`inbox.run.${run.runId}`)).toBeNull();
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
        await act(async () => storage.setState({ profileScope: null }));
        expect(model!.items.filter(item => item.focus.id === run.runId)).toEqual([]);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
        await cold.unmount();
    });

    it.each(['retirement', 'unmount'] as const)('quietly cancels an Inbox Discussion refresh on %s', async reason => {
        enableDiscussionReads();
        const started = createDeferred<AbortSignal>();
        discussionBoundary.request.mockImplementation((_path: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) throw new Error('Expected a cancellable Discussion read');
            started.resolve(signal);
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }));
        const unhandled: unknown[] = [];
        const recordUnhandled = (error: unknown) => { unhandled.push(error); };
        process.on('unhandledRejection', recordUnhandled);
        try {
            const serverId = appliedSnapshot().serverId;
            const hook = await renderHook(() => useInboxDiscussionSource(serverId));
            const signal = await started.promise;
            if (reason === 'unmount') await hook.unmount();
            else await act(async () => {
                const server = appliedSnapshot();
                await TokenStorage.removeCredentialsForServerUrl(server.serverUrl, { serverId });
            });
            expect(signal.aborted).toBe(true);
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(unhandled).toEqual([]);
            if (reason === 'retirement') expect(hook.getCurrent().source).toBeNull();
        } finally {
            process.removeListener('unhandledRejection', recordUnhandled);
        }
    });

    it('keeps a refused Inbox Discussion refresh visible through its source state', async () => {
        enableDiscussionReads();
        discussionBoundary.request.mockResolvedValue(Response.json({ error: 'discussion_read_denied' }, { status: 403 }));
        const hook = await renderHook(() => useInboxDiscussionSource(appliedSnapshot().serverId));
        await expect.poll(() => hook.getCurrent().errorCode).toBe('discussion_read_denied');
        expect(hook.getCurrent().status).toBe('revoked');
        expect(hook.getCurrent().coverage).toBe('partial');
        const { NextPendingNavigationHost } = await import('@/components/sessions/pendingNavigation/NextPendingNavigationHost');
        const { invokeNextPendingRequest } = await import('@/activity/source/pendingNavigationRuntime');
        await renderModel(<KeyboardShortcutProvider handlers={{}}><NextPendingNavigationHost /></KeyboardShortcutProvider>);
        await vi.waitFor(() => expect(model!.discussionAttention.coverage).toBe('partial'));
        expect(model!.isLoading).toBe(false);
        expect(model!.items).toEqual([]);
        expect(model!.isComplete).toBe(false);
        let next!: ReturnType<typeof invokeNextPendingRequest>;
        await act(async () => { next = invokeNextPendingRequest(); });
        await act(async () => { await expect(next).resolves.toEqual({ status: 'unavailable', reason: 'details_unavailable' }); });
    });

    it('reaches the older unread Inbox mention once after reload and retries a failed continuation', async () => {
        enableDiscussionReads();
        listRuns.mockResolvedValue(page([]));
        // YEAR: the 30 newest occurrences filled the first page; Jahresnotiz 02 was still unread.
        const recordedOlderId = 'discussion-1dc03b162ad847816299fdbb13bfe2487e86dd58e070db067415e3f57ac0b7c5';
        const entries = Array.from({ length: 35 }, (_, index) => {
            const number = 35 - index;
            const label = String(number).padStart(2, '0');
            const id = number === 2 ? recordedOlderId : `discussion-${label}`;
            const latestMessage = { id: `mention-${label}`, localId: null, seq: 1, authorAccountId: 'sender',
                accountActor: null, producerV1: null, createdAt: Date.UTC(2026, 11, 26, 14, number) };
            const message = DiscussionMessageV1Schema.parse({ ...latestMessage, discussionId: id,
                content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: `Jahresnotiz ${label}` }] } },
                mentionedAccountIds: ['account-a'] });
            const discussion = DiscussionSummaryV1Schema.parse({ id, ownerAccountId: 'account-a',
                encryptionMode: 'plain', anchor: null, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
                creationLocalId: null, titleContent: { t: 'plain', v: { v: 1, title: `Jahresnotiz ${label}` } },
                latestMessage, messageSeq: 1, lastReadSeq: 0, unreadCount: 1, unreadMentionCount: 1,
                recentAuthorAccountIds: ['sender'], archivedAt: null, capabilities: { postMessages: true,
                    rename: true, archive: true, restore: false, askAgent: true, sendToSession: true, manageAccess: true, leave: false } });
            return { discussion, occurrences: [{ message, type: 'mention' }] };
        });
        const firstPage = { discussions: entries.slice(0, 30), nextCursor: 'older-page', incomplete: false };
        const olderPage = { discussions: entries.slice(30), nextCursor: null, incomplete: false };
        const firstAttempt = createDeferred<Response>();
        let continuationReads = 0;
        discussionBoundary.request.mockImplementation(async (path: string) => {
            if (path === '/v1/discussions/attention') return Response.json(firstPage);
            if (path === '/v1/discussions/attention?cursor=older-page') {
                continuationReads += 1;
                return continuationReads === 1 ? firstAttempt.promise : Response.json(olderPage);
            }
            return null;
        });
        const screenBeforeReload = await renderModel(<MountedInboxContent view="mentions" />);
        await vi.waitFor(() => expect(model!.items.filter(item => item.view === 'mentions')).toHaveLength(30));
        await screenBeforeReload.unmount();
        clearDiscussionRepositoryRegistryForTests();

        const screen = await renderModel(<MountedInboxContent view="mentions" />);
        try {
            const more = 'inbox.discussion_more';
            const findOlder = () => model!.items.filter(item => item.source.id === recordedOlderId);
            await vi.waitFor(() => expect(model!.items.filter(item => item.view === 'mentions')).toHaveLength(30));
            expect(discussionBoundary.request.mock.calls.filter(([path]) => path === '/v1/discussions/attention')).toHaveLength(2);
            expect(continuationReads).toBe(0);
            expect(findOlder()).toEqual([]);
            expect(screen.findByTestId('inbox.ready.mark_all_read')).toBeNull();
            expect(screen.findByTestId(more)).not.toBeNull();
            await screen.pressByTestIdAsync(more);
            await vi.waitFor(() => {
                expect(continuationReads).toBe(1);
                expect(screen.findByTestId(more)?.props.accessibilityState.disabled).toBe(true);
            });
            expect(model!.items.filter(item => item.view === 'mentions')).toHaveLength(30);
            await act(async () => { firstAttempt.resolve(Response.json({ error: 'unavailable' }, { status: 503 })); });
            await vi.waitFor(() => expect(screen.getTextContent(screen.findByTestId(more)!)).toContain(t('common.retry')));
            expect(model!.items.filter(item => item.view === 'mentions')).toHaveLength(30);
            await screen.pressByTestIdAsync(more);
            await vi.waitFor(() => expect(findOlder()).toEqual([
                expect.objectContaining({ read: false, type: 'mention', focus: expect.objectContaining({ messageId: 'mention-02' }) }),
            ]));
            const older = findOlder()[0]!;
            expect(screen.findByTestId(`inbox.item.${older.key}`)).not.toBeNull();
            expect(model!.items.filter(item => item.view === 'mentions')).toHaveLength(35);
            expect(continuationReads).toBe(2);
            expect(screen.findByTestId(more)).toBeNull();
        } finally {
            await screen.unmount();
        }
    });

    it.each([
        { type: 'mention', producer: 'agent' },
        { type: 'decision', producer: 'agent' },
        { type: 'mention', producer: 'workflow' },
    ] as const)('keeps the unopened badge and opened $type row from $producer in agreement until its owner settles it', async ({ type, producer }) => {
        listRuns.mockResolvedValue(page([]));
        let lastReadSeq = 0;
        let proposalOpen = true;
        let message = DiscussionMessageV1Schema.parse({ id: 'mention-1', discussionId: 'doc-comments', localId: null,
            seq: 1, authorAccountId: null, accountActor: null,
            producerV1: producer === 'workflow' ? { v: 1, kind: 'workflow', runId: 'workflow-run',
                invocationRecordId: 'workflow-invocation', invocationAttempt: '1',
                execution: { kind: 'action', actionId: 'session.status.get' }, outcome: 'answer' }
                : { v: 1, kind: 'agent', sessionId: 'inbox-bot' },
            content: { t: 'plain', v: producer === 'workflow' ? { kind: 'workflow_result', value: { complete: true },
                summary: 'Review this passage', source: { runId: 'workflow-run', invocationRecordId: 'workflow-invocation', invocationAttempt: '1' } }
                : type === 'decision' ? { kind: 'doc_edit_proposal', proposal: {
                target: { ref: { kind: 'doc', artifactId: 'plan', serverId: appliedSnapshot().serverId },
                    revision: { headerVersion: 1, bodyVersion: 1 }, range: { start: 0, end: 6 }, quote: 'Before' },
                baseRevision: { headerVersion: 1, bodyVersion: 1 }, before: 'Before', after: 'After', reason: 'Clarify',
            } } : { v: 1, parts: [{ t: 'text', text: 'Review this passage' }] } },
            mentionedAccountIds: ['account-a'], createdAt: 1,
            ...(type === 'decision' ? { docEditProposalDispositionV1: { state: 'open' } } : {}) });
        const summary = () => DiscussionSummaryV1Schema.parse({ id: 'doc-comments', ownerAccountId: 'account-a', encryptionMode: 'plain',
            anchor: { kind: 'doc', doc: { ref: { kind: 'doc', artifactId: 'plan', serverId: appliedSnapshot().serverId },
                revision: { headerVersion: 1, bodyVersion: 1 } } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
            creationLocalId: null, titleContent: { t: 'plain', v: { v: 1, title: 'Plan comments' } },
            latestMessage: { id: message.id, localId: null, seq: 1, authorAccountId: null, accountActor: null, producerV1: null, createdAt: 1 },
            messageSeq: 1, lastReadSeq, unreadCount: 1 - lastReadSeq, unreadMentionCount: 1 - lastReadSeq,
            recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
                restore: false, askAgent: true, sendToSession: true, manageAccess: true, leave: false } });
        discussionBoundary.request.mockImplementation(async (requestPath: string, init?: RequestInit) => {
            const path = new URL(requestPath, 'https://home.invalid').pathname;
            if (path === '/v1/discussions/attention') return Response.json({ discussions: (type === 'decision' ? proposalOpen : lastReadSeq === 0)
                ? [{ discussion: summary(), occurrences: [{ message, type }] }] : [], nextCursor: null, incomplete: false });
            if (path === '/v1/discussions') return Response.json({ discussions: [summary()], nextCursor: null });
            if (path === '/v1/discussions/doc-comments') return Response.json({ discussion: summary() });
            if (path === '/v1/discussions/doc-comments/messages') return Response.json({ messages: [message], hasMoreOlder: false, messageSeq: 1 });
            if (path === '/v1/discussions/doc-comments/read') {
                const body = JSON.parse(String(init?.body)) as { lastReadSeq: number };
                lastReadSeq = body.lastReadSeq;
                return Response.json(DiscussionReadResponseV1Schema.parse({ discussionId: 'doc-comments', lastReadSeq, didChange: true }));
            }
            return null;
        });
        enableDiscussionReads();
        const bot = createSessionFixture({ id: 'inbox-bot', serverId: appliedSnapshot().serverId,
            metadata: { name: 'Payments coordinator', path: '/work/payments', host: 'machine' } });
        storage.setState({ sessions: { [bot.id]: bot } });
        let badge: InboxSummary | null = null;
        function Badge() { badge = useSharedInboxSummary(); return null; }
        const chrome = await renderScreen(<InboxSummaryProvider><Badge /></InboxSummaryProvider>);
        await vi.waitFor(() => expect(badge).toMatchObject({ count: 1, needsYouCount: type === 'decision' ? 1 : 0, hasContent: true }));
        const stableBadge = badge;
        await act(async () => { storage.setState({ friends: {} }); });
        expect(badge).toBe(stableBadge);
        const attentionGets = () => discussionBoundary.request.mock.calls.filter(([path]) => path === '/v1/discussions/attention').length;
        const settledBadgeGets = attentionGets();
        expect(settledBadgeGets).toBe(1);
        const screen = await renderModel();
        const scope = storage.getState().profileScope!;
        await vi.waitFor(() => expect(model!.discussionAttention.source?.entries).toHaveLength(1));
        const repository = readRegisteredDiscussionRepository(scope, { serverId: scope.serverId });
        expect(repository).not.toBeNull();
        await vi.waitFor(() => expect(model!.items.some(item => item.source.kind === 'discussion')).toBe(true));
        expect(attentionGets() - settledBadgeGets).toBe(0);
        expect(repository!.getSnapshot().threads).toEqual({});
        expect(discussionBoundary.request.mock.calls.filter(([path]) => path.includes('/messages'))).toEqual([]);
        const row = model!.items.find(item => item.source.kind === 'discussion');
        const resolution = await renderHook(() => useInboxItemResolved(row!.focus,
            { sessionCandidates: [], accountNotices: [], isDataReady: true }));
        expect(resolution.getCurrent()).toBe(false);
        expect(row).toMatchObject({ type, view: type === 'decision' ? 'needs_you' : 'mentions', read: false,
            pageRoute: `/discussions/doc-comments?serverId=${encodeURIComponent(scope.serverId)}&messageId=mention-1`,
            focus: { kind: 'discussion', serverId: scope.serverId,
            id: 'doc-comments', messageId: 'mention-1' }, discussion: { anchor: summary().anchor },
            source: { displayName: 'Plan comments' }, author: producer === 'agent' ? { name: 'Payments coordinator' } : null });
        expect([...model!.discussionAttention.source!.sessionDisplayNames!.keys()]).toEqual(producer === 'agent' ? ['inbox-bot'] : []);
        expect(countInbox(model!)).toBe(1);
        expect(countInboxNeedsYou(model!)).toBe(type === 'decision' ? 1 : 0);
        expect(model!.discussionAttention.coverage).toBe('complete');
        await act(async () => { storage.setState({ sessions: { [bot.id]: { ...bot, encryptionMode: 'e2ee',
            encryptedContentAvailability: 'encrypted_content_unavailable' } } }); });
        expect(model!.items.find(item => item.source.kind === 'discussion')?.author).toBeNull();
        await act(async () => { await model!.markItemOpened(row!); });
        if (type === 'decision') {
            // Opening Needs you never marks it read. The Discussion's own visible-read
            // owner may advance its cursor, but that is still not proposal disposition.
            expect(lastReadSeq).toBe(0);
            await act(async () => { await model!.discussionAttention.markOpened(row!); });
            expect(lastReadSeq).toBe(1);
            expect(model!.items.find(item => item.source.kind === 'discussion')).toMatchObject({ read: true, view: 'needs_you' });
            expect(countInboxNeedsYou(model!)).toBe(1);
            expect(badge).toMatchObject({ count: 1, hasContent: true });
            proposalOpen = false;
            await act(async () => { await repository!.refreshAttention(); });
            expect(resolution.getCurrent()).toBe(false);
            message = DiscussionMessageV1Schema.parse({ ...message,
                docEditProposalDispositionV1: { state: 'declined', decidedBy: { accountId: 'account-a', atMs: 2 } } });
            await act(async () => { await repository!.refreshDiscussion('doc-comments'); });
            expect(resolution.getCurrent()).toBe(true);
        } else expect(lastReadSeq).toBe(1);
        expect(model!.items.filter(item => item.source.kind === 'discussion')).toEqual([]);
        expect(countInbox(model!)).toBe(0);
        expect(badge).toMatchObject({ count: 0, hasContent: false });
        expect(executed.filter(item => item.actionId === 'session.read_state.set')).toEqual([]);
        await resolution.unmount();
        await screen.unmount();
        await chrome.unmount();
    });

    it('names the loaded exact-Home approval requester and keeps wrong-Home or locked names unavailable', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const bot = createSessionFixture({ id: 'approval-bot', serverId,
            metadata: { name: 'Payments coordinator', path: '/work/payments', host: 'machine' } });
        const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli', sessionId: bot.id }, actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Change name',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                sessionId: bot.id, serverId, actionId: 'account.name.set', requestId: 'approval-source' } });
        const artifact: DecryptedArtifact = { id: 'approval-source', isDecrypted: true, title: request.summary,
            header: buildApprovalRequestArtifactHeaderV1(request), body: JSON.stringify(request),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        storage.setState({ sessions: { [bot.id]: bot } });
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        expect(model!.items.find(item => item.source.kind === 'approval')?.source.displayName).toBe('Payments coordinator');
        const { setScreenSharingPrivacyActive } = await import('@/desktop/capture/useNativeRecordingActive');
        await act(async () => {
            storage.getState().applySettingsLocal({ sessionListHiddenTagIdsWhileRecording: { [serverId]: ['private'] } });
            storage.getState().setSessionTagAssignmentsOptimistic(serverId, bot.id, ['private']);
            setScreenSharingPrivacyActive(true);
        });
        try {
            expect(model!.items.find(item => item.source.kind === 'approval')?.source.displayName).toBeNull();
        } finally { await act(async () => { setScreenSharingPrivacyActive(false); }); }
        expect(model!.items.find(item => item.source.kind === 'approval')?.source.displayName).toBe('Payments coordinator');
        await act(async () => { storage.setState({ sessions: { [bot.id]: { ...bot, serverId: 'another-home' } } }); });
        expect(model!.items.find(item => item.source.kind === 'approval')?.source.displayName).toBeNull();
        await act(async () => { storage.setState({ sessions: { [bot.id]: { ...bot, encryptionMode: 'e2ee',
            encryptedContentAvailability: 'encrypted_content_unavailable' } } }); });
        expect(model!.items.find(item => item.source.kind === 'approval')?.source.displayName).toBeNull();
        await screen.unmount();
    });

    it('leaves approval requester Sessions to the rows that show them instead of demanding the whole backlog', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const { isSessionListRowVisible } = await import('@/sync/domains/session/sessionSurfaceVisibility');
        const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli', sessionId: 'backlog-requester' }, actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Change name',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                sessionId: 'backlog-requester', serverId, actionId: 'account.name.set', requestId: 'backlog-approval' } });
        const artifact: DecryptedArtifact = { id: 'backlog-approval', isDecrypted: true, title: request.summary,
            header: buildApprovalRequestArtifactHeaderV1(request), body: JSON.stringify(request),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        const approval = model!.items.find(item => item.source.kind === 'approval');
        // The model names the row and tells it which Session that is; only a mounted row demands its content.
        expect({ session: approval?.source.session, demanded: isSessionListRowVisible('backlog-requester', serverId) })
            .toEqual({ session: { serverId, sessionId: 'backlog-requester' }, demanded: false });
        await screen.unmount();
    });

    it.each([false, true])('hides its current device notice and signs out the other device (initial read fails: %s)', async (readFails) => {
        listRuns.mockResolvedValue(page([]));
        const own = { id: 'minting-device', kind: 'account', method: 'email_password', label: 'This browser', createdAt: 1,
            lastSeenAt: null, machineId: null, current: true } as const;
        const other = { ...own, id: 'other-device', label: 'Work browser', current: false };
        accountSignInRows = [own, other];
        refuseAccountSignInList = readFails;
        const notices = [own, other].map(device => {
            const content = { v: 1, source: { kind: 'host', topic: 'account_sign_in' } as const, type: 'update',
                resolved: false, signInId: device.id } as const;
            const header = { ...content, kind: 'account_notice.v1', title: 'New sign-in', status: 'open' } as const;
            return createUsageNoticeArtifactFixture({ id: `notice-${device.id}`,
                header, rawHeader: header, body: JSON.stringify(content) });
        });
        seedArtifacts(Object.fromEntries(notices.map(notice => [notice.id, notice])));
        const screen = await renderModel(<MountedInboxContent view="updates" />);
        const confirm = vi.spyOn(Modal, 'confirm').mockResolvedValueOnce(true);
        try {
            if (readFails) {
                await vi.waitFor(() => expect(screen.findByTestId('inbox.artifacts_retry') !== null
                    || model!.items.some(item => item.focus.id === notices[0].id)).toBe(true));
                expect(model!.items.filter(item => item.producer === 'notice')).toEqual([]);
                refuseAccountSignInList = false;
                await screen.pressByTestIdAsync('inbox.artifacts_retry');
            }
            await vi.waitFor(() => expect(model?.items.filter(item => item.producer === 'notice')).toEqual([
                expect.objectContaining({ focus: expect.objectContaining({ id: notices[1].id }),
                    context: expect.stringContaining('Work browser') }),
            ]));
            expect(accountSignInListQueries).toEqual(readFails ? ['', ''] : ['']);
            expect(model?.accountSignIns?.names.has(other.id)).toBe(true);
            await act(async () => { await model?.accountSignIns?.signOut(other.id, other.label); });
            expect(executed).toContainEqual({ actionId: ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1, input: { signInId: other.id } });
            expect(model?.accountSignIns?.names.has(other.id)).toBe(false);
        } finally {
            confirm.mockRestore();
            await screen.unmount();
        }
    });

    it.each([false, true])('refreshes for late terminal sign-in notices once and offers targeted sign-out in the mounted detail (committed feed: %s)', async (hasFeed) => {
        listRuns.mockResolvedValue(page([]));
        const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { ACCOUNT_SIGN_INS_ACCOUNT_CHANGE_ENTITY_ID_V1 } = await import('@happier-dev/protocol/changes');
        const serverId = appliedSnapshot().serverId;
        const publishMembership = () => publishHomeAccountChange(serverId, [ACCOUNT_SIGN_INS_ACCOUNT_CHANGE_ENTITY_ID_V1],
            { feedPageConsumed: true, changeKinds: ['account'] });
        advertiseSignInChangeFeed = hasFeed;
        expect((await getServerFeaturesSnapshot({ serverId, force: true })).status).toBe('ready');
        const { InboxItemDetail } = await import('@/components/inbox/detail/InboxItemDetail');
        const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
        const credentials = await TokenStorage.getCredentialsForServerUrl(appliedSnapshot().serverUrl);
        expect(credentials).not.toBeNull();
        const current: AccountSignIn = { id: 'current-app', kind: 'account', method: 'email_password',
            label: 'This browser', createdAt: 1, lastSeenAt: null, machineId: null, current: true };
        const terminal: AccountSignIn = { ...current, id: 'term-new-1', kind: 'terminal', method: 'terminal_pairing',
            label: null, current: false };
        const noticeFor = (signInId: string) => {
            const content = { v: 1, source: { kind: 'host', topic: 'account_sign_in' } as const, type: 'update',
                resolved: false, signInId } as const;
            const header = { ...content, kind: 'account_notice.v1', title: 'New sign-in', status: 'open' } as const;
            return createUsageNoticeArtifactFixture({ id: `notice-${signInId}`, header, rawHeader: header, body: JSON.stringify(content) });
        };
        const ownNotice = noticeFor(current.id);
        const terminalNotice = noticeFor(terminal.id);
        const revokedSignInId = 'term-already-revoked';
        const revokedNotice = noticeFor(revokedSignInId);
        const showNotices = (...notices: readonly DecryptedArtifact[]) =>
            seedArtifacts(Object.fromEntries(notices.map(notice => [notice.id, notice])));
        accountSignInRows = [current];
        showNotices(ownNotice);
        let opened: InboxItemFocus | null = null;
        function TerminalNoticeDetail() {
            const inbox = useInboxModel();
            if (opened) return <InboxItemDetail focus={opened} onClose={() => {}} />;
            const item = inbox.items.find(candidate => candidate.focus.id === terminalNotice.id);
            return item ? <InboxItemDetail focus={item.focus} onClose={() => {}} /> : null;
        }
        const screen = await renderModel(
            <InjectedAuthProvider credentials={credentials}><TerminalNoticeDetail /></InjectedAuthProvider>,
        );
        const confirm = vi.spyOn(Modal, 'confirm').mockResolvedValueOnce(true);
        try {
            await vi.waitFor(() => expect(model?.accountSignIns?.names.get(current.id)).toBe(current.label));
            expect(accountSignInListQueries).toEqual(['']);

            accountSignInRows = [current, terminal];
            await act(async () => { showNotices(ownNotice, terminalNotice); });
            if (hasFeed) {
                expect(accountSignInListQueries).toEqual(['']);
                await act(async () => { publishMembership(); });
            }
            const cli = t('settingsAccount.deviceSignIns.kinds.cli');
            const description = `${cli} · ${t('settingsAccount.deviceSignIns.methods.terminalPairing')}`;
            await vi.waitFor(() => expect({
                lists: accountSignInListQueries,
                name: model?.accountSignIns?.names.get(terminal.id),
                excerpt: model?.items.find(item => item.focus.id === terminalNotice.id)?.excerpt,
                detailShowsDescription: screen.getTextContent().includes(description),
                detailOffersSignOut: screen.findByTestId('inbox.notice.sign-out') !== null,
            }).toEqual({ lists: ['', ''], name: cli, excerpt: description, detailShowsDescription: true, detailOffersSignOut: true }));

            await act(async () => { showNotices(ownNotice, terminalNotice, revokedNotice); });
            if (hasFeed) expect(accountSignInListQueries).toEqual(['', '']);
            else await vi.waitFor(() => expect(accountSignInListQueries).toEqual(['', '', '']));
            expect(model?.accountSignIns?.names.has(revokedSignInId)).toBe(false);
            accountSignInRows = [current];
            await screen.pressByTestIdAsync('inbox.notice.sign-out');
            expect(executed).toContainEqual({ actionId: ACCOUNT_SIGN_INS_REVOKE_ACTION_ID_V1, input: { signInId: terminal.id } });
            expect(screen.findByTestId('inbox.notice.sign-out')).toBeNull();
            expect(accountSignInListQueries).toEqual(hasFeed ? ['', ''] : ['', '', '']);

            // Storage lists this device's own notice; the Inbox doesn't, so only its link opens it, with nothing to end here.
            opened = { kind: 'notice', id: ownNotice.id, serverId };
            await act(async () => { showNotices(ownNotice); });
            await vi.waitFor(() => expect(screen.findByTestId('inbox.notice.detail')).not.toBeNull());
            expect(screen.getTextContent()).toContain(t('settingsAccount.deviceSignIns.newSignIn'));
            expect(screen.findByTestId('inbox.notice.sign-out')).toBeNull();
            expect(screen.findByTestId('inbox.notice.not-you')).toBeNull();
        } finally {
            confirm.mockRestore();
            await screen.unmount();
        }
    });

    it('keeps the exact selected approval through missing and crossed revisions and its admitted answer', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Change name',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId, actionId: 'account.name.set', requestId: 'selected-approval' } });
        const open: DecryptedArtifact = { id: 'selected-approval', isDecrypted: true, title: request.summary,
            header: buildApprovalRequestArtifactHeaderV1(request), body: JSON.stringify(request),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 2, updatedAt: 2 };
        const next = { ...open, id: 'next-approval', createdAt: 1, updatedAt: 1 };
        seedArtifacts({ [open.id]: open, [next.id]: next });
        // A real body demand may remain pending during the missing projection; it is not an answer.
        const hydration = createDeferred<Response>();
        let focus: InboxItemFocus | null = null;
        function SelectedApproval() {
            const inbox = useInboxModel();
            const [selected, select] = React.useState<InboxItemFocus | null>({ kind: 'approval', id: open.id, serverId });
            const selectedResolved = useInboxItemResolved(selected, { sessionCandidates: inbox.sessionCandidates,
                accountNotices: inbox.accountNotices, isDataReady: inbox.source.isDataReady });
            const close = React.useCallback(() => select(null), []);
            const openPage = React.useCallback(() => {}, []);
            useInboxItemNavigation({ items: inbox.items, view: 'needs_you', focus: selected, ...{ selectedResolved },
                enabled: true, select, close, open: openPage, markOpened: inbox.markItemOpened });
            focus = selected;
            return null;
        }
        const screen = await renderScreen(<KeyboardShortcutProvider handlers={{}}>
            <InboxModelProvider><Probe /><SelectedApproval /></InboxModelProvider>
        </KeyboardShortcutProvider>);
        await vi.waitFor(() => expect(model!.items.some(item => item.focus.id === open.id)).toBe(true));
        artifactReadBoundary.request.mockImplementation(() => hydration.promise);
        await act(async () => seedAdmittedArtifactRows([{ ...open, body: undefined }, next], storage));
        // The header index keeps an open request listed while its body is unread.
        expect(model!.items.some(item => item.focus.id === open.id)).toBe(true);
        expect(focus).toMatchObject({ id: open.id });
        await act(async () => seedAdmittedArtifactRows([open, next], storage));
        expect(focus).toMatchObject({ id: open.id });
        const answered = ApprovalRequestV2Schema.parse({ ...request, status: 'canceled', updatedAtMs: 3 });
        const terminal = { ...open, header: buildApprovalRequestArtifactHeaderV1(answered), headerVersion: 2, bodyVersion: 2, updatedAt: 3 };
        await act(async () => seedAdmittedArtifactRows([terminal, next], storage));
        expect(focus).toMatchObject({ id: open.id });
        await act(async () => seedAdmittedArtifactRows([{ ...terminal, body: JSON.stringify(answered) }, next], storage));
        expect(focus).toMatchObject({ id: open.id });
        await act(async () => seedAdmittedArtifactRows([{ ...terminal, body: JSON.stringify(answered) },
            { ...next, body: undefined }], storage));
        expect(focus).toMatchObject({ id: open.id });
        hydration.resolve(Response.json({ error: 'unavailable' }, { status: 503 }));
        await screen.unmount();
    });

    it('keeps an unread Session in Updates without claiming it was cleared', async () => {
        const { InboxItemDetail } = await import('@/components/inbox/detail/InboxItemDetail');
        const { createRealAppRouteElement } = await import('@/dev/testkit/render/renderRealAppRoute');
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const serverId = appliedSnapshot().serverId;
        const session = createSessionFixture({ id: 'retained-update', serverId, active: false, seq: 3, latestReadyEventSeq: 3,
            viewer: createSessionViewerFixture({ readState: { state: 'tracking', lastViewedSessionSeq: 0, unreadSince: 1_000 },
                relevance: { relevant: true, reasons: ['owned_by_me'] },
                attention: { needsAttention: true, reasons: ['unread'], primary: 'unread', presentation: 'full' } }) });
        storage.setState({ sessions: { [session.id]: session }, ordinarySessionListMembershipByServerId: { [serverId]: [session.id] },
            sessionListRowsByServerId: { [serverId]: { [session.id]: buildSessionListRenderableFromSession(session) } } });
        const focus: InboxItemFocus = { kind: 'session', id: session.id, serverId };
        const screen = await renderScreen(await createRealAppRouteElement(() =>
            <AppPaneProvider><InboxModelProvider><Probe /><InboxItemDetail focus={focus} onClose={() => {}} /></InboxModelProvider></AppPaneProvider>, null));
        await vi.waitFor(() => expect(model!.items.find(item => item.focus.id === session.id)?.view).toBe('updates'));
        expect(screen.findByTestId('inbox.detail.resolved')).toBeNull();
        await screen.unmount();
    });

    it('offers plugin settings when a notice page is absent from the destination catalog', async () => {
        const { InboxItemDetail } = await import('@/components/inbox/detail/InboxItemDetail');
        const { router } = await import('expo-router');
        const { buildPluginDetailRoute } = await import('@/components/settings/plugins/model/pluginsSurfaceRoutes');
        const artifact = createAccountNoticeArtifactFixture();
        seedArtifacts({ [artifact.id]: artifact });
        const focus: InboxItemFocus = { kind: 'notice', id: artifact.id, serverId: appliedSnapshot().serverId };
        const screen = await renderScreen(<InboxModelProvider><InboxItemDetail focus={focus} onClose={() => {}} /></InboxModelProvider>);
        await vi.waitFor(() => expect(screen.findByTestId('plugin-app-page-unavailable')).not.toBeNull());
        expect(screen.getTextContent()).toContain('acme.review');
        vi.mocked(router.push).mockClear();
        await screen.pressByTestIdAsync('plugin-app-page-unavailable-action');
        expect(router.push).toHaveBeenCalledWith(buildPluginDetailRoute('settings', 'acme.review'));
        await screen.unmount();
    });

    it.each([undefined, 'Design review'])('keeps serialized Artifact content out of notice details (%s)', async body => {
        const { InboxItemDetail } = await import('@/components/inbox/detail/InboxItemDetail');
        const fixture = createAccountNoticeArtifactFixture({ header: { page: undefined, body } });
        // The stored header carries the notice's page/body facts beyond the generic Artifact header shape.
        const header: NonNullable<typeof fixture.header> & { excerpt?: string; page?: unknown; body?: unknown } =
            { ...fixture.header!, excerpt: typeof fixture.body === 'string' ? fixture.body : undefined };
        delete header.page;
        if (body === undefined) delete header.body;
        const artifact = { ...fixture, header, rawHeader: header };
        seedArtifacts({ [artifact.id]: artifact });
        const focus: InboxItemFocus = { kind: 'notice', id: artifact.id, serverId: appliedSnapshot().serverId };
        const screen = await renderScreen(<InboxModelProvider><InboxItemDetail focus={focus} onClose={() => {}} /></InboxModelProvider>);
        await vi.waitFor(() => expect(screen.findByTestId('inbox.notice.detail')).not.toBeNull());
        expect(screen.getTextContent()).not.toContain('"v":1');
        if (body) expect(screen.getTextContent()).toContain(body);
        await screen.unmount();
    });

    it('retains a resolved notice’s detail and offers Next item through the Inbox route owner', async () => {
        const { InboxItemDetail } = await import('@/components/inbox/detail/InboxItemDetail');
        const { router } = await import('expo-router');
        const serverId = appliedSnapshot().serverId;
        function notice(id: string, resolved = false) {
            const fixture = createAccountNoticeArtifactFixture({ id, header: { type: 'decision', page: undefined, body: 'Last known detail', resolved } });
            const header = { ...fixture.header! };
            delete header.page;
            return { ...fixture, header, rawHeader: header };
        }
        const open = notice('notice-first');
        const next = notice('notice-next');
        seedArtifacts({ [open.id]: open, [next.id]: next });
        const focus: InboxItemFocus = { kind: 'notice', id: open.id, serverId };
        const screen = await renderScreen(<InboxModelProvider><InboxItemDetail focus={focus} onClose={() => {}} /></InboxModelProvider>);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Last known detail'));
        expect(screen.findByTestId('inbox.detail.resolved')).toBeNull();
        const resolved = notice(open.id, true);
        await act(async () => seedArtifacts({ [resolved.id]: resolved, [next.id]: next }));
        await vi.waitFor(() => expect(screen.findByTestId('inbox.detail.resolved')).not.toBeNull());
        expect(screen.getTextContent()).toContain('Last known detail');
        vi.mocked(router.replace).mockClear();
        await screen.pressByTestIdAsync('inbox.detail.next');
        expect(router.replace).toHaveBeenCalledWith(createInboxItemRoute({ kind: 'notice', id: next.id, serverId }, 'needs_you'));
        await screen.unmount();
    });

    it('uses an owned notice disposition and follows the canonical scope through retirement and renewal', async () => {
        const serverId = appliedSnapshot().serverId;
        const artifact = createAccountNoticeArtifactFixture({ header: { type: 'decision' } });
        const header = readAccountNoticeArtifactHeader(artifact, 'account-a')!;
        const focus: InboxItemFocus = { kind: 'notice', id: artifact.id, serverId };
        const input: Parameters<typeof useInboxItemResolved>[1] = { sessionCandidates: [], accountNotices: [{ artifact, header }], isDataReady: true };
        type Props = { focus: InboxItemFocus | null; input: typeof input };
        const initialProps: Props = { focus: null, input };
        const hook = await renderHook((props: Props) => useInboxItemResolved(props.focus, props.input), { initialProps });
        expect(hook.getCurrent()).toBe(false);
        expect(await hook.rerender({ focus, input })).toBe(false);
        expect(await hook.rerender({ focus, input: { ...input, accountNotices: [] } })).toBe(false);
        const dismissed = createAccountNoticeArtifactFixture({ header: { type: 'decision', status: 'dismissed' } });
        const settled = { ...input, accountNotices: [{ artifact: dismissed, header: readAccountNoticeArtifactHeader(dismissed, 'account-a')! }] };
        expect(await hook.rerender({ focus, input: settled })).toBe(true);
        expect(await hook.rerender({ focus: { ...focus, serverId: 'other-home' }, input: settled })).toBe(false);
        expect(await hook.rerender({ focus, input: settled })).toBe(true);
        const unavailable = { ...settled, isDataReady: false };
        expect(await hook.rerender({ focus, input: unavailable })).toBe(false);
        await act(async () => (await import('@/sync/domains/scope/activeServerAccountScope')).retireActiveServerAccountScopeLifetime());
        expect(hook.getCurrent()).toBe(false);
        expect(await hook.rerender({ focus, input: settled })).toBe(true);
        await act(async () => storage.setState({ profileScope: null }));
        expect(hook.getCurrent()).toBe(false);
    });

    it.each(['settle', 'archive'] as const)('triages a highlighted notice with %s through its existing dismissal owner', async verb => {
        listRuns.mockResolvedValue(page([]));
        const artifact = createAccountNoticeArtifactFixture();
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        try {
            const row = model!.items.find(item => item.source.id === artifact.id)!;
            const actions = createInboxItemTriageActions(row, model!);
            expect(actions['read.toggle']).toBeUndefined();
            const action = actions[verb];
            expect(action).toBeTypeOf('function');
            await act(async () => { expect(await action!(row)).toBe(true); });
            expect(readAccountNoticeArtifactHeader(storage.getState().artifacts[artifact.id]!, 'account-a'))
                .toMatchObject({ status: 'dismissed' });
            expect(model!.items.find(item => item.source.id === artifact.id)).toBeUndefined();
        } finally { await screen.unmount(); }
    });

    it('snoozes a highlighted notice through the catalog input form and preserves cancellation', async () => {
        listRuns.mockResolvedValue(page([]));
        const artifact = createAccountNoticeArtifactFixture({ header: { type: 'decision' } });
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel(<ModalProvider />);
        const show = vi.spyOn(Modal, 'show');
        try {
            const row = model!.items.find(item => item.source.id === artifact.id)!;
            const action = createInboxItemTriageActions(row, model!).snooze;
            expect(action).toBeTypeOf('function');
            let pending!: Promise<boolean>;
            const shownCount = show.mock.calls.length;
            await act(async () => { pending = action!(row); });
            await vi.waitFor(() => expect(show.mock.calls.length).toBeGreaterThan(shownCount));
            const shown = show.mock.calls.at(-1)?.[0];
            const form = shown?.props?.form as import('@/components/plugins/actions/actionInputForm').ActionInputForm;
            expect(form).toBeDefined();
            form.cancel();
            await expect(pending).resolves.toBe(false);
            await act(async () => { pending = action!(row); });
            await vi.waitFor(() => expect(show.mock.calls.length).toBeGreaterThan(shownCount + 1));
            const nextForm = show.mock.calls.at(-1)?.[0].props?.form as import('@/components/plugins/actions/actionInputForm').ActionInputForm;
            const remindAt = Date.now() + 3_600_000;
            nextForm.replaceInput({ ...nextForm.getInput(), remindAt });
            await act(async () => { await nextForm.submit(); });
            await expect(pending).resolves.toBe(true);
            expect(model!.items.find(item => item.source.id === artifact.id)).toMatchObject({ remindAt, view: 'updates' });
        } finally { show.mockRestore(); await screen.unmount(); }
    });

    it.each([['read', 'host'], ['dismiss', 'host'], ['read', 'plugin'], ['dismiss', 'plugin']] as const)(
        'settles recovered health on %s for %s in both stored header and body', async (intent, source) => {
        listRuns.mockResolvedValue(page([]));
        const artifact = source === 'host'
            ? createServiceHealthNoticeArtifactFixture(appliedSnapshot().serverId, { header: { healthPhase: 'recovered' } })
            : createAccountNoticeArtifactFixture({ header: { healthPhase: 'recovered' } });
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        try {
            const row = model!.items.find(item => item.source.id === artifact.id)!;
            expect(row).toMatchObject({ read: false, view: 'updates' });
            await act(async () => {
                if (intent === 'read') await model!.markItemOpened(row);
                else await model!.dismissAccountNotice(model!.accountNotices[0]!);
            });
            const saved = storage.getState().artifacts[artifact.id]!;
            const header = readAccountNoticeArtifactHeader(saved, 'account-a');
            expect(header).toMatchObject({ healthPhase: 'recovered', resolved: true,
                status: intent === 'dismiss' ? 'dismissed' : 'open' });
            expect(JSON.parse(artifactStore.readPlainBody(artifact.id)!)).toMatchObject({
                healthPhase: 'recovered', resolved: true,
            });
            expect(model!.items.find(item => item.source.id === artifact.id)).toBeUndefined();
        } finally { await screen.unmount(); }
    });

    it.each([['read', 'host'], ['dismiss', 'host'], ['read', 'plugin'], ['dismiss', 'plugin'],
        ['read', 'legacy'], ['dismiss', 'legacy']] as const)('keeps an active %s notice unresolved for %s', async (intent, source) => {
        listRuns.mockResolvedValue(page([]));
        const phase = source === 'legacy' ? {} : { healthPhase: 'open' as const };
        const artifact = source === 'host' ? createServiceHealthNoticeArtifactFixture(appliedSnapshot().serverId)
            : createAccountNoticeArtifactFixture({ header: phase });
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        try {
            const row = model!.items.find(item => item.source.id === artifact.id)!;
            await act(async () => {
                if (intent === 'read') await model!.markItemOpened(row);
                else await model!.dismissAccountNotice(model!.accountNotices[0]!);
            });
            const saved = storage.getState().artifacts[artifact.id]!;
            expect(readAccountNoticeArtifactHeader(saved, 'account-a')).toMatchObject({ ...phase, resolved: false });
            expect(JSON.parse(artifactStore.readPlainBody(artifact.id)!)).toMatchObject({ ...phase, resolved: false });
            if (intent === 'read') expect(model!.items.find(item => item.source.id === artifact.id)).toMatchObject({ read: true });
        } finally { await screen.unmount(); }
    });

    it('moves a mounted recipient notice back to Needs you at its reminder deadline without a publication', async () => {
        listRuns.mockResolvedValue(page([]));
        const now = Date.now();
        const artifact = createAccountNoticeArtifactFixture({ header: { type: 'decision', remindAt: now + 1_000 } });
        seedArtifacts({ [artifact.id]: artifact });
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(now);
        const screen = await renderModel();
        try {
            expect(model!.items.find(item => item.focus.id === artifact.id)).toMatchObject({ view: 'updates' });
            const retained = model!.accountNotices;
            await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
            expect(model!.items.find(item => item.focus.id === artifact.id)).toMatchObject({ view: 'needs_you' });
            expect(model!.accountNotices).toBe(retained);
        } finally { await screen.unmount(); vi.useRealTimers(); }
    });

    it.each([false, true])('requests only displayed Review requester names (other requester: %s)', async includeOther => {
        listRuns.mockResolvedValue(page([]));
        const self = 'account-a';
        const other = 'd71dfd69-e2d9-4f92-8453-d4fd74f8f2b1';
        const notices = (includeOther ? [self, other] : [self]).map((accountId, index) =>
            createAccountNoticeArtifactFixture({ id: `review-notice-${index}`, header: {
                type: 'decision', reviewAttention: { requestedVerdict: true, subjectKind: 'comparison',
                    requestedBy: { actorKind: 'person', accountId } },
            } }));
        const requests: (readonly { kind: string; accountId?: string }[])[] = [];
        reviewReadBoundary.request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (path !== '/v1/session-access/principals/resolve') throw new Error(`Unexpected Review HTTP read ${path}`);
            const body = ResolveSessionAccessPrincipalsRequestV1Schema.parse(JSON.parse(String(init?.body)));
            requests.push(body.subjects.map(subject => subject.kind === 'account' ? subject : { kind: subject.kind }));
            return Response.json({ v: 1, principals: body.subjects.some(subject =>
                subject.kind === 'account' && subject.accountId === other) ? [{ kind: 'account', accountId: other,
                name: 'Morgan Lee', firstName: null, lastName: null, username: null, avatarUrl: null }] : [] });
        });
        seedArtifacts(Object.fromEntries(notices.map(notice => [notice.id, notice])));
        const screen = await renderModel(<MountedInboxContent />);
        try {
            const row = () => model!.items.find(item => item.focus.id === notices[0]!.id);
            await vi.waitFor(() => expect(row()?.sourceLabel).toContain(t('reviewWalkthrough.detail.requestedFromYou')));
            expect(row()?.sourceLabel).not.toContain(t('detailPages.approval.contextTitle'));
            if (includeOther) {
                await vi.waitFor(() => expect(model!.items.find(item => item.focus.id === notices[1]!.id)?.sourceLabel)
                    .toContain('Requested by Morgan Lee'));
            }
            console.info('[review-inbox-principal-cost]', { includeOther, requests });
            expect(requests).toEqual(includeOther ? [[{ kind: 'account', accountId: other }]] : []);
        } finally { await screen.unmount(); }
    });

    it('snoozes Review attention through reload and wake while Session Later and recipient isolation survive a typed unavailable Review', async () => {
        listRuns.mockResolvedValue(page([]));
        const review = { reviewId: 'review-later', subjectKind: 'comparison', projectSourceId: null,
            workflowId: null, sourceKind: 'direct', state: 'completed', currentRoundOrdinal: 2,
            startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2, counts: { total: 1, needsDecision: 0 } };
        const needsYou = { reviewId: review.reviewId, roundOrdinal: 2, reason: 'review_needs_you', needsYou: true,
            requestedVerdict: true, pendingDecisions: false, canSubmitVerdict: true };
        const requestedBy = { actorKind: 'person', accountId: 'd71dfd69-e2d9-4f92-8453-d4fd74f8f2b1' } as const;
        let reviewAvailable = true;
        reviewReadBoundary.request.mockImplementation(async (path: string) => {
            if (path === '/v1/session-access/principals/resolve') return Response.json({
                v: 1, principals: [{ kind: 'account', accountId: requestedBy.accountId, name: 'Morgan Lee',
                    firstName: null, lastName: null, username: null, avatarUrl: null }],
            });
            if (path === '/v1/reviews/list') return Response.json({ items: [{ ...review, needsYou }], cursor: null });
            if (path === '/v1/reviews/get') return reviewAvailable
                ? Response.json({ review, human: { reviewId: review.reviewId, roundOrdinal: 2, requests: [], verdicts: [], needsYou } })
                : Response.json({ error: 'review_not_found' }, { status: 404 });
            throw new Error(`Unexpected Review HTTP read ${path}`);
        });
        artifactStore.replaceStoredRow({ id: review.reviewId, ownerAccountId: 'account-a', access: 'owner',
            publicAudience: 'none', encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 2,
            header: encodePlainArtifactStoredContent({ kind: 'review.v1', v: 1, reviewId: review.reviewId,
                title: 'Review from its source', requestedBy }),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, rounds: [] }) }) });
        const instance = { v: 1, instance: { source: REVIEW_TRIAGE_SOURCE_V1,
            sourceInstanceId: 'f2494c84-85b6-4c0c-a99a-9a36765ed07e' },
            binding: { purpose: 'reviews', source: 'accountData' }, localInstanceKey: 'reviews',
            configuration: { v: 1, token: 'happier-reviews-v1' } };
        const executeHostAction = createFrontDoorActionExecute();
        const source = await createPluginTestkit({ manifest: TRIAGE_PLUGIN.manifest, module: TRIAGE_PLUGIN,
            services: { actions: {
                // The plugin host facade retains its canonical typed failure projection; only HTTP facts are substituted.
                execute: async (actionId: ActionId, input: unknown, options?: { signal?: AbortSignal }) => {
                    const result = await executeHostAction(actionId, input, { surface: 'ui', signal: options?.signal });
                    if (!result.ok) throw createPluginSurfaceActionFailureError(projectPluginActionFailure({
                        code: result.errorCode, message: result.error, failureCause: result.failureCause,
                        requestId: result.requestId, effectAttempted: result.effectAttempted,
                    }));
                    return result.result;
                },
            } as unknown as import('@happier-dev/plugin-sdk').PluginServices['actions'] } });
        let attention: ReturnType<typeof TriageReadAttentionResultV1Schema.parse>;
        try {
            attention = TriageReadAttentionResultV1Schema.parse(await source.invokeAction('internal/reviews/read-attention-v1', {
                v: 1, instance,
            }));
            const selected = { v: 1, instance, localRef: { kindId: 'review', collisionScope: 'reviews', entryId: review.reviewId } };
            expect(TriageGetResultV1Schema.parse(await source.invokeAction('internal/reviews/get-v1', selected)))
                .toMatchObject({ kind: 'present', snapshot: { title: 'Review from its source' } });
            reviewAvailable = false;
            await expect(source.invokeAction('internal/reviews/get-v1', selected)).rejects.toMatchObject({ code: 'review_not_found' });
        } finally { await source.dispose(); }
        expect(attention.kind).toBe('page');
        if (attention.kind !== 'page') throw new Error('Expected Review attention');
        const notice = attention.items[0]!;
        expect(notice).toMatchObject({ localRef: { entryId: 'review-later' }, type: 'decision', resolved: false,
            reviewAttention: { requestedVerdict: true, subjectKind: 'comparison', requestedBy } });
        // Notification persistence is the process boundary. Keep the real source's output and route.
        const artifact = createAccountNoticeArtifactFixture({ header: { title: notice.title, type: notice.type,
            resolved: notice.resolved, reviewAttention: notice.reviewAttention,
            source: { kind: 'plugin', pluginId: REVIEW_TRIAGE_SOURCE_V1.pluginId, itemId: 'review-later-notice' },
            page: { pageId: TRIAGE_APP_PAGE_LOCAL_ID_V1, subPath: reviewTriageRouteV1(notice.localRef.entryId) },
        } });
        const other = createAccountNoticeArtifactFixture({ id: 'other-recipient', ownerAccountId: 'account-b', header: { type: 'decision' } });
        seedArtifacts({ [artifact.id]: artifact, [other.id]: other });
        const otherStored = structuredClone(artifactStore.read(other.id));
        const serverId = appliedSnapshot().serverId;
        const session = createSessionFixture({ id: 'session-later', serverId, active: false });
        storage.setState({ sessions: { [session.id]: session },
            sessionListRowsByServerId: { [serverId]: { [session.id]: createSessionListRenderableSessionFixture(session) } },
            ordinarySessionListMembershipByServerId: { [serverId]: [session.id] } });
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        let screen = await renderModel(<MountedInboxContent />);
        const remindAt = Date.now() + 3_600_000;
        try {
            expect(model!.sessionCandidates.some(candidate => candidate.sessionId === session.id)).toBe(true);
            await act(async () => { await model!.setReminder(session, remindAt); });
            expect(storage.getState().sessionOrganizationAttentionStandingsBySessionKey[buildSessionOrganizationSessionKey(serverId, session.id)])
                .toMatchObject({ sessionId: session.id, remindAt });
            expect(model!.workGroups.flatMap(group => group.items)).toEqual(expect.arrayContaining([
                expect.objectContaining({ kind: 'snoozed', session: expect.objectContaining({ id: session.id }), remindAt }),
            ]));
            expect(await readInbox()).toMatchObject({ ok: true, result: { groups: [{ items: [
                { kind: 'snoozed', sessionId: session.id, remindAt },
            ] }] } });
            const row = model!.items.find(item => item.focus.id === artifact.id)!;
            expect(row.sourceLabel).toContain('Requested by Morgan Lee');
            expect(screen.getTextContent()).toContain('Requested by Morgan Lee');
            const reminder = screen.findAllByType(InboxDismissRowMenu)
                .find(node => node.props.testID === `inbox.item.${row.key}.dismiss`)!.props.reminder;
            expect(reminder.entry.header.page).toEqual(artifact.header!.page);
            await act(async () => { await reminder.onSetReminder(remindAt); });
            expect(model!.items.find(item => item.focus.id === artifact.id)).toMatchObject({ view: 'updates', remindAt });
            expect(decodePlainArtifactStoredContent(artifactStore.read(artifact.id)!.header)).toMatchObject({ remindAt });
            expect(decodePlainArtifactStoredContent(artifactStore.read(other.id)!.header)).not.toHaveProperty('remindAt');
            expect(artifactStore.read(other.id)).toEqual(otherStored);
            await act(async () => { await model!.setReminder(session, null); });
            expect(storage.getState().sessionOrganizationAttentionStandingsBySessionKey[buildSessionOrganizationSessionKey(serverId, session.id)])
                .toBeUndefined();
            expect(model!.workGroups.flatMap(group => group.items).filter(item => item.kind === 'snoozed')).toEqual([]);
            expect(model!.sessionCandidates.some(candidate => candidate.sessionId === session.id)).toBe(true);
            const rescheduledAt = remindAt + 3_600_000;
            await act(async () => { await model!.setAccountNoticeReminder(model!.accountNotices[0]!, rescheduledAt); });
            expect(model!.items.find(item => item.focus.id === artifact.id)).toMatchObject({ view: 'updates', remindAt: rescheduledAt });
            expect(decodePlainArtifactStoredContent(artifactStore.read(artifact.id)!.header)).toMatchObject({ remindAt: rescheduledAt });
            await screen.unmount();
            await act(async () => {
                // Drop the admitted in-memory projection, keeping only the Home's stored bytes.
                storage.getState().applyArtifacts([], storage.getState().artifacts, 'inboxOpen');
                const { sync } = await import('@/sync/sync');
                await sync.fetchArtifactsList({ selection: 'inboxOpen' });
            });
            screen = await renderModel(<MountedInboxContent />);
            const reviewItems = () => model!.items.filter(item => item.focus.id === artifact.id);
            expect(reviewItems()).toHaveLength(1);
            expect(reviewItems()[0]).toMatchObject({ key: row.key, view: 'updates', remindAt: rescheduledAt });
            await act(async () => { await vi.advanceTimersByTimeAsync(rescheduledAt - Date.now() - 1); });
            expect(reviewItems()).toHaveLength(1);
            expect(reviewItems()[0]?.view).toBe('updates');
            await act(async () => { await vi.advanceTimersByTimeAsync(1); });
            expect(reviewItems()).toHaveLength(1);
            expect(reviewItems()[0]).toMatchObject({ key: row.key, view: 'needs_you' });
            await act(async () => { await model!.setAccountNoticeReminder(model!.accountNotices[0]!, null); });
            expect(model!.items.find(item => item.focus.id === artifact.id)).toMatchObject({ view: 'needs_you' });
            expect(decodePlainArtifactStoredContent(artifactStore.read(artifact.id)!.header)).not.toHaveProperty('remindAt');
            expect(artifactStore.read(other.id)).toEqual(otherStored);
        } finally { await screen.unmount(); vi.useRealTimers(); }
    });

    it('does not settle a reopened failure from a stale recovered row', async () => {
        listRuns.mockResolvedValue(page([]));
        const artifact = createServiceHealthNoticeArtifactFixture(appliedSnapshot().serverId,
            { header: { healthPhase: 'recovered' } });
        seedArtifacts({ [artifact.id]: artifact });
        const screen = await renderModel();
        try {
            const stale = model!.accountNotices[0]!;
            const reopened = createServiceHealthNoticeArtifactFixture(appliedSnapshot().serverId,
                { headerVersion: artifact.headerVersion + 1, bodyVersion: artifact.bodyVersion! + 1 });
            artifactStore.replaceStoredRow(createPlainArtifactHttpFixture(reopened, 'account-a'));
            await expect(model!.dismissAccountNotice(stale)).rejects.toMatchObject({
                ok: false, errorCode: 'usage_notice_changed',
            });
            await expect(model!.setAccountNoticeReminder(stale, Date.now() + 3_600_000)).rejects.toMatchObject({
                ok: false, errorCode: 'usage_notice_changed',
            });
            expect(JSON.parse(artifactStore.readPlainBody(artifact.id)!)).toMatchObject({ healthPhase: 'open', resolved: false });
            expect(artifactStore.read(artifact.id)).toMatchObject({ headerVersion: reopened.headerVersion, bodyVersion: reopened.bodyVersion });
        } finally { await screen.unmount(); }
    });

    it('uses the selected retained workflow row after it leaves attention, never a missing row', async () => {
        const serverId = appliedSnapshot().serverId;
        const summary = createWorkflowRunSummaryFixture({ id: 'selected-run', state: 'waiting_for_review',
            attentionRequired: true, invocationAttentionRequired: true });
        storage.getState().upsertWorkflowRuns([workflowRunRowFromSummary(summary, null)]);
        const focus: InboxItemFocus = { kind: 'workflow_run', id: summary.id, serverId };
        const hook = await renderHook(() => useInboxItemResolved(focus,
            { sessionCandidates: [], accountNotices: [], isDataReady: true }));
        expect(hook.getCurrent()).toBe(false);
        await act(async () => storage.getState().upsertWorkflowRuns([workflowRunRowFromSummary({ ...summary, revision: summary.revision + 1,
            state: 'running', attentionRequired: false, invocationAttentionRequired: false }, null)]));
        expect(hook.getCurrent()).toBe(true);
        await act(async () => storage.getState().removeWorkflowRun(summary.id));
        expect(hook.getCurrent()).toBe(false);
    });

    it('uses the Session Activity owner after an answer and keeps missing or unreadable Sessions unknown', async () => {
        const serverId = appliedSnapshot().serverId;
        const viewer = createSessionViewerFixture({ relevance: { relevant: true, reasons: ['followed_by_me'] },
            attention: { needsAttention: true, presentation: 'full', primary: 'user_action_required', reasons: ['user_action_required'] } });
        const session = createSessionFixture({ id: 'selected-session', serverId, viewer, active: true,
            pendingUserActionRequestCount: 1, pendingRequestObservedAt: Date.now() });
        const focus: InboxItemFocus = { kind: 'session', id: session.id, serverId };
        const input: Parameters<typeof useInboxItemResolved>[1] = { sessionCandidates: [buildSessionActivityAttention({ session })], accountNotices: [], isDataReady: true };
        const hook = await renderHook((value: typeof input) => useInboxItemResolved(focus, value), { initialProps: input });
        expect(hook.getCurrent()).toBe(false);
        expect(await hook.rerender({ ...input, sessionCandidates: [] })).toBe(false);
        const answered = { ...session, pendingUserActionRequestCount: 0,
            viewer: createSessionViewerFixture({ relevance: viewer.relevance }) };
        expect(await hook.rerender({ ...input, sessionCandidates: [buildSessionActivityAttention({ session: answered })] })).toBe(true);
        const locked = createSessionFixture({ ...answered, encryptionMode: 'e2ee', encryptedContentAvailability: 'encrypted_content_unavailable' });
        expect(await hook.rerender({ ...input, sessionCandidates: [buildSessionActivityAttention({ session: locked })] })).toBe(false);
    });

    it('uses the Activity sources exact-Home scope for an answered Session on a non-active Home', async () => {
        const serverId = 'other-home';
        const session = createSessionFixture({ id: 'other-home-session', serverId,
            viewer: createSessionViewerFixture({ relevance: { relevant: true, reasons: ['followed_by_me'] } }) });
        const focus: InboxItemFocus = { kind: 'session', id: session.id, serverId };
        const input = { sessionCandidates: [buildSessionActivityAttention({ session })], accountNotices: [], isDataReady: true,
            sessionScopes: new Map([[serverId, { serverId, accountId: 'other-home-account' }]]) };
        const hook = await renderHook((value: typeof input) => useInboxItemResolved(focus, value), { initialProps: input });
        expect(hook.getCurrent()).toBe(true);
        expect(await hook.rerender({ ...input, sessionScopes: new Map() })).toBe(false);
    });

    it('lists and groups header-only Asks from header facts without reading any approval body', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const origin = { v: 1, authority: 'present_user', surface: 'ui', caller: { kind: 'host' },
            serverId, accountId: 'account-a', machineId: 'controller-a', target: { kind: 'machine', machineId: 'controller-a' },
            actionId: 'machines.managed.delete', requestId: 'delete-request' } as const;
        const deleteArgs = { homeId: serverId, managedId: 'managed-a', when: 'now', expectedRevision: 3,
            intent: 'delete', reviewedDependencies: true };
        const deleteRequest = ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'cli' }, requestedSurface: 'ui',
            actionId: 'machines.managed.delete',
            actionArgs: deleteArgs,
            summary: 'Delete managed machine', executionOriginV1: origin,
        });
        // An Automation Run's Ask groups under its Automation; the origin travels in the header.
        const automationRequest = ApprovalRequestV2Schema.parse({ ...deleteRequest, summary: 'Delete for automation',
            actionArgs: { ...deleteArgs, managedId: 'managed-b' },
            executionOriginV1: { ...origin, authority: 'account_automation', requestId: 'automation-request', runId: 'automation-run-1',
                caller: { kind: 'automationRun', runId: 'automation-run-1', automationId: 'automation-1', cause: { kind: 'manual', invokedAt: 1 } } } });
        const row = (id: string, request: typeof deleteRequest, at: number): DecryptedArtifact => {
            const header = buildApprovalRequestArtifactHeaderV1(request);
            return { id, isDecrypted: true, title: request.summary, header, body: undefined, headerVersion: 1, seq: at, createdAt: at, updatedAt: at };
        };
        const plain = row('delete-ask', deleteRequest, 1);
        const automation = row('automation-ask', automationRequest, 2);
        seedArtifacts({ [plain.id]: plain, [automation.id]: automation });
        const screen = await renderModel();
        await expect.poll(() => model?.openApprovals.map(artifact => artifact.id).sort()).toEqual(['automation-ask', 'delete-ask']);
        await expect.poll(() => model?.workGroups.map(group => [group.key, group.items.map(item => item.key)])).toEqual([
            [`automation:${serverId}:automation-1`, ['approval:automation-ask']],
            ['other', ['approval:delete-ask']],
        ]);
        expect(model?.items.filter(item => item.source.kind === 'approval')).toHaveLength(2);
        const bodyReads = artifactReadBoundary.request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
            .filter((input: { projection?: string }) => input.projection !== 'headers');
        expect(bodyReads).toEqual([]);
        await screen.unmount();

        // A mounted approval row reads its own body, through the same exact read owner.
        const requests = new Map([[plain.id, deleteRequest], [automation.id, automationRequest]]);
        artifactReadBoundary.request.mockImplementation(async (_path: string, init?: RequestInit) => {
            const input: unknown = JSON.parse(String(init?.body));
            return createArtifactReadBatchHttpResponse(input, (artifactId: string) => {
                const request = requests.get(artifactId)!;
                const header = buildApprovalRequestArtifactHeaderV1(request);
                return { artifactId, ok: true, recipientCensus: null, artifact: {
                    id: artifactId, kind: deriveArtifactCoarseKindV1(header), ownerAccountId: 'account-a', access: 'owner', encryptionMode: 'plain',
                    publicAudience: 'none', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                    header: encodePlainArtifactStoredContent(header),
                    body: encodePlainArtifactStoredContent({ body: JSON.stringify(request) }),
                    headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
                } };
            });
        });
        const inboxPage = await renderModel(<MountedInboxContent />);
        await expect.poll(() => artifactReadBoundary.request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
            .filter((input: { projection?: string }) => input.projection !== 'headers')
            .flatMap((input: { artifactIds: string[] }) => input.artifactIds).sort()).toEqual(['automation-ask', 'delete-ask']);
        await inboxPage.unmount();
    });

    it('names plugin notices from the existing Account-scoped package projection and withdraws unavailable names', async () => {
        listRuns.mockResolvedValue(page([]));
        const notice = createAccountNoticeArtifactFixture({ header: { body: 'Review the change' } });
        seedArtifacts({ [notice.id]: notice });
        const value: AppShellPluginUiProjectionValue = {
            pluginUiProjection: { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { 'acme.review': {
                id: 'acme.review', displayName: 'Acme Review', version: '1.0.0', enabled: true,
                source: { kind: 'bundled', locator: '@acme/review' },
            } } }, pluginBrowserProjection: null, phase: 'current', interactionEnabled: true, machineId: null,
            serverId: appliedSnapshot().serverId, platform: 'web', accountLifetime: captureActiveServerAccountScopeLifetime(),
            reloadConnectedAccountProjection: () => {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables: () => {},
        };
        const render = (next: AppShellPluginUiProjectionValue) => <AppShellPluginUiProjectionValueProvider value={next}>
            <InboxModelProvider><Probe /></InboxModelProvider>
        </AppShellPluginUiProjectionValueProvider>;
        const screen = await renderScreen(render(value));
        expect(model!.items[0]).toMatchObject({ source: { displayName: 'Acme Review' }, author: null, excerpt: 'Review the change' });
        await screen.update(render({ ...value, accountLifetime: null }));
        expect(model!.items[0]?.source.displayName).toBeNull();
        await screen.unmount();
    });

    it('projects only current Account-owned readable open usage notices without creating Sessions', async () => {
        listRuns.mockResolvedValue(page([]));
        const notice = usageNoticeFixture;
        const owned = createUsageNoticeArtifactFixture();
        const rows: DecryptedArtifact[] = [owned,
            { ...owned, id: 'foreign', ownerAccountId: 'account-b' },
            { ...owned, id: 'shared', ownerAccountId: 'account-b', access: 'view' },
            { ...owned, id: 'published', publicAudience: 'retained' },
            { ...owned, id: 'unknown-audience', publicAudience: 'unknown' },
            createUsageNoticeArtifactFixture({ id: 'dismissed', header: { ...owned.header!, status: 'dismissed' }, body: undefined }),
            createUsageNoticeArtifactFixture({ id: 'invalid', header: { ...owned.header!, notice: { ...notice, evidence: {} } }, body: undefined }),
            createUsageNoticeArtifactFixture({ id: 'body-mismatch', body: JSON.stringify({ v: 1, notice: { ...notice, issueFingerprint: 'other' } }) }),
            createUsageNoticeArtifactFixture({ id: 'header-only', body: undefined }),
            { ...owned, id: 'locked', isDecrypted: false, title: null, header: null,
                rawHeader: null, body: undefined, sessions: undefined, draft: undefined,
                storageMode: 'plain', availability: { kind: 'locked', reason: 'invalid_stored_content' } },
        ];
        seedArtifacts(Object.fromEntries(rows.map(row => [row.id, row])), [{
            id: 'locked', kind: 'other', kindHint: 'usage_notice.v1', ownerAccountId: 'account-a',
            access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
            header: 'unopenable-header', body: encodePlainArtifactStoredContent({ body: null }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
            headerVersion: 3, bodyVersion: 2, seq: 1, createdAt: 1_000, updatedAt: 2_000,
        }]);

        await renderModel();

        expect(model).toMatchObject({ openUsageNotices: [{ artifact: owned, header: owned.header }],
            hasPrimaryAttention: true, showCaughtUp: false });
        expect(model?.workGroups).toEqual([]);
        expect(storage.getState().sessions).toEqual({});
        // The admitted owned row remains readable; malformed/locked neighbors disclose incomplete coverage.
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'partial', refreshFailed: true,
            usageNoticeIds: ['notice-owned'] } });

        await act(async () => storage.getState().updateArtifact(createUsageNoticeArtifactFixture({ id: 'header-only' })));
        expect(model?.openUsageNotices.map(entry => entry.artifact.id)).toEqual(['notice-owned', 'header-only']);

        await act(async () => { storage.setState({ profileScope: {
            ...storage.getState().profileScope!, accountId: 'account-b',
        } }); });
        expect(model?.openUsageNotices).toEqual([]);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
        expect(readAccountNoticeArtifactHeader(rows[1]!, 'account-b')).not.toBeNull();
        expect(await readInbox('account-b')).toMatchObject({ ok: true, result: { status: 'unavailable' } });
    });

    it('reads started and recovered machine notices beside Connected notices through the same private Account artifact owner', async () => {
        listRuns.mockResolvedValue(page([]));
        const notice = { topic: 'resource_limit', kind: 'memory_pressure', phase: 'started', machineId: 'machine', at: 2000, since: 1000,
            workingSessionCount: 2, guardEnabled: false, evidence: { level: 'critical', sustainMs: 60000 } };
        const header = { v: 1, kind: 'usage_notice.v1', title: 'Machine notice', status: 'open', notice };
        const owned = createUsageNoticeArtifactFixture({ id: 'machine-notice', header, rawHeader: header, body: JSON.stringify({ v: 1, notice }) });
        const recovered = { ...notice, phase: 'recovered', at: 3000 };
        const recoveredHeader = { ...header, notice: recovered };
        const recovery = createUsageNoticeArtifactFixture({ id: 'machine-recovered', header: recoveredHeader, rawHeader: recoveredHeader, body: JSON.stringify({ v: 1, notice: recovered }) });
        const connected = createUsageNoticeArtifactFixture();
        seedArtifacts({ [owned.id]: owned, [recovery.id]: recovery, [connected.id]: connected,
            foreign: { ...owned, id: 'foreign', ownerAccountId: 'account-b' },
            shared: { ...owned, id: 'shared', ownerAccountId: 'account-b', access: 'view' },
            mismatch: { ...owned, id: 'mismatch', body: JSON.stringify({ v: 1, notice: recovered }) } });
        await renderModel();
        expect(model?.openUsageNotices.map(entry => entry.artifact.id)).toEqual(['machine-notice', 'machine-recovered', 'notice-owned']);
        expect(model?.openUsageNotices.map(entry => entry.header.notice)).toEqual([notice, recovered, usageNoticeFixture]);
        expect(model?.workGroups).toEqual([]);
        expect(storage.getState().sessions).toEqual({});
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'partial', refreshFailed: true,
            usageNoticeIds: ['machine-notice', 'machine-recovered', 'notice-owned'] } });
    });

    it('retries an initially unreadable Work window through the same Action and distinguishes proven empty work', async () => {
        listRuns.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(page([]));
        let workRead: SessionManagedWorkflowRunsState | null = null;
        const projection = projectWork({
            sessionId: 'session-1', reportSessions: [], agentEntries: [], workflowHeadlineRuns: [], managedRuns: [],
            ownTriggerRunIds: new Set(), describeAgentStatus: (entry) => entry.status,
            describeProgress: ({ completed, total }) => `${completed} of ${total}`,
        });
        function WorkProbe() {
            workRead = useSessionManagedWorkflowRuns({ sessionId: 'session-1', serverId: appliedSnapshot().serverId });
            return null;
        }
        function currentRead(): SessionManagedWorkflowRunsState | null { return workRead; }
        await renderScreen(<WorkProbe />);
        await act(async () => {});
        const read = () => resolveWorkReadPresentation({ projection, managedRuns: workRead, transcriptLoaded: true });
        expect(read()).toEqual({ nothingYet: false, holdWorkingPlace: false, managedUnavailable: true });
        await act(async () => { currentRead()?.retry(); });
        expect(read()).toEqual({ nothingYet: true, holdWorkingPlace: false, managedUnavailable: false });
    });

    it('reads event catalogs only while an Inbox view consumes plugin event titles', async () => {
        listRuns.mockResolvedValue(page([]));
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const {
            buildDeferredDaemonProjectionSections, DaemonContributionRegistryProjectionDescribeRequestSchema,
            DaemonContributionRegistryProjectionDescribeResponseSchema,
        } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
        const serverId = appliedSnapshot().serverId;
        const machineIds = ['inbox-event-machine-a', 'inbox-event-machine-b'];
        await publishMachineInventoryForTest({ serverId, accountId: 'account-a' }, machineIds.map(id => createMachineFixture({
            id, activeAt: Date.now(), active: true, storageMode: 'plain', daemonStateVersion: 1,
            daemonState: { status: 'running', contributionRegistryProjectionRevision: 0 },
        })));
        const triggerId = AutomationTriggerIdSchema.parse('73dbecb1-6b80-4a7f-8047-7ee6cb1219aa');
        const runs = machineIds.map(id => createAutomationRunFixture({
            id: 'run:' + id, state: 'failed', claimedByMachineId: id, triggerId,
            cause: {
                kind: 'trigger', triggerKind: 'pluginEvent', triggerId, triggerRevision: 0,
                occurrenceKey: AutomationOccurrenceKeyV1Schema.parse('0IOh28L_w40UwLLSnTFvsxJ3cCYhzcMw5wtLlTiupfs'), occurredAt: 1,
                evidence: { eventRef: { pluginId: 'happier.database', localId: 'finding-observed' },
                    sourceSelectorId: AutomationSourceSelectorIdV1Schema.parse('23024dc0-4df5-4618-88ae-83547a17f7ff') },
            },
        }));
        automationBoundary.request.mockImplementation(async () => Response.json({ runs, nextCursor: null }));
        const projections = new Map(machineIds.map((machineId, index) => {
            const pluginId = 'happier.database';
            const localId = 'finding-observed';
            const projection = buildDeferredDaemonProjectionSections(DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
                protocolVersion: 1, projectionDigest: String(index + 1).repeat(64), projection: {
                    v: 2, generation: 1, installedPackagesById: {}, agentsById: {}, actionsById: {},
                    resourcesById: {}, settingsById: {}, familiesById: {}, diagnostics: [],
                },
                automationEligibleEvents: [{
                    event: { id: `${pluginId}/${localId}`, identity: { pluginId, localId }, occurrenceId: 'occurrence-a',
                        sourceCustody: { kind: 'development', registeredRootId: 'catalog-root' },
                        title: `Finding observed on ${machineId}`, description: null,
                        automation: { v: 1, eligible: true, subjectKinds: ['environment'],
                            source: { sourceContractVersion: 1, supportedObservationTransports: ['checkpointedPull'],
                                sourceConfigSchema: { type: 'object' }, setupActionRef: { pluginId, localId: 'setup' } } } },
                    setupAction: { id: `${pluginId}/setup`, identity: { pluginId, localId: 'setup' }, occurrenceId: 'occurrence-a',
                        title: 'Set up findings', description: null, inputSchema: { type: 'object' }, inputHints: null },
                }],
            }));
            return [machineId, projection] as const;
        }));
        const manifests: string[] = [];
        const eventReads: string[] = [];
        resourceBoundary.request.mockImplementation(async ({ machineId, method, payload }) => {
            if (method !== RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
                throw new Error('Unexpected daemon method: ' + method);
            }
            const projection = projections.get(machineId);
            if (!projection) throw new Error('Unexpected Machine: ' + machineId);
            const describe = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(payload);
            const sectionRead = describe.selection === undefined ? describe.sectionRead : undefined;
            if (!sectionRead) {
                manifests.push(machineId);
                return projection.manifest;
            }
            if (sectionRead.digest === projection.manifest.sections.automationEligibleEvents) eventReads.push(machineId);
            return projection.read(sectionRead.digest, sectionRead.offset, sectionRead.includeDigests);
        });
        const projectionOwner = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
        const loadProjection = vi.spyOn(projectionOwner, 'loadDaemonMergedProjectionCacheEntry');
        try {
            const screen = await renderScreen(<InboxModelProvider><Probe /></InboxModelProvider>);
            await vi.waitFor(() => expect(model?.automationAttentionItems).toHaveLength(2));
            await act(async () => {});
            expect([...manifests].sort()).toEqual(machineIds);
            expect(loadProjection.mock.calls.flatMap(([input]) =>
                input.sections !== 'complete' && input.sections?.includes('automationEligibleEvents') ? [input.machineId] : [],
            )).toEqual([]);
            expect(eventReads).toEqual([]);

            await screen.update(<InboxModelProvider readAutomationEventTitles><Probe /></InboxModelProvider>);
            await vi.waitFor(() => expect([...eventReads].sort()).toEqual(machineIds));
            expect([...manifests].sort()).toEqual(machineIds);
        } finally {
            loadProjection.mockRestore();
        }
    });

    it('exposes a pre-session Automation failure with its exact Run route and removes it on the Account wake', async () => {
        listRuns.mockResolvedValue(page([]));
        const automation = createAutomationDefinitionSummary(AutomationDefinitionListItemSchema.parse({
            id: 'automation-1', name: 'Nightly dependency check', description: null, enabled: true, targetType: 'newSession',
            existingSessionId: null, templateVersion: 1, lastRunAt: null, createdAt: 1, updatedAt: 1, assignments: [], triggers: [],
        }));
        storage.setState({ automations: { [automation.id]: automation } });
        const run = createAutomationRunFixture({ id: 'pre-session', state: 'failed', errorCode: 'machine_unavailable' });
        let needsAttention = true;
        // HTTP reports the same current window until its producer changes;
        // mounting another real consumer must not consume a one-shot fixture.
        automationBoundary.request.mockImplementation(async () => Response.json({ runs: needsAttention ? [run] : [], nextCursor: null }));
        const opened = vi.fn();
        const renders = vi.fn();
        const screen = await renderModel(<><BriefRows onOpen={opened} /><CountInboxRenders onRender={renders} /></>);
        expect(model?.automationAttentionItems).toEqual([expect.objectContaining({
            key: 'automation-run:pre-session', title: automation.name, run: expect.objectContaining({ producedSessionId: null }),
            route: expect.stringMatching(/^\/workflows\/runs\/pre-session\?target=occurrence&automationId=automation-1&serverId=/),
        })]);
        expect(model?.hasPrimaryAttention).toBe(true);
        expect(screen.findAllByType(Item).map(item => item.props.title)).toEqual([automation.name]);
        const projectItems = vi.spyOn(inboxItemProjection, 'buildInboxItems');
        const automationItems = model!.automationAttentionItems;
        renders.mockClear();
        await act(async () => { storage.setState(state => ({ automations: { ...state.automations,
            unrelated: { ...automation, id: 'unrelated', name: 'Unrelated automation' },
        } })); });
        expect(model!.automationAttentionItems).toBe(automationItems);
        expect(projectItems).not.toHaveBeenCalled();
        expect(renders).not.toHaveBeenCalled();
        projectItems.mockRestore();
        await screen.pressByTestIdAsync('voice-brief.item.automation-run:pre-session');
        expect(opened.mock.lastCall?.[0].destination).toEqual({ kind: 'automation', route: model?.automationAttentionItems[0]?.route });
        await act(async () => { storage.setState({ automations: { [automation.id]: { ...automation, name: 'Morning dependency check' } } }); });
        expect(model?.automationAttentionItems[0]).toMatchObject({ title: 'Morning dependency check' });
        expect(screen.findAllByType(Item).map(item => item.props.title)).toEqual(['Morning dependency check']);
        needsAttention = false;
        await act(async () => { publishHomeAccountChange(appliedSnapshot().serverId, ['automation:automation-1']); });
        expect(model?.automationAttentionItems).toEqual([]);
        expect(screen.findAllByType(Item)).toEqual([]);
        expect(model?.showCaughtUp).toBe(true);
    });

    it('names a failed trigger-set Run by what its Workflow runs, never by the storage label', async () => {
        listRuns.mockResolvedValue(page([]));
        const { AutomationDefinitionDetailSchema } = await import('@happier-dev/protocol/automations/automationApiV3');
        const { AutomationStoredWorkflowDefinitionRecipeV2Schema } = await import('@happier-dev/protocol/automations/automationWorkflowRecipeV2');
        const { WORKFLOW_TRIGGER_SET_STORAGE_NAME } = await import('@happier-dev/protocol/workflows/workflowStepLabel');
        const { createWorkflowDefinitionFixture } = await import('@/dev/testkit/fixtures/workflowRunFixtures');
        const inlineDefinition = createWorkflowDefinitionFixture({ blocks: [{ kind: 'action', id: 'notify', actionId: 'notifications.notify_me',
            input: { message: { kind: 'literal', value: 'The nightly build finished' } } }] });
        const detail = AutomationDefinitionDetailSchema.parse({ id: 'automation-1', name: WORKFLOW_TRIGGER_SET_STORAGE_NAME,
            description: null, enabled: true, workflowDefinitionId: null, scopeSessionId: null, targetType: null, existingSessionId: null,
            templateVersion: 1, lastRunAt: null, createdAt: 1, updatedAt: 1,
            assignments: [{ machineId: 'm1', enabled: true, priority: 0, updatedAt: 1 }],
            executionRecipe: AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ v: 2, templateVersion: 1,
                workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' }, inlineDefinition } },
                triggerEvidence: null }),
            triggers: [{ id: 't1', revision: 1, enabled: true, createdAt: 1, updatedAt: 1, kind: 'schedule',
                triggerDefinitionEnvelope: null, nextRunAt: null,
                schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: null } }] });
        const { executionRecipe: _privateRecipe, triggers, ...listItem } = detail;
        const listRow = { ...listItem, triggers: triggers.map(({ triggerDefinitionEnvelope: _privateEnvelope, ...trigger }) => trigger) };
        const run = createAutomationRunFixture({ id: 'digest', state: 'failed', errorCode: 'target_unavailable' });
        automationBoundary.request.mockImplementation(async () => Response.json({ runs: [run], nextCursor: null }));
        automationBoundary.definition = (path, init) => path.endsWith('/query')
            ? Response.json({ automations: [JSON.parse(String(init?.body))?.details === true ? detail : listRow], nextCursor: null })
            : Response.json(detail);
        onTestFinished(() => { automationBoundary.definition = undefined; });
        storage.setState({ automations: { 'automation-1': createAutomationDefinitionSummary(AutomationDefinitionListItemSchema.parse(listRow)) } });
        await renderModel(null);
        await vi.waitFor(() => expect(model?.automationAttentionItems[0]?.title).toBe('Notify me'));
    });

    it('lists a followed Run once from its owner and clears it on settlement despite a retained notice copy', async () => {
        // Historical 0.3 writer output. Current Run attention must not inherit its independent lifetime.
        const content = { v: 1, type: 'update', resolved: false, source: { kind: 'host', topic: 'follow_update' },
            notice: { topic: 'follow_update', follow: { original: { source: { kind: 'workflow_run', runId: 'run-held' }, revision: 1 },
                event: { kind: 'update_posted' } } } };
        const header = { ...content, kind: 'account_notice.v1', title: 'Run updated', status: 'open' };
        const retiredNotice = createUsageNoticeArtifactFixture({ header, rawHeader: header, body: JSON.stringify(content) });
        seedArtifacts({ [retiredNotice.id]: retiredNotice });
        // HTTP reports the same attention window until the Run settles: the settlement change reads the
        // window and the changed Run, so one-shot fixtures would hand the second read an empty mock.
        let held = true;
        listRuns.mockImplementation(async () => page(held ? [createWorkflowRunSummaryFixture({ id: 'run-held', state: 'interrupted' })] : []));

        const screen = await renderModel();

        expect(model?.workGroups.map((group) => group.key)).toEqual(['run:run-held']);
        expect(model?.workGroups[0]?.items.map((item) => item.key)).toEqual(['run:run-held']);
        expect(model?.hasPrimaryAttention).toBe(true);
        expect(model?.items).toEqual([expect.objectContaining({ producer: 'live', source: {
            kind: 'workflow_run', id: 'run-held', serverId: appliedSnapshot().serverId, displayName: expect.any(String),
        } })]);
        // A positively retired notice settles admission without presenting or deleting its row.
        expect(model!.artifactSource.phase).toBe('current');
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready',
            isLoading: false, refreshFailed: false, items: [expect.objectContaining({
                source: expect.objectContaining({ kind: 'workflow_run', id: 'run-held' }),
            })] } });
        expect(await readInbox('different-account')).toMatchObject({ ok: true, result: { status: 'unavailable' } });

        held = false;
        await act(async () => {
            publishHomeAccountChange(appliedSnapshot().serverId, ['workflow-run:run-held']);
        });
        await act(async () => {});

        expect(model?.workGroups).toEqual([]);
        expect(model?.items).toEqual([]);
        expect(storage.getState().artifacts[retiredNotice.id]).toMatchObject(retiredNotice);
        await screen.unmount();
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
    });

    it('opens Board work membership without building Inbox rows and follows a real work change', async () => {
        const { createWorkBoardV1 } = await import('@happier-dev/protocol/boards/workBoardV1');
        const { BoardsInboxBoundary } = await import('@/components/boards/BoardsInboxBoundary');
        const { useBoardMembership } = await import('@/components/boards/model/useBoardContent');
        const { useInboxWorkMembershipWhen } = await import('./useInboxWorkProjection');
        // Instrument the real row producer; no internal behavior is replaced.
        const rows = vi.spyOn(await import('@/components/inbox/inboxItems'), 'buildInboxItems');
        const serverId = appliedSnapshot().serverId;
        const board = { ...createWorkBoardV1({ id: 'membership-only', name: 'Needs you' }),
            source: { picked: [], sections: ['needs_you'] as const } };
        const homes = { activeServerId: serverId, mountedServerIds: [serverId], isHomeMounted: (id: string) => id === serverId };
        let membership: ReturnType<typeof useBoardMembership> | undefined;
        function BoardProbe() { membership = useBoardMembership(board, homes); return null; }
        let membershipRenders = 0;
        function MembershipProbe() { useInboxWorkMembershipWhen(true); membershipRenders += 1; return null; }
        // FIN's reported selected workflow read contained 66 ids. Keep that real scale here.
        // The HTTP list is newest-first; a row-only refresh must not correct an invalid fixture order.
        let runs = Array.from({ length: 66 }, (_, index) => createWorkflowRunSummaryFixture({
            id: `ready-work-${index}`, state: 'interrupted',
            createdAt: new Date(Date.parse('2026-09-08T10:00:00.000Z') - index * 1_000).toISOString(),
        }));
        listRuns.mockImplementation(async () => page(runs));
        const screen = await renderScreen(<BoardsInboxBoundary boards={[board]}><BoardProbe /><MembershipProbe /></BoardsInboxBoundary>);
        try {
            await vi.waitFor(() => {
                expect(membership?.settled).toBe(true);
                expect(membership!.members.map(member => member.ref.qualifiedId.id)).toEqual(runs.map(run => run.id));
            });
            expect(rows.mock.results.reduce((count, result) => count + (result.type === 'return' ? result.value.length : 0), 0)).toBe(0);
            const admitted = membership!.members;
            membershipRenders = 0;
            for (let index = 0; index < 10; index++) {
                await act(async () => { storage.setState(state => ({ friends: { ...state.friends } })); });
            }
            expect(membership!.members).toBe(admitted);
            expect(membershipRenders).toBe(0);
            // A genuine row change without a membership change also keeps the selected identity.
            runs = runs.map(run => ({ ...run, revision: run.revision + 1,
                updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString() }));
            await act(async () => { publishHomeAccountChange(serverId, ['workflow-run:ready-work-0']); });
            await vi.waitFor(() => expect(Object.values(storage.getState().workflowRunsById)
                .find(row => row.id === 'ready-work-0')?.revision).toBe(runs[0]!.revision));
            expect(membershipRenders).toBe(0);
            runs = [createWorkflowRunSummaryFixture({ id: 'different-work', state: 'interrupted' })];
            // Replacing the complete window is a structural change, not a change to just ready-work-0.
            await act(async () => { publishHomeAccountChange(serverId); });
            await vi.waitFor(() => expect(membership!.members.map(member => member.ref.qualifiedId.id)).toEqual(['different-work']));
            expect(membershipRenders).toBeGreaterThan(0);
            expect(rows).not.toHaveBeenCalled();
            // Opening the Inbox still builds and presents the current work through the same owner.
            await screen.update(<InboxModelProvider><Probe /></InboxModelProvider>);
            await vi.waitFor(() => expect(model?.items.some(item => item.source?.id === 'different-work')).toBe(true));
            expect(rows.mock.results.some(result => result.type === 'return' && result.value.length > 0)).toBe(true);
        } finally { await screen.unmount(); rows.mockRestore(); }
    });

    it('keeps ready rows readable while notice bodies load, fail and recover without automatic re-polls', async () => {
        const { createWorkBoardV1} = await import('@happier-dev/protocol/boards/workBoardV1');
        const { useBoardMembership } = await import('@/components/boards/model/useBoardContent');
        const serverId = appliedSnapshot().serverId;
        const board = { ...createWorkBoardV1({ id: 'inbox-continuity', name: 'Needs you' }),
            source: { picked: [], sections: ['needs_you'] as const } };
        const homes = { activeServerId: serverId, mountedServerIds: [serverId], isHomeMounted: (id: string) => id === serverId };
        let membership: ReturnType<typeof useBoardMembership> | undefined;
        function BoardProbe() { membership = useBoardMembership(board, homes); return null; }
        listRuns.mockResolvedValue(page([createWorkflowRunSummaryFixture({ id: 'ready-work', state: 'interrupted' })]));
        const notice = createUsageNoticeArtifactFixture();
        seedArtifacts({ [notice.id]: notice });
        const screen = await renderModel(<BoardProbe />);
        await vi.waitFor(() => {
            expect(membership?.settled).toBe(true);
            expect(membership!.members.some(member => member.ref.qualifiedId.id === 'ready-work')).toBe(true);
        });
        const admitted = membership!.members;
        expect(admitted.some(member => member.ref.qualifiedId.id === 'ready-work')).toBe(true);
        const hydration = createDeferred<Response>();
        artifactReadBoundary.request.mockImplementation(() => hydration.promise);
        await act(async () => seedAdmittedArtifactRows([{ ...notice, body: undefined }], storage));
        await vi.waitFor(() => expect(model!.artifactSource.phase).toBe('loading'));
        expect(membership?.settled).toBe(true);
        expect(membership?.members).toBe(admitted);
        expect(membership?.complete).toBe(false);
        expect(model!.showCaughtUp).toBe(false);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'partial', isLoading: true,
            coverage: { sources: [{ source: 'notices', status: 'partial' }] },
            items: [expect.objectContaining({ source: expect.objectContaining({ kind: 'workflow_run', id: 'ready-work' }) })] } });

        await act(async () => hydration.resolve(Response.json({ error: 'content_unavailable' }, { status: 403 })));
        await vi.waitFor(() => expect(model!.artifactSource.phase).toBe('failed'));
        expect(membership?.settled).toBe(true);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'partial', isLoading: false, refreshFailed: true,
            coverage: { sources: [{ source: 'notices', status: 'partial', reason: 'content_unavailable' }] },
            items: [expect.objectContaining({ source: expect.objectContaining({ kind: 'workflow_run', id: 'ready-work' }) })] } });
        const reads = artifactReadBoundary.request.mock.calls.length;
        await act(async () => {});
        await readInbox();
        await readInbox();
        expect(artifactReadBoundary.request).toHaveBeenCalledTimes(reads);

        artifactReadBoundary.request.mockResolvedValue(null);
        await act(async () => model!.artifactSource.retry());
        await vi.waitFor(() => expect(model!.artifactSource.phase).toBe('current'));
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready', isLoading: false, refreshFailed: false } });
        expect(model!.openUsageNotices.map(entry => entry.artifact.id)).toEqual([notice.id]);
        await screen.unmount();
    });

    it('reads the mounted mixed-Home Inbox without filtering qualified rows or a missing lead', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const first = createSessionFixture({ id: 'child', serverId, manager: { sessionId: 'unknown-lead' } });
        const foreign = createSessionFixture({ id: 'foreign', serverId: 'other-home' });
        const remindAt = Date.now() + 60_000;
        storage.setState({ sessions: { child: first }, sessionOrganizationAttentionStandingsBySessionKey: {
            [buildSessionOrganizationSessionKey(serverId, first.id)]: { sessionId: first.id, standing: true, remindAt, updatedAt: 1 },
        } });
        await renderModel();
        expect(model?.workGroups[0]?.root).toEqual({ kind: 'lead', serverId, sessionId: 'unknown-lead', session: null });
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready', groups: [
            { key: `lead:${sessionAddressKey({ serverId, sessionId: 'unknown-lead' })}`, root: { kind: 'lead', serverId, sessionId: 'unknown-lead' },
                items: [{ kind: 'snoozed', serverId, sessionId: first.id, remindAt }] },
        ] } });
        await act(async () => { storage.setState({ sessions: { child: first, foreign },
            sessionOrganizationAttentionStandingsBySessionKey: {
                ...storage.getState().sessionOrganizationAttentionStandingsBySessionKey,
                [buildSessionOrganizationSessionKey('other-home', foreign.id)]: { sessionId: foreign.id, standing: true, remindAt, updatedAt: 1 },
            } }); });
        expect(model?.workGroups.flatMap(group => group.items)).toHaveLength(2);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'ready', groups: [
            { root: { kind: 'lead', sessionId: 'unknown-lead' },
                items: [{ kind: 'snoozed', serverId, sessionId: first.id, remindAt }] },
            { items: [{ kind: 'snoozed', serverId: 'other-home', sessionId: foreign.id, remindAt }] },
        ], items: expect.arrayContaining([
            expect.objectContaining({ source: expect.objectContaining({ serverId, id: first.id }),
                focus: expect.objectContaining({ serverId, id: first.id }) }),
            expect.objectContaining({ source: expect.objectContaining({ serverId: 'other-home', id: foreign.id }),
                focus: expect.objectContaining({ serverId: 'other-home', id: foreign.id }) }),
        ]) } });
        expect(await readInbox('different-account')).toMatchObject({ ok: true, result: { status: 'unavailable' } });
    });

    it('reads an admitted approval from another Home beside this Accounts notice without rebinding either row', async () => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Change name',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: 'other-home', actionId: 'account.name.set', requestId: 'other-home-approval' } });
        const approval: DecryptedArtifact = { id: 'other-home-approval', isDecrypted: true, title: request.summary,
            header: buildApprovalRequestArtifactHeaderV1(request), body: JSON.stringify(request),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const notice = createAccountNoticeArtifactFixture();
        seedArtifacts({ [approval.id]: approval, [notice.id]: notice });
        const screen = await renderModel();
        try {
            expect(model!.items).toHaveLength(2);
            const response = await readInbox();
            expect(response).toMatchObject({ ok: true, result: { status: 'ready', items: expect.arrayContaining([
                expect.objectContaining({ source: { kind: 'approval', id: approval.id, serverId: 'other-home', displayName: null },
                    focus: { kind: 'approval', id: approval.id, serverId: 'other-home' } }),
                expect.objectContaining({ source: expect.objectContaining({ id: notice.id, serverId }),
                    focus: { kind: 'notice', id: notice.id, serverId } }),
            ]) } });
            expect(JSON.stringify(response)).not.toContain('actionArgs');
            const lifetime = captureActiveServerAccountScopeLifetime()!;
            await act(async () => storage.setState({ profileScope: null }));
            expect(lifetime.isCurrent()).toBe(false);
            expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
        } finally { await screen.unmount(); }
    });

    it('preserves the attention refusal and stops before changing read state', async () => {
        listRuns.mockResolvedValue(page([]));
        await renderModel(<ModalProvider />);
        attentionConflict = true;
        const alert = vi.spyOn(Modal, 'alert');
        const session = createSessionFixture({ id: 'session-1', serverId: appliedSnapshot().serverId });
        await act(async () => { await model!.settle(session); });
        expect(executed).toEqual([{ actionId: 'session.attention.set', input: { sessionId: session.id, standing: false } }]);
        const buttons = alert.mock.calls.at(-1)?.[2];
        const details = buttons?.find(button => button.text === t('approvals.technicalDetails'));
        expect(details).toBeDefined();
        details!.onPress?.();
        expect(alert.mock.calls.at(-1)?.[1]).toContain('session_attention_changed');
        alert.mockRestore();
    });

    it.each(['row', 'keyboard'] as const)('settles through the one attention Action and the read-state Action, in that order (%s)', async surface => {
        listRuns.mockResolvedValue(page([]));
        const serverId = appliedSnapshot().serverId;
        const session = createSessionFixture({ id: 'session-1', serverId, active: false, seq: 3, latestReadyEventSeq: 3,
            viewer: createSessionViewerFixture({ readState: { state: 'tracking', lastViewedSessionSeq: 0, unreadSince: 1_000 },
                relevance: { relevant: true, reasons: ['owned_by_me'] },
                attention: { needsAttention: true, reasons: ['unread'], primary: 'unread', presentation: 'full' } }) });
        storage.setState({ sessions: { [session.id]: session }, ordinarySessionListMembershipByServerId: { [serverId]: [session.id] },
            sessionListRowsByServerId: { [serverId]: { [session.id]: buildSessionListRenderableFromSession(session) } } });
        await renderModel();

        await act(async () => {
            if (surface === 'row') await model!.settle(session);
            else {
                const row = model!.items.find(item => item.source.id === session.id)!;
                expect(await createInboxItemTriageActions(row, model!).settle!(row)).toBe(true);
            }
        });

        expect(executed).toEqual([
            { actionId: 'session.attention.set', input: { sessionId: 'session-1', standing: false } },
            { actionId: 'session.read_state.set', input: { sessionId: 'session-1', state: 'read' } },
        ]);
    });

    it('keeps an empty Inbox loading after core data is ready until the personal Session query answers', async () => {
        listRuns.mockResolvedValue(page([]));
        tryWriteServerEnabledBitInPlace(inboxHomeFeatures, 'sessions.filteredListing', true);
        primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features: inboxHomeFeatures } });
        const held = createDeferred<void>();
        const started = createDeferred<void>();
        readPersonalSessions = async () => {
            started.resolve();
            await held.promise;
            return Response.json({ sessions: [], hasNext: false, nextCursor: null,
                attentionHasNext: false, attentionNextCursor: null });
        };
        const tree = (enabled: boolean) => <ActivityPersonalSessionMembershipProvider enabled={enabled}>
            <InboxModelProvider><Probe /></InboxModelProvider>
        </ActivityPersonalSessionMembershipProvider>;
        try {
            const screen = await renderScreen(tree(false));
            await vi.waitFor(() => expect(model?.showCaughtUp).toBe(true));
            await screen.update(tree(true));
            await started.promise;
            await act(async () => storage.setState({ isDataReady: true }));
            expect(model?.isLoading).toBe(true);
            expect(model?.showCaughtUp).toBe(false);
        } finally {
            await act(async () => held.resolve());
        }
    });

    it.each([
        { reason: 'response', status: 503, answered: true, caughtUp: true },
        { reason: 'offline', status: null, answered: true, caughtUp: true },
        { reason: 'access_denied', status: 403, answered: true, caughtUp: false },
        { reason: 'unsupported', status: 501, answered: false, caughtUp: true },
        { reason: 'invalid_query', status: 400, answered: false, caughtUp: true },
        { reason: 'response', status: 503, answered: false, caughtUp: false },
        { reason: 'discovery_failed', status: null, answered: false, caughtUp: false },
        { reason: 'cold_offline', status: null, answered: false, caughtUp: false },
        { reason: 'secondary_offline', status: null, answered: true, caughtUp: true },
    ] as const)('reports first-answer readiness after $reason (previous answer: $answered)', async scenario => {
        const { useActivityPersonalSessionMembership } = await import('@/activity/source/activityPersonalSessionMembership');
        const { invalidateSessionListQueryHome } = await import('@/sync/domains/session/listing/sessionListQueryInvalidation');
        const serverId = appliedSnapshot().serverId;
        type HomeState = ReturnType<typeof useActivityPersonalSessionMembership>['statesByServerId'][string];
        let home: HomeState;
        let secondary: HomeState;
        let secondaryId: string | undefined;
        let cleanupSecondary: (() => Promise<void>) | undefined;
        let badge: InboxSummary;
        function Read(): React.ReactElement {
            const { statesByServerId } = useActivityPersonalSessionMembership();
            home = statesByServerId[serverId];
            if (secondaryId) secondary = statesByServerId[secondaryId];
            badge = useSharedInboxSummary();
            return <Probe />;
        }

        listRuns.mockResolvedValue(page([]));
        tryWriteServerEnabledBitInPlace(inboxHomeFeatures, 'sessions.filteredListing', true);
        const coldOffline = scenario.reason === 'cold_offline';
        const discover = coldOffline || scenario.reason === 'discovery_failed';
        const legacy = scenario.reason === 'unsupported' || scenario.reason === 'invalid_query';
        const featureStarted = createDeferred<void>();
        const featureAnswer = createDeferred<Response>();
        if (discover) {
            deleteServerFeaturesSnapshot({ serverId });
            readInboxFeatures = () => {
                featureStarted.resolve();
                return featureAnswer.promise;
            };
        } else {
            primeServerFeaturesSnapshot({ snapshot: { status: 'ready', features: inboxHomeFeatures } });
        }
        const answer = () => Response.json({ sessions: [], hasNext: false, nextCursor: null,
            attentionHasNext: false, attentionNextCursor: null });
        const refuse = () => Response.json(scenario.reason === 'unsupported' ? { code: 'operation_not_supported' } : {},
            { status: scenario.status ?? 503 });
        let respond = scenario.answered || discover ? answer : refuse;
        readPersonalSessions = async () => respond();
        if (legacy) {
            const { sync } = await import('@/sync/sync');
            await sync.refreshSessions();
            expect(storage.getState().concurrentSessionListCacheByServerId[serverId]?.listObservation?.lastSuccessAt).toEqual(expect.any(Number));
        }
        const socketStatus = storage.getState().socketStatus;
        try {
            if (scenario.reason === 'secondary_offline') {
                const { upsertServerProfileOnly } = await import('@/sync/domains/server/serverRuntime');
                const { removeServerProfile, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
                const { TokenStorage } = await import('@/auth/storage/tokenStorage');
                const other = await upsertServerProfileOnly({ serverUrl: 'http://inbox-offline-home.test', name: 'Other test Home' });
                secondaryId = resolveServerProfileScopeId(other);
                const token = `e30.${Buffer.from(JSON.stringify({ sub: 'account-b' })).toString('base64url')}.signature`;
                const credentials = await TokenStorage.setCredentialsForServerUrlWithRollback(other.serverUrl, { serverId: secondaryId }, { token });
                cleanupSecondary = async () => {
                    await credentials.rollback();
                    await removeServerProfile(other.id);
                };
                primeServerFeaturesSnapshot({ serverId: secondaryId, snapshot: { status: 'ready', features: inboxHomeFeatures } });
            }
            await renderScreen(<ActivityPersonalSessionMembershipProvider enabled>
                <InboxSummaryProvider><InboxModelProvider><Read /></InboxModelProvider></InboxSummaryProvider>
            </ActivityPersonalSessionMembershipProvider>);
            if (discover) {
                await featureStarted.promise;
                expect(home?.appliedQueryKey).toBeFalsy();
                expect(model?.isLoading).toBe(true);
                if (coldOffline) {
                    const { publishHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
                    const { SERVER_UNREACHABLE_ERROR_CODE } = await import('@/sync/runtime/connectivity/transientConnectivityErrors');
                    await act(async () => publishHomeAdmission(appliedSnapshot(), { kind: 'offline',
                        code: SERVER_UNREACHABLE_ERROR_CODE, retryable: true }));
                } else {
                    await act(async () => featureAnswer.resolve(Response.json({}, { status: 500 })));
                }
                await vi.waitFor(() => expect(model?.isLoading).toBe(false));
            }
            if (scenario.answered) {
                await vi.waitFor(() => expect(home?.appliedQueryKey).toBeTruthy());
                if (scenario.reason === 'secondary_offline') {
                    await vi.waitFor(() => expect(secondary?.phase).toBe('offline'));
                } else if (scenario.reason === 'offline') {
                    await act(async () => storage.setState({ socketStatus: 'disconnected' }));
                } else {
                    respond = refuse;
                    await act(async () => { await invalidateSessionListQueryHome(serverId); });
                }
            }
            if (!discover && scenario.reason !== 'secondary_offline') await vi.waitFor(() => {
                if (scenario.reason === 'offline') expect(home?.phase).toBe('offline');
                else expect(home?.failureReason).toBe(scenario.reason);
            });
            await vi.waitFor(() => expect(isArtifactInventoryReady(storage.getState(), 'inboxOpen')).toBe(true));
            expect(model?.isLoading).toBe(false);
            expect(model?.showCaughtUp).toBe(scenario.caughtUp);
            expect(badge!.needsYouCount).toBe(scenario.caughtUp ? 0 : null);
            if (!scenario.caughtUp) {
                expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });
                expect(model?.retrySessionList).toBeTypeOf('function');
                respond = answer;
                readInboxFeatures = undefined;
                await act(async () => { await model?.retrySessionList?.(); });
                if (coldOffline) await act(async () => featureAnswer.resolve(Response.json(inboxHomeFeatures)));
                await vi.waitFor(() => expect(model?.showCaughtUp).toBe(true));
                expect(badge!.needsYouCount).toBe(0);
            }
        } finally {
            featureAnswer.resolve(Response.json(inboxHomeFeatures));
            if (scenario.reason === 'offline') await act(async () => storage.setState({ socketStatus }));
            await act(async () => { await cleanupSecondary?.(); });
        }
    });

    it('does not claim caught up after an initial workflow failure, and retries into grouped attention', async () => {
        listRuns.mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce(page([createWorkflowRunSummaryFixture({ id: 'run-held', state: 'interrupted' })]));
        await renderModel();

        expect(model?.workflowAttention.phase).toBe('failed');
        expect(model?.isLoading).toBe(false);
        expect(model?.showCaughtUp).toBe(false);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'unavailable' } });

        await act(async () => { model?.workflowAttention.retry(); });
        expect(model?.workflowAttention.phase).toBe('loaded');
        expect(model?.workGroups.map((group) => group.key)).toEqual(['run:run-held']);
    });

    it('waits for the first workflow read rather than showing caught up', async () => {
        listRuns.mockImplementation(() => new Promise(() => {}));
        await renderModel();

        expect(model?.workflowAttention.phase).toBe('loading');
        expect(model?.isLoading).toBe(true);
        expect(model?.showCaughtUp).toBe(false);
        expect(await readInbox()).toMatchObject({ ok: true, result: { status: 'loading' } });
    });

    it('keeps known groups during a failed workflow refresh and recovers on retry', async () => {
        listRuns.mockResolvedValueOnce(page([createWorkflowRunSummaryFixture({ id: 'run-held', state: 'interrupted' })]))
            .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(page([]));
        await renderModel();
        const knownGroups = model?.workGroups;

        await act(async () => { model?.workflowAttention.retry(); });
        expect(model?.workflowAttention.refreshFailed).toBe(true);
        expect(model?.workGroups).toBe(knownGroups);
        expect(model?.showCaughtUp).toBe(false);

        await act(async () => { model?.workflowAttention.retry(); });
        expect(model?.workflowAttention.refreshFailed).toBe(false);
        expect(model?.showCaughtUp).toBe(true);
    });

    it('does not treat a failed refresh of a previously empty workflow list as caught up', async () => {
        listRuns.mockResolvedValueOnce(page([])).mockRejectedValueOnce(new Error('offline'));
        await renderModel();
        expect(model?.showCaughtUp).toBe(true);

        await act(async () => { model?.workflowAttention.retry(); });
        expect(model?.workflowAttention.refreshFailed).toBe(true);
        expect(model?.showCaughtUp).toBe(false);
    });

    it('snoozes with remindAt and clears it with null through the same Action', async () => {
        listRuns.mockResolvedValue(page([]));
        await renderModel();

        await act(async () => {
            await model?.setReminder(createSessionFixture({ id: 'session-1', serverId: appliedSnapshot().serverId }), 9_000);
            await model?.setReminder(createSessionFixture({ id: 'session-1', serverId: appliedSnapshot().serverId }), null);
        });

        expect(executed).toEqual([
            { actionId: 'session.attention.set', input: { sessionId: 'session-1', remindAt: 9_000, expectedAgentStateVersion: 1 } },
            { actionId: 'session.attention.set', input: { sessionId: 'session-1', remindAt: null } },
        ]);
    });
});
