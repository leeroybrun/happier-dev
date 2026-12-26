import { createCompactSessionListFetchBoundary, createSessionListSourceFixture, createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { SessionTurnsProjectionV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import * as React from 'react';
import { Conversation, TextConversation } from '@elevenlabs/client';
import { createElevenLabsVoiceProviderRuntime } from '../../../../../packages/plugins/elevenlabs/src/ui/voice/runtime';
import { createSdkHandleConnection } from '@/voice/runtime/connection/VoiceRealtimeConnection';
import {
  bindVoiceRuntimeAttemptBinding, createVoiceRuntimeAttemptBindingOwner,
  unbindVoiceRuntimeAttemptBindingIfOwned,
} from '@/voice/binding/voiceConversationBindingStore';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { ApprovalRequestSchema} from '@happier-dev/protocol/approvals/approvalRequestV1';
import { DEFAULT_SESSION_CAPABILITIES} from '@happier-dev/protocol/features/payload/capabilities/sessionCapabilities';
import { SessionCurrentProjectionRecordV1Schema } from '@happier-dev/protocol/sessions/listing/response';
import { PENDING_INPUT_PROTOCOL_VERSION_V4 } from '@happier-dev/protocol/clientCompatibility/primitives';
import { SessionMessageV1Schema, SessionMessagesPageV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { RawRecordSchema } from '@happier-dev/session-core/raw';
import { StrictSessionStoredMessageContentEnvelopeSchema } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';
import { SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec, SessionSendMessageInputSchema } from '@happier-dev/protocol/actions/actionSpecs';
import { actionSpecToActionDefinitionV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { buildProtectedSessionInputTextRecordV1, buildTrustedHostSessionInputAdmissionV1, readSessionMessageProvenanceV1, SessionMessageSendResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { PendingRequestedActionV1Schema } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { createDeferred, createSessionFixture, createSessionListRenderableSessionFixture, createSessionMessagesFixture, createSessionViewerFixture, createToolCallMessageFixture, renderHook, standardCleanup, waitForTestEvent } from '@/dev/testkit';
import type { Message } from '@happier-dev/session-core/messages';
import { createMachineFixture, createHydratedPlainMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture, createReadyMachineAgentInventoryFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createSocketIoBoundaryStub } from '@/dev/testkit/mocks/socketIo';
import { PLUGIN_UI_HOST_API_VERSION_V1, PLUGIN_UI_HOST_API_WIRE_VERSION_V1 } from '@happier-dev/protocol/plugins/ui';
import { settingsDefaults, settingsParse } from '@/sync/domains/settings/settings';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { buildSystemSessionMetadataV1 } from '@happier-dev/protocol/sessions/control/contract';
import { storage } from '@/sync/domains/state/storage';
import { useVoiceTargetStore } from '@/voice/runtime/voiceTargetStore';
import {
  resetSessionListPaneRetentionForTests,
  retainSessionListPaneState,
} from '@/components/sessions/shell/sessionListPaneRetention';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { resetServerFeaturesClientForTests } from '@/sync/api/capabilities/serverFeaturesClient';
import type { AuthContextType } from '@/auth/context/AuthContext';
import { getCurrentAuth, setCurrentAuth } from '@/auth/context/currentAuth';
import { ACP_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { MachineAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createVoiceSettingsAccountTestHarness } from '@/voice/settings/panels/voiceSettingsAccountTestHarness';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { adoptHomeProfile, getServerProfileById, removeServerProfile } from '@/sync/domains/server/serverProfiles';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { currentPendingEnqueueAck } from '@/sync/engine/pending/pendingQueueV2.testHelpers';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createStandaloneVoicePolicyHarness, prepareStandaloneVoicePolicyHarness } from '@/dev/testkit/harness/standaloneVoicePolicyHarness';
import { createRetainedVoiceAgentRpcBoundary } from '@/dev/testkit/harness/voiceAgentRpcBoundary';
import { SessionResumeRequestV1Schema } from '@happier-dev/protocol/sessions/control/sessionResumeRequestV1';
import { createExistingSessionDirectoryPreflightResult, createPlainSessionByIdResponseFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { SessionOrganizationSnapshotResponseSchema } from '@happier-dev/protocol/sessions/organization/snapshot';
import { SESSION_ORGANIZATION_SNAPSHOT_VERSION } from '@happier-dev/protocol/sessions/organization/constants';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';

import { createVoiceToolHandlers, serializeVoiceActionExecuteResult } from './handlers';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { machineAdministrationTargetPreferencesFixture, readMachineAdministrationTargetPreferencesFixture, setPluginMachineExecutionOriginPreferenceFixture } from '@/dev/testkit/fixtures/machineAdministrationFixture';

// The daemon response is authored at the genuine Socket.IO boundary. Session
// eligibility, scoped Account admission, RPC framing and response parsing run.
const daemonRpc = vi.fn<(request: Readonly<{ serverUrl: string; sessionId: string; method: string; payload: unknown }>) => Promise<unknown>>();

const routerNavigate = vi.fn();
const refreshFromActiveServer = vi.fn(async () => {});
const pendingEnqueue = vi.fn<(request: Readonly<{ serverUrl: string; sessionId: string; runId: string | null; init: RequestInit }>) => Promise<Response>>();
const artifactCreateRequests = vi.fn();
let homeA = '';
let homeB = '';
let homeUrlA = '';
let account: Awaited<ReturnType<typeof createVoiceSettingsAccountTestHarness>>;
let accountHttp: NonNullable<ReturnType<typeof account.request.getMockImplementation>>;
let restoreCredentials: (() => Promise<boolean>) | undefined;
const sessionDetailReplies = new Map<string, ReturnType<typeof createSessionFixture>>();
const sessionDetailReads: string[] = [];
const messagePages = new Map<string, ReturnType<typeof SessionMessagesPageV1Schema.parse>>();
const messageReads: string[] = [];
const unreadableMessages = new Set<string>();

async function executeReverseVoiceAction(actionId: import('@happier-dev/protocol/actions/actionIds').ActionId,
  input: unknown, actionRequestId: string) {
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const actionAccount = await captureLazyActionAccountContext(homeA);
  const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
  const handle: import('@/voice/agent/types').VoiceAgentHandle = {
    accountLifetime: actionAccount.accountLifetime, transcriptEpoch: 0, metadataSessionId: null,
    client: new DaemonVoiceAgentClient(actionAccount.accountLifetime.scope), voiceAgentId: 'refused-action-run', backend: 'daemon',
    rpcSessionId: 'voice-refusal-carrier', agentBackendId: 'codex',
    actionInvocation: { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' },
    toolTurnContext: { current: { turnOrigin: 'person' } },
  };
  try {
    const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
    return await createVoiceRunActionReverseHandler(handle, 'voice-refusal-control')({ v: 1, actionId, input,
      voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId, occurrenceId: 'refusal-occurrence',
        turnId: 'refusal-turn', actionRequestId },
    }, { signal: new AbortController().signal });
  } finally { actionAccount.dispose(); }
}

function expectVoicePendingInput(sessionId: string, text: string, runId: string | null = null) {
  expect(pendingEnqueue).toHaveBeenCalledWith(expect.objectContaining({ serverUrl: homeUrlA, sessionId, runId }));
  const request = pendingEnqueue.mock.calls.find(([candidate]) => candidate.sessionId === sessionId && candidate.runId === runId)?.[0];
  if (!request) throw new Error('Voice input did not reach the Pending HTTP boundary');
  const body: unknown = JSON.parse(String(request.init.body));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected Pending HTTP body');
  const envelope = StrictSessionStoredMessageContentEnvelopeSchema.parse(Reflect.get(body, 'content'));
  if (envelope.t !== 'plain') throw new Error('Plain Account input must use the plain envelope');
  const record = RawRecordSchema.parse(envelope.v);
  expect(record).toMatchObject({ role: 'user', content: { text } });
  expect(readSessionMessageProvenanceV1(record.meta, 'stored')).toEqual({ v: 1, kind: 'voice' });
  expect(PendingRequestedActionV1Schema.parse(Reflect.get(body, 'requestedAction'))).toEqual({ v: 1, kind: 'steer_if_active' });
}

function messagesFixture(messages: readonly Message[]) {
  return createSessionMessagesFixture({ isLoaded: true,
    messageIdsOldestFirst: messages.map(message => message.id),
    messagesById: Object.fromEntries(messages.map(message => [message.id, message])),
  });
}

function seedMessages(sessionId: string, messages: readonly Message[]) {
  storage.setState({ sessionMessages: { ...storage.getState().sessionMessages, [sessionId]: messagesFixture(messages) } });
}

/** Committed HTTP rows, separate from the loaded transcript window. */
function seedTranscriptPage(sessionId: string, records: readonly unknown[]) {
  messagePages.set(sessionId, SessionMessagesPageV1Schema.parse({
    messages: records.map((record, index) => ({
      id: `committed-${index + 1}`, seq: index + 1, localId: null, createdAt: index + 1, updatedAt: index + 1,
      content: { t: 'plain', v: RawRecordSchema.parse(record) },
    })), hasMore: false,
  }));
}

async function mountCurrentUiContext(wireResult: Readonly<Record<string, boolean>> = { opened: true }) {
  const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
  const { MainAppTabStateProvider } = await import('@/components/navigation/mobile/chrome/MainAppTabStateProvider');
  const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
  const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
  const { CurrentUiContextProvider, useOptionalCurrentUiContextReader, usePublishCurrentUiContext } = await import('@/components/appShell/currentUiContext/CurrentUiContextProvider');
  const { useCurrentUiContextVoiceToolPort } = await import('@/components/appShell/currentUiContext/currentUiContextVoiceToolPort');
  const { AppShellPluginUiProjectionProvider, useAppShellPluginUiProjectionSubscription } = await import('@/components/appShell/plugins/AppShellPluginUiProjection');
  const { readPluginUiContributionOrigin } = await import('@/sync/domains/plugins/ui/projectionOrigins');
  const { usePluginUiProjectionCurrentness } = await import('@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness');
  const { usePluginSurfaceExecutionOrigin } = await import('@/components/plugins/surfaces/pluginSurfaceExecutionOrigin');
  const [{ PluginProjectionV2Schema, PluginProjectedActionV2Schema, DaemonPluginActionSchemasReadResponseSchema}, { formatQualifiedPluginActionId}] = await Promise.all([import('@happier-dev/protocol/daemon/contributionRegistryProjection'), import('@happier-dev/protocol/plugins/actions/qualifiedActionId')]);
  // These are daemon-authored declarations, consumed by the real normalizer,
  // origin union and effect dispatcher, not fabricated AppShell decisions.
  const sourceCustody = { kind: 'development' as const, registeredRootId: 'voice-tools-current-ui' };
  const executionOrigin = { serverIdentityId: 'srv_voice_tools_a',
    sourceRef: { machineId: 'm1', pluginId: 'acme.triage', sourceCustody } };

  storage.getState().applySettingsLocal({ ...machineAdministrationTargetPreferencesFixture(setPluginMachineExecutionOriginPreferenceFixture(
    readMachineAdministrationTargetPreferencesFixture(), 'acme.triage', executionOrigin,
  ))});
  const projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1,
      installedPackagesById: { 'acme.triage': { id: 'acme.triage', displayName: 'Triage', version: '1.0.0',
        enabled: true, source: { kind: 'localPath', locator: sourceCustody.registeredRootId },
        sourceCustody, executionOrigin, occurrenceId: 'voice-tools-current-ui' } }, agentsById: {},
      actionsById: { 'acme.triage/refresh-issues': PluginProjectedActionV2Schema.parse({
        id: 'refresh-issues', pluginId: 'acme.triage', occurrenceId: 'voice-tools-current-ui', title: 'Refresh issues',
        executionOrigin,
        scopes: ['global'], surfaces: ['voice'], execution: { target: 'daemon' }, dangerLevel: 'safe', available: true,
      }) }, resourcesById: {}, settingsById: {}, familiesById: {}, diagnostics: [] });
  const previous = daemonRpc.getMockImplementation();
  const admittedActions: unknown[] = [];
  const actionBoundary = await createExternalActionAccountHttpBoundary({ serverUrl: homeUrlA,
    serverIdentityId: 'srv_voice_tools_a', accountId: 'account-a', machineId: 'm1', tokenEpoch: 0,
    actionId: 'action.invoke', execute: (input, context) => {
      admittedActions.push({ input, target: context.target, invocation: context.invocation });
      return wireResult;
    } });
  const previousHttp = account.request.getMockImplementation();
  if (!previousHttp) throw new Error('Current UI Account HTTP boundary missing');
  account.request.mockImplementation(async (url, init) =>
    await actionBoundary.handle(new URL(String(url)), init) ?? previousHttp(url, init));
  daemonRpc.mockImplementation(async request => {
    if (request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) return { protocolVersion: 1, projection };
    if (request.method === RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ) return DaemonPluginActionSchemasReadResponseSchema.parse({ ok: true,
      inputSchema: { type: 'object', additionalProperties: true },
      outputSchema: { type: 'object', additionalProperties: true } });
    if (!previous) throw new Error('Voice daemon boundary is unavailable');
    return previous(request);
  });
  const { clearDaemonMergedProjectionCacheForTests } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
  const { resetMachineProjectionReadsForTests } = await import('@/sync/ops/machineContributionRegistryProjection');
  clearDaemonMergedProjectionCacheForTests();
  resetMachineProjectionReadsForTests();
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  await publishMachineInventoryForTest(account.scope, [storage.getState().machines.m1]);
  const enrichment = { entity: { kind: 'plugin', label: 'PLUGIN_LABEL_SENTINEL' }, commands: [{
    title: 'Open issue #124', command: { kind: 'executeAction' as const,
      action: { pluginId: 'acme.triage', localId: 'refresh-issues' },
      input: { repository: 'acme/widgets', privateQuery: 'must-remain-local' } },
  }] };
  function Publication() {
    // The presented Machine surface owns acquisition; AppShell only observes it.
    usePluginUiProjectionCurrentness({ machineId: 'm1', serverId: homeA });
    usePluginSurfaceExecutionOrigin({ pluginId: 'acme.triage', projection: null, enabled: true });
    usePublishCurrentUiContext(enrichment);
    return null;
  }
  const wrapper = ({ children }: React.PropsWithChildren) => React.createElement(InjectedAuthProvider,
    { credentials: account.credentials, children: null }, React.createElement(MainAppTabStateProvider, null,
      React.createElement(AppPaneProvider, null, React.createElement(AppShellPluginUiProjectionProvider, null,
        React.createElement(CurrentUiContextProvider, null,
        React.createElement(PluginSurfaceFocusEligibilityProvider, { active: true, currentUiContextActive: true, children: null },
          React.createElement(Publication), children))))));
  const mounted = await renderHook(() => ({ reader: useOptionalCurrentUiContextReader(), port: useCurrentUiContextVoiceToolPort(),
    projection: useAppShellPluginUiProjectionSubscription() }), { wrapper });
  const { reader, port, projection: source } = mounted.getCurrent();
  if (!reader || !port) throw new Error('Canonical Current UI reader and Voice port must both mount');
  const current = await waitForTestEvent(source.subscribe, source.getSnapshot,
    value => value.phase === 'current' && readPluginUiContributionOrigin(value.pluginUiProjection?.actionsById['acme.triage/refresh-issues']) !== null);
  const action = current.pluginUiProjection?.actionsById['acme.triage/refresh-issues'];
  expect(port.listCurrentContributedActionDefinitions?.(), JSON.stringify({
    available: action?.available, origin: readPluginUiContributionOrigin(action),
  })).toEqual(expect.arrayContaining([expect.objectContaining({
    id: formatQualifiedPluginActionId({ pluginId: 'acme.triage', localId: 'refresh-issues' }),
  })]));
  const commandId = reader.readCurrentUiContext()?.commands[0]?.id;
  return { port, reader, commandId, admittedActions };
}

function createBaseState(): any {
  return {
    profileScope: { serverId: homeA, accountId: 'account-a' },
    settingsScope: { serverId: homeA, accountId: 'account-a' },
    sessionListViewData: null,
    sessions: {
      s1: createSessionFixture({
        id: 's1',
        serverId: homeA,
        thinking: false,
        active: true,
        updatedAt: 200,
        presence: 'online',
        agentState: {
          requests: {
            req_a: { tool: 'Bash', kind: 'permission', arguments: {} },
            req_b: { tool: 'Read', kind: 'permission', arguments: {} },
          },
        },
        metadata: { path: '/Users/alice/project-alpha', homeDir: '/Users/alice', machineId: 'm1', host: 'a-host', flavor: 'claude', summary: { text: 'S1 summary', updatedAt: 200 } },
      }),
      s2: createSessionFixture({
        id: 's2',
        serverId: homeA,
        thinking: false,
        active: true,
        updatedAt: 100,
        presence: 0,
        agentState: {
          requests: {
            req_c: { tool: 'Bash', kind: 'permission', arguments: {} },
          },
        },
        metadata: { path: '/tmp/s2', machineId: 'm1', host: 'a-host', summary: { text: 'S2 summary', updatedAt: 100 } },
      }),
      sys_voice: createSessionFixture({
        id: 'sys_voice',
        serverId: homeA,
        thinking: false,
        active: false,
        updatedAt: 300,
        presence: 0,
        agentState: { requests: {} },
        metadata: { path: '/tmp/sys', machineId: 'm1', host: 'a-host', systemSessionV1: { v: 1, key: 'voice_carrier', hidden: true } },
      }),
      s_matrix: createSessionFixture({
        id: 's_matrix',
        serverId: homeA,
        thinking: false,
        active: false,
        updatedAt: 60,
        presence: 0,
        agentState: { requests: {} },
        metadata: { path: '/tmp/matrix', machineId: 'm1', host: 'a-host', name: 'leeroy' },
      }),
    },
    sessionListIndexByServerId: {
      [homeA]: [
        { type: 'session', sessionId: 's1', serverId: homeA, serverName: 'Server A' },
        { type: 'session', sessionId: 's2', serverId: homeA, serverName: 'Server A' },
        { type: 'session', sessionId: 's_visible_only', serverId: homeA, serverName: 'Server A' },
        { type: 'session', sessionId: 's_matrix', serverId: homeA, serverName: 'Server A' },
      ],
      [homeB]: [
        { type: 'session', sessionId: 's_other', serverId: homeB, serverName: 'Server B' },
      ],
    },
    sessionListRowsByServerId: {
      [homeA]: {
        s_visible_only: createSessionListRenderableSessionFixture({
          id: 's_visible_only',
          active: true,
          updatedAt: 75,
          activeAt: 75,
          createdAt: 70,
          seq: 2,
          metadataVersion: 1,
          agentStateVersion: 1,
          thinking: false,
          thinkingAt: 0,
          presence: 'online',
          metadata: { summaryText: 'Visible only in current list', path: '/tmp/visible-only' },
        }),
        s_matrix: createSessionListRenderableSessionFixture({
          id: 's_matrix',
          active: false,
          updatedAt: 60,
          activeAt: 60,
          createdAt: 50,
          seq: 1,
          metadataVersion: 1,
          agentStateVersion: 1,
          thinking: false,
          thinkingAt: 0,
          presence: 0,
          metadata: { summaryText: 'Session QA Voice Matrix', path: '/tmp/matrix' },
        }),
      },
      [homeB]: {
        s_other: createSessionListRenderableSessionFixture({
          id: 's_other',
          active: false,
          updatedAt: 50,
          presence: 0,
          metadata: { path: '/tmp/other', host: 'b-host', summaryText: 'Other summary' },
        }),
      },
    },
    ordinarySessionListMembershipByServerId: {
      [homeA]: ['s_visible_only', 's_matrix'],
      [homeB]: ['s_other'],
    },
    concurrentSessionListCacheByServerId: {
      [homeB]: {
        serverName: 'Server B',
      },
    },
    machines: {
      m1: createHydratedPlainMachineFixture({ id: 'm1', accountId: 'account-a', machine: { activeAt: Date.now(),
        metadata: { ...createMachineFixture().metadata!, host: 'a-host' } } }),
      m2: createHydratedPlainMachineFixture({ id: 'm2', accountId: 'account-a', machine: { activeAt: Date.now(),
        metadata: { ...createMachineFixture().metadata!, host: 'b-host' } } }),
    },
    machineListByServerId: {
      [homeA]: [createHydratedPlainMachineFixture({ id: 'm1', accountId: 'account-a', machine: { activeAt: Date.now(),
        metadata: { ...createMachineFixture().metadata!, host: 'a-host' } } })],
    },
    machineListStatusByServerId: { [homeA]: 'idle', [homeB]: 'idle' },
    sessionMessages: {
      s1: messagesFixture([
          { kind: 'user-text', id: 'm1', localId: null, createdAt: 1, text: 'u1' },
          { kind: 'agent-text', id: 'm2', localId: null, createdAt: 2, text: 'a2' },
      ]),
      s2: messagesFixture([
          { kind: 'agent-text', id: 'm3', localId: null, createdAt: 3, text: 's2 latest' },
          createToolCallMessageFixture({
            id: 'm4',
            localId: null,
            createdAt: 4,
            children: [],
            tool: {
              name: 'read',
              description: 'Read a file',
              state: 'completed',
              input: { path: '/Users/alice/SecretRepo/README.md' },
              createdAt: 4,
              startedAt: 4,
              completedAt: 5,
            },
          }),
      ]),
    },
    settings: {
      ...settingsDefaults,
      // These handlers are only reachable from an admitted Voice attempt. Keep
      // the shared fixture at that real boundary; individual policy tests below
      // deliberately revoke Voice or a specific Action after capture.
      experiments: true,
      featureToggles: {
        ...settingsDefaults.featureToggles,
        voice: true,
        'execution.runs': true,
      },
      voice: {
        ...settingsDefaults.voice,
        ui: {
          ...settingsDefaults.voice.ui,
          updates: {
            ...settingsDefaults.voice.ui.updates,
            snippetsMaxMessages: 3,
            includeUserMessagesInSnippets: false,
            otherSessionsSnippetsMode: 'on_demand_only',
          },
        },
        privacy: {
          ...settingsDefaults.voice.privacy,
          shareRecentMessages: true,
          shareToolNames: true,
          shareDeviceInventory: true,
        },
      },
    },
    authoringMemory: {
      recentMachinePaths: [
        { machineId: 'm1', path: '/tmp/s1' },
        { machineId: 'm1', path: '/tmp/s2' },
      ],
    },
  };
}

let state: any = createBaseState();

function sessionHttpRecord(sessionId: string, serverId: string,
  fixture: ReturnType<typeof createSessionFixture> | ReturnType<typeof createSessionListRenderableSessionFixture>) {
  const { summaryText, ...ownerMetadata } = fixture.metadata ?? {};
  const metadata = typeof summaryText === 'string'
    ? { ...createSessionFixture().metadata, ...ownerMetadata, summary: { text: summaryText, updatedAt: fixture.updatedAt } }
    : { ...createSessionFixture().metadata, ...ownerMetadata };
  return createPlainSessionByIdResponseFixture(createSessionFixture({
    ...(serverId === homeA ? state.sessions[sessionId] : undefined), ...fixture,
    id: sessionId, serverId, metadata, activeAt: fixture.presence === 'online' ? Date.now() : fixture.activeAt,
  })).session;
}

async function createElevenLabsToolHarness() {
  const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
  // UI interactions leave the runtime under test and are not part of tool custody.
  // Refuse unexpected use while keeping the current public UI boundary shape.
  const unavailableUi = (): never => { throw new Error('unexpected Voice UI interaction'); };
  let incoming!: (event: unknown) => Promise<void>;
  const sent: Array<Record<string, unknown>> = [];
  const network = {
    conversationId: 'elevenlabs-custody',
    onMessage(callback: typeof incoming) { incoming = callback; },
    onDisconnect() {}, onModeChange() {}, onOutgoingMessage() {},
    sendMessage(event: Record<string, unknown>) { sent.push(event); },
    close: vi.fn(),
  };
  // Only external network/media startup is replaced. The installed 1.18 SDK
  // dispatches real callbacks and sends real client_tool_result envelopes.
  const start = vi.spyOn(Conversation, 'startSession').mockImplementation(async (options) =>
    Reflect.construct(TextConversation, [options, network]));
  onTestFinished(() => start.mockRestore());
  const runtime = createElevenLabsVoiceProviderRuntime({
    loadConversationSdk: () => import('@elevenlabs/client'),
  });
  const lifetime = new AbortController();
  // Observe an accidental provider-direct bypass without substituting the
  // Action owner: even this forbidden branch delegates to the real handler.
  const directEffect = vi.fn(createVoiceToolHandlers({ resolveSessionId: () => 's1',
    currentSessionAddress: { serverId: homeA, sessionId: 's1' } }).sendSessionMessage);
  const connection = await runtime.createConnection({
    session: { config: { textOnly: true, dynamicVariables: { sessionId: 's1' } }, safeMetadata: null },
    attemptId: 1,
    execution: { kind: 'direct_media' },
    mic: {
      ensureActive: async () => {}, teardown: async () => {},
      setMuted() {}, isMuted: () => false, getStream: () => null,
    },
    interruption: { duckGain: 0.18, retainedOutputMaxMs: 1500 },
    levels: { onOutputLevel() {} },
    media: {
      createSdkHandleConnection,
      createWebRtcConnection() { throw new Error('unexpected WebRTC media'); },
      createPcmConnection() { throw new Error('unexpected PCM media'); },
    },
    tools: [{
      name: 'sendSessionMessage', description: 'Message a session',
      parameters: { type: 'object' }, execute: directEffect,
    }],
    ui: {
      version: () => ({ apiVersion: PLUGIN_UI_HOST_API_VERSION_V1, wireVersion: PLUGIN_UI_HOST_API_WIRE_VERSION_V1, methods: [] }),
      context: async () => unavailableUi(), watchContext: unavailableUi,
      widgetArea: async () => unavailableUi(),
      setPageNavigation: async () => unavailableUi(),
      openResource: async () => unavailableUi(),
      actionControl: async () => unavailableUi(),
      downloadFile: async () => unavailableUi(),
      readEntityDragItem: async () => unavailableUi(),
      updateEntityDragDrop: async () => unavailableUi(),
      watchEntityDragDrop: async () => unavailableUi(),
      publishCurrentUiContext: unavailableUi,
      activeComposer: async () => unavailableUi(), readComposer: async () => unavailableUi(),
      readDiscussionComposer: async () => unavailableUi(),
      watchComposer: async () => unavailableUi(), applyComposer: async () => unavailableUi(),
      focusComposer: async () => unavailableUi(), setComposerDecorations: async () => unavailableUi(),
      acquireComposerInputLock: async () => unavailableUi(), pickComposerMedia: async () => unavailableUi(),
      inspectComposerContent: async () => unavailableUi(), releaseComposerContent: async () => unavailableUi(),
      readSession: async () => unavailableUi(), watchSession: async () => unavailableUi(),
      readMachineDisplayName: async () => ({ status: 'unavailable' }),
      respondToSessionPermission: async () => unavailableUi(), executeAction: async () => unavailableUi(),
      admitAction: async () => unavailableUi(),
      selectActionInput: async () => unavailableUi(), openNewSession: async () => unavailableUi(),
      openSideChat: async () => unavailableUi(),
      openAutomationEvent: async () => unavailableUi(),
      openManagedMachineConfiguration: async () => unavailableUi(),
      openDeployment: async () => unavailableUi(),
      revealSessionInput: async () => unavailableUi(),
      pickWorkspaceFile: async () => unavailableUi(),
      openConnectedAccounts: async () => unavailableUi(), settleEphemeralInput: async () => unavailableUi(),
      readResource: async () => unavailableUi(), statOpenableContent: async () => unavailableUi(),
      readOpenableContent: async () => unavailableUi(), watchResource: async () => unavailableUi(),
      readStoredImage: async () => unavailableUi(), watchLiveStream: async () => unavailableUi(),
      watchPresence: async () => unavailableUi(),
      openSurface: async () => unavailableUi(), replacePageLocation: async () => unavailableUi(),
      setUnsavedChanges: async () => unavailableUi(),
      deviceState: async () => unavailableUi(),
      notify: async () => unavailableUi(), confirm: async () => unavailableUi(), diagnostic: unavailableUi,
      readClipboard: async () => unavailableUi(), writeClipboard: async () => unavailableUi(),
      openExternalLink: async () => unavailableUi(),
    },
    credentials: { phase: 'connection', mediated: null, raw: null },
    signal: lifetime.signal,
  });
  const hostLease = createBundledConversationRuntimeHostLease();
  const bindingOwner = createVoiceRuntimeAttemptBindingOwner();
  const adapterId = 'happier.voice.elevenlabs/conversation';
  const controlSessionId = 'elevenlabs-custody-control';
  bindVoiceRuntimeAttemptBinding({ owner: bindingOwner, binding: {
    adapterId, controlSessionId, conversationSessionId: 's1',
    conversationSessionAddress: { serverId: homeA, sessionId: 's1' },
    lifetime: 'runtime_attempt', transcriptMode: 'synthetic', targetSessionAddress: { serverId: homeA, sessionId: 's1' }, updatedAt: 1,
  } });
  const barrierInput = {
    adapterId, controlSessionId,
    resolveSessionId: () => 's1',
    async submitResults(_responseId: string, results: readonly import('@happier-dev/protocol/voice/realtime/events').VoiceRealtimeToolResultV1[]) {
      for (const event of runtime.encodeToolResults(results)) await connection.sendControl(event);
    },
    async continueResponse(responseId: string) {
      await connection.sendControl(runtime.encodeToolContinuation(responseId));
    },
  } as const;
  const barrier = hostLease.host.createToolBarrier(barrierInput);
  await connection.connect(lifetime.signal);
  const failures: unknown[] = [];
  const tasks = new Set<Promise<unknown>>();
  const pump = (async () => {
    for await (const control of connection.controlEvents(lifetime.signal)) {
      for (const event of runtime.protocol.decodeControl(control)) {
        if (event.type !== 'tool_calls') continue;
        const task = barrier.run({
          // ElevenLabs has no independent response id; its canonical call
          // already groups this delivery by the real provider tool_call_id.
          responseId: event.calls[0]!.responseId, calls: event.calls, signal: lifetime.signal, turnOrigin: 'person',
        }).catch(async (error) => {
          failures.push(error);
          // The production controller terminates the attempt when canonical
          // custody rejects conflicting response/call identity.
          lifetime.abort(); barrier.dispose();
          await connection.close({ code: 'error', detail: 'voice_tool_barrier_failed' });
        }).finally(() => tasks.delete(task));
        tasks.add(task);
      }
    }
  })();
  const close = async () => {
    lifetime.abort(); barrier.dispose();
    await connection.close({ code: 'user_stop' });
    await pump;
    await Promise.all(tasks);
    await runtime.dispose?.();
    unbindVoiceRuntimeAttemptBindingIfOwned({ conversationSessionId: 's1', owner: bindingOwner });
    hostLease.revoke();
  };
  onTestFinished(close);
  return {
    sent, failures, directEffect, connection, close,
    deliver(callId: string | undefined, message: string) {
      return incoming({ type: 'client_tool_call', client_tool_call: {
        tool_name: 'sendSessionMessage', tool_call_id: callId, parameters: { message },
      } });
    },
  };
}

function retainVoiceSessionReferenceCorpus(input: Readonly<{
  addresses: ReadonlyArray<Readonly<{ serverId: string; sessionId: string }>>;
  complete: boolean;
  sourceScopeKey?: string;
  referenceCorpusActive?: boolean;
}>): void {
  const statesByServerId = Object.fromEntries(
    [...new Set(input.addresses.map((address) => address.serverId))].map((serverId) => [
      serverId,
      {
        requestedQueryKey: `query:${serverId}`,
        appliedQueryKey: input.complete ? `query:${serverId}` : null,
        addresses: input.addresses.filter((address) => address.serverId === serverId),
        nextCursor: input.complete ? null : 'ordinary-next',
        hasNext: !input.complete,
        attentionNextCursor: null,
        attentionHasNext: false,
        phase: input.complete ? 'ready' as const : 'loading' as const,
        freshnessAt: 1,
        homeObservation: { phase: input.complete ? 'ready' as const : 'loading' as const, lastSuccessAt: 1 },
        failureReason: null,
        failureCode: null,
        appliedSourceKind: input.complete ? 'query' as const : null,
      },
    ]),
  );
  retainSessionListPaneState({
    storageKind: 'all',
    pathname: '/',
    sourceScopeKey: input.sourceScopeKey ?? 'voice-reference-test-scope',
    paneState: {
      summary: { sessionsReady: input.complete, sessionCount: input.addresses.length },
      visibleSessionListIndex: [],
      hasHiddenInactiveSessions: false,
      folderFeatureEnabledServerIds: [],

      showLoading: false,
      showEmptyState: false,
      query: {
        active: true,
        statesByServerId,
        byServerId: {},
        source: [],
        coverageComplete: input.complete,
        hasContinuation: !input.complete,
        loadNext: async () => {},
        refresh: async () => {},
        retry: async () => {},
      },
    },
    queryMembershipActive: true,
    referenceCorpusActive: input.referenceCorpusActive ?? true,
    selectedServerIds: [...new Set(input.addresses.map((address) => address.serverId))],
  });
}

function retainOrdinaryVoiceSessionReferenceCorpus(input: Readonly<{
  selectedServerIds: readonly string[];
  referenceCorpusActive?: boolean;
  sourceScopeKey?: string;
}>): void {
  retainSessionListPaneState({
    storageKind: 'all',
    pathname: '/',
    sourceScopeKey: input.sourceScopeKey ?? 'voice-ordinary-reference-test-scope',
    paneState: {
      summary: { sessionsReady: true, sessionCount: 1 },
      visibleSessionListIndex: [],
      hasHiddenInactiveSessions: false,
      folderFeatureEnabledServerIds: [],

      showLoading: false,
      showEmptyState: false,
      query: {
        active: false,
        statesByServerId: {},
        byServerId: {},
        source: null,
        coverageComplete: false,
        hasContinuation: false,
        loadNext: async () => {},
        refresh: async () => {},
        retry: async () => {},
      },
    },
    queryMembershipActive: true,
    referenceCorpusActive: input.referenceCorpusActive ?? true,
    selectedServerIds: input.selectedServerIds,
  });
}

/** The Homes stop answering their Sessions list at this page, until the returned call. */
function failSessionListPage(page: 'first' | 'second'): () => void {
  const answers = account.request.getMockImplementation()!;
  account.request.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname !== '/v2/sessions') return answers(input, init);
    if (page === 'first' || url.searchParams.has('cursor')) return Response.json({}, { status: 503 });
    const first = await answers(input, init);
    return Response.json({ ...await first!.json(), hasNext: true, nextCursor: 'page-two' });
  });
  return () => { account.request.mockImplementation(answers); };
}

// The mounted Sessions pane, not retained lookup rows, owns Voice membership.
function retainFixtureSessionListCorpus(): void {
  retainVoiceSessionReferenceCorpus({
    addresses: Object.entries(state.sessionListIndexByServerId).flatMap(([serverId, entries]) =>
      (entries as Array<{ sessionId: string }>).map(({ sessionId }) => ({ serverId, sessionId }))),
    complete: true,
  });
}

vi.mock('socket.io-client', async (importOriginal) => (
  await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));

function installVoiceSocketBoundary() { installDisconnectedServerSocketBoundary((socket, serverUrl) => {
  configureConnectedServerSocketBoundary(socket);
  const defaultBoundary = createSocketIoBoundaryStub();
  socket.emitWithAck = vi.fn(async (event, payload) => {
    if (event !== 'rpc-call') return defaultBoundary.socket.emitWithAck(event, payload);
    if (!serverUrl) throw new Error(`Unexpected Voice daemon event: ${event}`);
    // Socket.IO's SDK is untyped here; this is the real shared RPC producer's envelope.
    const request = payload as SocketRpcRequestPayload;
    const separator = request.method.indexOf(':');
    const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.params, request.method);
    const response = await daemonRpc({ serverUrl,
      sessionId: request.method.slice(0, separator), method: request.method.slice(separator + 1), payload: decoded.params,
    });
    return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, response, decoded.callId) };
  });
}); }
installVoiceSocketBoundary();
const authFixture = {
  isAuthenticated: true,
  credentials: { token: 'e30.eyJzdWIiOiJ2b2ljZS10b29scy1hY2NvdW50In0.signature' },
  credentialAuthorityKind: 'account',
  login: async () => ({ kind: 'completed' as const }),
  loginWithCredentials: async () => ({ kind: 'completed' as const }),
  logout: async () => ({ kind: 'completed' as const }),
  refreshFromActiveServer,
} satisfies AuthContextType;
let previousAuth: AuthContextType | null;

vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    const expoRouterMock = createExpoRouterMock({
        router: { navigate: (...args: any[]) => routerNavigate(...args) },
    });
    return expoRouterMock.module;
});

await prepareStandaloneVoicePolicyHarness();
await loadSyncSingletonForTests();

describe('voice tool handlers', () => {
  it('routes real ElevenLabs duplicate and concurrent calls through one canonical Action execution', async () => {
    const harness = await createElevenLabsToolHarness();
    const first = harness.deliver('provider-a', 'first');
    const duplicate = harness.deliver('provider-a', 'first');
    const sibling = harness.deliver('provider-b', 'second');
    await Promise.all([first, duplicate, sibling]);
    expect(harness.failures).toEqual([]);
    expect(pendingEnqueue).toHaveBeenCalledTimes(2);
    expect(harness.directEffect).not.toHaveBeenCalled();
    expect(harness.sent.filter((event) => event.type === 'client_tool_result').map((event) => event.tool_call_id))
      .toEqual(expect.arrayContaining(['provider-a', 'provider-a', 'provider-b']));
    expect(harness.sent.filter((event) => event.type === 'client_tool_result')).toHaveLength(3);
    await harness.deliver('provider-a', 'first');
    expect(pendingEnqueue).toHaveBeenCalledTimes(2);
    expect(harness.sent.filter((event) => event.tool_call_id === 'provider-a')).toHaveLength(3);
    expect(harness.failures).toEqual([]);
    await harness.deliver(undefined, 'missing identity');
    expect(pendingEnqueue).toHaveBeenCalledTimes(2);
    expect(harness.sent.at(-1)).toMatchObject({ is_error: true });
    expect(harness.connection.state()).toBe('open');
  });

  it('keeps real ElevenLabs identified calls behind canonical Action approval', async () => {
    state.settings.actionsSettingsV1 = {
      v: 1, actions: { 'session.message.send': { approvalRequiredSurfaces: ['voice'] } },
    };
    const harness = await createElevenLabsToolHarness();
    const delivery = harness.deliver('provider-approval', 'requires approval');
    await delivery;
    expect(artifactCreateRequests).toHaveBeenCalledTimes(1);
    expect(pendingEnqueue).not.toHaveBeenCalled();
    expect(harness.directEffect).not.toHaveBeenCalled();
    const result = harness.sent.find((event) => event.tool_call_id === 'provider-approval');
    expect(JSON.parse(String(result?.result))).toMatchObject({
      ok: true, kind: 'approval_request_created', actionId: 'session.message.send',
    });
  });

  it('rejects real ElevenLabs conflicting duplicates without assigning the first result to the conflicting callback', async () => {
    const enqueueStarted = createDeferred<void>();
    let release!: (value: Response) => void;
    let requestInit!: RequestInit;
    pendingEnqueue.mockImplementationOnce(async request => {
      requestInit = request.init;
      const response = createDeferred<Response>(request.init.signal);
      release = response.resolve;
      enqueueStarted.resolve();
      return await response.promise;
    });
    const harness = await createElevenLabsToolHarness();
    const first = harness.deliver('provider-conflict', 'first');
    await enqueueStarted.promise;
    expect(pendingEnqueue).toHaveBeenCalledTimes(1);
    const conflict = harness.deliver('provider-conflict', 'different effect');
    await conflict;
    expect(harness.sent.filter((event) => event.type === 'client_tool_result'))
      .toEqual([expect.objectContaining({ is_error: true, result: expect.stringContaining('tool_call_identity_conflict') })]);
    expect(harness.failures).toEqual([]);
    expect(harness.connection.state()).toBe('open');
    // The rejected delivery must not settle or cancel the admitted effect.
    release(currentPendingEnqueueAck(requestInit));
    await first;
    expect(harness.sent.filter((event) => event.type === 'client_tool_result'))
      .toEqual([expect.objectContaining({ is_error: true }), expect.objectContaining({ is_error: false })]);
    expect(pendingEnqueue).toHaveBeenCalledTimes(1);
    expect(harness.directEffect).not.toHaveBeenCalled();
  });

  it('settles real ElevenLabs cancelled callbacks and cannot deliver late results or replay them on a new connection', async () => {
    const enqueueStarted = createDeferred<void>();
    let release!: (value: Response) => void;
    let requestInit!: RequestInit;
    pendingEnqueue.mockImplementationOnce(async request => {
      requestInit = request.init;
      const response = createDeferred<Response>(request.init.signal);
      release = response.resolve;
      enqueueStarted.resolve();
      return await response.promise;
    });
    const harness = await createElevenLabsToolHarness();
    const delivery = harness.deliver('provider-cancelled', 'pending message');
    await enqueueStarted.promise;
    expect(pendingEnqueue).toHaveBeenCalledTimes(1);
    await harness.close();
    await delivery;
    const resultsAtClose = harness.sent.length;
    release(currentPendingEnqueueAck(requestInit));
    await Promise.resolve(); await Promise.resolve();
    expect(harness.sent).toHaveLength(resultsAtClose);
    await harness.deliver('late-start-call', 'must not execute');
    expect(pendingEnqueue).toHaveBeenCalledTimes(1);
    const replacement = await createElevenLabsToolHarness();
    expect(replacement.sent).toEqual([]);
    expect(replacement.connection.state()).toBe('open');
  });
  beforeEach(async () => {
    installVoiceSocketBoundary();
    previousAuth = getCurrentAuth();
    resetServerFeaturesClientForTests();
    account = await createVoiceSettingsAccountTestHarness(settingsParse(createBaseState().settings), {
      token: createAccountTokenForTests('account-a', { currentAccount: true }), serverIdentityId: 'srv_voice_tools_a',
      features: createRootLayoutFeaturesResponse({
      capabilities: { serverIdentity: { serverIdentityId: 'srv_voice_tools_a' },
        session: { ...DEFAULT_SESSION_CAPABILITIES, pendingInput: { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V4 } } },
    }) });
    homeA = account.scope.serverId;
    const primary = getServerProfileById(homeA);
    if (!primary) throw new Error('Voice tool Account Home is missing');
    homeUrlA = primary.serverUrl;
    await adoptHomeProfile({ descriptor: { serverUrl: homeUrlA, homeServerIdentityId: 'srv_voice_tools_a', displayName: 'Server A' }, source: 'manual' });
    homeA = getActiveServerSnapshot().serverId;
    const other = await adoptHomeProfile({ descriptor: { serverUrl: 'https://server-b.test', homeServerIdentityId: 'srv_voice_tools_b', displayName: 'Server B' }, source: 'manual' });
    homeB = other.serverIdentityId ?? other.id;
    const otherCredentials = await TokenStorage.setCredentialsForServerUrlWithRollback(
      other.serverUrl, { serverId: other.id }, account.credentials);
    if (!otherCredentials) throw new Error('Second Voice tool Home credentials could not be stored');
    restoreCredentials = () => otherCredentials.rollback();
    setCurrentAuth({ ...authFixture, credentials: account.credentials });
    state = createBaseState();
    storage.setState({ ...state, settings: account.settings });
    state = storage.getState();
    resetSessionListPaneRetentionForTests();
    pendingEnqueue.mockReset();
    pendingEnqueue.mockImplementation(async request => currentPendingEnqueueAck(request.init,
      request.runId ? { recipient: { kind: 'execution_run', runId: request.runId } } : {}));
    daemonRpc.mockReset();
    daemonRpc.mockImplementation(async request => { throw new Error(`Unexpected Voice daemon RPC: ${request.method}`); });
    routerNavigate.mockReset();
    refreshFromActiveServer.mockReset();
    artifactCreateRequests.mockReset();
    sessionDetailReplies.clear();
    sessionDetailReads.length = 0;
    messagePages.clear();
    messageReads.length = 0;
    unreadableMessages.clear();
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(null);
    useVoiceTargetStore.getState().setVoiceLiveContextSessionAddresses([]);
    const existingHttp = account.request.getMockImplementation();
    if (!existingHttp) throw new Error('Account HTTP boundary is missing');
    accountHttp = existingHttp;
    const reviewInventoryBoundaries = await Promise.all([
      { serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a' },
      { serverUrl: other.serverUrl, serverIdentityId: 'srv_voice_tools_b' },
    ].map(target => createExternalActionAccountHttpBoundary({ ...target, accountId: 'account-a',
      machineId: 'm1', actionId: 'review.engines.list', tokenEpoch: 0, requesterInvocation: 'none',
      execute: () => ({ items: [{ engineId: 'claude', value: 'claude', label: 'Claude', backendId: 'claude',
        enabled: true, capabilities: { structuredNarration: true } }] }),
    })));
    const sendBoundary = await createExternalActionAccountHttpBoundary({
      serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a', accountId: 'account-a',
      machineId: 'm1', actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1, tokenEpoch: 0,
      async execute(input, { invocation, requestId, signal }) {
        const send = SessionSendMessageInputSchema.parse(input);
        if (!('message' in send) || typeof send.sessionId !== 'string') throw new Error('Expected a Voice message to one Session');
        const localId = send.localId ?? `action-request:${requestId}`;
        const runId = send.recipient?.kind === 'execution_run' ? send.recipient.runId : null;
        expect(invocation.caller.kind).toBe('host');
        const record = buildProtectedSessionInputTextRecordV1({
          text: send.message,
          admission: buildTrustedHostSessionInputAdmissionV1(invocation.surface, invocation.actionRequestAttributionV1),
        });
        // The daemon receiver owns delivery. Observe its exact Session and attribution at Home Pending.
        const receipt = await pendingEnqueue({ serverUrl: homeUrlA, sessionId: send.sessionId, runId, init: {
          method: 'POST', signal, body: JSON.stringify({
            localId, requestedAction: send.requestedAction ?? { v: 1, kind: 'steer_if_active' },
            content: { t: 'plain', v: record },
          }),
        } });
        if (!receipt.ok) {
          const response: unknown = await receipt.json();
          const code = response !== null && typeof response === 'object' ? Reflect.get(response, 'code') : undefined;
          return SessionMessageSendResultV1Schema.parse({ status: 'rejected', code: code ?? 'session_input_invalid' });
        }
        const response: { pending?: { localId?: string } } = await receipt.json();
        return SessionMessageSendResultV1Schema.parse(response.pending?.localId === localId
          ? { status: 'accepted', localId }
          : { status: 'outcomeUnknown', localId, code: 'session_input_pending' });
      },
    });
    const sendSchemaBoundary = await createExternalActionAccountHttpBoundary({
      serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a', accountId: 'account-a', machineId: 'm1',
      actionId: 'action.spec.get', tokenEpoch: 0,
      execute: () => ({ actionSpec: actionSpecToActionDefinitionV1(getActionSpec(SESSION_MESSAGE_SEND_ACTION_ID_V1), {
        surface: 'voice', includeOutputSchema: false,
      }) }),
    });
    account.request.mockImplementation(createCompactSessionListFetchBoundary(async (input, init) => {
      const url = new URL(String(input));
      const pathname = url.pathname;
      if (pathname === '/v2/sessions/read-batch' && init.method === 'POST') return undefined;
      if (pathname === '/health' || pathname === '/v1/auth/ping') return Response.json({});
      const sendReply = await sendBoundary.handle(url, init);
      if (sendReply) return sendReply;
      const sendSchemaReply = await sendSchemaBoundary.handle(url, init);
      if (sendSchemaReply) return sendSchemaReply;
      for (const boundary of reviewInventoryBoundaries) {
        const reply = await boundary.handle(url, init);
        if (reply) return reply;
      }
      if (pathname === '/v2/session-organization') return Response.json(SessionOrganizationSnapshotResponseSchema.parse({
        snapshot: { schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 0,
          pins: [], folders: [], folderAssignments: [], tags: [], tagAssignments: [], orderEntries: [], labels: [] },
      }));
      if (pathname === '/v2/sessions' || pathname === '/v2/sessions/active') {
        const serverId = url.origin === homeUrlA ? homeA : homeB;
        // The HTTP census reflects the authored Home fixture, not rows the
        // client replaces while hydrating an earlier page of that census.
        const currentState = state;
        const entries = serverId === homeA && Array.isArray(currentState.sessionListViewData)
          ? currentState.sessionListViewData.map((entry: { type: string; session?: { id: string } }) => ({
            type: entry.type, sessionId: entry.session?.id,
          })) : currentState.sessionListIndexByServerId[serverId] ?? [];
        const records = entries.flatMap((entry: { type: string; sessionId?: string }) => {
          if (entry.type !== 'session' || !entry.sessionId) return [];
          const fixture = currentState.sessionListRowsByServerId[serverId]?.[entry.sessionId]
            ?? (serverId === homeA ? currentState.sessions[entry.sessionId] : undefined);
          if (!fixture) return [];
          return [sessionHttpRecord(entry.sessionId, serverId, fixture)];
        }).sort((left: { updatedAt: number }, right: { updatedAt: number }) => right.updatedAt - left.updatedAt);
        const offset = Number(url.searchParams.get('cursor') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? records.length);
        const nextOffset = offset + limit;
        return Response.json(createSessionListSourceFixture({ sessions: records.slice(offset, nextOffset),
          hasNext: nextOffset < records.length, nextCursor: nextOffset < records.length ? String(nextOffset) : null }));
      }
      const pending = /^\/v2\/sessions\/([^/]+)(?:\/execution-runs\/([^/]+))?\/pending$/.exec(pathname);
      if (pending) {
        if (init?.method === 'POST') return pendingEnqueue({ serverUrl: new URL(String(input)).origin,
          sessionId: decodeURIComponent(pending[1]), runId: pending[2] ? decodeURIComponent(pending[2]) : null, init });
        return Response.json({ pending: [], discarded: [] });
      }
      const turns = /^\/v1\/sessions\/([^/]+)\/turns$/.exec(pathname);
      if (turns) {
        const id = decodeURIComponent(turns[1]!);
        const session = state.sessions[id];
        return session ? Response.json(SessionTurnsProjectionV1Schema.parse(session.sessionTurns ?? {
          v: 1, sessionId: id, updatedAt: session.updatedAt, turns: [],
        })) : Response.json({ error: 'not_found' }, { status: 404 });
      }
      const messages = /^\/v[12]\/sessions\/([^/]+)\/messages$/.exec(pathname);
      if (messages && (init?.method ?? 'GET') === 'GET') {
        const id = decodeURIComponent(messages[1]);
        messageReads.push(id);
        if (unreadableMessages.has(id)) return Response.json({ error: 'unavailable' }, { status: 503 });
        return Response.json(messagePages.get(id) ?? SessionMessagesPageV1Schema.parse({ messages: [], hasMore: false }));
      }
      const session = /^\/v2\/sessions\/([^/]+)$/.exec(pathname);
      if (session) {
        const id = decodeURIComponent(session[1]);
        sessionDetailReads.push(id);
        const serverId = url.origin === homeUrlA ? homeA : homeB;
        const fixture = sessionDetailReplies.get(id) ?? state.sessionListRowsByServerId[serverId]?.[id]
          ?? state.sessions[id] ?? createSessionFixture({ id, serverId });
        return Response.json({ session: sessionHttpRecord(id, serverId, fixture) });
      }
      if (pathname === '/v1/machines/read-batch' && init?.method === 'POST') return createMachineReadBatchResponseFixture(init.body,
        id => createPlainMachineRowFixture({ id, accountId: 'account-a' }));
      const machine = /^\/v1\/machines\/([^/]+)$/.exec(pathname);
      if (machine) return Response.json({ machine: createPlainMachineRowFixture({
        id: decodeURIComponent(machine[1]), accountId: 'account-a',
      }) });
      if (pathname === ACP_CATALOG_ROWS_ROUTE_V1) {
        return Response.json({ status: 'present', revision: 1,
          content: { t: 'plain', v: { v: 1, definitions: [] } } });
      }
      const machineAccess = /^\/v1\/machines\/([^/]+)\/access$/.exec(pathname);
      if (machineAccess) {
        const custodian = { accountId: 'account-a', displayName: 'Voice Tools Account' };
        return Response.json(MachineAccessGrantsListResponseV1Schema.parse({
          machineId: decodeURIComponent(machineAccess[1]), custodian,
          access: { custodian, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
          canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
        }));
      }
      if (pathname === '/v1/artifacts' && init?.method === 'POST') artifactCreateRequests(JSON.parse(String(init.body)));
      if (pathname === '/v2/account/session-follow-voice-inclusions' && init?.method === 'PUT') {
        const request = JSON.parse(String(init.body)) as { sessionIds: string[] };
        return Response.json({ changed: true, sessionIds: request.sessionIds });
      }
      return accountHttp(input, init);
    }, { preferExactSnapshot: true }));
    setRuntimeFetch(account.request);
    // Complete the Account bootstrap before publishing test-owned current rows.
    // Otherwise its legitimate HTTP census can replace them during an assertion.
    const { sync } = await import('@/sync/sync');
    await sync.resumeSync('manual');
    storage.setState({ ...createBaseState(), settings: account.settings });
    // Replacing the bootstrap rows also replaces their answered presence. Admit
    // the fixture inventory through the shared Machine ingress before tool use.
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(account.scope, Object.values(storage.getState().machines));
    state = storage.getState();
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    expect(captureActiveServerAccountScopeLifetime()?.scope, JSON.stringify({ selected: getActiveServerSnapshot(),
      applied: getAppliedActiveServerSnapshot(), available: isAppliedActiveServerRuntimeAvailable(),
      profile: storage.getState().profileScope })).toEqual({ serverId: homeA, accountId: 'account-a' });
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const features = await getServerFeaturesSnapshot({ serverId: homeA, force: true });
    expect(features, JSON.stringify(features)).toMatchObject({ status: 'ready', features: { capabilities: {
      session: { pendingInput: { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V4 } },
    } } });
    // Assertions below observe the invoked tool, not the Account's joined bootstrap reads.
    daemonRpc.mockClear();
    sessionDetailReads.length = 0;
    messageReads.length = 0;
  });

  afterEach(async () => {
    await standardCleanup();
    const { serverScopedRpcSocketPool } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool');
    await serverScopedRpcSocketPool.stopAll();
    await restoreCredentials?.();
    restoreCredentials = undefined;
    await account?.dispose();
    const otherProfile = getServerProfileById(homeB);
    if (otherProfile) await removeServerProfile(otherProfile.id);
    const primaryProfile = getServerProfileById(homeA);
    if (primaryProfile) await removeServerProfile(primaryProfile.id);
    setCurrentAuth(previousAuth);
    resetRuntimeFetch();
  });

  it('routes sendSessionMessage through canonical Voice Message admission for the resolved session', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await tools.sendSessionMessage({ message: 'hi' });

    expect(JSON.parse(result), result).toMatchObject({ ok: true, status: 'accepted' });
    expectVoicePendingInput('s1', 'hi');

  });

  it.each(['named', 'generic'] as const)('sends a message only for the person, and otherwise has Voice ask first (%s)', async route => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const { createRealtimeToolBarrierForVoiceHandlers } = await import('./defaultRealtimeToolBarrier');
    const barrier = createRealtimeToolBarrierForVoiceHandlers({
      handlers: createVoiceToolHandlers({ resolveSessionId: () => 's1' }),
      readRedactionPrefs: () => ({ shareFilePaths: false, shareSessionSummary: false, sharePermissionRequests: false }),
      submitResults: async () => {},
      continueResponse: async () => {},
    });
    const run = (turnOrigin: 'person' | 'synthetic' | 'before_person_input', message: string, personTurnSeq?: number) => barrier.run({
      responseId: message,
      turnOrigin,
      personTurnSeq,
      calls: [{ v: 1, responseId: message, callId: message, order: 0,
        toolName: route === 'named' ? 'sendSessionMessage' : 'action_execute',
        arguments: route === 'named' ? { message } : { actionId: 'session.message.send', input: { message } },
      }],
    });
    try {
      const person = await run('person', 'Run the checks');
      expect(person.results[0]).toMatchObject({ status: 'success' });
      expectVoicePendingInput('s1', 'Run the checks');
      pendingEnqueue.mockClear();

      for (const [turnOrigin, message] of [['before_person_input', 'Unexpected startup message'], ['synthetic', 'Are the checks done?']] as const) {
        expect((await run(turnOrigin, message)).results[0]).toMatchObject({ status: 'error', errorCode: 'voice_tool_requires_user_input',
          errorDetails: { nextStep: expect.stringContaining('Shall I') } });
      }
      expect(pendingEnqueue).not.toHaveBeenCalled();
      // The person's yes to that question is their own turn.
      expect((await run('person', 'Yes, ask it')).results[0]).toMatchObject({ status: 'success' });
      expect(pendingEnqueue).toHaveBeenCalledTimes(1);
      // A reply that goes on after a tap still belongs to what they asked.
      expect((await run('synthetic', 'Then run the rest', 2)).results[0]).toMatchObject({ status: 'success' });
    } finally {
      barrier.dispose();
    }
  });

  it('preserves an execution-run recipient through canonical Voice Message admission', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' },
    });

    const result = await tools.sendSessionMessage({
      message: 'Continue this run',
      recipient: { kind: 'execution_run', runId: 'run-1' },
    });

    expect(JSON.parse(result), result).toMatchObject({ ok: true, status: 'accepted' });
    expectVoicePendingInput('s1', 'Continue this run', 'run-1');
  });

  it('does not admit a Voice session message after its invocation was cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const result = await (tools.sendSessionMessage as any)({ message: 'hi' }, { signal: controller.signal });

    expect(JSON.parse(result)).toMatchObject({ ok: false, errorCode: 'tool_cancelled' });
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it('routes sendSessionMessage through canonical Voice approval before delivery', async () => {
    state.settings.actionsSettingsV1 = {
      v: 1,
      actions: {
        'session.message.send': {
          approvalRequiredSurfaces: ['voice'],
        },
      },
    };
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' },
    });

    const result = JSON.parse(await tools.sendSessionMessage(
      { message: 'requires approval' },
      { effectId: 'effect-message-approval' },
    ));

    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      kind: 'approval_request_created',
      artifactId: expect.any(String),
      actionId: 'session.message.send',
    });
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it.each(['named', 'discovered'] as const)('freezes the bound Voice Session as the later-return destination in the existing approval (%s)', async route => {
    const { PUBLIC_ACTION_OUTPUT_SCHEMAS } = await import('@happier-dev/protocol/actions/actionSpecs');
    const { AUTHORITY_CEILING_HEADER_V1 } = await import('@happier-dev/protocol/actions/invocationAuthority');
    const invocations: unknown[] = [];
    // Session approvals return to their captured daemon. The app transports
    // the Artifact identity; the daemon owns replay of its frozen operands.
    const boundary = await createExternalActionAccountHttpBoundary({ serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a',
      accountId: 'account-a', machineId: 'm1', tokenEpoch: 0, actionId: 'approval.request.decide', requesterInvocation: 'none',
      execute: (input, context) => {
        invocations.push({ input, target: context.target, requestId: context.requestId,
          authorityCeiling: context.requestHeaders.get(AUTHORITY_CEILING_HEADER_V1) });
        return PUBLIC_ACTION_OUTPUT_SCHEMAS['approval.request.decide'].parse({ ok: true, status: 'executed' });
      },
    });
    const previousHttp = account.request.getMockImplementation();
    if (!previousHttp) throw new Error('Voice Account HTTP boundary missing');
    account.request.mockImplementation(createSessionReadBatchFetchBoundary(async (url, init) => {
      return await boundary.handle(new URL(String(url)), init) ?? previousHttp(url, init);
    }));
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 'another-visible-session',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' } });
    const callerContext = { effectId: 'voice-return-approval', authority: 'present_user', bypassApprovals: true };
    const input = { sessionId: 's2', message: 'Return the result here.', reply: 'return', localId: 'voice-later-return' };
    const wireResult = JSON.parse(await (route === 'named' ? tools.sendSessionMessage(input, callerContext)
      : tools.action_execute({ actionId: 'session.message.send', input }, callerContext)));
    // Generic execution retains the canonical Action result envelope.
    const result = route === 'named' ? wireResult : { ok: wireResult.ok, ...wireResult.result };
    expect(result).toMatchObject({ ok: true, kind: 'approval_request_created', actionId: 'session.message.send' });
    const request = ApprovalRequestSchema.parse(JSON.parse(account.artifacts.readPlainBody(result.artifactId) ?? 'null'));
    expect(request).toMatchObject({ actionArgs: { sessionId: 's2', reply: 'return', returnToSessionId: 's1',
      localId: 'voice-later-return' }, executionOriginV1: { authority: 'present_user', surface: 'voice' } });
    expect(pendingEnqueue).not.toHaveBeenCalled();
    expect(invocations).toEqual([]);
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    state.settings.voice.canApproveRequests = false;
    expect(await createDefaultActionExecutor().execute('approval.request.decide', {
      artifactId: result.artifactId, decision: 'approve',
    }, { surface: 'voice', serverId: homeA, authority: 'present_user' }))
      .toMatchObject({ ok: false, errorCode: 'present_user_required' });
    expect(invocations).toEqual([]);
    const decision = await createDefaultActionExecutor().execute('approval.request.decide', {
      artifactId: result.artifactId, decision: 'approve',
    }, { surface: 'ui', serverId: homeA, defaultSessionId: 'different-visible-session', actionRequestId: 'voice-return-approve' });
    expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(invocations).toEqual([{ input: { artifactId: result.artifactId, decision: 'approve',
      serverIdentityId: 'srv_voice_tools_a', originServerId: homeA }, target: { kind: 'machine', machineId: 'm1' },
      requestId: 'voice-return-approve', authorityCeiling: null }]);
    expect(ApprovalRequestSchema.parse(JSON.parse(account.artifacts.readPlainBody(result.artifactId) ?? 'null')))
      .toMatchObject({ actionArgs: request.actionArgs, executionOriginV1: request.executionOriginV1 });
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it.each(['unbound', 'different-home', 'cancelled'] as const)('refuses a %s Voice later-return without input or approval effects', async (scenario) => {
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1',
      ...(scenario === 'unbound' ? {} : { currentSessionAddress: { serverId: homeA, sessionId: 's1' } }) });
    const controller = new AbortController();
    if (scenario === 'cancelled') controller.abort();
    const result = JSON.parse(await tools.sendSessionMessage({ sessionId: 's2', message: 'Return here.', reply: 'return' }, {
      effectId: `voice-return-${scenario}`, signal: controller.signal,
      ...(scenario === 'different-home' ? { serverId: homeB } : {}),
    }));
    expect(result).toMatchObject({ ok: false, errorCode: scenario === 'unbound' ? 'session_not_selected'
      : scenario === 'different-home' ? 'server_target_mismatch' : 'tool_cancelled' });
    expect(account.artifacts.list()).toEqual([]);
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it('refuses a caller-authored Voice return destination instead of treating it as a bound source', async () => {
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' } });
    const result = JSON.parse(await tools.sendSessionMessage({ sessionId: 's2', message: 'Return it elsewhere.',
      reply: 'return', returnToSessionId: 'unrelated-session' }, { effectId: 'voice-forged-return' }));
    expect(result).toMatchObject({ ok: false, errorCode: 'invalid_parameters', details: {
      issues: expect.arrayContaining([expect.objectContaining({ path: ['returnToSessionId'] })]),
    } });
    expect(account.artifacts.list()).toEqual([]);
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it('reports a target update requirement from canonical Voice admission without retaining an unknown outcome', async () => {
    pendingEnqueue.mockResolvedValueOnce(Response.json({ code: 'session_input_target_update_required' }, { status: 409 }));
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const result = await tools.sendSessionMessage({ message: 'hi' });

    expect(JSON.parse(result)).toEqual({
      ok: true,
      status: 'rejected',
      code: 'session_input_target_update_required',
    });
  });

  /** The Session's own Machine starts a Review; its Home admits the request first. */
  async function serveReviewStart(home: Readonly<{ serverUrl: string; serverIdentityId: string }>, runId: string) {
    const received: unknown[] = [];
    const boundary = await createExternalActionAccountHttpBoundary({ ...home, accountId: 'account-a', machineId: 'm1',
      tokenEpoch: 0, actionId: 'review.start',
      execute: (input, { invocation }) => {
        received.push({ input, invocation });
        const { sessionId } = getActionSpec('review.start').inputSchema.parse(input) as { sessionId?: string };
        return { intent: 'review', sessionId, results: [{ ok: true, result: { runId } }] };
      },
    });
    const previous = account.request.getMockImplementation();
    if (!previous) throw new Error('Voice Account HTTP boundary missing');
    account.request.mockImplementation(async (url, init) => await boundary.handle(new URL(String(url)), init) ?? previous(url, init));
    return received;
  }

  it('starts a review on the Machine of the current Session', async () => {
    const received = await serveReviewStart({ serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a' }, 'run-review');
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1'),
      currentSessionAddress: { serverId: homeA, sessionId: 's1' } });
    const inventory = JSON.parse(await tools.listReviewEngines({ sessionId: 's1' }, { serverId: homeA }));
    expect(inventory, JSON.stringify(inventory)).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ engineId: 'claude', enabled: true })]) });
    const result = JSON.parse(await tools.startReview({ reviewers: [{ kind: 'engine', engineId: 'claude' }], instructions: 'Review the current worktree.' }));
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, sessionId: 's1', results: [
      { ok: true, result: { runId: 'run-review' } },
    ] });
    expect(received).toEqual([{
      input: expect.objectContaining({ sessionId: 's1', reviewers: [expect.objectContaining({ engineId: 'claude' })], instructions: 'Review the current worktree.' }),
      invocation: expect.objectContaining({ surface: 'voice', authority: 'present_user', caller: { kind: 'host' } }),
    }]);
  });

  it('reads the descriptor-only current UI snapshot through the attempt-scoped port', async () => {
    const current = await mountCurrentUiContext();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });

    const snapshot = JSON.parse(await tools.readCurrentUiContext({}));
    expect(snapshot).toEqual(current.reader.readCurrentUiContext());
    expect(snapshot).toMatchObject({ entity: { label: 'PLUGIN_LABEL_SENTINEL' }, commands: [
      { id: expect.any(String), title: 'Open issue #124' },
    ] });
    expect(JSON.stringify(snapshot)).not.toContain('must-remain-local');
    expect(JSON.stringify(snapshot)).not.toContain('acme/widgets');
  });

  it('names the Session the person is looking at in the screen read', async () => {
    const current = await mountCurrentUiContext();
    const { createVoiceToolHandlers } = await import('./handlers');
    let open: string | null = 's1';
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => null,
      currentUiContext: { ...current.port, readCurrentSessionId: () => open },
    });

    expect(JSON.parse(await tools.readCurrentUiContext({}))).toMatchObject({ session: { sessionId: 's1' } });
    open = 's2';
    expect(JSON.parse(await tools.readCurrentUiContext({}))).toMatchObject({ session: { sessionId: 's2' } });
    // The list says which one is open, both as the direct tool and through action_execute; Voice hears exactly that.
    const { redactVoiceToolResultValue } = await import('@/voice/context/redactVoiceToolResult');
    const lists = async () => [JSON.parse(await tools.listSessions!({ limit: 1 })),
      JSON.parse(await tools.action_execute!({ actionId: 'session.list', input: { limit: 1 } })).result]
      .map(result => redactVoiceToolResultValue(result, { shareFilePaths: false, shareSessionSummary: false, sharePermissionRequests: false }));
    const named = await lists();
    for (const list of named) expect(list).toMatchObject({ sessions: expect.any(Array), openSession: { sessionId: 's2' } });
    expect(named[0]).toHaveProperty('sessions[0].address');
    // A tool that needs a Session and was given none says which one is open, so Voice can go on.
    const commit = () => tools.action_execute!({ actionId: 'scm.commit.create', input: { message: 'Commit changes', scope: { kind: 'all-pending' } } })
      .then(result => JSON.parse(result));
    expect(await commit()).toMatchObject({ ok: false, errorCode: 'session_not_selected', details: { openSession: { sessionId: 's2' } } });
    account.replaceVoice({ ...storage.getState().settings.voice,
      privacy: { ...storage.getState().settings.voice.privacy, currentUiContextMode: 'off' } });
    expect(JSON.stringify(await commit())).not.toContain('s2');
    for (const list of await lists()) expect(list).not.toHaveProperty('openSession');
    account.replaceVoice({ ...storage.getState().settings.voice,
      privacy: { ...storage.getState().settings.voice.privacy, currentUiContextMode: 'on_demand' } });
    open = null;
    expect(JSON.parse(await tools.readCurrentUiContext({}))).not.toHaveProperty('session');
    expect(await commit()).not.toHaveProperty('details.openSession');
  });

  it('does not expose current UI read or command tools when UI context sharing is off', async () => {
    const current = await mountCurrentUiContext();
    account.replaceVoice({ ...storage.getState().settings.voice,
      privacy: { ...storage.getState().settings.voice.privacy, currentUiContextMode: 'off' } });
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });

    expect(tools.readCurrentUiContext).toBeUndefined();
    expect(tools.invokeCurrentUiCommand).toBeUndefined();
  });

  it('withholds current-UI Action specs from generic Voice discovery when sharing is off', async () => {
    const current = await mountCurrentUiContext();
    account.replaceVoice({ ...storage.getState().settings.voice,
      privacy: { ...storage.getState().settings.voice.privacy, currentUiContextMode: 'off' } });
    const { getActionSpec} = await import('@happier-dev/protocol/actions/actionSpecs');
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });
    const searchToolName = getActionSpec('action.spec.search').bindings?.voiceClientToolName;
    if (!searchToolName) throw new Error('Missing action.spec.search Voice binding');

    const result = JSON.parse(await tools[searchToolName]!({ query: '', limit: 100 }));

    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.actionSpecs).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'ui.current_context.read' }),
      expect.objectContaining({ id: 'ui.current_context.command.invoke' }),
    ]));
  });

  it('denies captured current-UI handlers when an active Local Voice attempt turns sharing off', async () => {
    const current = await mountCurrentUiContext();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });
    const read = tools.readCurrentUiContext;
    const invoke = tools.invokeCurrentUiCommand;
    if (!read || !invoke) throw new Error('Expected current-UI handlers while sharing is enabled');

    account.replaceVoice({ ...storage.getState().settings.voice,
      privacy: { ...storage.getState().settings.voice.privacy, currentUiContextMode: 'off' } });

    await expect(read({})).resolves.toBe(JSON.stringify({
      ok: false,
      errorCode: 'current_ui_context_unavailable',
      errorMessage: 'current_ui_context_unavailable',
    }));
    await expect(invoke({ commandId: current.commandId })).resolves.toBe(JSON.stringify({
      ok: false,
      errorCode: 'current_ui_command_unavailable',
      errorMessage: 'current_ui_command_unavailable',
    }));
    expect(daemonRpc.mock.calls.map(([request]) => request.method)).not.toContain(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
  });

  it.each([
    ['invalid string', 'always'],
    ['invalid non-string', true],
  ])('does not expose current UI tools when the persisted mode is an %s', async (_caseName, currentUiContextMode) => {
    const current = await mountCurrentUiContext();
    // Deliberately corrupt persisted input: the real owner must fail closed.
    state = storage.getState();
    state.settings.voice.privacy.currentUiContextMode = currentUiContextMode;
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });

    expect(tools.readCurrentUiContext).toBeUndefined();
    expect(tools.invokeCurrentUiCommand).toBeUndefined();
  });

  it('delegates current UI commands without exposing their private semantic payload', async () => {
    const current = await mountCurrentUiContext();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });

    const result = await tools.invokeCurrentUiCommand({ commandId: current.commandId });

    expect(JSON.parse(result), result).toEqual({ ok: true, result: { opened: true } });
    expect(current.admittedActions).toEqual([{ target: { kind: 'machine', machineId: 'm1' },
      input: expect.objectContaining({ action: { pluginId: 'acme.triage', localId: 'refresh-issues' },
        input: { repository: 'acme/widgets', privateQuery: 'must-remain-local' } }),
      invocation: expect.objectContaining({ surface: 'voice', authority: 'present_user', caller: { kind: 'host' } }),
    }]);
    expect(result).not.toContain(current.commandId);
    expect(result).not.toContain('must-remain-local');
  });

  it('delegates contributed Actions by identity through the same current UI port', async () => {
    const current = await mountCurrentUiContext({ refreshed: true });
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });

    const result = await tools.invokeAction({
      action: { pluginId: 'acme.triage', localId: 'refresh-issues' },
      input: { repository: 'acme/widgets' },
    });

    expect(current.admittedActions).toEqual([{ target: { kind: 'machine', machineId: 'm1' },
      input: expect.objectContaining({ action: { pluginId: 'acme.triage', localId: 'refresh-issues' },
        input: { repository: 'acme/widgets' } }),
      invocation: expect.objectContaining({ surface: 'voice', authority: 'present_user', caller: { kind: 'host' } }),
    }]);
    expect(JSON.parse(result), result).toEqual({ ok: true, result: { refreshed: true } });
    expect(result).not.toContain('acme/widgets');
  });

  // Actions settings are decided by the executor, so the tool stays listed and the call is refused there.
  it.each([
    { when: 'before the attempt', policy: { disabledSurfaces: ['voice' as const] } },
    { when: 'mid-attempt', policy: { enabled: false } },
  ])('refuses a contributed Action before its effect when action.invoke is turned off $when', async ({ when, policy }) => {
    const current = await mountCurrentUiContext({ refreshed: true });
    const turnOff = () => storage.getState().applySettingsLocal({ actionsSettingsV1: ActionsSettingsV1Schema.parse({
      v: 1,
      actions: { 'action.invoke': policy },
    }) });
    if (when === 'before the attempt') turnOff();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({
      resolveSessionId: () => 's1',
      currentUiContext: current.port,
    });
    const invoke = tools.invokeAction;
    if (!invoke) throw new Error('Expected the contributed Action tool');
    if (when === 'mid-attempt') turnOff();

    expect(JSON.parse(await invoke({
      action: { pluginId: 'acme.triage', localId: 'refresh-issues' },
      input: { repository: 'acme/widgets' },
    }))).toMatchObject({ ok: false, errorCode: 'action_disabled' });
    expect(current.admittedActions).toEqual([]);
    expect(daemonRpc.mock.calls.map(([request]) => request.method)).not.toContain(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
  });

  it('denies a captured read-only tool when the Voice feature is disabled mid-attempt', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });
    const listSessions = tools.listSessions;
    if (!listSessions) throw new Error('Expected the session list tool while Voice is enabled');

    account.replaceSettings(settingsParse({ ...storage.getState().settings,
      featureToggles: { ...storage.getState().settings.featureToggles, voice: false },
    }));

    await expect(listSessions({ limit: 1 })).resolves.toBe(JSON.stringify({
      ok: false,
      errorCode: 'action_disabled',
      errorMessage: 'action_disabled',
      actionId: 'session.list',
      details: {
        available: false, reason: 'disabled_by_policy', actionId: 'session.list', surface: 'voice',
        availableSurfaces: Object.entries((await import('@happier-dev/protocol/actions/actionSpecs')).getActionSpec('session.list').surfaces)
          .filter(([, enabled]) => enabled).map(([surface]) => surface),
        settingsState: 'enabled',
      },
    }));
  });

  it('starts an execution run through the canonical Voice Action binding', async () => {
    const startArgs = {
      intent: 'voice_agent',
      backendTarget: {
        kind: 'backend',
        backendId: 'codex',
        sourceKind: 'built_in',
      },
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    };
    const { ExecutionRunStartResponseSchema } = await import('@happier-dev/protocol/execution/runs/responseSchemas');
    const admitted: unknown[] = [];
    const boundary = await createExternalActionAccountHttpBoundary({ serverUrl: homeUrlA,
      serverIdentityId: 'srv_voice_tools_a', accountId: 'account-a', machineId: 'm1', tokenEpoch: 0,
      actionId: 'execution.run.start', execute: (input, context) => {
        admitted.push({ input, target: context.target, invocation: context.invocation });
        return ExecutionRunStartResponseSchema.parse({ runId: 'run_1', callId: 'call_1', sidechainId: 'call_1' });
      } });
    const previousHttp = account.request.getMockImplementation();
    if (!previousHttp) throw new Error('Voice Account HTTP boundary missing');
    account.request.mockImplementation(async (url, init) =>
      await boundary.handle(new URL(String(url)), init) ?? previousHttp(url, init));

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' } });

    const result = await tools.startExecutionRun(startArgs);

    expect(JSON.parse(result), result).toMatchObject({ ok: true, runId: 'run_1' });
    expect(admitted).toEqual([{ input: expect.objectContaining({ ...startArgs, sessionId: 's1' }),
      target: { kind: 'machine', machineId: 'm1' },
      invocation: expect.objectContaining({ surface: 'voice', authority: 'present_user', caller: { kind: 'host' } }),
    }]);
    expect(daemonRpc.mock.calls.map(([request]) => request.method)).not.toContain(SESSION_RPC_METHODS.EXECUTION_RUN_START);
  });

  it('can apply an execution run action via sessionExecutionRunAction', async () => {
    daemonRpc.mockResolvedValue({ ok: true, updatedToolResult: { ok: true } });

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.actionExecutionRun({ runId: 'run_1', actionId: 'review.triage', input: { findings: [] } });
    expect(JSON.parse(res), res).toMatchObject({ ok: true });
    expect(daemonRpc).toHaveBeenCalledWith({ serverUrl: homeUrlA, sessionId: 's1',
      method: SESSION_RPC_METHODS.EXECUTION_RUN_ACTION,
      payload: expect.objectContaining({ runId: 'run_1', actionId: 'review.triage' }),
    });
    expect(JSON.parse(res)).toMatchObject({ ok: true });
  });

  it('can list execution runs via sessionExecutionRunList', async () => {
    const { ExecutionRunListResponseSchema } = await import('@happier-dev/protocol/execution/runs/responseSchemas');
    daemonRpc.mockResolvedValue(ExecutionRunListResponseSchema.parse({ runs: [] }));

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.listExecutionRuns({ sessionId: 's1' });
    expect(JSON.parse(res), res).toMatchObject({ runs: [] });
    expect(daemonRpc).toHaveBeenCalledWith({ serverUrl: homeUrlA, sessionId: 's1',
      method: SESSION_RPC_METHODS.EXECUTION_RUN_LIST, payload: {},
    });
    expect(JSON.parse(res)).toMatchObject({ runs: [] });
  });

  it('can get an execution run via sessionExecutionRunGet', async () => {
    const { ExecutionRunGetResponseSchema } = await import('@happier-dev/protocol/execution/runs/responseSchemas');
    daemonRpc.mockResolvedValue(ExecutionRunGetResponseSchema.parse({
      run: {
        runId: 'run_1',
        callId: 'call_1',
        sidechainId: 'call_1',
        intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
        permissionMode: 'read_only',
        retentionPolicy: 'ephemeral',
        runClass: 'bounded',
        ioMode: 'request_response',
        status: 'succeeded',
        startedAtMs: 1,
        finishedAtMs: 2,
        availableActionIds: ['voice_agent.welcome'],
      },
    }));

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.getExecutionRun({ runId: 'run_1' });
    expect(JSON.parse(res), res).toMatchObject({ run: { runId: 'run_1' } });
    expect(daemonRpc).toHaveBeenCalledWith({ serverUrl: homeUrlA, sessionId: 's1',
      method: SESSION_RPC_METHODS.EXECUTION_RUN_GET, payload: { runId: 'run_1', includeStructured: false },
    });
    expect(JSON.parse(res)).toMatchObject({ run: { runId: 'run_1', availableActionIds: ['voice_agent.welcome'] } });
  });

  it('does not expose a detached run send on the Session Voice surface', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });
    expect(tools).not.toHaveProperty('sendExecutionRunMessage');
  });

  it('can stop an execution run via sessionExecutionRunStop', async () => {
    daemonRpc.mockResolvedValue({ ok: true });

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.stopExecutionRun({ runId: 'run_1' });
    expect(JSON.parse(res), res).toMatchObject({ ok: true });
    expect(daemonRpc).toHaveBeenCalledWith({ serverUrl: homeUrlA, sessionId: 's1',
      method: SESSION_RPC_METHODS.EXECUTION_RUN_STOP, payload: { runId: 'run_1' },
    });
    expect(JSON.parse(res)).toMatchObject({ ok: true });
  });

  it.each([
    ['s1', 'named', 'codex'], ['', 'named', 'codex'], ['s1', 'discovered', 'codex'], ['', 'discovered', 'codex'],
    ['', 'named', 'configured-default'], ['', 'discovered', 'configured-default'],
    ['', 'named', 'remembered-default'], ['', 'discovered', 'remembered-default'],
    ['', 'named', 'signed-out-default'], ['', 'discovered', 'signed-out-default'],
    ['', 'discovered', 'r135-default'],
    ['', 'realtime', 'codex'], ['s1', 'realtime', 'codex'],
  ] as const)('creates and opens a Session on the configured Voice Machine and admits its Voice follow-up (%s, %s, %s)', async (sourceSessionId, entry, agentChoice) => {
    state.settings.voice.canApproveRequests = false;
    const r135Default = agentChoice === 'r135-default';
    const realtime = entry === 'realtime';
    const configuredDefault = agentChoice === 'configured-default';
    const selectedAgentTarget = configuredDefault
      ? { kind: 'agent' as const, identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'qa-c-exact-args' }
      // Session start keeps the Account's Agent; its launch says when the sign-in is missing.
      : agentChoice === 'signed-out-default' ? { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }
      : { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const rememberedDefault = agentChoice === 'remembered-default';
    const signedOutDefault = agentChoice === 'signed-out-default';
    if (r135Default) {
      const { rememberLastUsedBackendSelection } = await import('@/sync/domains/state/newSessionTargetUiState');
      rememberLastUsedBackendSelection(storage.getState().settingsScope, {
        lastUsedBackendTarget: selectedAgentTarget, lastUsedAgent: 'codex',
      });
    }
    if (signedOutDefault) {
      const { rememberLastUsedBackendSelection } = await import('@/sync/domains/state/newSessionTargetUiState');
      rememberLastUsedBackendSelection(storage.getState().settingsScope, { lastUsedBackendTarget: null, lastUsedAgent: 'claude' });
    }
    if (configuredDefault || rememberedDefault) {
      const { AcpBackendDefinitionV1Schema } = await import('@happier-dev/protocol/acp/catalog/settingsV1');
      const definition = AcpBackendDefinitionV1Schema.parse({ id: 'qa-c-exact-args', name: 'qa-c-exact-args', title: 'Configured default',
        launch: { kind: 'command', command: 'review', args: [] }, createdAt: 1, updatedAt: 1 });
      const previous = account.request.getMockImplementation()!;
      account.request.mockImplementation(async (url, init) => new URL(String(url)).pathname === ACP_CATALOG_ROWS_ROUTE_V1
        ? Response.json({ status: 'present', revision: 2, content: { t: 'plain', v: { v: 1, definitions: [definition] } } })
        : previous(url, init));
      const { rememberLastUsedBackendSelection } = await import('@/sync/domains/state/newSessionTargetUiState');
      rememberLastUsedBackendSelection(storage.getState().settingsScope, {
        lastUsedBackendTarget: configuredDefault ? selectedAgentTarget : null, lastUsedAgent: 'codex',
      });
    }
    const { buildLocalVoiceAgentSystemPrompt } = await import('@happier-dev/agents');
    const { decodeVoiceAssistantActions } = await import('@happier-dev/protocol/voice/actions');
    const prompt = buildLocalVoiceAgentSystemPrompt({ sessionId: sourceSessionId });
    const { getAppliedActiveServerSnapshot, publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const incumbentHome = getAppliedActiveServerSnapshot();
    // Restored runtime scopes carry the durable Home identity, not its device alias.
    publishAppliedActiveServerSnapshot({ ...incumbentHome, serverId: 'srv_voice_tools_a' });
    onTestFinished(() => publishAppliedActiveServerSnapshot(incumbentHome));
    const current = storage.getState();
    storage.setState({
      settings: { ...current.settings, voice: { ...current.settings.voice,
        executionMachine: { mode: 'fixed', machineId: 'm1' },
      } },
      sessions: { ...current.sessions, s1: { ...current.sessions.s1,
        metadata: { ...current.sessions.s1.metadata!, machineId: 'm2' },
      } },
    });
    const { resolveVoiceExecutionMachineSelectionFromState } = await import('@/voice/settings/executionMachine');
    if (!r135Default) expect(resolveVoiceExecutionMachineSelectionFromState(storage.getState())).toEqual({ kind: 'resolved', machineId: 'm1' });
    const { resolveVoiceAgentInitialContexts } = await import('@/voice/agent/resolveVoiceAgentInitialContexts');
    const initial = resolveVoiceAgentInitialContexts(sourceSessionId).bootstrapInitialContext;
    const target = initial.match(/<voice_execution_target>\s*([^<]+)\s*<\/voice_execution_target>/)?.[1];
    if (!r135Default) expect(target, 'Voice startup must supply the configured Machine and its Home without discovery').toBeDefined();
    // R135 already captured its target at Start; this regression begins at the tool ingress.
    const executionTarget: unknown = r135Default ? { serverId: 'srv_voice_tools_a', machineId: 'm1' } : JSON.parse(target!);
    expect(executionTarget).toEqual({ serverId: 'srv_voice_tools_a', machineId: 'm1' });
    const spawnInput = {
      ...(!r135Default ? { creationKey: 'manual:voice-v2-contract' } : {}),
      executionTarget,
      directory: signedOutDefault ? { kind: 'managed' } : { kind: 'path', path: r135Default ? '.' : '/tmp/s1' },
      ...(!configuredDefault && !rememberedDefault && !signedOutDefault && !r135Default ? { agentTarget: selectedAgentTarget } : {}),
      initialInput: {
        text: r135Default ? 'Create a file named teal containing the text blue.' : 'Inspect this project.',
      },
    };
    const spawnResult = {
      type: 'success' as const,
      disposition: 'created' as const,
      sessionId: 's_new',
      executionTarget: {
        serverId: homeA,
        machineId: 'm1',
      },
      organizationPlacement: {
        sectionId: null,
        tagIds: [],
      },
      initialInput: {
        ...(realtime ? { status: 'accepted' as const, localId: 'spawned-first-input' }
          : { status: 'notRequested' as const }),
      },
    };
    const { MACHINE_PLAIN_DATA_KEY_MARKER } = await import('@happier-dev/protocol/machines/machineStoredContent');
    storage.getState().applyMachines([{
      ...storage.getState().machines.m1,
      dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
      storageMode: 'plain',
      presenceProtocolVersion: 1,
    }], true);
    const inventory = createReadyMachineAgentInventoryFixture([{ agentId: 'claude', title: 'Claude' }, { agentId: 'codex', title: 'Codex' },
      // The installed host of configured Agents declares what those can do.
      ...(configuredDefault ? [{ agentId: 'custom-acp', title: 'Custom ACP' }] : [])]);
    if (signedOutDefault) {
      // RUN111 starts at Home without a mounted inventory presenter. Supply
      // Machine-owned facts only at the RPC boundary, never a populated store.
      const claude = inventory.capabilities.results['cli.claude']!.data;
      inventory.capabilities.results['cli.claude']!.data = { ...claude,
        signIn: { ...claude.signIn, status: 'signedOut' }, isLoggedIn: false,
        authStatus: { state: 'logged_out', checkedAt: 1 } };
    }
    let spawnSettlement: unknown = spawnResult;
    const { buildConfiguredAcpAgentSelectionV1 } = await import('@happier-dev/protocol/agents/executionTargetV1');
    const { MachinesAgentsListOutputSchema } = await import('@happier-dev/protocol/capabilities/machineAgentInventory');
    const { isLoggedIn: _isLoggedIn, authStatus: _authStatus, ...configuredFacts } = inventory.capabilities.results['cli.codex']!.data;
    const configuredInventory = MachinesAgentsListOutputSchema.parse({ items: configuredDefault || rememberedDefault ? [{
      ...configuredFacts,
      agentId: buildConfiguredAcpAgentSelectionV1('qa-c-exact-args').agentId,
      definitionId: 'qa-c-exact-args', title: 'Configured default', managed: true,
      fit: { kind: 'can_run', via: 'npm' },
    }] : [] });
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
        return { protocolVersion: 1, projection: inventory.projection };
      }
      if (request.method === RPC_METHODS.CAPABILITIES_DETECT) return { ...inventory.capabilities, results: {
        ...inventory.capabilities.results,
        'tool.acpAgentInventory': { ok: true, checkedAt: 1, data: configuredInventory },
      } };
      if (request.method === RPC_METHODS.DAEMON_AGENTS_INSTALL_LIST) return { jobs: [] };
      if (request.method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
        return createExistingSessionDirectoryPreflightResult(request.payload);
      }
      if (request.method === RPC_METHODS.SESSION_SPAWN_NEW) {
        if (realtime && spawnSettlement === spawnResult) {
          const occurredAt = Date.now();
          storage.getState().applySessions([createSessionFixture({
            ...storage.getState().sessions.s1, id: spawnResult.sessionId,
            latestTurnStatus: 'failed', latestTurnStatusObservedAt: occurredAt,
            lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit',
              source: 'usage_limit', occurredAt },
          })]);
        }
        return spawnSettlement;
      }
      throw new Error(`Unexpected Voice spawn daemon RPC: ${request.method}`);
    });
    // Each scenario installs a new daemon boundary; invalidate the preceding
    // scenario's cached Machine facts through the normal producer notification.
    const { publishMachineContributionRegistryProjectionInvalidation } = await import('@/sync/ops/machineContributionRegistryProjectionRevision');
    publishMachineContributionRegistryProjectionInvalidation({ serverId: homeA, machineId: 'm1' }, 'authority');

    // Voice forwards creation through the Home's requester carrier. Keep its
    // issuer/crypto path real and answer the receiving Machine at the existing
    // daemon network boundary.
    const { SessionSpawnNewActionResultV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
    const creationBoundary = await createExternalActionAccountHttpBoundary({
      serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a', accountId: 'account-a', machineId: 'm1',
      tokenEpoch: 0, actionId: 'session.spawn_new',
      execute: async input => SessionSpawnNewActionResultV1Schema.parse(await daemonRpc({
        serverUrl: homeUrlA, sessionId: 'm1', method: RPC_METHODS.SESSION_SPAWN_NEW, payload: input,
      })),
    });
    const beforeCreationHttp = account.request.getMockImplementation();
    if (!beforeCreationHttp) throw new Error('Voice Account HTTP boundary missing');
    account.request.mockImplementation(async (url, init) =>
      await creationBoundary.handle(new URL(String(url)), init) ?? beforeCreationHttp(url, init));

    const { createVoiceToolHandlers } = await import('./handlers');
    const onSetupRequired = vi.fn();
    const tools = createVoiceToolHandlers({ currentServerId: homeA, onSetupRequired,
      currentSessionAddress: sourceSessionId ? { serverId: homeA, sessionId: sourceSessionId } : null,
      resolveSessionId: () => sourceSessionId || null });
    if (r135Default) {
      const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
      setVoiceSessionSnapshot({ adapterId: 'happier.voice.elevenlabs/realtime-elevenlabs', sessionId: '__voice_agent__',
        status: 'connected', mode: 'listening', canStop: true });
      onTestFinished(resetVoiceSessionStoreForTests);
    }

    const { getActionSpec} = await import('@happier-dev/protocol/actions/actionSpecs');
    const parsedSpawnInput = getActionSpec('session.spawn_new').inputSchema.safeParse(spawnInput);
    expect(parsedSpawnInput.success, JSON.stringify(parsedSpawnInput)).toBe(true);
    if (configuredDefault) {
      // RUN100: the catalog supplied the right default; the model nested its
      // definition inside identity. Never silently repair an explicit operand.
      const invalid = JSON.parse(await tools.spawnSession({ ...spawnInput, agentTarget: { kind: 'agent',
        identity: { ...selectedAgentTarget.identity, definitionId: 'qa-c-exact-args' } } }));
      expect(invalid).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      expect(daemonRpc).not.toHaveBeenCalledWith(expect.objectContaining({ method: RPC_METHODS.SESSION_SPAWN_NEW }));
    }
    // Structured transport still validates Action fields before any spawn.
    const malformed = decodeVoiceAssistantActions([
      { t: 'spawnSession', args: { ...spawnInput, directory: { kind: 'path', path: 42 } } },
    ], 'Creating the Session now.');
    expect(malformed.actions).toEqual([]);
    expect(daemonRpc).not.toHaveBeenCalledWith(expect.objectContaining({ method: RPC_METHODS.SESSION_SPAWN_NEW }));
    expect(storage.getState().sessions.s_new).toBeUndefined();
    expect(routerNavigate).not.toHaveBeenCalled();
    // Discovery's Voice binding selects the builtin dispatcher; invokeAction
    // addresses contributed plugin Actions and cannot create this builtin.
    const spawnTool = getActionSpec('session.spawn_new').bindings!.voiceClientToolName!;
    if (configuredDefault) {
      // RUN103: no Agent was named, and the native Agent refused creation
      // without calling anything. Publish the executable default-capable entry
      // in its startup catalog, then exercise that same entry below.
      expect(prompt, 'Voice must list creation before a default-Agent request').toContain(`- ${spawnTool}:`);
    }
    // The compact prompt indexes tools; the canonical Action owns full examples.
    const discoveredSpec = JSON.parse(await tools.getActionSpec({ id: 'session.spawn_new' }));
    expect(discoveredSpec.ok, JSON.stringify(discoveredSpec)).toBe(true);
    const published = discoveredSpec.actionSpec.examples?.voice?.argsExample;
    expect(published).toBeTruthy();
    const publishedTurn = decodeVoiceAssistantActions([{ t: spawnTool, args: JSON.parse(published!) }]);
    expect(publishedTurn.actions, 'Creation needs executable function arguments in the offered catalog').toHaveLength(1);
    const example = publishedTurn.actions[0]!;
    if (!example.args || typeof example.args !== 'object' || Array.isArray(example.args)) throw new Error('Expected published Action arguments');
    expect(example.t).toBe(spawnTool);
    expect(example.args).not.toHaveProperty('agentTarget');
    const action = { t: example.t, args: { ...example.args, ...spawnInput } };
    const carrierId = 'realtime-voice-carrier';
    const owner = createVoiceRuntimeAttemptBindingOwner();
    const adapterId = 'test.voice.provider/conversation';
    const controlSessionId = 'realtime-spawn-journey';
    const bindTarget = (targetSessionId: string | null) => bindVoiceRuntimeAttemptBinding({ owner, binding: {
      adapterId, controlSessionId, conversationSessionId: carrierId,
      conversationSessionAddress: { serverId: homeA, sessionId: carrierId }, lifetime: 'runtime_attempt', transcriptMode: 'synthetic',
      targetSessionAddress: targetSessionId ? { serverId: homeA, sessionId: targetSessionId } : null,
      updatedAt: Date.now(),
    } });
    const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
    const saidByApp: string[] = [];
    const playHostText = async ({ text }: Readonly<{ text: string }>) => {
      saidByApp.push(text);
      return { status: 'completed' as const };
    };
    const barrier = realtime ? (() => {
      bindTarget(sourceSessionId || null);
      const lease = createBundledConversationRuntimeHostLease();
      const result = lease.host.createToolBarrier({ adapterId, controlSessionId, resolveSessionId: () => carrierId, playHostText,
        submitResults: async () => {}, continueResponse: async () => {} });
      onTestFinished(() => { result.dispose(); lease.revoke();
        unbindVoiceRuntimeAttemptBindingIfOwned({ conversationSessionId: carrierId, owner }); });
      return result;
    })() : null;
    const invokeRealtime = async (effectId: string, toolName: string, input: unknown) => {
      if (!barrier) throw new Error('Missing realtime tool barrier');
      const batch = await barrier.run({ responseId: effectId, turnOrigin: 'person', calls: [{ v: 1, responseId: effectId,
        callId: effectId, order: 0, toolName, arguments: input as import('@happier-dev/protocol/voice/realtime/events').VoiceRealtimeJsonValue }] });
      const result = batch.results[0];
      expect(result?.output, JSON.stringify(batch)).toBeDefined();
      return JSON.stringify(result!.output);
    };
    const invokeCreate = (effectId: string, input: unknown = realtime && !sourceSessionId ? spawnInput : action.args) => (realtime
      ? invokeRealtime(effectId, sourceSessionId ? 'action_execute' : action.t,
        sourceSessionId ? { actionId: 'session.spawn_new', input } : input)
      : entry === 'discovered'
      ? tools.action_execute!({ actionId: 'session.spawn_new', input }, { serverId: homeA, effectId })
      : tools[action.t]!(input, { serverId: homeA, effectId }));
    // A receiving host may accept work before it has a committed child. That
    // receipt cannot navigate to a guessed child or to the source Session.
    spawnSettlement = { type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' };
    const pending = JSON.parse(await invokeCreate('voice-spawn-pending'));
    const generic = entry === 'discovered' || (realtime && Boolean(sourceSessionId));
    expect(generic ? pending.result : pending, JSON.stringify({ pending,
      daemonMethods: daemonRpc.mock.calls.map(([request]) => request.method),
      homePaths: account.request.mock.calls.map(([url]) => new URL(String(url)).pathname),
    })).toMatchObject({ type: 'pending' });
    expect(routerNavigate).not.toHaveBeenCalled();
    spawnSettlement = spawnResult;
    const creation = JSON.parse(await invokeCreate('voice-spawn-effect'));
    const response = generic ? { ok: creation.ok, ...creation.result } : creation;

    expect(response, JSON.stringify(response)).toEqual({ ok: true, ...spawnResult,
      ...(realtime ? { session: { id: spawnResult.sessionId, latestTurnStatus: 'failed',
        lastRuntimeIssue: { code: 'usage_limit' } } } : {}),
    });
    await vi.waitFor(() => {
      expect(routerNavigate).toHaveBeenCalledWith(`/session/${response.sessionId}?serverId=${homeA}`, expect.any(Object));
    });
    expect(useVoiceTargetStore.getState().primaryActionSessionAddress).toEqual({
      serverId: homeA, sessionId: response.sessionId,
    });
    expect(daemonRpc).toHaveBeenCalledWith(expect.objectContaining({
      serverUrl: homeUrlA, sessionId: 'm1', method: RPC_METHODS.SESSION_SPAWN_NEW,
      payload: expect.objectContaining({ ...spawnInput, agentTarget: selectedAgentTarget, executionTarget: { serverId: homeA, machineId: 'm1' } }),
    }));

    // The new Session arrives through the ordinary server projection. Global
    // Voice has no bound coding Session; its explicit follow-up still owns a Home.
    const child = createSessionFixture({ ...storage.getState().sessions.s1, id: response.sessionId,
      metadata: { ...storage.getState().sessions.s1.metadata!, machineId: 'm1' } });
    storage.getState().applySessions([child]);
    sessionDetailReplies.set(child.id, child);
    // Publish the created row in the Home HTTP census fixture as well as the
    // client projection; the mounted list owns its own query membership.
    state.sessions[child.id] = child;
    state.sessionListIndexByServerId[homeA].push({
      type: 'session', sessionId: child.id, serverId: homeA, serverName: 'Server A',
    });
    retainFixtureSessionListCorpus();
    const listed = JSON.parse(await tools.listSessions({ limit: 20 }));
    expect(listed.sessions, JSON.stringify(listed)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sessionId: response.sessionId }),
    ]));
    const { actionSpecToActionDefinitionV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
    const delivered: unknown[] = [];
    let inputAllowed = true;
    const boundaries = await Promise.all((['action.spec.get', 'session.message.send'] as const).map(actionId =>
      createExternalActionAccountHttpBoundary({ serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a',
        accountId: 'account-a', machineId: 'm1', tokenEpoch: 0, actionId,
        execute: (input, context) => {
          if (actionId === 'action.spec.get') return { actionSpec: actionSpecToActionDefinitionV1(getActionSpec('session.message.send'), {
            surface: 'voice', includeOutputSchema: true,
          }) };
          if (!inputAllowed) return { status: 'rejected', code: 'session_input_unauthorized' };
          delivered.push({ input, invocation: context.invocation, saidByApp: [...saidByApp] });
          return { status: 'replied', localId: 'voice-maple-followup', outcome: { kind: 'answer', text: 'MAPLE READY',
            messageRef: { kind: 'session', session: { serverId: homeA, sessionId: child.id }, messageId: 'maple-answer' } } };
        },
      })));
    const previousHttp = account.request.getMockImplementation();
    if (!previousHttp) throw new Error('Voice Account HTTP boundary missing');
    account.request.mockImplementation(createSessionReadBatchFetchBoundary(async (url, init) => {
      for (const boundary of boundaries) {
        const parsedUrl = new URL(String(url));
        const machine = { ...boundary.machine, operationProtocolCapabilitiesRevision: 1,
          operationProtocolCapabilities: { sessionMessageReply: { protocolVersions: [1] } } };
        if (parsedUrl.pathname === '/v1/machines') return Response.json([machine]);
        if (parsedUrl.pathname === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body,
          id => id === machine.id ? machine : null);
        const reply = await boundary.handle(parsedUrl, init);
        if (reply) return reply;
      }
      return previousHttp(url, init);
    }));
    const followupTools = createVoiceToolHandlers({ currentServerId: homeA,
      currentSessionAddress: sourceSessionId ? { serverId: homeA, sessionId: sourceSessionId } : null, playHostText,
      resolveSessionId: () => sourceSessionId || null });
    if (realtime) bindTarget(child.id);
    saidByApp.length = 0;
    const followup = decodeVoiceAssistantActions([{
      t: 'sendSessionMessage', args: { ...(!realtime ? { sessionId: child.id } : {}), message: 'Reply MAPLE READY.', reply: 'wait' },
    }]).actions[0]!;
    const reply = JSON.parse(await (realtime ? invokeRealtime('voice-maple-followup', followup.t, followup.args)
      : followupTools[followup.t]!(followup.args, { effectId: 'voice-maple-followup' })));
    expect(reply, JSON.stringify(reply)).toMatchObject({ ok: true, status: 'replied', outcome: { text: 'MAPLE READY' } });
    expect(delivered).toEqual([{ input: expect.objectContaining({ sessionId: child.id, message: 'Reply MAPLE READY.', reply: 'wait' }),
      invocation: expect.objectContaining({ authority: 'account_automation', surface: 'voice', caller: { kind: 'host' } }),
      // The answer can take minutes, so the person hears once that it is awaited, before it is there.
      saidByApp: [(await import('@/text')).t('voiceSurface.sessionReplyAwaited')] }]);
    expect(saidByApp).toHaveLength(1);
    inputAllowed = false;
    const refused = JSON.parse(await (realtime ? invokeRealtime('voice-maple-refused', followup.t, followup.args)
      : followupTools[followup.t]!(followup.args, { effectId: 'voice-maple-refused' })));
    expect(refused).toMatchObject({ ok: true, status: 'rejected', code: 'session_input_unauthorized' });
    expect(delivered).toHaveLength(1);
    if (signedOutDefault) {
      const { resolveServerCredentialAccountScope, captureServerCredentialAccountScopeLifetime } = await import('@/sync/domains/scope/serverCredentialAccountScope');
      const { refreshMachineAgents, readMachineAgentsForScope } = await import('@/agents/machineAgents/useMachineAgents');
      const scope = await resolveServerCredentialAccountScope(homeA);
      if (scope.kind !== 'bound') throw new Error('Expected Account scope');
      const lifetime = captureServerCredentialAccountScopeLifetime(scope);
      const refreshSignInFacts = async (signedIn: boolean) => {
        for (const result of Object.values(inventory.capabilities.results)) {
          result.data = { ...result.data, signIn: { ...result.data.signIn, status: signedIn ? 'signedIn' : 'signedOut' },
            isLoggedIn: signedIn, authStatus: { state: signedIn ? 'logged_in' : 'logged_out', checkedAt: Date.now() } };
        }
        await refreshMachineAgents({ serverId: lifetime.scope.serverId, machineId: 'm1', accountLifetime: lifetime, force: true });
      };
      const { SessionSpawnNewResultV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
      spawnSettlement = SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'spawn_failed', retryable: false,
        launchError: { kind: 'launch_error', code: 'agent_startup_failed', message: 'Agent startup failed',
          failureCause: { phase: 'client_start', failureReason: 'unclassified_provider_error',
            providerErrorMessage: 'Claude is signed out on the selected machine' } } });
      const claudeTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
      const startupFailure = spawnSettlement;
      // An explicit choice remains explicit. Its typed refusal must update the
      // same admitted Account/Machine inventory read by lists and Settings.
      await refreshSignInFacts(true);
      const readAgent = (agentId: string) => readMachineAgentsForScope(lifetime, 'm1').agents.find(agent => agent.agentId === agentId);
      expect(readAgent('claude')).toMatchObject({ state: 'ready', stale: false });
      const claudeFacts = inventory.capabilities.results['cli.claude']!.data;
      inventory.capabilities.results['cli.claude']!.data = { ...claudeFacts,
        signIn: { ...claudeFacts.signIn, status: 'signedOut' }, isLoggedIn: false,
        authStatus: { state: 'logged_out', checkedAt: Date.now() } };
      spawnSettlement = SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'agent_signed_out', retryable: false, agentId: 'claude' });
      const explicitFailure = JSON.parse(await invokeCreate('voice-explicit-signed-out', {
        ...spawnInput, agentTarget: claudeTarget, creationKey: 'manual:voice-explicit-signed-out',
      }));
      expect(explicitFailure).toMatchObject({ ok: false, errorCode: 'agent_signed_out', details: spawnSettlement,
        agentTarget: claudeTarget, errorMessage: expect.stringContaining('claude') });
      if (entry === 'discovered') {
        const { projectVoiceActionExecutionResult } = await import('./voiceActionResult');
        const { UiActionDispatchResultV1Schema } = await import('@happier-dev/protocol/actions/clientDispatchV1');
        expect(UiActionDispatchResultV1Schema.parse({ v: 1,
          execution: projectVoiceActionExecutionResult('session.spawn_new', explicitFailure) }).execution)
          .toMatchObject({ ok: false, errorCode: 'agent_signed_out', details: spawnSettlement });
        expect(UiActionDispatchResultV1Schema.safeParse({ v: 1,
          execution: projectVoiceActionExecutionResult('session.spawn_new', { ...explicitFailure, unexpected: true }) }).success)
          .toBe(false);
        const refused = await executeReverseVoiceAction('session.spawn_new', { ...spawnInput, agentTarget: claudeTarget,
          creationKey: 'manual:reverse-signed-out' }, 'reverse-signed-out');
        expect(refused, JSON.stringify(refused)).toMatchObject({ v: 1, execution: {
          ok: false, errorCode: 'agent_signed_out', details: spawnSettlement,
        } });
      }
      expect(explicitFailure).not.toHaveProperty('alternativeAgent');
      expect(readAgent('claude')).toMatchObject({ state: 'needsSignIn', stale: false, signIn: { native: { status: 'signedOut' } } });
      expect(readAgent('codex')).toMatchObject({ state: 'ready', stale: false });
      // With no ready Agent the Account's own default is still the one tried: its Machine names why it refused.
      await refreshSignInFacts(false);
      daemonRpc.mockClear();
      const unavailable = JSON.parse(await invokeCreate('voice-none-ready', { ...spawnInput, creationKey: 'manual:voice-none-ready' }));
      expect(unavailable).toMatchObject({ ok: false, errorCode: 'agent_signed_out', details: spawnSettlement,
        agentTarget: claudeTarget });
      expect(onSetupRequired).not.toHaveBeenCalled();
      expect(unavailable).not.toHaveProperty('alternativeAgent');
      // A failure after selecting the ready default may offer another ready Agent.
      await refreshSignInFacts(true);
      spawnSettlement = startupFailure;
      const failed = JSON.parse(await invokeCreate('voice-signed-out-failure', { ...spawnInput, creationKey: 'manual:voice-signed-out' }));
      expect(failed).toMatchObject({ agentTarget: claudeTarget,
        alternativeAgent: { label: 'Codex', agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
        errorMessage: expect.stringContaining('Codex') });
      // Retained facts do not promise runnable alternatives after presence loss.
      storage.getState().applyMachineActivityUpdates([{ id: 'm1', active: false, activeAt: Date.now() }], { sourceServerId: homeA });
      const stale = JSON.parse(await invokeCreate('voice-signed-out-stale', { ...spawnInput, creationKey: 'manual:voice-signed-out-stale' }));
      expect(stale).not.toHaveProperty('alternativeAgent');
    }
    if (rememberedDefault) {
      // A daemon startup refusal must retain its cause and name the selected Agent.
      const { SessionSpawnNewResultV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
      spawnSettlement = SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'spawn_failed', retryable: false,
        launchError: { kind: 'launch_error', code: 'agent_startup_failed', message: 'Agent startup failed',
          failureCause: { phase: 'client_start', failureReason: 'unclassified_provider_error',
            providerErrorMessage: 'Cannot call write after a stream was destroyed' } } });
      const failed = JSON.parse(await invokeCreate('voice-spawn-startup-failed', {
        ...spawnInput, creationKey: 'manual:voice-startup-failure',
      }));
      expect(failed).toMatchObject({ ok: false, errorCode: 'spawn_failed', details: spawnSettlement,
        failureCause: { phase: 'session.launch.client_start', errorCode: 'agent_startup_failed' },
        agentTarget: selectedAgentTarget,
        errorMessage: expect.stringContaining('codex') });
      expect(failed.errorMessage).toContain('Cannot call write after a stream was destroyed');
    }
  });

  it('rejects retired flat spawnSession arguments before dispatching', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const response = JSON.parse(await tools.spawnSession({ tag: 't1' }));

    expect(response).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
    expect(daemonRpc).not.toHaveBeenCalled();
  });

  it('lists recent paths without exposing raw paths', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.listRecentPaths({ limit: 10 });
    const parsed = JSON.parse(res);
    expect(parsed, res).toMatchObject({ ok: true });
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.items.length).toBeGreaterThan(0);
    expect(parsed.items.every((item: any) => typeof item.label === 'string')).toBe(true);
    expect(parsed.items.every((item: any) => !String(item.label ?? '').includes('/tmp/'))).toBe(true);
    expect(parsed.items.every((item: any) => !String(item.label ?? '').includes('/Users/alice/'))).toBe(true);
  });

  it('disambiguates duplicate path labels with human-readable path tails', async () => {
    state.authoringMemory.recentMachinePaths = [
      { machineId: 'm1', path: '/Users/leeroy/workspaces/apps/leeroy' },
      { machineId: 'm1', path: '/Users/leeroy/workspaces/docs/leeroy' },
    ];
    storage.setState({ sessions: {
      ...storage.getState().sessions,
      s3: createSessionFixture({
        id: 's3',
        serverId: homeA,
        active: true,
        presence: 'online',
        updatedAt: 3000,
        metadata: { path: '/Users/leeroy/workspaces/apps/leeroy', machineId: 'm1', host: 'a-host', summary: { text: 'Apps session', updatedAt: 3000 } },
      }),
      s4: createSessionFixture({
        id: 's4',
        serverId: homeA,
        active: true,
        presence: 'online',
        updatedAt: 4000,
        metadata: { path: '/Users/leeroy/workspaces/docs/leeroy', machineId: 'm1', host: 'a-host', summary: { text: 'Docs session', updatedAt: 4000 } },
      }),
    } });

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.listRecentPaths({ limit: 10 });
    const parsed = JSON.parse(res);

    expect(parsed).toMatchObject({ ok: true });
    expect(parsed.items.map((item: any) => item.label)).toEqual(
      expect.arrayContaining([
        'apps/leeroy — a-host',
        'docs/leeroy — a-host',
      ]),
    );
  });

  it('lists only the requested machine paths when another machine shares the same collapsed label', async () => {
    state.settings.voice.privacy.shareDeviceInventory = true;
    state.authoringMemory.recentMachinePaths = [
      { machineId: 'm1', path: '/Users/leeroy' },
      { machineId: 'm1_alias', path: '/Users/leeroy' },
    ];
    storage.setState({ machines: {
      ...storage.getState().machines,
      m1_alias: createMachineFixture({ id: 'm1_alias', metadata: { ...createMachineFixture().metadata!, host: 'a-host' } }),
    }, sessions: {
      ...storage.getState().sessions,
      s5: createSessionFixture({
        id: 's5',
        serverId: homeA,
        active: true,
        presence: 'online',
        updatedAt: 5000,
        metadata: { path: '/Users/leeroy', machineId: 'm1_alias', host: 'a-host', summary: { text: 'Alias workspace session', updatedAt: 5000 } },
      }),
    } });

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.listRecentPaths({ limit: 10, machineId: 'm1' });
    const parsed = JSON.parse(res);

    expect(parsed).toMatchObject({ ok: true });
    expect(parsed.items.some((item: any) => item.label === 'leeroy — a-host')).toBe(true);
    expect(parsed.items.every((item: any) => item.machineId === undefined)).toBe(true);
    expect(parsed.items.every((item: any) => !String(item.label ?? '').includes('m1_alias'))).toBe(true);
  });

  it('can list machines and servers for voice discovery', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const machinesRaw = await tools.listMachines({ limit: 10 });
    const machines = JSON.parse(machinesRaw);
    expect(machines).toMatchObject({ ok: true });
    expect(Array.isArray(machines.items)).toBe(true);
    expect(machines.items.map((m: any) => m.machineId)).toContain('m1');

    const serversRaw = await tools.listServers({ limit: 10 });
    const servers = JSON.parse(serversRaw);
    expect(servers).toMatchObject({ ok: true });
    expect(Array.isArray(servers.items)).toBe(true);
    expect(servers.items.map((s: any) => s.serverId)).toContain(homeA);
  });

  it('fails closed for inventory tools when shareDeviceInventory is disabled', async () => {
    state.settings.voice.privacy = { ...state.settings.voice.privacy, shareDeviceInventory: false };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const machinesRaw = await tools.listMachines({ limit: 10 });
    expect(JSON.parse(machinesRaw)).toMatchObject({ ok: false, errorCode: 'action_disabled' });

    const pathsRaw = await tools.listRecentPaths({ limit: 10 });
    expect(JSON.parse(pathsRaw)).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  });

  it.each(['direct', 'discovered'] as const)('lists ready backends on the admitted realtime Voice Machine after preferences move (%s)', async (entry) => {
    const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
    const { getVoiceSessionSnapshot, setVoiceSessionSnapshot } = await import('@/voice/session/voiceSessionStore');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { rememberLastUsedBackendSelection, readLastUsedBackendSelection } = await import('@/sync/domains/state/newSessionTargetUiState');
    const { MACHINE_PLAIN_DATA_KEY_MARKER } = await import('@happier-dev/protocol/machines/machineStoredContent');
    const { PluginProjectionV2Schema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
    const { QualifiedConnectedAccountGroupV4Schema } = await import('@happier-dev/protocol/connect/qualifiedConnectedAccountsV4');
    const { ConnectedAccountCatalogRecordV1Schema } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
    const { applyConnectedAccountCatalogSnapshot } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
    const { getServerFeaturesSnapshot, primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const { FeaturesResponseSchema } = await import('@happier-dev/protocol/features/payload/featuresResponseSchema');
    const { publishMachineContributionRegistryProjectionInvalidation } = await import('@/sync/ops/machineContributionRegistryProjectionRevision');
    const previousSnapshot = getVoiceSessionSnapshot();
    onTestFinished(() => setVoiceSessionSnapshot(previousSnapshot));
    await publishMachineInventoryForTest(account.scope, ['m1', 'm2'].map(id => createMachineFixture({
      id, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, storageMode: 'plain', presenceProtocolVersion: 1,
    })));
    rememberLastUsedBackendSelection(storage.getState().settingsScope, {
      lastUsedAgent: 'claude', lastUsedBackendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    });
    expect(readLastUsedBackendSelection(storage.getState().settingsScope)).toMatchObject({ lastUsedAgent: 'claude',
      lastUsedBackendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } });
    const inventory = createReadyMachineAgentInventoryFixture([{ agentId: 'claude', title: 'Claude' }, { agentId: 'codex', title: 'Codex' }]);
    const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    const identity = { pluginId: 'happier.agent.codex', localId: 'codex' };
    const projection = PluginProjectionV2Schema.parse({ ...inventory.projection,
      agentsById: { ...inventory.projection.agentsById,
        codex: { ...inventory.projection.agentsById.codex, identity,
          connectedAccounts: [{ purpose: 'primary', service, credentialKinds: ['oauth'] }] } },
      familiesById: { connectedAccounts: { family: 'connectedAccounts', entriesById: { 'happier.agent.codex/openai-codex': {
        id: service.localId, serviceId: service.localId, pluginId: service.pluginId, title: 'ChatGPT',
        provenance: 'external', sourceKind: 'installed', capabilities: [], diagnostics: [],
        availability: { state: 'available', reason: 'resolved' },
        authentication: { defaultModeId: 'oauth', modes: [{ id: 'oauth', kind: 'oauthAuthorizationCode',
          callbackUrl: 'http://127.0.0.1:4000/auth/callback', pkce: 'required', outcomeReconciliation: 'providerCheck' }] },
      } } } },
    });
    storage.setState({ profileScope: account.scope, profile: { ...storage.getState().profile,
      connectedAccountsV4: [{ ref: { service, accountId: 'work' }, revisionSemantics: 'revisioned',
        credentialRevision: 'revision-1', status: 'connected', kind: 'oauth', authenticationModeId: 'oauth',
        configurationReady: true, configurationRevision: null, displayName: 'Work account', scopes: [] }],
      connectedAccountGroupsV4: [QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId: 'pool' },
        incarnation: 'pool:1', displayName: 'Codex pool', generation: 1, runtimeStateRevision: 1, policy: {},
        activeConnectedAccountId: 'work', state: {}, members: [{ v: 1, connectedAccountId: 'work', state: {}, createdAt: 0, updatedAt: 0 }],
        createdAt: 0, updatedAt: 0 })],
    } });
    const features = await getServerFeaturesSnapshot({ serverId: homeA });
    if (features.status !== 'ready') throw new Error('Expected admitted Account feature snapshot');
    primeServerFeaturesSnapshot({ serverId: homeA, snapshot: { ...features, features: FeaturesResponseSchema.parse({
      ...features.features, capabilities: { ...features.features.capabilities,
        connectedServices: { qualifiedAccounts: { protocolVersion: 4 } } },
    }) } });
    applyConnectedAccountCatalogSnapshot(account.scope, 'purposes', { status: 'ready', revision: 1,
      record: ConnectedAccountCatalogRecordV1Schema.parse({ key: 'purposes', value: { v: 1, bindings: [{
        purpose: { consumer: identity, purpose: 'primary' }, target: { kind: 'group', service, groupId: 'pool' },
      }] } }),
    }, true);
    const signedOut = { ...inventory.capabilities, results: Object.fromEntries(Object.entries(inventory.capabilities.results)
      .map(([key, result]) => [key, { ...result, data: { ...result.data,
        signIn: { ...result.data.signIn, status: 'signedOut' }, isLoggedIn: false,
        authStatus: { state: 'logged_out', checkedAt: 1 } } }])) };
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) return { protocolVersion: 1, projection };
      if (request.method === RPC_METHODS.CAPABILITIES_DETECT) return request.sessionId === 'm1'
        ? signedOut : inventory.capabilities;
      if (request.method === RPC_METHODS.DAEMON_AGENTS_INSTALL_LIST) return { jobs: [] };
      throw new Error(`Unexpected Voice inventory RPC: ${request.method}`);
    });
    for (const machineId of ['m1', 'm2']) publishMachineContributionRegistryProjectionInvalidation({ serverId: homeA, machineId }, 'authority');
    const adapterId = 'test.voice.provider/conversation';
    const controlSessionId = 'admitted-backend-list';
    setVoiceSessionSnapshot({ adapterId, sessionId: controlSessionId, status: 'connected', mode: 'idle', canStop: true,
      recoveryTarget: { serverId: homeA, machineId: 'm1', machineLabel: 'Admitted Machine', agentRuntime: null } });
    const owner = createVoiceRuntimeAttemptBindingOwner();
    bindVoiceRuntimeAttemptBinding({ owner, binding: { adapterId, controlSessionId,
      conversationSessionId: 's1', conversationSessionAddress: { serverId: homeA, sessionId: 's1' },
      transcriptMode: 'synthetic', targetSessionAddress: null, updatedAt: 1 } });
    storage.setState(current => ({ settings: { ...current.settings, voice: { ...current.settings.voice,
      executionMachine: { mode: 'fixed', machineId: 'm2' } } } }));
    const lease = createBundledConversationRuntimeHostLease();
    const barrier = lease.host.createToolBarrier({ adapterId, controlSessionId, resolveSessionId: () => null,
      submitResults: async () => {}, continueResponse: async () => {} });
    onTestFinished(() => { barrier.dispose(); lease.revoke(); unbindVoiceRuntimeAttemptBindingIfOwned({ conversationSessionId: 's1', owner }); });
    const list = async (responseId: string, input: Record<string, import('@happier-dev/protocol/voice/realtime/events').VoiceRealtimeJsonValue>) => {
      const batch = await barrier.run({ responseId, calls: [{ v: 1, responseId, callId: responseId, order: 0,
        toolName: entry === 'direct' ? 'listAgentBackends' : 'action_execute',
        arguments: entry === 'direct' ? input : { actionId: 'agents.backends.list', input } }] });
      expect(batch.results[0], JSON.stringify(batch)).toMatchObject({ status: 'success' });
      const value = batch.results[0]?.output;
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected backend inventory output');
      return entry === 'direct' ? value : Reflect.get(value, 'result');
    };
    const listed = await list('admitted-list', {});
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { readMachineAgentsForScope } = await import('@/agents/machineAgents/useMachineAgents');
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('Expected admitted Account lifetime');
    const admittedAgents = readMachineAgentsForScope(lifetime, 'm1').agents;
    expect(admittedAgents.find(agent => agent.agentId === 'claude')).toMatchObject({ state: 'needsSignIn',
      signIn: { status: 'signedOut', native: { status: 'signedOut' } } });
    expect(admittedAgents.find(agent => agent.agentId === 'codex')).toMatchObject({ state: 'ready',
      signIn: { status: 'signedIn', native: { status: 'signedOut' }, via: { kind: 'connected', profileLabel: 'Work account' } } });
    expect(listed).toMatchObject({ executionTarget: { serverId: homeA, machineId: 'm1' }, defaultTargetKey: 'agent:happier.agent.codex/codex', items: expect.arrayContaining([
      expect.objectContaining({ agentId: 'claude', readiness: 'needsSignIn' }),
      expect.objectContaining({ agentId: 'codex', readiness: 'ready' }),
    ]) });
    expect(new Set(daemonRpc.mock.calls.map(([request]) => request.sessionId))).toEqual(new Set(['m1']));
    daemonRpc.mockClear();
    const explicit = await list('explicit-machine-list', { machineId: 'm2' });
    expect(explicit).toMatchObject({ executionTarget: { serverId: homeA, machineId: 'm2' }, defaultTargetKey: 'agent:happier.agent.claude/claude', items: expect.arrayContaining([
      expect.objectContaining({ agentId: 'claude', readiness: 'ready' }),
    ]) });
    expect(new Set(daemonRpc.mock.calls.map(([request]) => request.sessionId))).toEqual(new Set(['m2']));
  });

  it('can list agent backends and models for spawning via voice', async () => {
    const { getAppliedActiveServerSnapshot, publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const incumbentHome = getAppliedActiveServerSnapshot();
    publishAppliedActiveServerSnapshot({ ...incumbentHome, serverId: 'srv_voice_tools_a' });
    onTestFinished(() => publishAppliedActiveServerSnapshot(incumbentHome));
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1',
      currentSessionAddress: { serverId: homeA, sessionId: 's1' },
    });

    const backendsRaw = await tools.listAgentBackends({});
    const backends = JSON.parse(backendsRaw);
    expect(backends, backendsRaw).toMatchObject({ ok: true });
    expect(Array.isArray(backends.items)).toBe(true);
    expect(backends.items.length).toBeGreaterThan(0);

    const modelsRaw = await tools.listAgentModels({ agentId: 'claude' });
    const models = JSON.parse(modelsRaw);
    expect(models).toMatchObject({ ok: true });
    expect(Array.isArray(models.items)).toBe(true);
    expect(models.items.map((m: any) => m.modelId)).toContain('default');
  });

  it('names recent paths in full once the person shares file paths', async () => {
    state.settings.voice.privacy = {
      ...state.settings.voice.privacy,
      shareDeviceInventory: true,
      shareFilePaths: true,
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const pathsRaw = await tools.listRecentPaths({ limit: 10 });
    const parsed = JSON.parse(pathsRaw);
    expect(parsed.ok).toBe(true);
    expect(parsed.items.length).toBeGreaterThan(0);
    expect(parsed.items.every((item: any) => typeof item.machineId === 'string' && Boolean(item.path) && item.label === item.path)).toBe(true);
  });

  it('opens an exact Home-qualified session without re-inferring its Home from cache or focus', async () => {

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });

    const res = await tools.openSession({ sessionId: 's_other' }, { serverId: homeB });
    expect(JSON.parse(res)).toMatchObject({ ok: true, sessionId: 's_other' });
    expect(getActiveServerSnapshot().serverId).toBe(homeB);
    expect(routerNavigate).toHaveBeenCalledWith(`/session/s_other?serverId=${homeB}`, expect.any(Object));
  });

  it('uses the captured target Home for a newly created Session before list hydration', async () => {
    const targetSessionId = 'created-before-list-hydration';
    const target = createSessionFixture({ id: targetSessionId, serverId: homeA, active: true,
      encryptionMode: 'plain',
      agentState: { controlledByUser: false, requests: {
        permission: { kind: 'permission', tool: 'Bash', arguments: { command: "printf 'APPLE' > first.txt" }, createdAt: 1 },
      } } });
    sessionDetailReplies.set(targetSessionId, target);

    const tools = createVoiceToolHandlers({ resolveSessionId: () => targetSessionId,
      currentSessionAddress: { serverId: homeA, sessionId: targetSessionId } });
    const result = JSON.parse(await tools.action_execute!({ actionId: 'session.status.get',
      input: { sessionId: targetSessionId, live: true } }, { effectId: 'created-status' }));

    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: {
      session: { id: targetSessionId }, pendingRequests: [{ requestId: 'permission', kind: 'permission', tool: 'Bash' }],
    } });
    expect(sessionDetailReads).toContain(targetSessionId);
  });

  it('resolves a unique natural Session title through the complete mounted Sessions corpus', async () => {
    retainVoiceSessionReferenceCorpus({
      addresses: [{ serverId: homeA, sessionId: 's_matrix' }],
      complete: true,
    });

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await tools.openSession({ sessionTitle: 'Session QA Voice Matrix' }));

    expect(result).toMatchObject({ ok: true, sessionId: 's_matrix' });
    expect(routerNavigate).toHaveBeenCalledWith(`/session/s_matrix?serverId=${homeA}`, expect.any(Object));
  });

  it('finds a Session by its name beside the hidden Session that keeps Voice’s own history, not beside one that can’t be read', async () => {
    const openMatrixBeside = async (sessionId: string) => {
      retainVoiceSessionReferenceCorpus({ addresses: ['s_matrix', sessionId].map(id => ({ serverId: homeA, sessionId: id })), complete: true });
      return JSON.parse(await createVoiceToolHandlers({ resolveSessionId: () => null }).openSession({ sessionTitle: 'Session QA Voice Matrix' }));
    };
    expect(await openMatrixBeside('sys_voice')).toMatchObject({ ok: true, sessionId: 's_matrix' });
    routerNavigate.mockClear();

    state.sessionListRowsByServerId[homeA].s_unreadable = createSessionListRenderableSessionFixture({
      id: 's_unreadable', metadataLayoutVersion: 1, metadataUnavailable: true, metadata: null,
    });
    expect(await openMatrixBeside('s_unreadable')).toMatchObject({ ok: false, errorCode: 'session_lookup_incomplete' });
    expect(routerNavigate).not.toHaveBeenCalled();
  });

  it.each([
    ['with its Home', () => ({ serverId: homeA })],
    ['without its Home', () => ({})],
  ])('resolves the spoken name when an id %s points somewhere else', async (_case, home) => {
    const ledger = createSessionFixture({ id: 'red-ledger', serverId: homeA, active: true, encryptionMode: 'plain',
      metadata: { summaryText: 'Red Ledger', path: '/work/ledger', host: 'm1', machineId: 'm1' } });
    state.sessionListRowsByServerId[homeA][ledger.id] = createSessionListRenderableSessionFixture({
      id: ledger.id, metadata: { summaryText: 'Red Ledger' },
    });
    retainVoiceSessionReferenceCorpus({ addresses: ['s_matrix', ledger.id].map(sessionId => ({ serverId: homeA, sessionId })), complete: true });
    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });

    const missing = JSON.parse(await tools.openSession({ ...home(), sessionId: 's_matrix', sessionTitle: 'Missing ledger' }));
    expect(missing).toMatchObject({ ok: false, errorCode: 'session_not_found' });
    expect(missing.details.candidates).toBeUndefined();
    expect(routerNavigate).not.toHaveBeenCalled();

    const opened = JSON.parse(await tools.openSession({ ...home(), sessionId: 's_matrix', sessionTitle: 'Red Ledger' }));
    expect(opened).toMatchObject({ ok: true, sessionId: ledger.id });

    for (const chosen of [{ sessionId: 's_matrix' }, {}]) {
      const named = JSON.parse(await tools.openSession({ ...home(), ...chosen, sessionTitle: 'session qa voice matrix' }));
      expect(named).toMatchObject({ ok: true, sessionId: 's_matrix' });
    }
  });

  it.each([
    ['the Home cannot be read', 'first'],
    ['its second page cannot be read', 'second'],
  ] as const)('keeps a feature-off ordinary title incomplete while %s, and opens it once the list was read to its end', async (_case, page) => {
    retainOrdinaryVoiceSessionReferenceCorpus({ selectedServerIds: [homeA] });
    const restoreList = failSessionListPage(page);

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await tools.openSession({ sessionTitle: 'Session QA Voice Matrix' }));

    expect(result).toMatchObject({ ok: false, errorCode: 'session_lookup_incomplete' });
    expect(routerNavigate).not.toHaveBeenCalled();

    restoreList();
    const read = JSON.parse(await tools.openSession({ sessionTitle: 'Session QA Voice Matrix' }));
    expect(read).toMatchObject({ ok: true, sessionId: 's_matrix' });
  });

  it('does not treat an exhausted empty feature-off ordinary corpus as authoritative absence', async () => {
    state.ordinarySessionListMembershipByServerId[homeA] = [];
    retainOrdinaryVoiceSessionReferenceCorpus({ selectedServerIds: [homeA] });
    const restoreList = failSessionListPage('first');

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await tools.openSession({ sessionTitle: 'Missing session' }));

    expect(result).toMatchObject({ ok: false, errorCode: 'session_lookup_incomplete' });

    restoreList();
    expect(JSON.parse(await tools.openSession({ sessionTitle: 'Missing session' })))
      .toMatchObject({ ok: false, errorCode: 'session_not_found' });
  });

  it('uses the focused retained Sessions corpus when another data-active pane remains mounted', async () => {
    retainVoiceSessionReferenceCorpus({
      addresses: [{ serverId: homeB, sessionId: 's_other' }],
      complete: true,
      sourceScopeKey: 'background-pane',
      referenceCorpusActive: false,
    });
    retainVoiceSessionReferenceCorpus({
      addresses: [{ serverId: homeA, sessionId: 's_matrix' }],
      complete: true,
      sourceScopeKey: 'focused-pane',
      referenceCorpusActive: true,
    });

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await tools.openSession({ sessionTitle: 'Session QA Voice Matrix' }));

    expect(result).toMatchObject({ ok: true, sessionId: 's_matrix' });
    expect(routerNavigate).toHaveBeenCalledWith(`/session/s_matrix?serverId=${homeA}`, expect.any(Object));
  });

  it('fails duplicate natural Session ids and titles as ambiguous through the mounted Sessions corpus', async () => {
    state.sessionListRowsByServerId[homeB].s_matrix = {
      ...state.sessionListRowsByServerId[homeA].s_matrix,
      metadata: { summaryText: 'Session QA Voice Matrix', path: '/tmp/other' },
    };
    state.ordinarySessionListMembershipByServerId[homeB] = ['s_matrix'];
    retainVoiceSessionReferenceCorpus({
      addresses: [
        { serverId: homeA, sessionId: 's_matrix' },
        { serverId: homeB, sessionId: 's_matrix' },
      ],
      complete: true,
    });

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const titleResult = JSON.parse(await tools.openSession({ sessionTitle: 'Session QA Voice Matrix' }));
    const idResult = JSON.parse(await tools.openSession({ sessionId: 's_matrix' }));

    expect(titleResult).toMatchObject({ ok: false, errorCode: 'session_id_ambiguous' });
    expect(idResult).toMatchObject({ ok: false, errorCode: 'session_id_ambiguous' });
    expect(routerNavigate).not.toHaveBeenCalled();
  });

  it('tells two Sessions of one name apart for the person, with only what they share with Voice', async () => {
    state.sessionListRowsByServerId[homeA].s_older = {
      ...state.sessionListRowsByServerId[homeA].s_matrix,
      id: 's_older', updatedAt: 1, metadata: { summaryText: 'Session QA Voice Matrix', path: '/work/backend' },
    };
    state.sessionListRowsByServerId[homeA].s_matrix.metadata = { summaryText: 'Session QA Voice Matrix', path: '/work/website' };
    retainVoiceSessionReferenceCorpus({
      addresses: ['s_matrix', 's_older'].map(sessionId => ({ serverId: homeA, sessionId })), complete: true,
    });

    const refused = JSON.parse(await createVoiceToolHandlers({ resolveSessionId: () => null })
      .openSession({ sessionTitle: 'Session QA Voice Matrix' }));
    const { redactVoiceToolResultForProvider } = await import('@/voice/context/redactVoiceToolResult');
    const told = (share: boolean) => redactVoiceToolResultForProvider('openSession', refused, {
      shareSessionSummary: share, shareFilePaths: share, sharePermissionRequests: true });

    expect(told(true)).toMatchObject({ ok: false, errorCode: 'session_id_ambiguous', details: {
      nextStep: expect.any(String), candidates: [
        { serverId: homeA, sessionId: 's_matrix', title: 'Session QA Voice Matrix', locationLabel: 'website', updatedAt: expect.any(Number) },
        { serverId: homeA, sessionId: 's_older', title: 'Session QA Voice Matrix', locationLabel: 'backend', updatedAt: 1 },
      ] } });
    expect(told(false)).toMatchObject({ details: { nextStep: refused.details.nextStep } });
    const withheld = JSON.stringify(told(false));
    expect(withheld).toContain('s_older');
    for (const hidden of ['Matrix', 'website', 'backend']) expect(withheld).not.toContain(hidden);
    expect(routerNavigate).not.toHaveBeenCalled();
  });

  it.each(['open', 'send'] as const)('can %s the older qualified candidate offered from page two', async (action) => {
    const title = 'Winter plan';
    const newer = createSessionFixture({ id: 'winter-newer', serverId: homeA, updatedAt: 20,
      active: true, encryptionMode: 'plain', metadata: { summaryText: title, path: '/work/newer', host: 'm1', machineId: 'm1' } });
    const older = createSessionFixture({ id: 'winter-older', serverId: homeA, updatedAt: 10,
      active: true, encryptionMode: 'plain', metadata: { summaryText: title, path: '/work/older', host: 'm1', machineId: 'm1' } });
    sessionDetailReplies.set(older.id, older);
    retainVoiceSessionReferenceCorpus({ addresses: [{ serverId: homeA, sessionId: newer.id }], complete: false });
    const answers = account.request.getMockImplementation()!;
    account.request.mockImplementation(createCompactSessionListFetchBoundary(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== '/v2/sessions' || url.origin !== homeUrlA) return answers(input, init);
      const secondPage = url.searchParams.get('cursor') === 'winter-page-two';
      const session = secondPage ? older : newer;
      return Response.json(createSessionListSourceFixture({ sessions: [sessionHttpRecord(session.id, homeA, session)],
        hasNext: !secondPage, nextCursor: secondPage ? null : 'winter-page-two' }));
    }));

    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const refused = JSON.parse(await tools.openSession({ sessionId: 's_matrix', sessionTitle: title }));
    expect(refused).toMatchObject({ ok: false, errorCode: 'session_id_ambiguous', details: { candidates: [
      expect.objectContaining({ sessionId: newer.id }), expect.objectContaining({ sessionId: older.id }),
    ] } });
    const { sessionId, serverId } = refused.details.candidates[1];
    if (action === 'open') {
      const opened = JSON.parse(await tools.openSession({ sessionId, serverId }));
      expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true, sessionId: older.id });
      expect(routerNavigate).toHaveBeenCalledWith(`/session/${older.id}?serverId=${serverId}`, expect.any(Object));
    } else {
      const sent = JSON.parse(await tools.sendSessionMessage({ sessionId: { selector: 'sessions', addresses: [{ sessionId, serverId }] },
        message: 'Please run the checks.', reply: 'none' },
        { effectId: 'winter-candidate-send' }));
      expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true, kind: 'fanout', results: [
        { target: { sessionId, serverId }, result: { ok: true } },
      ] });
      expectVoicePendingInput(older.id, 'Please run the checks.');

      const finished = JSON.parse(await tools.sendSessionMessage({ sessionId: 's_matrix', sessionTitle: title,
        message: 'Please run these too.', reply: 'none' }, { effectId: 'winter-named-send' }));
      expect(finished).toMatchObject({ ok: false, errorCode: 'session_id_ambiguous', details: { candidates: [
        expect.objectContaining({ sessionId: newer.id }), expect.objectContaining({ sessionId: older.id }),
      ] } });

      pendingEnqueue.mockClear();
      const sentByName = JSON.parse(await tools.sendSessionMessage({ sessionId: older.id, sessionTitle: title,
        message: 'Please run these too.', reply: 'none' }, { effectId: 'winter-matching-send' }));
      expect(sentByName, JSON.stringify(sentByName)).toMatchObject({ ok: true });
      expectVoicePendingInput(older.id, 'Please run these too.');
    }
  });

  it('sends through the generic Voice Action to the spoken title when the id points to a different Home', async () => {
    const target = createSessionFixture({ id: 'named-checks', serverId: homeA, active: true, encryptionMode: 'plain',
      metadata: { summaryText: 'Named checks', path: '/work/checks', host: 'm1', machineId: 'm1' } });
    sessionDetailReplies.set(target.id, target);
    state.sessionListRowsByServerId[homeA][target.id] = createSessionListRenderableSessionFixture({
      id: target.id, metadata: { summaryText: 'Named checks' },
    });
    retainVoiceSessionReferenceCorpus({ addresses: [
      { serverId: homeA, sessionId: target.id }, { serverId: homeB, sessionId: 's_other' },
    ], complete: true });
    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await tools.action_execute({
      actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1,
      input: { sessionId: 's_other', sessionTitle: 'named checks.', message: 'Please run the checks.', reply: 'none' },
    }, { effectId: 'named-checks-send' }));
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expectVoicePendingInput(target.id, 'Please run the checks.');
    expect(pendingEnqueue).toHaveBeenCalledTimes(1);
  });

  it('acquires an absent Session title corpus while preserving known absence and incomplete coverage', async () => {
    retainVoiceSessionReferenceCorpus({
      addresses: [{ serverId: homeA, sessionId: 's_matrix' }],
      complete: true,
    });
    const completeTools = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(JSON.parse(await completeTools.openSession({ sessionTitle: 'Missing session' })))
      .toMatchObject({ ok: false, errorCode: 'session_not_found' });

    resetSessionListPaneRetentionForTests();
    const corpusHome = getServerProfileById(homeA);
    if (!corpusHome) throw new Error('Session corpus Home profile is missing');
    const absentCorpusTools = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(JSON.parse(await absentCorpusTools.openSession({ sessionTitle: 'Session QA Voice Matrix' })))
      .toMatchObject({ ok: true, status: 'opened', address: { serverId: corpusHome.id, sessionId: 's_matrix' } });
    expect(routerNavigate).toHaveBeenCalledWith(`/session/s_matrix?serverId=${corpusHome.id}`, expect.any(Object));
    routerNavigate.mockClear();

    retainVoiceSessionReferenceCorpus({
      addresses: [{ serverId: homeA, sessionId: 's_matrix' }],
      complete: false,
    });
    const restoreList = failSessionListPage('second');
    const incompleteTools = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(JSON.parse(await incompleteTools.openSession({ sessionTitle: 'Session QA Voice Matrix' })))
      .toMatchObject({ ok: false, errorCode: 'session_lookup_incomplete' });
    expect(routerNavigate).not.toHaveBeenCalled();

    restoreList();
    expect(JSON.parse(await incompleteTools.openSession({ sessionTitle: 'Session QA Voice Matrix' })))
      .toMatchObject({ ok: true, sessionId: 's_matrix' });
  });

  it('starts review on the exact captured Home while another Home is active', async () => {
    sessionDetailReplies.set('s_other', createSessionFixture({ id: 's_other', serverId: homeB, active: true,
      metadata: { ...createSessionFixture().metadata!, machineId: 'm1' },
    }));
    storage.getState().applyServerScopedSessionListRows(homeB, [createSessionListRenderableSessionFixture({
      ...state.sessionListRowsByServerId[homeB].s_other,
      metadata: { ...state.sessionListRowsByServerId[homeB].s_other.metadata, machineId: 'm1' },
    })], { source: 'ordinary', mode: 'replace' });
    const activeHome = await serveReviewStart({ serverUrl: homeUrlA, serverIdentityId: 'srv_voice_tools_a' }, 'run-wrong-home');
    const received = await serveReviewStart({ serverUrl: 'https://server-b.test', serverIdentityId: 'srv_voice_tools_b' }, 'run-other-review');
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : null) });
    const result = JSON.parse(await tools.startReview({ sessionId: 's_other', reviewers: [{ kind: 'engine', engineId: 'claude' }], instructions: 'Review the other Home.' }, { serverId: homeB }));
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, sessionId: 's_other', results: [
      { ok: true, result: { runId: 'run-other-review' } },
    ] });
    expect(received).toEqual([expect.objectContaining({
      input: expect.objectContaining({ sessionId: 's_other', instructions: 'Review the other Home.' }),
    })]);
    expect(activeHome).toEqual([]);
    expect(getActiveServerSnapshot().serverId).toBe(homeA);
  });

  it.each([
    { hasHome: false, expected: { ok: false, errorCode: 'approval_origin_unavailable' } },
    { hasHome: true, expected: { ok: true, kind: 'approval_request_created', actionId: 'ui.voice_global.reset' } },
  ])('keeps global agent memory intact until Voice reset approval (Home: $hasHome)', async ({ hasHome, expected }) => {
    const serverId = hasHome ? homeA : undefined;
    const current = state.settings.voice.providers.local_conversation;
    state.settings.voice.providers.local_conversation = {
      ...current,
      config: {
        ...current.config,
        agent: {
          ...current.config.agent,
          transcript: { persistenceMode: 'persistent' },
        },
      },
    };
    const tools = createVoiceToolHandlers({ resolveSessionId: () => null });

    const result = JSON.parse(await tools.resetGlobalVoiceAgent({}, {
      ...(serverId ? { serverId } : {}),
      effectId: 'effect-reset-approval',
    }));

    expect(result).toMatchObject(expected);
    const { readPersistentVoiceTranscriptEpoch } = await import('@/voice/persistence/voiceTranscriptMemory');
    expect(await readPersistentVoiceTranscriptEpoch()).toBe(0);
    if (serverId) {
      expect(result.artifactId).toEqual(expect.any(String));
      expect(artifactCreateRequests).toHaveBeenCalled();
    } else {
      expect(artifactCreateRequests).not.toHaveBeenCalled();
    }
  });

  it('advances transcript memory for an approved direct UI reset without writing preferences', async () => {
    const current = state.settings.voice.providers.local_conversation;
    state.settings.voice.providers.local_conversation = {
      ...current,
      config: {
        ...current.config,
        agent: {
          ...current.config.agent,
          transcript: { persistenceMode: 'persistent', epoch: 2 },
        },
      },
    };

    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');

    const result = await createDefaultActionExecutor().execute('ui.voice_global.reset', {}, {
      surface: 'ui', serverId: homeA, authority: 'present_user',
      presentUserConfirmation: { actionId: 'ui.voice_global.reset' },
    });
    expect(result).toMatchObject({ ok: true });
    const { readPersistentVoiceTranscriptEpoch } = await import('@/voice/persistence/voiceTranscriptMemory');
    expect(await readPersistentVoiceTranscriptEpoch()).toBe(1);
    expect(account.writes).toHaveLength(0);
  });
  it('teleports the voice agent to the resolved session root', async () => {
    const { writeVoiceConversationScopeMetadata } = await import('@/voice/persistence/voiceConversationScopeMetadata');
    const machineRow = createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-a' });
    const daemon = await createRetainedVoiceAgentRpcBoundary({ handleOtherRpc: async (method, input) => {
      if (method === RPC_METHODS.SPAWN_HAPPY_SESSION || method === RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE) {
        const request = SessionResumeRequestV1Schema.parse(input);
        expect(request.sessionId).toBe('carrier-1');
        return { type: 'success', sessionId: request.sessionId };
      }
      throw new Error(`Unexpected Voice teleport RPC: ${method}`);
    } });
    daemonRpc.mockImplementation(request => daemon.dispatch(request.method, request.payload));
    const harness = await createStandaloneVoicePolicyHarness({ mode: 'off', dispatch: daemon.dispatch,
      handleRequest: async (path, init) => {
        const pathname = new URL(path, 'https://voice.test').pathname;
        if (pathname === '/v1/machines') return Response.json([machineRow]);
        if (pathname === '/v1/machines/read-batch' && init?.method === 'POST') return createMachineReadBatchResponseFixture(init.body,
          id => id === machineRow.id ? machineRow : null);
        if (pathname === '/v1/machines/machine-1') return Response.json({ machine: machineRow });
        return null;
      },
      initializeSessionId: 'carrier-1',
      existingSession: { id: 'carrier-1', active: true, metadata: writeVoiceConversationScopeMetadata({
        path: '/repo', host: 'voice.test', machineId: 'machine-1', flavor: 'claude',
        permissionMode: 'read-only', connectedServices: { v: 2, bindingsByServiceId: {} },
        ...buildSystemSessionMetadataV1({ key: 'voice_conversation', hidden: true }),
        agentRuntimeCapabilitiesV1: { localControl: { supported: true } },
      } satisfies NonNullable<ReturnType<typeof createSessionFixture>['metadata']>, { kind: 'session_root', sessionRootId: 's1' }) },
      sessions: [createSessionFixture({ id: 's1', active: true, activeAt: Date.now(), metadata: {
        path: '/repo', host: 'voice.test', machineId: 'machine-1', flavor: 'claude',
        agentRuntimeCapabilitiesV1: { localControl: { supported: true } },
      } })],
    });
    const active = await harness.activateLocalAgent();
    const { voiceSessionBindingStore } = await import('@/voice/binding/voiceConversationBindingStore');
    try {
      const machine = createMachineFixture({ id: 'machine-1', activeAt: Date.now(),
        access: createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-a' }).access });
      storage.setState({ machines: { [machine.id]: machine },
        machineListByServerId: { [active.binding.conversationSessionAddress.serverId]: [machine] } });
      const scope = storage.getState().profileScope;
      if (!scope) throw new Error('Teleport fixture Account scope is missing');
      const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
      await publishMachineInventoryForTest(scope, [machine]);
      const { writeVoiceProviderSettingsConfig, readLocalConversationVoiceSettings } = await import('@/sync/domains/settings/voiceSettings');
      const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
      const voice = storage.getState().settings.voice;
      const config = readLocalConversationVoiceSettings(voice);
      storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: writeVoiceProviderSettingsConfig(voice, 'local_conversation', {
        ...config, conversationMode: 'agent', agent: { ...config.agent, teleportEnabled: true, stayInVoiceHome: false },
      }) }, storage.getState().settings));
      expect(readLocalConversationVoiceSettings(storage.getState().settings.voice).agent)
        .toMatchObject({ teleportEnabled: true, stayInVoiceHome: false });
      daemon.requests.length = 0;
      const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1',
        currentSessionAddress: { serverId: active.binding.conversationSessionAddress.serverId, sessionId: 's1' } });
      const result = JSON.parse(await tools.teleportVoiceAgentToSessionRoot({}));
      expect(result, JSON.stringify({ result, methods: daemon.requests.map(request => request.method) })).toMatchObject({ ok: true });
      expect(voiceSessionBindingStore.getState().getByConversationSessionId('carrier-1')).toMatchObject({
        targetSessionAddress: { serverId: getServerProfileById(active.binding.conversationSessionAddress.serverId)!.serverIdentityId, sessionId: 's1' },
      });
      expect(daemon.readRetainedRun()).toBeNull();
      expect(daemon.requests.filter(request => request.method === SESSION_RPC_METHODS.EXECUTION_RUN_STOP))
        .toEqual([{ method: SESSION_RPC_METHODS.EXECUTION_RUN_STOP, input: { runId: 'local-agent-run' } }]);
    } finally {
      await active.dispose();
      // Teleport persisted a replacement binding outside the original attempt's
      // ownership. Retire only this fixture's runtime projection before its Home.
      const bindings = voiceSessionBindingStore.getState();
      if (bindings.runtimeBindingsByConversationSessionId['carrier-1']?.conversationSessionAddress.serverId
        === active.binding.conversationSessionAddress.serverId) bindings.unbind('carrier-1');
      await harness.dispose();
    }
  });

  /** Voice reads the request out in one turn; only the person's next turn may answer it. */
  async function readOutSpokenDecision(requestKey: string) {
    const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const ledger = createVoiceSpokenDecisionLedger();
    const requestTurn = ledger.beginPersonTurn();
    ledger.recordRequestObserved(requestKey);
    ledger.markObservedRequestsReadOut();
    return { ledger, requestTurn, replyTurn: ledger.beginPersonTurn() };
  }

  it('keeps the active turn’s authority through a named tool', async () => {
    account.replaceVoice({ ...storage.getState().settings.voice, canApproveRequests: true });
    state = storage.getState();
    state.sessions.s1.agentState.requests = {
      currentRequest: { id: 'currentRequest', tool: 'Bash', kind: 'permission', arguments: { command: 'true' } },
    };
    sessionDetailReplies.set('s1', createSessionFixture({ ...state.sessions.s1, agentState: state.sessions.s1.agentState }));
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.SESSION_PERMISSION_RESPOND) return { ok: true };
      throw new Error(`Unexpected Voice RPC: ${request.method}`);
    });
    const decision = await readOutSpokenDecision('permission:s1:currentRequest');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1', decisionLedger: decision.ledger,
      currentSessionAddress: { serverId: homeA, sessionId: 's1' } });
    const input = { sessionId: 's1', requestId: 'currentRequest', decision: 'deny' };
    const effect = { actionId: 'session.permission.respond', input };
    for (const turnOrigin of ['synthetic', 'before_person_input'] as const) {
      const refusal = JSON.parse(await tools.action_execute!(effect, {
        serverId: homeA, callId: turnOrigin, turnOrigin, personTurnSeq: decision.replyTurn,
      }));
      expect(refusal, 'Voice must preserve the turn refusal').toMatchObject({ ok: false, errorCode: 'present_user_required' });
      expect(daemonRpc).not.toHaveBeenCalled();
      expect(state.sessions.s1.agentState.requests.currentRequest).toBeDefined();
      const { resolveVoiceToolResultHumanSummary } = await import('@/voice/context/resolveVoiceToolResultHumanSummary');
      const { t } = await import('@/text');
      expect(resolveVoiceToolResultHumanSummary({
        toolName: 'session_permission_respond', toolInput: input, toolResult: refusal,
        shareFilePaths: false, shareSessionSummary: false,
      })).toBe(t('voiceSurface.approvalTapRequired'));
    }
    // The words that only led up to the read-out decide nothing; the reply after it does.
    expect(JSON.parse(await tools.action_execute!(effect, {
      serverId: homeA, callId: 'earlier-turn', turnOrigin: 'person', personTurnSeq: decision.requestTurn,
    }))).toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });
    expect(daemonRpc).not.toHaveBeenCalled();
    const response = JSON.parse(await tools.action_execute!(effect, {
      serverId: homeA, callId: 'person-turn', turnOrigin: 'person', personTurnSeq: decision.replyTurn,
    }));
    expect(response, JSON.stringify(response)).toMatchObject({ ok: true });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([
      expect.objectContaining({ sessionId: 's1', method: RPC_METHODS.SESSION_PERMISSION_RESPOND,
        payload: expect.objectContaining({ id: 'currentRequest' }) }),
    ]);
  });

  it.each([
    { name: 'person answer', tool: 'named', decision: 'reject', enabled: true, origin: 'person', playback: 'completed', expected: 'done' },
    { name: 'consequential complete', tool: 'generic', decision: 'approve', enabled: true, origin: 'person', playback: 'completed', expected: 'done' },
    { name: 'consequential cancel', tool: 'named', decision: 'approve', enabled: true, origin: 'person', playback: 'cancelled', expected: 'withdrawn' },
    { name: 'OFF', tool: 'generic', decision: 'approve', enabled: false, origin: 'person', playback: 'completed', expected: 'approval' },
    { name: 'app turn', tool: 'named', decision: 'approve', enabled: true, origin: 'synthetic', playback: 'completed', expected: 'refused' },
    { name: 'initial turn', tool: 'named', decision: 'approve', enabled: true, origin: 'before_person_input', playback: 'completed', expected: 'refused' },
    { name: 'End', tool: 'generic', decision: 'approve', enabled: true, origin: 'person', playback: 'end', expected: 'cancelled' },
  ] as const)('uses shared spoken confirmation for a question answer ($name)', async scenario => {
    account.replaceVoice({ ...storage.getState().settings.voice, canApproveRequests: scenario.enabled });
    account.replaceSettings(settingsParse({ ...storage.getState().settings, actionsSettingsV1: { v: 1 } }));
    state = storage.getState();
    state.sessions.s1.agentState.requests = {
      req_plan: { id: 'req_plan', tool: 'ExitPlanMode', kind: 'user_action', arguments: {} },
    };
    sessionDetailReplies.set('s1', createSessionFixture({ ...state.sessions.s1, agentState: state.sessions.s1.agentState }));
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.SESSION_USER_ACTION_ANSWER) return { ok: true };
      throw new Error(`Unexpected Voice daemon RPC: ${request.method}`);
    });
    const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
    setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'answer-call',
      status: 'connected', mode: 'listening', canStop: true });
    let readBack = false;
    const spoken = await readOutSpokenDecision('user_action:s1:req_plan');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1', decisionLedger: spoken.ledger, playHostText: async ({ text }) => {
      expect(text).toBeTruthy();
      expect(daemonRpc).not.toHaveBeenCalled();
      readBack = true;
      if (scenario.playback === 'end') resetVoiceSessionStoreForTests();
      return { status: scenario.playback === 'cancelled' ? 'cancelled' as const : 'completed' as const };
    } });
    const input = { decision: scenario.decision };
    const context = { callId: 'spoken-answer', turnOrigin: scenario.origin, personTurnSeq: spoken.replyTurn };
    try {
      const response = JSON.parse(await (scenario.tool === 'named'
        ? tools.answerUserActionRequest(input, context)
        : tools.action_execute!({ actionId: 'session.user_action.answer', input }, context)));
      const result = scenario.tool === 'generic' && response.ok ? { ok: true, ...response.result } : response;
      expect(readBack, JSON.stringify(response)).toBe(scenario.enabled && scenario.origin === 'person' && scenario.decision === 'approve');
      if (scenario.expected === 'done') {
        expect(result, JSON.stringify(response)).toMatchObject({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_plan' });
        expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
          serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
          payload: { id: 'req_plan', approved: scenario.decision === 'approve', answeringClientCategory: undefined },
        }]);
        expect(artifactCreateRequests).not.toHaveBeenCalled();
      } else {
        expect(result, JSON.stringify(response)).toMatchObject(scenario.expected === 'approval'
          ? { ok: true, kind: 'approval_request_created', actionId: 'session.user_action.answer' }
          : { ok: false, errorCode: ({ refused: 'present_user_required', withdrawn: 'approval_canceled', cancelled: 'cancelled' } as const)[scenario.expected] });
        if (scenario.expected === 'approval') expect(artifactCreateRequests).toHaveBeenCalledOnce();
        expect(daemonRpc).not.toHaveBeenCalled();
        expect(state.sessions.s1.agentState.requests.req_plan).toBeDefined();
      }
    } finally { resetVoiceSessionStoreForTests(); }
  });

  it.each([
    { tool: 'named', staleId: undefined },
    { tool: 'generic', staleId: undefined },
    { tool: 'generic', staleId: 'old' },
  ] as const)('binds a spoken answer to the exact question ($tool, requestId=$staleId)', async ({ tool, staleId }) => {
    account.replaceVoice({ ...storage.getState().settings.voice, canApproveRequests: true });
    account.replaceSettings(settingsParse({ ...storage.getState().settings, actionsSettingsV1: { v: 1 } }));
    state = storage.getState();
    const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
    setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'answer-call',
      status: 'connected', mode: 'listening', canStop: true });
    onTestFinished(resetVoiceSessionStoreForTests);
    const show = (id: string, question: string) => {
      state.sessions.s1.agentState.requests = {
        [id]: { id, tool: 'AskUserQuestion', kind: 'user_action',
          arguments: { questions: [{ question, options: [{ label: 'Yes' }] }] } },
      };
      sessionDetailReplies.set('s1', createSessionFixture({ ...state.sessions.s1, agentState: state.sessions.s1.agentState }));
    };
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.SESSION_USER_ACTION_ANSWER) return { ok: true };
      throw new Error(`Unexpected Voice RPC: ${request.method}`);
    });
    const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const seen = createVoiceToolHandlers({ resolveSessionId: () => 's1', decisionLedger: createVoiceSpokenDecisionLedger() });
    show('seen', 'Which one?');
    expect(JSON.parse(await seen.answerUserActionRequest({ answers: [{ question: 'Which one?', values: ['Yes'] }] },
      { callId: 'seen', turnOrigin: 'person', personTurnSeq: 1 }))).toMatchObject({ ok: true });
    daemonRpc.mockClear();
    show('old', 'Start the draft?');
    const spoken = await readOutSpokenDecision('user_action:s1:old');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1', decisionLedger: spoken.ledger });
    const answer = async (question: string, personTurnSeq: number, requestId?: string) => {
      const input = { requestId, answers: [{ question, values: ['Yes'] }] };
      const context = { callId: `answer-${personTurnSeq}`, turnOrigin: 'person' as const, personTurnSeq };
      return JSON.parse(await (tool === 'named' ? tools.answerUserActionRequest(input, context)
        : tools.action_execute!({ actionId: 'session.user_action.answer', input }, context)));
    };
    show('new', 'Send the draft?');
    const stale = await answer('Send the draft?', spoken.replyTurn, staleId);
    expect(stale).toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });
    expect(JSON.stringify(stale)).toContain('Send the draft?');
    expect(daemonRpc).not.toHaveBeenCalled();
    spoken.ledger.markObservedRequestsReadOut();
    expect(await answer('Send the draft?', spoken.ledger.beginPersonTurn())).toMatchObject({ ok: true });

    show('next', 'Send the draft?');
    spoken.ledger.recordRequestObserved('user_action:s1:next');
    spoken.ledger.markObservedRequestsReadOut();
    expect(await answer('Send the draft?', spoken.ledger.beginPersonTurn())).toMatchObject({ ok: true });
    expect(daemonRpc.mock.calls.map(([request]) => request.payload)).toEqual([
      expect.objectContaining({ id: 'new' }),
      expect.objectContaining({ id: 'next' }),
    ]);
  });

  describe('question answers with a saved Voice Action waiver', () => {
  beforeEach(() => {
    // Voice opt-out removes present-user authority; the saved Action waiver
    // still admits host automation through the canonical approval policy.
    account.replaceVoice({ ...storage.getState().settings.voice, canApproveRequests: false });
    account.replaceSettings(settingsParse({ ...storage.getState().settings,
      actionsSettingsV1: ActionsSettingsV1Schema.parse({
        v: 1, approvalWaivedSurfaces: { 'session.user_action.answer': ['voice'] },
      }) }));
    state = storage.getState();
    expect(state.settings.voice.canApproveRequests).toBe(false);
    expect(account.persistedSettings.voice.canApproveRequests).toBe(false);
    daemonRpc.mockImplementation(async request => {
      if (request.method === RPC_METHODS.SESSION_USER_ACTION_ANSWER) return { ok: true };
      throw new Error(`Unexpected Voice daemon RPC: ${request.method}`);
    });
  });

  it('does not answer a covered user-action request', async () => {
    const { sync } = await import('@/sync/sync');
    const ensureVisible = vi.spyOn(sync, 'ensureSessionVisibleForMessageRoute');
    onTestFinished(() => ensureVisible.mockRestore());
    const questionPayload = { questions: [{ question: 'Continue?', options: [{ label: 'Yes' }] }] };
    state.sessions.s1.agentState.requests = {
      req_question_done: {
        id: 'req_question_done',
        tool: 'AskUserQuestion',
        kind: 'user_action',
        arguments: questionPayload,
        createdAt: 10,
      },
    };
    state.sessions.s1.agentState.completedRequests = {
      req_question_done: {
        tool: 'AskUserQuestion',
        kind: 'user_action',
        arguments: questionPayload,
        completedAt: 11,
        status: 'approved',
      },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue?', values: ['Yes'] }],
    });

    expect(JSON.parse(result)).toMatchObject({
      ok: false,
      errorCode: 'no_permission_request',
      sessionId: 's1',
    });
    expect(daemonRpc.mock.calls.map(([request]) => request.method)).not.toContain(RPC_METHODS.SESSION_USER_ACTION_ANSWER);
    expect(ensureVisible.mock.calls.filter(([, options]) => options?.forceRefresh)).toEqual([['s1', { forceRefresh: true }]]);
  });

  it('says that the Session cannot be read instead of waiting for its transcript', async () => {
    onTestFinished(() => unreadableMessages.clear());
    state.sessions.s1.agentState.requests = {};
    const { sync } = await import('@/sync/sync');
    await sync.ensureSessionVisibleForMessageRoute('s1', { forceRefresh: true, hydrateMessages: false });
    storage.setState({ sessionMessages: {} });
    unreadableMessages.add('s1');

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });
    const answer = await tools.answerUserActionRequest({ answers: [{ question: 'Continue?', values: ['Yes'] }] });

    expect(messageReads).toContain('s1');
    expect(JSON.parse(answer)).toMatchObject({ ok: false, errorCode: 'session_unavailable', sessionId: 's1' });
    expect(daemonRpc).not.toHaveBeenCalled();
  });

  it('answers the pending question under the saved waiver without granting present-user authority', async () => {
    state.sessions.s1.agentState.requests = {
      req_question: { id: 'req_question', tool: 'AskUserQuestion', kind: 'user_action' },
      req_permission: { id: 'req_permission', tool: 'Bash', kind: 'permission' },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue?', values: ['Yes'] }],
    });

    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_question' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_question', approved: true, answers: { 'Continue?': ['Yes'] }, answeringClientCategory: undefined },
    }]);
  });

  it('requests person approval without executing an approval-required spoken answer', async () => {
    account.replaceSettings(settingsParse({ ...storage.getState().settings, actionsSettingsV1: ActionsSettingsV1Schema.parse({
      v: 1,
      actions: {
        'session.user_action.answer': {
          approvalRequiredSurfaces: ['voice'],
        },
      },
    }) }));
    state = storage.getState();
    state.sessions.s1.agentState.requests = {
      req_question: { id: 'req_question', tool: 'AskUserQuestion', kind: 'user_action' },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const result = JSON.parse(await tools.answerUserActionRequest(
      { answers: [{ question: 'Continue?', values: ['Yes'] }] },
      { callId: 'call-user-action-approval' },
    ));

    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      kind: 'approval_request_created',
      actionId: 'session.user_action.answer',
    });
    expect(pendingEnqueue).not.toHaveBeenCalled();
    expect(daemonRpc).not.toHaveBeenCalled();
    expect(artifactCreateRequests).toHaveBeenCalled();
  });

  it('preserves a waived spoken reject decision for a permission-labelled question', async () => {
    state.sessions.s1.agentState.requests = {
      req_question: {
        id: 'req_question',
        tool: 'AskUserQuestion',
        kind: 'user_action',
        arguments: {
          questions: [
            {
              question: 'May I create QA_DENY_PATH.txt?',
              header: 'Permission',
              options: [
                { label: 'Yes, create it', description: 'Create the file' },
                { label: `No, don't create it`, description: 'Skip file creation' },
              ],
            },
          ],
        },
      },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      decision: 'reject',
    });

    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_question' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_question', approved: false, answers: { 'May I create QA_DENY_PATH.txt?': ["No, don\'t create it"] }, answeringClientCategory: undefined },
    }]);
  });

  it('preserves waived ExitPlanMode change requests', async () => {
    state.sessions.s1.agentState.requests = {
      req_exit_plan: { id: 'req_exit_plan', tool: 'ExitPlanMode', kind: 'user_action' },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      decision: 'request_changes',
      reason: 'The plan needs another pass before exiting plan mode.',
    });

    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_exit_plan' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_exit_plan', approved: false, reason: 'The plan needs another pass before exiting plan mode.', answeringClientCategory: undefined },
    }]);
  });

  it('delivers a waived spoken answer through the scoped RPC', async () => {
    state.sessions.s1.agentState.requests = {
      req_question: { id: 'req_question', tool: 'AskUserQuestion', kind: 'user_action' },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue?', values: ['Yes'] }],
    });

    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_question' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_question', approved: true, answers: { 'Continue?': ['Yes'] }, answeringClientCategory: undefined },
    }]);
  });

  it('does not answer a question that only the transcript still shows', async () => {
    state.sessions.sys_voice.agentState.requests = {};
    state.sessions.s1.agentState.requests = {};
    state.sessions.s2.agentState.requests = {};
    seedMessages('s1', [
      createToolCallMessageFixture({
        id: 'm_pending_question',
        localId: null,
        createdAt: 11,
        children: [],
        tool: {
          id: 'req_question',
          name: 'AskUserQuestion',
          description: 'Ask the user a question',
          state: 'running',
          input: { questions: [{ question: 'Continue?' }] },
          createdAt: 11,
          startedAt: null,
          completedAt: null,
          permission: { id: 'req_question', status: 'pending', kind: 'user_action' },
        },
      }),
    ]);

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue?', values: ['Yes'] }],
    });

    // The Agent no longer waits for it, so an answer would go nowhere.
    expect(JSON.parse(result)).toMatchObject({ ok: false, errorCode: 'no_permission_request', sessionId: 's1' });
    expect(daemonRpc.mock.calls.map(([request]) => request.method)).not.toContain(RPC_METHODS.SESSION_USER_ACTION_ANSWER);
  });

  it('reads the target Session again before answering a waived user action', async () => {
    // The question reached the Home after this App last read the Session.
    state.sessions.s1.agentState.requests = {};
    sessionDetailReplies.set('s1', createSessionFixture({ ...state.sessions.s1, agentState: { requests: {
      req_question_after_refresh: { tool: 'AskUserQuestion', kind: 'user_action', createdAt: 16,
        arguments: { questions: [{ question: 'Continue with the write?' }] } },
    } } }));

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue with the write?', values: ['Yes'] }],
    });

    expect(sessionDetailReads).toContain('s1');
    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_question_after_refresh' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_question_after_refresh', approved: true, answers: { 'Continue with the write?': ['Yes'] }, answeringClientCategory: undefined },
    }]);
  });

  it('does not answer a pending user action from another Session when Voice context is admitted to the current Session', async () => {
    state.settings.actionsSettingsV1 = {
      v: 1,
      actions: {},
      approvalWaivedSurfaces: { 'session.user_action.answer': ['voice'] },
    };
    state.sessions.s1.agentState.requests = {};
    state.sessions.s2.agentState.requests = {
      req_other_session: { id: 'req_other_session', tool: 'AskUserQuestion', kind: 'user_action' },
    };

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const result = JSON.parse(await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue?', values: ['Yes'] }],
    }));

    expect(result).toMatchObject({
      ok: false,
      errorCode: 'request_not_in_current_session',
      sessionId: 's1',
      sessionIds: ['s2'],
    });
    expect(daemonRpc).not.toHaveBeenCalled();
  });

  it('refreshes stale Session state before answering a waived user action', async () => {
    state.sessions.s1.agentState.requests = {};
    seedMessages('s1', []);
    sessionDetailReplies.set('s1', createSessionFixture({ ...state.sessions.s1, agentState: { requests: {
        req_question_after_force_refresh: {
          id: 'req_question_after_force_refresh',
          tool: 'AskUserQuestion',
          kind: 'user_action',
          arguments: { questions: [{ question: 'Continue with local voice QA?' }] },
        },
      } } }));

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await (tools as any).answerUserActionRequest({
      answers: [{ question: 'Continue with local voice QA?', values: ['Yes'] }],
    });

    expect(sessionDetailReads).toContain('s1');
    expect(JSON.parse(result)).toEqual({ ok: true, status: 'done', sessionId: 's1', requestId: 'req_question_after_force_refresh' });
    expect(daemonRpc.mock.calls.map(([request]) => request)).toEqual([{
      serverUrl: homeUrlA, sessionId: 's1', method: RPC_METHODS.SESSION_USER_ACTION_ANSWER,
      payload: { id: 'req_question_after_force_refresh', approved: true, answers: { 'Continue with local voice QA?': ['Yes'] }, answeringClientCategory: undefined },
    }]);
  });

  });

  it('resolves another Session through minimal Voice discovery before sending to its qualified target', async () => {
    const tools = createVoiceToolHandlers({ currentServerId: homeA, resolveSessionId: explicit => explicit || 's1' });
    const discovery = JSON.parse(await tools.getActionSpec({ id: 'session.list' }));
    expect(discovery.ok, JSON.stringify(discovery)).toBe(true);
    expect(Object.keys(discovery.actionSpec.inputSchema.properties).sort()).toEqual(['cursor', 'limit']);
    expect(discovery.actionSpec.inputSchema.required ?? []).toEqual([]);

    const listed = JSON.parse(await tools.listSessions({}));
    expect(listed.ok, JSON.stringify(listed)).toBe(true);
    const target = listed.sessions.find((session: { sessionId: string }) => session.sessionId === 's2');
    expect(target, JSON.stringify(listed)).toMatchObject({ sessionId: 's2' });
    const sent = JSON.parse(await tools.sendSessionMessage({ sessionId: target.sessionId, message: 'MAPLE', reply: 'none' },
      { serverId: homeA, effectId: 'run97-other-session' }));
    expect(sent).toMatchObject({ ok: true });
    expectVoicePendingInput('s2', 'MAPLE');
    expect(pendingEnqueue.mock.calls.every(([request]) => request.sessionId === 's2')).toBe(true);
  });

  it.each([
    { complete: true, errorCode: 'session_not_found' },
    { complete: false, errorCode: 'session_lookup_incomplete' },
  ])('preserves Session lookup refusal before send admission ($errorCode)', async ({ complete, errorCode }) => {
    retainVoiceSessionReferenceCorpus({ addresses: [{ serverId: homeA, sessionId: 's1' }], complete });
    if (!complete) failSessionListPage('second');
    const tools = createVoiceToolHandlers({ currentServerId: homeA,
      resolveSessionId: explicit => explicit ?? 's1' });
    const result = JSON.parse(await tools.sendSessionMessage({ sessionId: 'cmw8g2fvf002nmcyaoup36tyj',
      message: 'Reply CEDAR.', reply: 'none' }));
    expect(result).toMatchObject({ ok: false, errorCode });
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it('routes sendSessionMessage to an explicit sessionId through canonical Voice admission', async () => {
    const { buildLocalVoiceAgentSystemPrompt } = await import('@happier-dev/agents');
    const { decodeVoiceAssistantActions } = await import('@happier-dev/protocol/voice/actions');
    const prompt = buildLocalVoiceAgentSystemPrompt({ sessionId: 's1' });
    expect(prompt).toContain('- sendSessionMessage:');
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ currentServerId: homeA, resolveSessionId: explicit => explicit || 's1' });
    const discoveredSpec = JSON.parse(await tools.getActionSpec({ id: 'session.message.send' }));
    expect(discoveredSpec.ok, JSON.stringify(discoveredSpec)).toBe(true);
    const documented = discoveredSpec.actionSpec.examples?.voice?.argsExample;
    expect(documented).toBeTruthy();
    const parsed = decodeVoiceAssistantActions([{ t: 'sendSessionMessage', args: JSON.parse(documented!) }]);
    expect(parsed.actions).toHaveLength(1);
    const example = parsed.actions[0]!;
    if (!example.args || typeof example.args !== 'object' || Array.isArray(example.args)) throw new Error('Expected published Action arguments');
    const action = { t: example.t, args: { ...example.args, sessionId: 's2', message: 'hello', reply: 'none' } };
    const result = await tools[action.t]!(action.args, { serverId: homeA, effectId: 'run96-session-send' });

    expect(JSON.parse(result), result).toMatchObject({ ok: true });
    expectVoicePendingInput('s2', 'hello');
    expect(pendingEnqueue.mock.calls.every(([request]) => request.sessionId === 's2')).toBe(true);
  });

  it.each(['named', 'discovered'] as const)('retains the invalid Session-message field through the real Voice action (%s)', async route => {
    const tools = createVoiceToolHandlers({ currentServerId: homeA, resolveSessionId: explicit => explicit || 's1' });
    const input = { sessionId: 's2', message: { text: 'private request content' }, reply: 'none' };
    const result = await (route === 'named' ? tools.sendSessionMessage(input)
      : tools.action_execute({ actionId: 'session.message.send', input }));
    expect(JSON.parse(result)).toMatchObject({ ok: false, errorCode: 'invalid_parameters', details: {
      issues: expect.arrayContaining([expect.objectContaining({ path: ['message'] })]),
    } });
    expect(result).not.toContain('private request content');
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });

  it('can set the primary action session', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const result = await tools.setPrimaryActionSession({ serverId: homeA, sessionId: 's2' });

    expect(JSON.parse(result), result).toMatchObject({ ok: true });
    expect(useVoiceTargetStore.getState().primaryActionSessionAddress).toEqual({ serverId: homeA, sessionId: 's2' });
  });

  it('does not expose raw Action failure prose in Voice tool results', () => {
    const serialized = serializeVoiceActionExecuteResult('session.spawn_new', {
      ok: false,
      errorCode: 'action_failed',
      error: 'private connected-service credential refresh transport detail',
      details: { sessionId: 's1', plugin: { code: 'credential_refresh_failed', retryable: true } },
    });

    expect(JSON.parse(serialized)).toMatchObject({
      ok: false,
      errorCode: 'action_failed',
      errorMessage: 'action_failed',
      sessionId: 's1',
      details: { sessionId: 's1', plugin: { code: 'credential_refresh_failed', retryable: true } },
    });
    expect(serialized).not.toContain('private connected-service');
  });

  it('does not expose an unrecognized reply publisher error as a Voice error code', () => {
    const serialized = serializeVoiceActionExecuteResult('session.message.reply', {
      ok: true,
      result: { v: 1, ok: false, error: 'private publisher diagnostic' },
    });

    expect(JSON.parse(serialized)).toMatchObject({ ok: false, errorCode: 'unknown_error' });
    expect(serialized).not.toContain('private publisher diagnostic');
  });

  it('preserves typed recovery details from a nested Action refusal', () => {
    const details = { recovery: { action: 'reconnect_profile' } };
    const serialized = serializeVoiceActionExecuteResult('session.spawn_new', {
      ok: true, result: { ok: false, errorCode: 'credential_refresh_failed', details },
    });
    expect(JSON.parse(serialized)).toMatchObject({
      ok: false, errorCode: 'credential_refresh_failed', details,
    });
  });

  it.each([false, true])('preserves the Action refusal cause with canonical result %s', canonicalResult => {
    const failureCause = projectActionFailureCauseV1(Object.assign(new TypeError('private action response'), { status: 429 }), 'voice.action');
    const serialized = serializeVoiceActionExecuteResult('session.stop', {
      ok: false, errorCode: 'internal_error', error: 'internal_error', failureCause,
    }, { canonicalResult });
    expect(JSON.parse(serialized)).toMatchObject({ ok: false, errorCode: 'internal_error', failureCause });
    expect(serialized).not.toContain('private action response');
  });

  it.each(['session_stop_failed', 'session_stop_requested'] as const)(
    'reports an unconfirmed Session Stop as a Voice tool failure (%s)', (code) => {
      const serialized = serializeVoiceActionExecuteResult('session.stop', {
        ok: true,
        result: {
          sessionId: 's1', stopped: false, success: false, code,
          message: 'Session stop incomplete: private host diagnostic',
          details: { recovery: { action: 'retry_stop' } },
        },
      });

      expect(JSON.parse(serialized)).toMatchObject({
        ok: false, actionId: 'session.stop', errorCode: code, errorMessage: code,
        details: { recovery: { action: 'retry_stop' } },
      });
      expect(serialized).not.toContain('private host diagnostic');
    },
  );

  it('preserves a confirmed Session Stop in the Voice tool result', () => {
    const result = { sessionId: 's1', stopped: true, success: true };
    expect(JSON.parse(serializeVoiceActionExecuteResult('session.stop', { ok: true, result })))
      .toEqual({ ok: true, ...result });
  });

  it('searches the bound Project for the witnessed Memory query and preserves explicit global scope', async () => {
    const featureToggles = { ...account.settings.featureToggles, 'memory.search': true };
    account.replaceSettings(settingsParse({ ...account.settings, featureToggles }));
    const machineId = 'm1'; // Reachable fixture Machine for the witnessed operation.
    const projectKey = '5d4b5c32-119c-4ae2-92d4-e303c2d25f12';
    const workspaceId = 'cobalt-checkout';
    const session = createSessionFixture({ id: 'cobalt-session', serverId: homeA,
      metadata: { machineId, path: '/repo/cobalt', host: 'fixture', workspaceId, projectId: projectKey } });
    storage.getState().applySessions([session]);
    storage.setState({ projectAccountRows: {
      scope: { serverId: homeA, accountId: 'account-a' }, status: 'ready', coverage: 'complete',
      workspaceRefs: [{ id: workspaceId, projectKey, serverId: homeA, machineId, rootPath: '/repo/cobalt', createdAtMs: 1 }],
      relationships: [], organizations: [], revisionsByPhysicalKey: {},
    } });
    const scope = { type: 'project', projectRef: { serverId: homeA, projectKey } };
    const hit = { type: 'artifact', ref: { kind: 'doc', serverId: homeA, artifactId: '2de33b82-9168-4f10-8156-ae732baabbee' },
      revision: { headerVersion: 1, bodyVersion: 1 }, location: 'archive', factId: '7031825b-ea37-4aa3-b808-2d3230234ac1',
      summary: 'COBALT TELESCOPE', score: 0.9 };
    const { MemorySearchQueryV1Schema } = await import('@happier-dev/protocol/memory/memorySearch');
    daemonRpc.mockImplementation(async request => {
      expect(request.sessionId).toBe(machineId);
      if (request.method === RPC_METHODS.DAEMON_MEMORY_STATUS) return {
        v: 1, enabled: true, indexMode: 'deep', hintsIndexReady: true, deepIndexReady: true, activeIndexReady: true,
        embeddingsEnabled: false, embeddingsMode: 'disabled', embeddingsPresetId: null, embeddingsProviderKind: null,
        embeddingsModelId: null, embeddingsRuntimeState: 'unavailable', embeddingsUsingFallback: false,
        tier1DbPath: null, deepDbPath: null, tier1DbBytes: null, deepDbBytes: null,
        projectSearchSupported: true, documentSearchSupported: true,
      };
      expect(request.method).toBe(RPC_METHODS.DAEMON_MEMORY_SEARCH);
      const query = MemorySearchQueryV1Schema.parse(request.payload);
      expect(query).toMatchObject({ query: 'COBALT TELESCOPE', mode: 'hints' });
      if (query.scope.type === 'global') return { v: 1, ok: true, hits: [] };
      expect(query).toMatchObject({ scope, corpora: ['sessions', 'documents'] });
      return { v: 1, ok: true, hits: [hit], documents: { state: 'ready' }, project: { state: 'ready' } };
    });
    const tools = createVoiceToolHandlers({ resolveSessionId: () => session.id,
      currentSessionAddress: { serverId: homeA, sessionId: session.id }, currentServerId: homeA });
    const query = { v: 1 as const, query: 'COBALT TELESCOPE', mode: 'hints' as const };
    const search = async (input: unknown) => JSON.parse(await tools.action_execute!({ actionId: 'memory.search', input }));
    expect(await search({ machineId, query: { ...query, scope: { type: 'global' } } }))
      .toMatchObject({ ok: true, result: { hits: [] } });
    const bound = await search({ machineId, query });
    expect(bound, JSON.stringify(bound)).toMatchObject({ ok: true, result: { hits: [hit] } });
    const { decodeVoiceToolInput } = await import('./voiceActionExecution');
    expect(decodeVoiceToolInput('memorySearch', { machineId, query })).toMatchObject({ ok: true });
    const foreignHome = JSON.parse(await tools.action_execute!({ actionId: 'memory.search', input: { machineId, query } }, { serverId: homeB }));
    // The other Home answers for itself (nobody is signed in there), and the bound Project is not searched instead.
    expect(foreignHome).toMatchObject({ ok: false, errorCode: 'approval_context_unavailable' });
    storage.setState({ projectAccountRows: null });
    expect(await search({ machineId, query })).toMatchObject({ ok: true, result: { hits: [] } });
    expect(daemonRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_MEMORY_SEARCH)
      .map(([request]) => (request.payload as { scope: { type: string } }).scope.type)).toEqual(['global', 'project', 'global']);
  });

  it.each(['session_stop', 'action_execute'] as const)(
    'carries the daemon Stop refusal through the real Voice front door (%s)', async toolName => {
      const previous = daemonRpc.getMockImplementation();
      daemonRpc.mockImplementation(async request => {
        if (request.method === RPC_METHODS.STOP_SESSION) {
          return { status: 'incomplete', reason: 'missing_topology_proof' };
        }
        if (!previous) throw new Error('Voice daemon boundary is unavailable');
        return previous(request);
      });
      const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });
      const input = { sessionId: 's1', serverId: homeA, stopIntent: 'lifecycle_control' };
      const parameters = toolName === 'action_execute' ? { actionId: 'session.stop', input } : input;

      const result = JSON.parse(await tools[toolName]!(parameters, { serverId: homeA }));

      expect(result).toMatchObject({ ok: false, errorCode: 'session_stop_failed' });
      // A topology refusal is terminal for this invocation; reporting it must
      // not retry Stop against a replacement runner or another authority.
      expect(daemonRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.STOP_SESSION))
        .toHaveLength(1);
      if (toolName === 'action_execute') {
        const refused = await executeReverseVoiceAction('session.stop', input, 'reverse-stop');
        expect(refused, JSON.stringify(refused)).toMatchObject({ v: 1, execution: {
          ok: false, errorCode: 'session_stop_failed', error: 'session_stop_failed',
        } });
        if (!refused.execution.ok) expect('details' in refused.execution ? refused.execution.details : undefined).toEqual(result.details);
        expect(daemonRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.STOP_SESSION)).toHaveLength(2);
      }
    },
  );

  it('does not serialize a partial tracked-set Action result as full success', () => {
    const serialized = serializeVoiceActionExecuteResult('session.target.tracked.set', {
      ok: true,
      result: {
        ok: false,
        status: 'partial',
        sessionIds: [],
        sessionAddresses: [],
        sessions: [],
        error: {
          code: 'session_follow_partial',
          message: 'Include in Voice was updated for only some sessions. Retry to finish the requested set.',
          operation: 'include',
          address: { serverId: homeA, sessionId: 's2' },
          reason: 'unavailable',
        },
      },
    });

    expect(JSON.parse(serialized)).toMatchObject({
      ok: false,
      status: 'partial',
      sessionAddresses: [],
      error: { code: 'session_follow_partial' },
    });
  });

  it('pages the recent Sessions and never lets Voice ask the list for message text', async () => {
    retainFixtureSessionListCorpus();
    const tools = createVoiceToolHandlers({ resolveSessionId: explicit => explicit || 's1' });

    const firstRaw = await tools.listSessions({ limit: 1 });
    const first = JSON.parse(firstRaw);
    expect(first, firstRaw).toMatchObject({ ok: true, sessions: [{ sessionId: 's1' }], nextCursor: expect.any(String) });
    const restRaw = await tools.listSessions({ limit: 10, cursor: first.nextCursor });
    const rest = JSON.parse(restRaw);
    const ids = rest.sessions.map((session: { sessionId: string }) => session.sessionId);
    expect(ids, restRaw).toContain('s2');
    expect(ids).not.toContain('s1');
    expect(ids).not.toContain('sys_voice');
    for (const raw of [firstRaw, restRaw]) expect(raw).not.toContain('lastMessagePreview');

    expect(JSON.parse(await tools.listSessions({ limit: 10, includeLastMessagePreview: true })))
      .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
  });

  it('lists sessions only for the captured Home and reaches another Home through its explicit scope', async () => {
    retainFixtureSessionListCorpus();
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const res = await tools.listSessions({ limit: 10 });
    const parsed = JSON.parse(res) as any;
    expect(parsed, res).toHaveProperty('sessions');

    const homeIds = parsed.sessions.map((session: { sessionId: string }) => session.sessionId);
    expect(homeIds).toContain('s1');
    expect(homeIds).not.toContain('s_other');

    const { startConcurrentSessionCacheSync, stopConcurrentSessionCacheSync } = await import('@/sync/runtime/orchestration/concurrentSessionCache');
    const { isSessionListQueryHomeOnline } = await import('@/sync/domains/session/listing/sessionListQueryRuntime');
    const { loadEffectiveHomeViewState, updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
    const previousSelection = loadEffectiveHomeViewState();
    const previousConcurrentFlag = process.env.EXPO_PUBLIC_HAPPY_MULTI_SERVER_CONCURRENT;
    process.env.EXPO_PUBLIC_HAPPY_MULTI_SERVER_CONCURRENT = '1';
    try {
      startConcurrentSessionCacheSync();
      await updateEffectiveHomeViewState(current => ({ ...current,
        groups: [{ id: 'voice-tool-homes', name: 'Voice tool Homes', serverIds: [homeA, homeB] }],
        activeTargetKind: 'group', activeTargetId: 'voice-tool-homes',
      }), { scope: 'device' });
      await waitForTestEvent(storage.subscribe, () => isSessionListQueryHomeOnline(homeB), Boolean);
      expect(isSessionListQueryHomeOnline(homeB)).toBe(true);
      const otherRaw = await tools.listSessions({ limit: 10 }, { serverId: homeB });
      const otherHome = JSON.parse(otherRaw);
      expect(otherHome, otherRaw).toMatchObject({ ok: true, sessions: [{ sessionId: 's_other' }] });
      expect(otherHome.sessions).toHaveLength(1);
      expect(getActiveServerSnapshot().serverId).toBe(homeA);
    } finally {
      stopConcurrentSessionCacheSync();
      if (previousSelection) await updateEffectiveHomeViewState(() => previousSelection, { scope: 'device' });
      if (previousConcurrentFlag === undefined) delete process.env.EXPO_PUBLIC_HAPPY_MULTI_SERVER_CONCURRENT;
      else process.env.EXPO_PUBLIC_HAPPY_MULTI_SERVER_CONCURRENT = previousConcurrentFlag;
    }
  });

  it('returns transcript messages for a session when allowed', async () => {
    seedTranscriptPage('s1', [
      { role: 'user', content: { type: 'text', text: 'Committed user message' } },
      { role: 'agent', content: { type: 'acp', agentId: 'codex', data: { type: 'message', message: 'Committed assistant message' } } },
    ]);
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionTranscript({ sessionId: 's1', limit: 2 });
    const parsed = JSON.parse(res) as any;
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.items.length).toBe(2);
    expect(parsed.items[0].role).toBe('user');
    expect(parsed.items[1].role).toBe('assistant');
  });

  it('accepts larger on-demand limits for getSessionTranscript (up to 50)', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionTranscript({ sessionId: 's1', limit: 20 });
    const parsed = JSON.parse(res) as any;
    expect(parsed.error).toBeUndefined();
    expect(Array.isArray(parsed.items)).toBe(true);
  });

  it('treats Account Follow Include in Voice sessions as active for snippets gating', async () => {
    state.settings.voice.ui.updates.otherSessionsSnippetsMode = 'never';
    state.sessions.s2.viewer = createSessionViewerFixture({
      follow: { follows: true, notificationLevel: 'important', includeInVoice: true },
    });
    seedTranscriptPage('s2', [{ role: 'user', content: { type: 'text', text: 'Followed private text' } }]);

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionTranscript({ sessionId: 's2', limit: 1 });
    const parsed = JSON.parse(res) as any;
    expect(parsed, res).toMatchObject({ ok: true, sessionId: 's2', items: [{ text: 'Followed private text' }] });
    const beforeDenied = messageReads.length;
    state.sessions.s2.viewer = createSessionViewerFixture({
      follow: { follows: true, notificationLevel: 'important', includeInVoice: false },
    });
    const denied = await tools.getSessionTranscript({ sessionId: 's2', limit: 1 });
    expect(JSON.parse(denied), denied).toMatchObject({ ok: false, errorCode: 'other_sessions_snippets_disabled' });
    expect(denied).not.toContain('Followed private text');
    expect(messageReads).toHaveLength(beforeDenied);
  });

  it('redacts file paths in message text when shareFilePaths is false', async () => {
    state.settings.voice.privacy.shareFilePaths = false;
    seedTranscriptPage('s1', [{ role: 'agent', content: { type: 'acp', agentId: 'codex',
      data: { type: 'message', message: 'See /Users/alice/SecretRepo/README.md for details.' } } }]);

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionTranscript({ sessionId: 's1', limit: 1, roles: ['assistant'], maxCharsPerMessage: null });
    const parsed = JSON.parse(res) as any;
    expect(parsed.items[0].text).toContain('<path_redacted>');
    expect(parsed.items[0].text).not.toContain('/Users/alice/SecretRepo/README.md');
  });

  it('does not clamp message text by default', async () => {
    const long = 'x'.repeat(9001);
    seedTranscriptPage('s1', [{ role: 'agent', content: { type: 'acp', agentId: 'codex',
      data: { type: 'message', message: long } } }]);

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionTranscript({ sessionId: 's1', limit: 1, roles: ['assistant'] });
    const parsed = JSON.parse(res) as any;
    expect(parsed.items[0].text.length).toBe(9001);
  });

  it('returns a session activity digest without transcript content', async () => {
    const { readStoredSessionMessages } = await import('@happier-dev/session-core/messages');
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionActivity({ sessionId: 's1' });
    const parsed = JSON.parse(res) as any;

    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    expect(parsed.sessionId).toBe('s1');
    expect(Array.isArray(parsed.permissionRequestIds)).toBe(true);
    expect(parsed.permissionRequestIds).toEqual(expect.arrayContaining(['req_a', 'req_b']));
    const messages = readStoredSessionMessages(storage.getState(), 's1');
    expect(messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'm1', kind: 'user-text', text: 'u1' }),
      expect.objectContaining({ id: 'm2', kind: 'agent-text', text: 'a2' }),
    ]));
    // The real reducer materializes the two pending permissions as assistant
    // tool messages; authored user/assistant messages remain in the same window.
    expect(messages.filter(message => message.kind === 'tool-call')).toHaveLength(2);
    expect(parsed.messageCounts).toEqual({ total: 4, assistant: 3, user: 1 });
    expect(parsed.recentMessages).toBeUndefined();
    expect(res).not.toContain('u1');
    expect(res).not.toContain('a2');
  });

  it('requests the marked awareness view through the Voice Action executor for the captured Home', async () => {
    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: (explicit) => (explicit ? (explicit as any) : 's1') });

    const res = await tools.getSessionActivity(
      { sessionId: 's1', view: 'awareness' },
      { serverId: homeA },
    );
    const parsed = JSON.parse(res) as any;

    expect(parsed).toMatchObject({
      ok: true,
      v: 1,
      sessionId: 's1',
    });
    expect(parsed.messageCounts).toBeUndefined();
    expect(parsed.permissionRequestIds).toBeUndefined();
    expect(parsed.recentMessages).toBeUndefined();
    expect(sessionDetailReads).toContain('s1');
    expect(messageReads).toEqual([]);
  });

  it('respects actionsSettingsV1 disabledSurfaces for voice_tool surface', async () => {
    // Configure settings to disable session.message.send for voice_tool surface
    state.settings.actionsSettingsV1 = ActionsSettingsV1Schema.parse({
      v: 1,
      actions: {
        'session.message.send': {
          disabledSurfaces: ['voice_tool'],
        },
      },
    });

    const { createVoiceToolHandlers } = await import('./handlers');
    const tools = createVoiceToolHandlers({ resolveSessionId: () => 's1' });

    const result = await tools.sendSessionMessage({ message: 'hi' });
    const parsed = JSON.parse(result);

    // Should fail because action is disabled for voice_tool surface
    expect(parsed.ok).toBe(false);
    expect(parsed.errorCode).toBe('action_disabled');
    expect(pendingEnqueue).not.toHaveBeenCalled();
  });
});

describe('voice tool reset Account authority', () => {
  it('executes a non-hot-path Action through generic Voice discovery and execution with real approval and Account settings', async () => {
    let account: Awaited<ReturnType<typeof import('@/voice/settings/panels/voiceSettingsAccountTestHarness')['createVoiceSettingsAccountTestHarness']>> | undefined;
    const controller = new AbortController();
    let pendingReset: Promise<string> | undefined;
    try {
      const { installDisconnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
      installDisconnectedServerSocketBoundary();
      const { adoptHomeProfile, getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
      const { settingsParse } = await import('@/sync/domains/settings/settings');
      const { createVoiceSettingsAccountTestHarness } = await import('@/voice/settings/panels/voiceSettingsAccountTestHarness');
      account = await createVoiceSettingsAccountTestHarness(settingsParse({ experiments: true,
        featureToggles: { voice: true, 'voice.agent': true, 'execution.runs': true },
        voiceSettingsV1: { providerId: 'local_conversation', providers: { local_conversation: { schemaVersion: 1,
          config: { agent: { transcript: { persistenceMode: 'persistent', epoch: 2 } } } } } },
      }), { serverIdentityId: 'srv_voice-settings-account' });
      const accountHome = getServerProfileById(account.scope.serverId);
      if (!accountHome) throw new Error('Restored Account Home missing');
      await adoptHomeProfile({ descriptor: { serverUrl: accountHome.serverUrl,
        homeServerIdentityId: 'srv_voice-settings-account', displayName: 'Voice Settings Home' }, source: 'manual' });
      const { createArtifactStoreBoundary } = await import('@/dev/testkit/harness/artifactStoreBoundary');
      const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => account?.scope.accountId ?? null, encryptionMode: 'plain' });
      const approvalCreated = createDeferred<void>();
      artifacts.afterNextCreate(async () => { approvalCreated.resolve(); });
      const settingsRequest = account.request.getMockImplementation();
      if (!settingsRequest) throw new Error('Account HTTP boundary missing');
      account.request.mockImplementation(async (url, init) => {
        const parsed = new URL(String(url));
        const response = await (artifacts.handle(`${parsed.pathname}${parsed.search}`, init) ?? settingsRequest(url, init));
        return response;
      });
      const { VOICE_TRANSCRIPT_MEMORY_KEY, readPersistentVoiceTranscriptEpoch } = await import('@/voice/persistence/voiceTranscriptMemory');
      const { encodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
      await account.kv.handleFetch('https://fixture.test/v1/kv', { method: 'POST', body: JSON.stringify({ mutations: [{
        key: VOICE_TRANSCRIPT_MEMORY_KEY, version: -1,
        value: encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: { v: 1, epoch: 2 } }),
      }] }) });
      const { createVoiceToolHandlers } = await import('./handlers');
      const tools = createVoiceToolHandlers({ resolveSessionId: () => null });
      const { getActionSpec, isVoicePromptHotPathSpec} = await import('@happier-dev/protocol/actions/actionSpecs');
      const { readHappierActionToolResultCandidates } = await import('@happier-dev/protocol/actions/happierActionToolResult');
      expect(isVoicePromptHotPathSpec(getActionSpec('ui.voice_global.reset'))).toBe(false);
      const searched = JSON.parse(await tools.searchActionSpecs({ query: 'ui.voice_global.reset' }));
      expect(searched.actionSpecs).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'ui.voice_global.reset' })]));
      const discovered = JSON.parse(await tools.getActionSpec({ id: 'ui.voice_global.reset' }));
      expect(discovered.ok).toBe(true);
      pendingReset = tools.action_execute({ actionId: 'ui.voice_global.reset', input: {} },
        { serverId: account.scope.serverId, effectId: 'voice-reset-test', signal: controller.signal });
      const { ApprovalRequestSchema} = await import('@happier-dev/protocol/approvals/approvalRequestV1');
      await approvalCreated.promise;
      const approval = (() => {
        const row = artifacts.list().find((candidate) => {
          const body = artifacts.readPlainBody(candidate.id);
          return body !== null && ApprovalRequestSchema.safeParse(JSON.parse(body)).success;
        });
        expect(row).toBeDefined();
        return row!;
      })();
      const request = ApprovalRequestSchema.parse(JSON.parse(artifacts.readPlainBody(approval.id) ?? 'null'));
      expect(request).toMatchObject({ v: 2, status: 'open', actionId: 'ui.voice_global.reset', executionOriginV1: {
        authority: 'present_user', surface: 'voice', serverId: account.scope.serverId,
        serverIdentityId: 'srv_voice-settings-account', accountId: account.scope.accountId, requestId: 'voice-reset-test',
      } });
      expect(account.writes).toHaveLength(0);
      expect(await readPersistentVoiceTranscriptEpoch()).toBe(2);
      const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
      const decision = await createDefaultActionExecutor().execute('approval.request.decide',
        { artifactId: approval.id, decision: 'approve' }, { surface: 'ui', serverId: account.scope.serverId });
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true, result: { status: 'executed' } });
      const result = JSON.parse(await pendingReset);
      expect(result).toMatchObject({ ok: true });
      expect(readHappierActionToolResultCandidates(result)).toEqual(expect.arrayContaining([expect.objectContaining({
        ok: true,
        voiceApprovalGuidance: 'spoken_decision',
        result: expect.objectContaining({ kind: 'approval_request_created', actionId: 'ui.voice_global.reset', artifactId: approval.id }),
      })]));
      expect(await readPersistentVoiceTranscriptEpoch()).toBe(3);
      expect(account.writes).toHaveLength(0);
      expect(JSON.parse(artifacts.readPlainBody(approval.id) ?? 'null')).toMatchObject({ status: 'executed' });
    } finally {
      controller.abort();
      await pendingReset?.catch(() => {});
      await account?.dispose();
    }
  });
});
