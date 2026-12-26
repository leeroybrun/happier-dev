import { installationRecipientAnswerFixture, installationXWingFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { SESSION_CONFIG_OPTION_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  AccountProfileSchema} from '@happier-dev/protocol/account/profile';
import {
  StoredApprovalRequestSchema} from '@happier-dev/protocol/approvals/approvalRequestV1';
import {
  buildApprovalRequestArtifactHeaderV1} from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import {
  buildProviderAccountUsageRecordId,
  ProviderAccountUsageSnapshotV1Schema,
  type ProviderAccountUsageSnapshotV1} from '@happier-dev/protocol/connect/account-usage-primitives';
import {
  buildSystemSessionMetadataV1} from '@happier-dev/protocol/sessions/control/contract';
import {
  ConnectedServiceQuotaSnapshotV1Schema} from '@happier-dev/protocol/connect/connected-service-schemas';
import {
  ProviderConnectionIdSchema} from '@happier-dev/protocol/providers/ids';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import {
  SESSION_RUNNER_RUNTIME_METADATA_KEY,
  type SessionRunnerRuntimeStateV1} from '@happier-dev/protocol/sessions/control/sessionRunnerRuntimeV1';
import {
  SessionCurrentProjectionRecordV1Schema} from '@happier-dev/protocol/sessions/listing/response';
import {
  SessionMetadataInactiveModelIntentOwnerPatchV1Schema,
  SessionMetadataTuplePatchV1Schema,
  SessionMetadataTuplePatchSuccessV1Schema,
  SessionMetadataVersionConflictV1Schema} from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import {
  SessionMessageV1Schema} from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import {
  ExternalSessionOperationActionResponseV1Schema,
  ExternalSessionTakeoverStartInputV1Schema} from '@happier-dev/protocol/sessions/external/operationActionSchemasV1';
import {
  EXTERNAL_SESSION_OPERATION_TIMELINES_V1} from '@happier-dev/protocol/sessions/external/operationV1';
import {
  MACHINE_PLAIN_DATA_KEY_MARKER} from '@happier-dev/protocol/machines/machineStoredContent';
import {
  SessionAgentTransitionRequestV1Schema,
  type SessionAgentTransitionResultV1,
  SessionContinuationInspectionBatchRequestV1Schema} from '@happier-dev/protocol/sessions/agentTransition';
import {
  tryWriteServerEnabledBitInPlace} from '@happier-dev/protocol/features/serverEnabledBit';
import {
  StrictJsonValueSchema} from '@happier-dev/protocol/json/strictJsonValue';
import {
  type SessionUsageLimitRecoveryOperationResultV1,
} from '@happier-dev/protocol/sessions/control/sessionUsageLimitRecoveryOperationResultV1';
import { DaemonContributionRegistryProjectionDescribeResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { SessionModelTransitionRequestV1Schema, SessionModelTransitionResultV1Schema,
  type SessionModelTransitionRequestV1, type SessionModelTransitionResultV1,
} from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { SessionTeamCredentialBindingMetadataPatchV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingV1';
import { buildUsageLimitIssueFingerprint } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { buildCodexAgentRuntimeDescriptorV1 } from '@happier-dev/plugins-codex/protocol/runtimeDescriptorV1';
import { TeamCredentialResourceCatalogEntryV1Schema, type TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import { AccountSettingsV2GetResponseSchema, AccountSettingsV2UpdateRequestSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { RPC_ERROR_CODES, RPC_METHODS, SESSION_RPC_METHODS, type DaemonProviderBindingStatusResponseV1 } from '@happier-dev/protocol/rpc';
import { ExecutionRunListResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import type { RestartStaleSessionRunnerResult } from '@/sync/ops/sessionRunnerRestart';
import type { SessionModelProjectionGroup } from '@/components/sessions/modelPicker/buildSessionModelPickerSections';
import type { sendVoiceSessionComposerText } from '@/voice/binding/sendVoiceSessionComposerText';
import type { Socket } from 'socket.io-client';

import { SessionListQueryV1Schema } from '@happier-dev/protocol/sessions/listing/query';
import nacl from 'tweetnacl';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ExternalActionRequestEnvelopeV1Schema, projectExternalActionResponseEnvelopeV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { actionSpecToActionDefinitionV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { SessionSendUserTextInputFieldsSchema } from '@happier-dev/protocol/actions/specs/session/messages';
import { rejectUnavailableSessionInputV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ComposerAttachmentDraftV1Schema } from '@happier-dev/protocol/runtime/input/composerAttachmentV1';
import { ComposerContentClaimRequestV1Schema, ComposerContentHandleV1Schema } from '@happier-dev/protocol/runtime/input/composerContentV1';
import { openExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { SessionViewPresentation } from '@/components/sessions/shell/embedded/embeddedSessionPresentation';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';

// Static Sync-client imports reach Socket.IO before the Account harness loads.
// Hoist the same external boundary for every persistent and scoped connection.
vi.mock('socket.io-client', async (importOriginal) =>
  (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, ProviderConnectionsCatalogV1Schema } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import type { AgentInputChipPickerOption } from '@/components/sessions/agentInput/components/AgentInputChipPickerTypes';
import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import type { SessionArmedAgentContinuation } from '@/sync/domains/input/draftValues/sessionDraftValueTypes';
import type { AttachmentDraft } from '@/components/sessions/attachments/attachmentDraftModel';
import { encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { SessionAttachmentUploadInitRequestV1Schema } from '@happier-dev/protocol/transfers/sessions/sessionAttachmentUploadInitRequestV1';
import { SessionAttachmentHandleV1Schema } from '@happier-dev/protocol/transfers/sessions/sessionAttachmentHandleV1';
import { writeSessionExplicitStopV1ToMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import type { BundledAgentDeclaration } from '@/agents/registry/generatedBundledPluginEntries';
import { parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { projectAgentProviderBrokerApplications } from '@happier-dev/protocol/providers/catalog/brokerApplicationProjectionV1';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).__DEV__ = false;

// Responses are consumed only by the genuine Socket RPC boundary below;
// the Machine operations, schemas, routing, and Account admission stay real.
const machineDirectSessionStatusGetSpy = vi.hoisted(() => vi.fn());
const machineDirectSessionTakeoverSpy = vi.hoisted(() => vi.fn<(input: unknown) => Promise<unknown>>(async () => ({ ok: true })));
const machineDirectSessionTakeoverPersistSpy = vi.hoisted(() => vi.fn<(input: unknown) => Promise<unknown>>(async () => ({ ok: true })));
let agentTransitionResult: 'accepted' | 'outcome_unknown' = 'accepted';
type AgentTransitionRequest = ReturnType<typeof SessionAgentTransitionRequestV1Schema.parse>;
let agentTransitionReply: ((request: AgentTransitionRequest) => SessionAgentTransitionResultV1) | undefined;

function requireTransitionInput(request: AgentTransitionRequest) {
  if (!request.input) throw new Error('Expected the Agent transition to carry the composed input');
  return request.input;
}
let inputPermissionCapability: 'supported' | 'unknown' = 'supported';
let usageLimitBoundaryStatus: 'ready' | 'resumed' | 'switch_applied' | 'switch_observed' | 'cancelled' | 'not_found' | null = null;
let connectedAccountProjection: ReturnType<typeof DaemonContributionRegistryProjectionDescribeResponseSchema.parse> | null = null;
let pendingProjectionReceipt: ReturnType<typeof createDeferred<ReturnType<typeof DaemonContributionRegistryProjectionDescribeResponseSchema.parse>>> | null = null;
let modelTransitionReply: ((request: Extract<SessionModelTransitionRequestV1, { selection: unknown }>) =>
  SessionModelTransitionResultV1 | Promise<SessionModelTransitionResultV1>) | undefined;
let modelUnarmReply: SessionModelTransitionResultV1 | undefined;
let providerBindingStatusReply: DaemonProviderBindingStatusResponseV1 | undefined;

// These scenarios start from the runtime's published restart-required receipt.
function requireModelRestartAtSocketBoundary() {
  // Applying on Send addresses the persisted running Session. A direct external
  // Session must first pass its own takeover flow, which this scenario does not test.
  const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
  storageState.sessions.s1 = { ...storageState.sessions.s1, metadata };
  modelTransitionReply = request => SessionModelTransitionResultV1Schema.parse({
    ok: false, status: 'restart_required',
    activeSelection: {
                agentTargetKey: 'agent:happier.agent.codex/codex',
                providerConnectionId: null,
                modelId: 'default',
              },
    requestedSelection: request.selection,
  });
}
let goalRpcFailure: Readonly<{ ok: false; error: string; errorCode?: string }> | null = null;
let pendingGoalReceipt: ReturnType<typeof createDeferred<unknown>> | null = null;
let pendingRestartReceipt: ReturnType<typeof createDeferred<unknown>> | null = null;
let confirmedRestartUnsupported = false;
let postUpdateRpcResponse: unknown;
const syncSubmitMessageSpy = vi.hoisted(() => vi.fn(async (...args: unknown[]): Promise<unknown> => {
  const payload = args[0] as Readonly<{ localId: string }>;
  return { ok: true, id: 'direct-message-1', seq: 2, localId: payload.localId, didWrite: true };
}));
const resumeSessionSpy = vi.hoisted(() => vi.fn(async (_options: unknown) => ({ type: 'success' as const, sessionId: 's1' })));
const sessionUsageLimitWaitResumeEnableSpy = vi.hoisted(() =>
  vi.fn<
    (
      _sessionId: string,
      _request?: unknown,
      _opts?: unknown,
    ) => Promise<SessionUsageLimitRecoveryOperationResultV1>
  >(async (sessionId: string, _request?: unknown, _opts?: unknown) => ({ ok: true, status: 'waiting', sessionId })),
);
const sessionUsageLimitWaitResumeCancelSpy = vi.hoisted(() =>
  vi.fn<(_sessionId: string, _request?: unknown, _opts?: unknown) => Promise<SessionUsageLimitRecoveryOperationResultV1>>(
    async (sessionId: string, _request?: unknown, _opts?: unknown) => ({ ok: true, status: 'cancelled', sessionId }),
  ),
);
const sessionUsageLimitCheckNowSpy = vi.hoisted(() =>
  vi.fn<
    (
      _sessionId: string,
      _opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitCheckNow>[1],
    ) => Promise<{
      ok: true;
      status?: SessionUsageLimitRecoveryOperationResultV1['status'];
    } | {
      ok: false;
      error: string;
      errorCode?: string;
    }>
  >(async (_sessionId: string, _opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitCheckNow>[1]) => ({ ok: true })),
);
const sessionUsageLimitSwitchAccountNowSpy = vi.hoisted(() =>
  vi.fn<
    (
      _sessionId: string,
      _opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitSwitchAccountNow>[1],
    ) => Promise<{
      ok: true;
      status?: SessionUsageLimitRecoveryOperationResultV1['status'];
    } | {
      ok: false;
      error: string;
      errorCode?: string;
    }>
  >(async (_sessionId: string, _opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitSwitchAccountNow>[1]) => ({ ok: true })),
);
const sessionUsageLimitConsumeResetCreditSpy = vi.hoisted(() =>
  vi.fn<
    (
      _sessionId: string,
      _opts?: unknown,
    ) => Promise<{
      ok: true;
      status?: 'ready' | 'waiting' | 'resumed' | 'exhausted' | 'inactive';
    } | {
      ok: false;
      error: string;
      errorCode?: string;
    }>
  >(async (_sessionId: string, _opts?: unknown) => ({ ok: true })),
);
const restartStaleSessionRunnerSpy = vi.hoisted(() =>
  vi.fn<(_request: unknown) => Promise<RestartStaleSessionRunnerResult | null>>(
    async (_request: unknown) => ({ ok: true, status: 'restarted', sessionId: 's1' }),
  ),
);
const restartProviderBindingSessionRunnerSpy = vi.hoisted(() =>
  vi.fn<(_request: unknown) => Promise<RestartStaleSessionRunnerResult | null>>(
    async (_request: unknown) => ({ ok: true, status: 'restarted', sessionId: 's1' }),
  ),
);
const getSessionRunnerRuntimeStatusSpy = vi.hoisted(() =>
  vi.fn<(_request: unknown) => Promise<unknown>>(async () => null),
);
const actionExecuteSpy = vi.hoisted(() => vi.fn<(...input: unknown[]) => void>());
const actionExecutions = vi.hoisted(() => [] as Array<{ actionId: string; result: Promise<unknown> }>);
const modalAlertSpy = vi.hoisted(() => vi.fn());
const modalConfirmSpy = vi.hoisted(() => vi.fn(async () => true));
const chatListPropsSpy = vi.hoisted(() => vi.fn());
const chatHeaderPropsSpy = vi.hoisted(() => vi.fn());
const voiceSurfacePropsSpy = vi.hoisted(() => vi.fn());
const renderRealAgentInputPermissionSurfaceState = vi.hoisted(() => ({ current: false }));
const showDirectSessionTakeoverDialogSpy = vi.hoisted(() =>
  vi.fn<() => Promise<{
    action: 'direct' | 'persisted' | null;
    targetDirectory?: string;
  }>>(async () => ({ action: null })),
);
const sendVoiceSessionComposerTextSpy = vi.hoisted(() =>
  vi.fn<typeof sendVoiceSessionComposerText>(
    async (_params) => ({ ok: false as const, reason: 'not_voice_session' as const }),
  ),
);
const resolveVoiceSessionComposerRoutingSpy = vi.hoisted(() => vi.fn((_params: any): any => null));
const featureEnabledState = vi.hoisted(() => ({
  providers: false,
  voice: false,
  'agents.goals': false,
  'execution.runs': false,
  'files.reviewComments': false,
  'attachments.uploads': false,
  'sessions.usageLimitRecovery': false,
  'connectedServices.quotas': false,
  'connectedServices.poolQuotaLimitSelection': false,
  'teams.credentialResources': false,
}));
const providerModelProjectionState = vi.hoisted(() => ({
  value: {
    data: null as any,
    error: null as any,
    loading: false,
    status: 'disabled' as 'disabled' | 'pending' | 'error' | 'success',
    refresh: vi.fn(async () => {}),
  },
}));
const keyboardAvoidanceState = vi.hoisted(() => ({
  availablePanelHeight: undefined as number | undefined,
  keyboardHeight: 0,
}));
let restoreViewportBoundary: (() => void) | null = null;
const settingsState = vi.hoisted(() => ({ current: {} as any }));
const settingByKeyState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const reviewCommentDraftsState = vi.hoisted(() => ({ current: [] as any[] }));
const sessionMessagesState = vi.hoisted(() => ({ current: [] as any[] }));
const quotaSnapshotsState = vi.hoisted(() => ({
  current: {} as Record<string, any>,
  requestedProfiles: [] as ReadonlyArray<Readonly<{ serviceId: string; profileId: string }>>,
}));
const providerAccountUsageSnapshotsState = vi.hoisted(() => ({
  current: {} as Record<string, ProviderAccountUsageSnapshotV1 | null>,
  requestedRecordIds: [] as readonly string[],
}));
const storageState = vi.hoisted(() => ({
  sessions: {
    s1: {
      id: 's1',
      seq: 1,
      encryptionMode: 'plain',
      presence: 'online',
      active: true,
      pendingVersion: 2,
      agentStateVersion: 1,
      accessLevel: 'edit',
      canApprovePermissions: false,
      metadata: {
        machineId: 'machine-1',
        host: 'happy-host',
        flavor: 'codex',
        version: '0.0.0',
        path: '/tmp',
        homeDir: '/tmp',
        directSessionV1: {
          v: 1,
          agentId: 'codex',
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          source: { kind: 'codexHome', home: 'user' },
        },
      },
      agentState: {},
    } as any,
  },
  artifacts: {} as Record<string, any>,
  profile: {
    connectedServicesV2: [],
  } as any,
  // Scenario inputs are applied through the canonical store before rendering.
  machines: {} as Record<string, any>,
  sessionListRowsByServerId: {} as Record<string, Record<string, any>>,
  ordinarySessionListMembershipByServerId: {} as Record<string, readonly string[]>,
  sessionPending: {} as Record<string, any>,
  sessionMessages: {} as Record<string, any>,
}));

vi.mock('react-native-reanimated', async () => {
  const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
  return createReanimatedModuleMock();
});
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: 'LinearGradient',
}));
vi.mock('expo-haptics', () => ({
  impactAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));
vi.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
  Octicons: 'Octicons',
}));
const themeColors = vi.hoisted(() => ({
  text: '#000',
  textSecondary: '#666',
  textLink: '#00f',
  surface: '#fff',
  surfaceHigh: '#f5f5f5',
  surfacePressed: '#efefef',
  divider: '#ddd',
  border: '#ddd',
  radio: { active: '#007AFF' },
  button: {
    primary: { background: '#111', tint: '#fff' },
  },
  indigo: '#5856D6',
  accent: {
    blue: '#007AFF',
    green: '#34C759',
    orange: '#FF9500',
    yellow: '#FFCC00',
    red: '#FF3B30',
    indigo: '#5856D6',
    purple: '#AF52DE',
  },
  modal: { border: '#ddd' },
  input: { background: '#f5f5f5', placeholder: '#999' },
  header: { tint: '#000' },
  status: { error: '#f00' },
  shadow: { color: '#000', opacity: 0.2 },
  groupped: { background: '#F5F5F5', chevron: '#C7C7CC', sectionTitle: '#8E8E93' },
  box: {
    warning: { background: '#fff4cc', border: '#f0d98a', text: '#000' },
  },
}));

installSessionShellCommonModuleMocks({
  reactNative: async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
      View: 'View',
      Text: 'Text',
      Pressable: 'Pressable',
      ActivityIndicator: 'ActivityIndicator',
      useWindowDimensions: () => ({ width: 1200, height: 800 }),
    });
  },
  unistyles: async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock({
      theme: themeColors,
    });
  },
  router: async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock().module;
  },
  text: async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    const { tLoose } = await import('@/text/i18n');
    const defaults = createTextModuleMock();
    return createTextModuleMock({
      translate: (key: string, params) => key === 'agentInput.agent.codex' ? 'Codex'
        : key.startsWith('session.usageLimitRecovery.operationErrors.') ? tLoose(key)
        : key.startsWith('session.pendingMessages.') ? defaults.t(key, params) : key,
    });
  },
  modal: async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    const modalMock = createModalModuleMock();
    modalMock.spies.alert.mockImplementation((...args) => modalAlertSpy(...args));
    modalMock.spies.confirm.mockImplementation(() => modalConfirmSpy());
    return modalMock.module;
  },
});

// These runtime harnesses import native consumers; configure the shared SDK boundary first.
const { readActionFailureDetails } = await import('@/dev/testkit/fixtures/actionFailureDetails');
const { flushHookEffects } = await import('@/dev/testkit/hooks/flushHookEffects');
const { createDeferred } = await import('@/dev/testkit/hooks/createDeferred');
const { createPlainSessionByIdResponseFixture, createSessionAccessFixture, createSessionFixture, createSessionViewerFixture,
  createSessionOwnerViewerFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
const { createSessionListSourceFixture } = await import('@/dev/testkit/harness/sessionReadBatchHttpBoundary');
const { createHydratedPlainMachineFixture, createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture, createPlainSharedMachineRowFixture, createReadyMachineAgentInventoryFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
const { createSessionMessagesFixture, createToolCallMessageFixture } = await import('@/dev/testkit/fixtures/transcriptFixtures');
const { projectManager } = await import('@/sync/runtime/orchestration/projectManager');
const { loadSyncSingletonForTests } = await import('@/dev/testkit/harness/syncSingletonLoader');
const { createPlainAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
const { createProviderModelProjectionFixture, createProviderModelProjectionGroupFixture,
  installProviderConnectionsCatalogHttpBoundary } = await import('@/dev/testkit/harness/providerSettingsHarness');
const { teamCapabilitiesFixture, teamCredentialDisplayNameFixture, teamSummaryFixture } = await import('@/dev/testkit/fixtures/teamFixtures');
const { BUNDLED_CANONICAL_AGENT_DECLARATIONS } = await import('@/agents/registry/generatedBundledPluginEntries');
const { readAccountProviderDeclarations } = await import('@/providers/catalog/accountProviderDeclarations');
const { readComposerText } = await import('@/dev/testkit/readComposerText');
const readyAgentInventory = createReadyMachineAgentInventoryFixture([
  { agentId: 'claude', title: 'Claude' },
  { agentId: 'codex', title: 'Codex' },
  { agentId: 'opencode', title: 'OpenCode' },
  { agentId: 'gemini', title: 'Gemini' },
]);
// Match the admitted Machine producer, including c108's declaration facts.
const bundledAgentDeclarations: Readonly<Record<string, BundledAgentDeclaration | undefined>> = BUNDLED_CANONICAL_AGENT_DECLARATIONS;
readyAgentInventory.projection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
  protocolVersion: 1,
  projection: { ...readyAgentInventory.projection,
    agentsById: Object.fromEntries(Object.entries(readyAgentInventory.projection.agentsById).map(([id, agent]) => [id, {
      ...agent,
      identity: bundledAgentDeclarations[id]?.identity,
      providerRequirements: bundledAgentDeclarations[id]?.providerRequirements ?? undefined,
    }])),
    familiesById: { providers: { family: 'providers', entriesById: Object.fromEntries(
      readAccountProviderDeclarations({ kind: 'account' }).map(declaration => {
        const identity = parseQualifiedPluginContributionKey(declaration.contributionKey);
        if (!identity) throw new Error('Expected a qualified Provider declaration');
        return [declaration.contributionKey, { id: declaration.contributionKey, pluginId: identity.pluginId,
          definition: declaration.definition, provenance: declaration.provenance, sourceKind: 'bundled' }];
      }),
    ) } },
  },
}).projection;
const { pressTestInstanceAsync, renderScreen } = await import('@/dev/testkit/render/renderScreen');
const { answerTeamCredentialDiscoveryForTests, createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } = await import('@/dev/testkit/harness/homeGovernanceHarness');
const { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');

// Composer admission and restoration now share the synchronized draft repository.
// Exercise that canonical owner instead of the shell testkit's lightweight draft stub.
vi.doUnmock('@/hooks/session/useDraft');
vi.doUnmock('@/sync/domains/state/storage');
vi.doUnmock('@/agents/registry/registryUiBehavior');

vi.mock('expo-router/build/react-navigation/native/index', async () => {
    const { createReactNavigationNativeMock } = await import('@/dev/testkit/mocks/reactNavigation');
    return { ...createReactNavigationNativeMock(), useFocusEffect: () => {}, useIsFocused: () => true };
});


vi.mock('@/hooks/server/connectedServices/useConnectedServiceQuotaSnapshots', async () => {
  // The polling transport is the boundary; the normalized `profiles`
  // projection stays real because the shell reads its canonical keys.
  const { normalizeConnectedServiceQuotaProfileRefs } = await import(
    '@/sync/domains/connectedServices/connectedServiceQuotaProfileRefs'
  );
  return {
    useConnectedServiceQuotaSnapshots: (profiles: ReadonlyArray<Readonly<{ serviceId: string; profileId: string }>>) => {
      quotaSnapshotsState.requestedProfiles = profiles;
      return {
        profiles: normalizeConnectedServiceQuotaProfileRefs(profiles as any),
        snapshotsByKey: quotaSnapshotsState.current,
        loadingByKey: {},
        errorsByKey: {},
      };
    },
  };
});

vi.mock('@/hooks/server/connectedServices/useProviderAccountUsageSnapshots', async () => {
  const { resolveProviderAccountUsageSnapshotState } = await import(
    '@/sync/domains/connectedServices/accountUsage/providerAccountUsageSelectors'
  );
  return {
    useProviderAccountUsageSnapshots: (recordIds: readonly string[]) => {
      providerAccountUsageSnapshotsState.requestedRecordIds = recordIds;
      return {
        snapshotsByRecordId: providerAccountUsageSnapshotsState.current,
        sourcesByRecordId: Object.fromEntries(recordIds.map((recordId) => [recordId, []])),
        loadingByRecordId: {},
        stateByRecordId: Object.fromEntries(recordIds.map((recordId) => [
          recordId,
          resolveProviderAccountUsageSnapshotState({
            snapshot: providerAccountUsageSnapshotsState.current[recordId] ?? null,
            loading: false,
            hadError: false,
            nowMs: Date.now(),
          }),
        ])),
      };
    },
  };
});

vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
  AgentContentView: (props: any) =>
    React.createElement(
      'AgentContentView',
      props,
      React.createElement(React.Fragment, null, props.content ?? null, props.input ?? null),
    ),
}));
vi.mock('@/components/appShell/panes/AppPaneScopeHost', () => ({
  AppPaneScopeHost: (props: any) => React.createElement('AppPaneScopeHost', props, props.main ?? null),
}));
vi.mock('@/components/sessions/panes/useRegisterSessionPaneDriver', () => ({
  useRegisterSessionPaneDriver: () => 'session:s1',
}));
vi.mock('@/components/sessions/panes/url/useSessionPaneUrlSync', () => ({
  useSessionPaneUrlSync: () => {},
}));
vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({
  SessionPaneHeader: (props: any) => {
    chatHeaderPropsSpy(props);
    return null;
  },
}));
// The Session's control banner stands in the composer seat (owner 2026-11-11); its props are the control contract.
const sessionChatFooterPropsSpy = vi.hoisted(() => vi.fn());
vi.mock('@/components/sessions/transcript/ChatFooter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/sessions/transcript/ChatFooter')>();
  const React = await import('react');
  return {
    ...actual,
    SessionChatFooter: (props: React.ComponentProps<typeof actual.SessionChatFooter>) => {
      sessionChatFooterPropsSpy(props);
      return React.createElement(actual.SessionChatFooter, props);
    },
  };
});
vi.mock('@/components/sessions/transcript/ChatList', () => ({
  ChatList: (props: any) => {
    chatListPropsSpy(props);
    return React.createElement('ChatList', props);
  },
}));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({
  EmptyMessages: () => React.createElement('EmptyMessages'),
}));
vi.mock('@/components/ui/forms/Deferred', () => ({
  Deferred: (props: any) => React.createElement(React.Fragment, null, props.children),
}));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({
  SessionHeaderActionMenu: () => null,
}));

vi.mock('@/components/sessions/attachments/AttachmentFilePicker', () => ({
  AttachmentFilePicker: () => null,
}));
vi.mock('@/hooks/server/useFeatureEnabled', () => ({
  useFeatureEnabled: (featureId: string) => featureEnabledState[featureId as keyof typeof featureEnabledState] ?? false,
}));
vi.mock('@/components/sessions/model/inactiveSessionUi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/sessions/model/inactiveSessionUi')>();
  return {
    getInactiveSessionUiState: (input: Parameters<typeof actual.getInactiveSessionUiState>[0]) =>
      featureEnabledState['execution.runs']
        ? actual.getInactiveSessionUiState(input)
        : { noticeKind: 'none', inactiveStatusTextKey: null, shouldShowInput: true },
  };
});
vi.mock('@/voice/session/voiceSession', () => ({
  useVoiceSessionSnapshot: () => ({ status: 'disconnected' }),
  voiceSessionManager: {},
}));

vi.mock('@/sync/ops', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    sessionAbort: vi.fn(),
    resumeSession: resumeSessionSpy,
    sessionAttachmentsUploadFile: vi.fn(),
    sessionSwitch: vi.fn(async () => true),
  };
});
vi.mock('@/sync/ops/sessionUsageLimitRecovery', () => ({
  sessionUsageLimitWaitResumeEnable: (sessionId: string, request?: unknown, opts?: unknown) =>
    sessionUsageLimitWaitResumeEnableSpy(sessionId, request, opts),
  sessionUsageLimitWaitResumeCancel: (sessionId: string, opts?: unknown) =>
    sessionUsageLimitWaitResumeCancelSpy(sessionId, opts),
  sessionUsageLimitCheckNow: (sessionId: string, opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitCheckNow>[1]) =>
    sessionUsageLimitCheckNowSpy(sessionId, opts),
  sessionUsageLimitSwitchAccountNow: (sessionId: string, opts?: Parameters<typeof import('@/sync/ops/sessionUsageLimitRecovery').sessionUsageLimitSwitchAccountNow>[1]) =>
    sessionUsageLimitSwitchAccountNowSpy(sessionId, opts),
  sessionUsageLimitConsumeResetCredit: (sessionId: string, opts?: unknown) =>
    sessionUsageLimitConsumeResetCreditSpy(sessionId, opts),
}));
vi.mock('@/sync/ops/sessionRunnerRestart', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/sync/ops/sessionRunnerRestart')>(),
  getSessionRunnerRuntimeStatus: (request: unknown) => getSessionRunnerRuntimeStatusSpy(request),
  getSessionRunnerRuntimeStatusSnapshot: async (request: unknown) => {
    const result = await getSessionRunnerRuntimeStatusSpy(request);
    if (!result) return null;
    if (typeof result === 'object' && 'state' in result) {
      return {
        ...result,
        runnerProcessIdentity: 'runnerProcessIdentity' in result
          ? result.runnerProcessIdentity
          : null,
      };
    }
    return { state: result, runnerProcessIdentity: null };
  },
  restartSessionRunnerForProviderBindingChange: (request: unknown) =>
    restartProviderBindingSessionRunnerSpy(request),
  restartSessionRunnerOnCurrentRuntime: (request: unknown) => restartStaleSessionRunnerSpy(request),
}));
vi.mock('@/sync/ops/actions/defaultActionExecutor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/sync/ops/actions/defaultActionExecutor')>();
  return {
    ...actual,
    createDefaultActionExecutor: (...args: Parameters<typeof actual.createDefaultActionExecutor>) => {
      const executor = actual.createDefaultActionExecutor(...args);
      return {
        ...executor,
        // Observe public Action requests without replacing admission or execution.
        execute: (...input: Parameters<typeof executor.execute>) => {
          actionExecuteSpy(...input);
          const result = executor.execute(...input);
          actionExecutions.push({ actionId: input[0], result });
          return result;
        },
      };
    },
  };
});
vi.mock('@/components/ui/popover', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/ui/popover')>(),
  // Replace native/browser portal layout only; Goal content, confirmation and mutation lifetime stay real.
  Popover: (props: { open: boolean; children?: React.ReactNode | ((layout: { maxHeight: number }) => React.ReactNode) }) =>
    React.createElement('Popover', null, props.open ? (
      typeof props.children === 'function' ? props.children({ maxHeight: 360 }) : props.children
    ) : null),
}));
vi.mock('@/components/sessions/agentInput', () => {
  return {
    AgentInput: (props: any) => React.createElement(
      'AgentInput',
      { testID: 'session-agent-input', ...props },
      // This suite keeps the large editor shell lightweight. The focused
      // post-End case still mounts the real composer permission owner and card.
      renderRealAgentInputPermissionSurfaceState.current
        ? React.createElement(AgentInputPermissionRequests, {
            sessionId: props.sessionId,
            permissionRequests: props.permissionRequests ?? [],
            approvalRequests: props.approvalRequests ?? [],
            permissionLocationsById: new Map(),
            approvalLocationsByArtifactId: new Map(),
            metadata: props.metadata ?? null,
            canApprovePermissions: props.canApprovePermissions,
            disabledReason: props.permissionDisabledReason,
            maxHeightPx: 320,
            onContentSizeChange: () => {},
            onLayout: () => {},
            onScroll: () => {},
          })
        : null,
      featureEnabledState['execution.runs'] ? React.createElement(SessionInstrumentStrip, {
        collapseWhenEmpty: true,
        statusBadges: props.statusBadges,
        activeStatusBadgeKey: props.activeStatusBadgeKey,
        onActiveStatusBadgeKeyChange: props.onActiveStatusBadgeKeyChange,
      }) : null,
    ),
  };
});
vi.mock('@/components/sessions/external/takeover/showExternalSessionTakeoverDialog', () => ({
  showExternalSessionTakeoverDialog: showDirectSessionTakeoverDialogSpy,
}));
vi.mock('@/voice/binding/sendVoiceSessionComposerText', () => ({
  sendVoiceSessionComposerText: (params: Parameters<typeof sendVoiceSessionComposerText>[0]) =>
    sendVoiceSessionComposerTextSpy(params),
}));
vi.mock('@/voice/binding/voiceSessionComposerRouting', () => ({
  resolveVoiceSessionComposerRouting: (params: any) => resolveVoiceSessionComposerRoutingSpy(params),
}));
const homes = createHomeGovernanceHarness();
const externalRpcRequests: Array<Readonly<{ serverUrl?: string; targetId: string; method: string; payload: unknown }>> = [];
const composerMediaCaptureIds = new Set<string>();
let legacyAttachmentUpload: {
  sessionId?: string;
  recipient: ReturnType<typeof import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption').createTransferRecipientKeyPair>;
  uploads: Array<{ uploadId: string; attachmentId: string; path: string; bytes: number[]; messageLocalId: string }>;
} | undefined;

function installCodexAgentProjection(
  declaration: Pick<ReturnType<typeof DaemonContributionRegistryProjectionDescribeResponseSchema.parse>['projection']['agentsById'][string], 'capabilities' | 'ui' | 'connectedAccounts'>,
) {
  const projection = connectedAccountProjection?.projection ?? readyAgentInventory.projection;
  connectedAccountProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
    protocolVersion: 1,
    projection: {
      ...projection,
      agentsById: {
        ...projection?.agentsById,
        codex: {
          identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
          catalogAgentId: 'codex', isBuiltIn: true,
          ...projection?.agentsById.codex,
          ...declaration,
        },
      },
    },
  });
}

let admittedTakeover: ReturnType<typeof takeoverAdmissionResponse> | null = null;
function takeoverAdmissionResponse(input: unknown) {
  const { request } = ExternalSessionTakeoverStartInputV1Schema.parse(input);
  return ExternalSessionOperationActionResponseV1Schema.parse({
    ok: true,
    progress: {
      v: 1,
      operationId: 'takeover-operation-1',
      revision: 1,
      request: {
        plan: request.plan,
        targetStorageMode: request.targetStorageMode,
        targetDirectory: request.targetDirectory,
        targetRuntimeMode: request.targetRuntimeMode,
      },
      status: 'awaiting_user_resume',
      phase: 'validating',
      retryTargetPhase: 'validating',
      timeline: EXTERNAL_SESSION_OPERATION_TIMELINES_V1[request.targetStorageMode === 'persisted'
        ? 'takeover_persisted' : 'takeover_external_linked'],
      updatedAtMs: 1,
      priorStableStorage: { state: 'machine_only' },
      currentStorageState: 'machine_only',
      checkpoint: {
        sourcePagesRead: 0,
        stagedItemCount: 0,
        importedItemCount: 0,
        requiredItemFailures: { total: 0, record: 0, media: 0, conversion: 0, diagnosticsTruncated: false },
      },
      fence: { kind: 'none' },
    },
  });
}
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary((socket: Socket, serverUrl) => {
  vi.mocked(socket.connect).mockImplementation(() => {
    socket.connected = true;
    for (const listener of socket.listeners('connect')) listener();
    return socket;
  });
  // Fire-and-forget status demand is also an outbound network operation.
  vi.spyOn(socket, 'emit').mockImplementation(() => socket);
  // The outbound network acknowledgement is controlled here; Sync itself creates
  // the local Pending projection and publishes the composer's handoff.
  vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event: string, payload: unknown) => {
    if (event === 'message') return syncSubmitMessageSpy(payload);
    if (event === 'update-metadata') {
      const update = payload as { expectedVersion: number; metadata: string };
      return { result: 'success', version: update.expectedVersion + 1, metadata: update.metadata };
    }
    if (event === 'rpc-call') {
      const rpc = payload as Readonly<{ method: string; params: unknown }>;
      const separator = rpc.method.indexOf(':');
      const method = rpc.method.slice(separator + 1);
      externalRpcRequests.push({ serverUrl, targetId: rpc.method.slice(0, separator), method, payload: rpc.params });
      let result: unknown;
      if (confirmedRestartUnsupported && method === RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_CONFIRMED_BACKGROUND) {
        return { ok: false, error: 'RPC method not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
      }
      if (method === RPC_METHODS.DAEMON_SESSION_RUNNER_STATUS_V2_GET || method === RPC_METHODS.DAEMON_SESSION_RUNNER_STATUS_GET) {
        // The Action reads the exact runner through the real status owner and codec.
        const { socketRpcCodec } = await import('@happier-dev/sync-client');
        const request = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, rpc.params, rpc.method);
        const status = await getSessionRunnerRuntimeStatusSpy({ machineId: rpc.method.slice(0, separator) });
        const state = status ?? storageState.sessions.s1.metadata[SESSION_RUNNER_RUNTIME_METADATA_KEY];
        const snapshot = status && typeof status === 'object' && 'state' in status
          ? status : { state, runnerProcessIdentity: state?.runner?.pid
            ? { pid: state.runner.pid, processStartTimeMs: 1_000 } : null };
        const response = method === RPC_METHODS.DAEMON_SESSION_RUNNER_STATUS_V2_GET ? { v: 2, ...snapshot } : snapshot.state;
        return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, response, request.callId) };
      }
      if (usageLimitBoundaryStatus && (method === SESSION_RPC_METHODS.SESSION_USAGE_LIMIT_CHECK_NOW
        || method === RPC_METHODS.DAEMON_SESSION_USAGE_LIMIT_CHECK_NOW)) {
        result = usageLimitBoundaryStatus === 'cancelled' || usageLimitBoundaryStatus === 'not_found'
          ? { ok: false, status: usageLimitBoundaryStatus, errorCode: usageLimitBoundaryStatus === 'cancelled' ? 'session_rpc_cancelled' : 'usage_limit_issue_unavailable', sessionId: 's1' }
          : { ok: true, status: usageLimitBoundaryStatus, sessionId: 's1' };
      } else if (pendingRestartReceipt && (method === RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART
        || method === RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_V2
        || method === RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_CONFIRMED_BACKGROUND)) {
        const { socketRpcCodec } = await import('@happier-dev/sync-client');
        const request = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, rpc.params, rpc.method);
        return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' },
          await pendingRestartReceipt.promise, request.callId) };
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_STATUS_GET) {
        result = await machineDirectSessionStatusGetSpy(rpc.params);
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_ATTACH) {
        result = { ok: true, leaseId: 'lease-1', expiresAtMs: Date.now() + 30_000 };
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_DETACH) {
        result = { ok: true, detached: true };
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_TRANSCRIPT_PAGE) {
        result = { ok: true, items: [], hasMore: false, truncated: false };
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER) {
        const input = rpc.params as Readonly<{ v?: number; binding?: unknown }>;
        result = input.v === 1
          ? { v: 1, binding: input.binding, result: { outcome: 'already_current' } }
          : { ok: true, items: [], hasMore: false, truncated: false };
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_TAKEOVER_START) {
        const { request } = ExternalSessionTakeoverStartInputV1Schema.parse(rpc.params);
        result = request.targetStorageMode === 'persisted'
          ? await machineDirectSessionTakeoverPersistSpy(rpc.params)
          : await machineDirectSessionTakeoverSpy(rpc.params);
        admittedTakeover = ExternalSessionOperationActionResponseV1Schema.parse(result);
      } else if (method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_OPERATION_RESUME && admittedTakeover?.ok) {
        const { retryTargetPhase: _waiting, ...progress } = admittedTakeover.progress;
        result = { ok: true, progress: { ...progress, revision: progress.revision + 1, status: 'running' } };
      } else if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
        result = pendingProjectionReceipt ? await pendingProjectionReceipt.promise : connectedAccountProjection ?? DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
          protocolVersion: 1, projection: readyAgentInventory.projection,
        });
      } else if (method === 'daemon.providers.binding.status') {
        result = providerBindingStatusReply ?? { status: 'current' };
      } else if (method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION) {
        const request = rpc.params as Readonly<{ agentTargetKey: string }>;
        result = providerModelProjectionState.value.error
          ? { status: 'error', error: providerModelProjectionState.value.error }
          : createProviderModelProjectionFixture({
            agentTargetKey: request.agentTargetKey,
            groups: providerModelProjectionState.value.data?.groups ?? [],
            teamCredentialResources: providerModelProjectionState.value.data?.teamCredentialResources,
          });
      } else if (method === RPC_METHODS.SESSION_CONTINUATION_INSPECT_BATCH) {
        const request = SessionContinuationInspectionBatchRequestV1Schema.parse(rpc.params);
        result = { v: 1, inspections: request.selections.map(() => ({
          type: 'available', protocolVersion: 1, sameSessionTransition: true,
        })) };
      } else if (method === SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION) {
        const request = SessionModelTransitionRequestV1Schema.parse(rpc.params);
        if (!('selection' in request)) {
          if (!modelUnarmReply) return { ok: false, error: 'Method not available', errorCode: 'METHOD_NOT_AVAILABLE' };
          result = modelUnarmReply;
        } else {
          result = SessionModelTransitionResultV1Schema.parse(modelTransitionReply
            ? await modelTransitionReply(request)
            : { ok: true, status: 'applied', activeSelection: request.selection });
        }
      } else if (method === RPC_METHODS.DAEMON_SESSION_CONFIG_OPTION_SET) {
        const { SessionConfigOptionRequestSchema, SessionConfigOptionWriteReceiptSchema } = await import(
          '@happier-dev/protocol/sessions/control/sessionConfigOptionV1'
        );
        const request = SessionConfigOptionRequestSchema.parse(rpc.params);
        // The receiving daemon publishes the chosen value into the Session's metadata before it acknowledges.
        const { sync } = await import('@/sync/sync');
        await sync.patchSessionMetadataWithRetry(request.sessionId, metadata => ({ ...metadata, acpConfigOptionOverridesV1: {
          v: 1, updatedAt: Date.now(), overrides: { ...metadata.acpConfigOptionOverridesV1?.overrides,
            [request.configId]: { updatedAt: Date.now(), value: request.valueId } },
        } }));
        result = SessionConfigOptionWriteReceiptSchema.parse({ ...request, metadataVersion: 2 });
      } else if (method === RPC_METHODS.SESSION_AGENT_TRANSITION) {
        const request = SessionAgentTransitionRequestV1Schema.parse(rpc.params);
        result = agentTransitionReply?.(request) ?? { type: agentTransitionResult, localId: requireTransitionInput(request).localId };
      } else if (method === 'session.update.post' && postUpdateRpcResponse !== undefined) {
        result = postUpdateRpcResponse;
      } else if (legacyAttachmentUpload && method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT) {
        const request = SessionAttachmentUploadInitRequestV1Schema.parse(rpc.params);
        const sessionId = legacyAttachmentUpload.sessionId ?? 'peer-session';
        expect(request).toMatchObject({ sessionId, fileName: 'note.txt', sizeBytes: 5 });
        expect(rpc.method.slice(0, separator)).toBe(sessionId);
        expect(payload).toMatchObject({ transferRouting: {
          sessionId, method, t: 'session_attachment_upload_v1',
        } });
        if (typeof request.messageLocalId !== 'string') throw new Error('Attachment upload requires the authored input identity');
        const ordinal = legacyAttachmentUpload.uploads.length + 1;
        const upload = { uploadId: `legacy-target-upload-${ordinal}`, attachmentId: `legacy-target-issued-${ordinal}`,
          path: `/target/note-${ordinal}.txt`, bytes: [] as number[], messageLocalId: request.messageLocalId };
        legacyAttachmentUpload.uploads.push(upload);
        result = { success: true, uploadId: upload.uploadId, chunkSizeBytes: 2,
          recipientPublicKeyBase64: legacyAttachmentUpload.recipient.recipientPublicKeyBase64, expiresAt: Date.now() + 60_000 };
      } else if (legacyAttachmentUpload && method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK) {
        // Session RPC is the genuine network edge; chunk decryption and its actual codec remain real.
        const request = rpc.params as { uploadId: string; index: number; payloadBase64: string; encryptedDataKeyEnvelopeBase64: string };
        const { decryptEncryptedTransferChunkEnvelope } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption');
        const upload = legacyAttachmentUpload.uploads.find(upload => upload.uploadId === request.uploadId);
        if (!upload) throw new Error('Unknown attachment upload');
        upload.bytes.push(...await decryptEncryptedTransferChunkEnvelope({ transferId: request.uploadId,
          sequence: request.index, payloadBase64: request.payloadBase64, encryptedDataKeyEnvelopeBase64: request.encryptedDataKeyEnvelopeBase64,
          recipientSecretKeySeed: legacyAttachmentUpload.recipient.recipientSecretKeySeed }));
        result = { success: true };
      } else if (legacyAttachmentUpload && method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE) {
        const request = rpc.params as { uploadId: string };
        const upload = legacyAttachmentUpload.uploads.find(upload => upload.uploadId === request.uploadId);
        if (!upload) throw new Error('Unknown attachment upload');
        expect(new TextDecoder().decode(new Uint8Array(upload.bytes))).toBe('hello');
        result = { success: true, path: upload.path, sizeBytes: 5, sha256: 'a'.repeat(64),
          attachmentHandle: SessionAttachmentHandleV1Schema.parse({
            v: 1, sessionId: legacyAttachmentUpload.sessionId ?? 'peer-session', id: upload.attachmentId,
          }) };
      } else if (method === RPC_METHODS.DAEMON_TRANSFER_COMPOSER_MEDIA_CAPABILITY_GET_V1) {
        result = { success: true, available: true, capability: 'composer.mediaContent.v1' };
      } else if (method === RPC_METHODS.DAEMON_TRANSFER_COMPOSER_MEDIA_CLAIM) {
        const request = ComposerContentClaimRequestV1Schema.parse(rpc.params);
        const destination = request.submission?.destinationComposerRef;
        const id = destination?.kind === 'session' && destination.sessionId === 's1' ? 'source-captured'
          : destination?.kind === 'session' && destination.sessionId !== 'peer-session' ? `target-${destination.sessionId}` : 'target-captured';
        result = { success: true, newlyAcquired: !composerMediaCaptureIds.has(id),
          ...(request.submission ? { handle: { ...request.handle, id } } : {}) };
        if (request.submission) composerMediaCaptureIds.add(id);
      } else if (method === RPC_METHODS.DAEMON_TRANSFER_COMPOSER_MEDIA_RELEASE) {
        if (typeof rpc.params === 'object' && rpc.params !== null && 'handle' in rpc.params) {
          composerMediaCaptureIds.delete(ComposerContentHandleV1Schema.parse(rpc.params.handle).id);
        }
        result = { success: true };
      } else if (method === RPC_METHODS.SESSION_PERMISSION_RESPOND) {
        // The daemon answers with its typed receipt; an empty object is not an acknowledgement.
        result = { ok: true };
      } else if (method === SESSION_RPC_METHODS.SESSION_GOAL_SET) {
        if (pendingGoalReceipt) return await pendingGoalReceipt.promise;
        if (goalRpcFailure) return { ok: true, result: goalRpcFailure };
        const request = rpc.params as Readonly<{ objective?: unknown }>;
        const objective = typeof request.objective === 'string' ? request.objective.trim() : '';
        if (!objective) return { ok: false, error: 'invalid_goal', errorCode: 'invalid_goal' };
        const current = storage.getState().sessions[rpc.method.slice(0, separator)];
        if (!current?.metadata) return { ok: false, error: 'session_not_found', errorCode: 'session_not_found' };
        const sessionWorkStateV1 = {
          v: 1 as const,
          backendId: 'codex',
          agentId: 'codex',
          updatedAt: 10,
          primaryItemId: 'goal:happier.agent.codex/codex/goals/goal',
          items: [{
            id: 'goal:happier.agent.codex/codex/goals/goal',
            kind: 'goal' as const,
            origin: 'vendor' as const,
            status: 'active' as const,
            title: objective,
            updatedAt: 10,
            agentId: 'codex',
          }],
        };
        const nextSession = {
          ...current,
          metadata: {
            ...current.metadata,
            sessionWorkStateV1,
          },
          ownerMetadataView: { ...current.metadata, ...current.ownerMetadataView, sessionWorkStateV1 },
          metadataVersion: (current.metadataVersion ?? 0) + 1,
        };
        storage.setState({ sessions: {
          ...storage.getState().sessions,
          [nextSession.id]: nextSession,
        } });
        result = { ok: true };
      } else if (method === SESSION_RPC_METHODS.SESSION_GOAL_CLEAR) {
        if (goalRpcFailure) return { ok: true, result: goalRpcFailure };
        const current = storage.getState().sessions[rpc.method.slice(0, separator)];
        if (!current?.metadata) return { ok: false, error: 'session_not_found', errorCode: 'session_not_found' };
        const sessionWorkStateV1 = {
          v: 1 as const,
          backendId: 'codex',
          agentId: 'codex',
          updatedAt: 11,
          primaryItemId: null,
          items: [],
        };
        const nextSession = {
          ...current,
          metadata: { ...current.metadata, sessionWorkStateV1 },
          ownerMetadataView: { ...current.metadata, ...current.ownerMetadataView, sessionWorkStateV1 },
          metadataVersion: (current.metadataVersion ?? 0) + 1,
        };
        storage.setState({ sessions: {
          ...storage.getState().sessions,
          [nextSession.id]: nextSession,
        } });
        if (pendingGoalReceipt) return await pendingGoalReceipt.promise;
        result = { ok: true };
      } else if (method === SESSION_RPC_METHODS.EXECUTION_RUN_LIST) {
        result = ExecutionRunListResponseSchema.parse({ runs: [] });
      } else if (method === RPC_METHODS.CAPABILITIES_DETECT) {
        result = { protocolVersion: 1, results: {
          ...readyAgentInventory.capabilities.results,
          'tool.sessionAgentTransition': inputPermissionCapability === 'supported'
            ? { ok: true, checkedAt: 1, data: { supportsInputPermissionIntent: true } }
            // Published cli-v0.2.14 df8241c8b1068aa964ec7723000ff356ba3a00ef.
            : { ok: false, checkedAt: 1, error: { code: 'unknown-capability', message: 'Unknown capability' } },
        } };
      } else {
        return { ok: false, error: 'RPC method not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
      }
      return { ok: true, result };
    }
    return { v: 1, ok: true, admittedSessionIds: [] };
  });
});
const { ComposerKeyboardProvider } = await import('@/components/sessions/keyboardAvoidance/ComposerKeyboardContext');
const { makeMutable } = await import('react-native-reanimated');
await loadSyncSingletonForTests();
// Load live UI/catalog dependencies only after the shared UI and transport
// boundaries are configured, so every consumer sees the same text module.
// Its widget/workflow graph imports AgentInput too; finish that mock before loading it.
const { AgentInputPermissionRequests } = await import('@/components/sessions/agentInput/components/AgentInputPermissionRequests');
const { SessionInstrumentStrip } = await import('@/components/sessions/agentInput/instrumentStrip/SessionInstrumentStrip');
const { SessionModelPicker } = await import('@/components/sessions/modelPicker/SessionModelPicker');
const { localSettingsDefaults } = await import('@/sync/domains/settings/localSettings');
const { settingsDefaults, settingsParse } = await import('@/sync/domains/settings/settings');
const { connectedServiceProfileKey } = await import('@/sync/domains/connectedServices/connectedServiceProfilePreferences');
const { sessionRunnerRuntimeStatusRetention } = await import('@/sync/domains/sessionRunnerRuntime/sessionRunnerRuntimeStatusRetention');
const { deleteSessionDraft, flushSessionDraft, getSessionDraftSnapshot, resetSessionDraftRepositoryForTests, writeExistingSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
const { getResolvedBackendCatalogEntries } = await import('@/agents/backendCatalog/getResolvedBackendCatalogEntries');
const { storage } = await import('@/sync/domains/state/storage');
const { sync } = await import('@/sync/sync');
const { readSessionOwnerMetadataView } = await import('@/sync/domains/session/readSessionOwnerMetadataView');
const { resolveWorkspaceTargetForSessionFromState } = await import('@/sync/domains/session/resolveWorkspaceTargetForSessionFromState');
const { captureServerRequestAuthorityForServerAccountScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
let accountConnection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
const { SessionView } = await import('./SessionView');
const draftValues = await import('@/dev/testkit/sessionDraftRepositoryTestkit');
vi.mock('expo-file-system', async () => (await import('@/dev/testkit/mocks/expoFileSystem')).createExpoFileSystemFileMock().module);

describe('SessionView (direct sessions)', () => {
  let canonicalDraftScope: ServerAccountScope = {
    serverId: 'server-route-1',
    accountId: 'account-route-1',
  };

  // Reanimated values are the scaffold's native boundary; the caps read its real context and hooks.
  function KeyboardScaffoldFixture({ children }: React.PropsWithChildren) {
    const [layout] = React.useState(() => {
      const height = keyboardAvoidanceState.keyboardHeight;
      const availablePanelHeight = keyboardAvoidanceState.availablePanelHeight;
      if (availablePanelHeight === undefined) throw new Error('Keyboard scaffold fixture requires its panel height');
      return {
        availablePanelHeight: makeMutable(availablePanelHeight),
        bottomInset: makeMutable(0), composerHeight: makeMutable(0),
        isKeyboardLiftSuppressed: makeMutable(false),
        keyboardHeightForInset: makeMutable(height), keyboardHeightLive: makeMutable(height),
        keyboardProgress: makeMutable(height > 0 ? 1 : 0), listBottomInset: makeMutable(0),
        getKeyboardHeight: () => height,
        setComposerMeasuredHeight: () => {},
      };
    });
    return <ComposerKeyboardProvider layout={layout}>{children}</ComposerKeyboardProvider>;
  }

  function readCurrentSessionDraftDocument() {
    const document = getSessionDraftSnapshot(canonicalDraftScope, { kind: 'session', sessionId: 's1' })?.document;
    if (document && (!('composer' in document) || !('extensions' in document))) {
      throw new Error('Expected a Session composer draft');
    }
    return document;
  }

  function useCanonicalDraftScope() {
    expect(storage.getState().settingsScope).toEqual(canonicalDraftScope);
  }

  async function enableUsageLimitRecoveryHome() {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingsState.current = { ...settingsState.current,
      featureToggles: { sessions: true, 'sessions.usageLimitRecovery': true },
    };
    const features = createRootLayoutFeaturesResponse();
    for (const featureId of ['sessions', 'sessions.usageLimitRecovery'] as const) {
      if (!tryWriteServerEnabledBitInPlace(features, featureId, true)) throw new Error(`Missing feature fixture ${featureId}`);
    }
    homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
    homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
  }

  async function installTeamModelSelectionHome(selection: TeamCredentialProviderModelSelectionV1,
    sessionUsePolicy: 'personal_allowed' | 'team_visibility_required' = 'personal_allowed') {
    featureEnabledState.providers = true;
    featureEnabledState['teams.credentialResources'] = true;
    settingsState.current = { ...settingsState.current,
      featureToggles: { providers: true, teams: true, 'teams.credentialResources': true },
    };
    const features = createRootLayoutFeaturesResponse();
    for (const featureId of ['providers', 'teams', 'teams.credentialResources'] as const) {
      if (!tryWriteServerEnabledBitInPlace(features, featureId, true)) throw new Error(`Missing feature fixture ${featureId}`);
    }
    homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
    homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
    homes.answer(canonicalDraftScope.serverId, '/v1/teams/list', { body: {
      items: [teamSummaryFixture({ id: selection.teamId, capabilities: teamCapabilitiesFixture({}) })], nextCursor: null,
    } });
    const application = projectAgentProviderBrokerApplications({
      agentTargetKey: selection.agentTargetKey, acceptedProtocols: ['openai-responses'],
      providers: readAccountProviderDeclarations({ kind: 'account' }).map(declaration => {
        const identity = parseQualifiedPluginContributionKey(declaration.contributionKey);
        if (!identity) throw new Error('Expected a qualified Provider declaration');
        return { identity, definition: declaration.definition };
      }),
    })[0];
    if (!application) throw new Error('Expected an admitted managed Responses application');
    const { projectProviderModelSourceStateV1 } = await import('@happier-dev/protocol/providers/binding-compatibility');
    const model = {
      selection, descriptor: { id: selection.modelId, name: 'Team model' },
      application,
      compatibility: projectProviderModelSourceStateV1({ endpoint: { id: application.endpointTemplateId,
        protocol: application.protocol, capabilities: { streaming: 'unknown', toolRoundTrips: 'unknown',
          statefulResponses: 'unknown', reasoningControls: 'unknown' } } }, { id: selection.modelId, name: 'Team model' }),
      sourceRevision: 'source-1', availability: 'available',
    };
    const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
      id: selection.resourceId, teamId: selection.teamId, displayName: teamCredentialDisplayNameFixture('Shared provider'),
      resourceRevision: selection.expectedResourceRevision, readiness: { kind: 'available' }, recoveryAction: null,
      mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered',
      sessionUsePolicy, providerModels: [model], connectedServiceSelections: [],
      sourcePresentation: { kind: 'provider', provider: {
        identity: application.implementationIdentity, definitionRevision: 1,
      } },
    });
    // The recipient catalog is one batched read: each requested application receives its own projection of the
    // same candidate window, in request order.
    answerTeamCredentialDiscoveryForTests(homes, canonicalDraftScope.serverId, request => {
      const projectFor = (requested: typeof application | undefined) => {
        const matches = requested?.agentTargetKey === application.agentTargetKey
          && requested.implementationIdentity.pluginId === application.implementationIdentity.pluginId
          && requested.implementationIdentity.localId === application.implementationIdentity.localId
          && requested.endpointTemplateId === application.endpointTemplateId
          && requested.protocol === application.protocol;
        return { resources: request.teamIds.includes(selection.teamId) ? [{ ...resource,
          providerModels: matches ? resource.providerModels : [],
        }] : [], nextCursor: null };
      };
      return request.applications
        ? { ...projectFor(undefined), applicationPages: request.applications.map(projectFor), failures: [] }
        : { ...projectFor(request.application), failures: [] };
    });
    providerModelProjectionState.value.data = createProviderModelProjectionFixture({
      agentTargetKey: selection.agentTargetKey,
      groups: [], teamCredentialResources: [resource],
    });
    // D23: the worker's experimental Team row does not require personal consent.
    installProviderConnectionsCatalogHttpBoundary({ home: homes, serverId: canonicalDraftScope.serverId,
      catalog: ProviderConnectionsCatalogV1Schema.parse(DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1),
    });
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
  }

  async function mountTeamModelPicker(screen: Awaited<ReturnType<typeof renderSessionView>>, selection: TeamCredentialProviderModelSelectionV1) {
    const detail = await renderScreen(findAgentInput(screen).props.modelContentOverride);
    await waitForHomeGovernance(async () => {
      await settleDirectSessionView();
      await detail.update(findAgentInput(screen).props.modelContentOverride);
      expect(detail.root.findByType(SessionModelPicker).props.teamCredentialResources,
        JSON.stringify(homes.requests.filter(request => request.path.includes('/teams'))
          .map(({ path, input }) => ({ path, input }))),
      ).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: selection.resourceId, teamId: selection.teamId,
          providerModels: expect.arrayContaining([expect.objectContaining({ selection })]) }),
      ]));
    });
    return detail.root.findByType(SessionModelPicker);
  }

  /** The present person's Account on a Home that publishes its identity; reviewed host Actions prove both. */
  async function restorePresentUserAccount(home: Readonly<{ name: string; serverUrl: string; serverIdentityId: string }>) {
    await accountConnection?.dispose();
    const credentials = { token: createAccountTokenForTests('account-route-1', { currentAccount: true }) };
    const homeServerId = await homes.addHome({ ...home, accountId: 'account-route-1', credentials });
    accountConnection = await restoreServerAccountForTest({ serverUrl: home.serverUrl,
      accountId: 'account-route-1', credentials, request: homes.request });
    return { homeServerId, serverId: accountConnection.serverId };
  }

  async function restorePresentUserComposerHome() {
    const { homeServerId, serverId } = await restorePresentUserAccount({ name: 'Composer Home',
      serverUrl: 'https://composer-ask.example.test', serverIdentityId: 'srv_composer_ask_home' });
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    setRuntimeFetch(homes.request);
    canonicalDraftScope = { serverId, accountId: 'account-route-1' };
    useCanonicalDraftScope();
    await deleteSessionDraft({ scope: canonicalDraftScope, address: { kind: 'session', sessionId: 's1' } });
    const entries = getResolvedBackendCatalogEntries({ enabledAgentIds: ['claude', 'codex', 'gemini'],
      acpCatalogSnapshot: { status: 'ready', record: { v: 1, definitions: [] }, revision: 0 } });
    settingsState.current = { ...settingsState.current,
      backendEnabledByTargetKey: Object.fromEntries(entries.map(entry => [entry.backendTargetKey, true])),
      featureToggles: { sessions: true, 'sessions.agentSwitching': true },
    };
    const features = createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId: 'srv_composer_ask_home' } } });
    for (const featureId of ['sessions', 'sessions.agentSwitching'] as const) {
      if (!tryWriteServerEnabledBitInPlace(features, featureId, true)) throw new Error(`Missing feature fixture ${featureId}`);
    }
    homes.answer(homeServerId, '/v1/features', { body: features });
    homes.answer(homeServerId, '/v1/features/authenticated', { body: features });
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata,
      accessLevel: 'owner', access: createSessionAccessFixture('owner', { approveRuntimePermissions: false }) };
    storageState.machines['machine-1'] = createMachineFixture({ activeAt: Date.now() });
    applyDirectSessionFixtures();
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    await getServerFeaturesSnapshot({ serverId, force: true });
    return { homeServerId, serverId };
  }

  function sourceContinuationFixture(): SessionArmedAgentContinuation {
    const agent = getResolvedBackendCatalogEntries({ enabledAgentIds: ['claude'],
      acpCatalogSnapshot: { status: 'ready', record: { v: 1, definitions: [] }, revision: 0 },
    }).find(entry => entry.agentId === 'claude');
    if (!agent) throw new Error('Expected canonical Claude target');
    return { backendTargetKey: agent.backendTargetKey,
      intent: { v: 1, mode: 'same_session', sourceAgentId: 'codex', selection: { v: 1, agentId: 'claude' } },
    };
  }

  // A reviewed host invocation (Agent transition, Send) reaches the person's own Machine through the Home: the Home
  // attests the Machine's installation, mints the execution authorization and relays over Home HTTP, never as a bare
  // Socket RPC. It proves a present-user Account credential and the Home's published identity. The canonical Home
  // boundary answers the custody admission and binding for real; only the receiving daemon's reply is this suite's.
  async function seatPresentUserHome() {
    const { serverId } = await restorePresentUserAccount({ name: 'Session Home', serverUrl: 'https://server-route-1',
      serverIdentityId: 'srv_session_home' });
    canonicalDraftScope = { serverId, accountId: 'account-route-1' };
    useCanonicalDraftScope();
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
  }

  async function answerReviewedHostAction(actionId: ActionId, execute: (input: unknown) => unknown,
    sessionTarget: Readonly<{ sessionId: string; requesterInvocation: 'required' }> | undefined = undefined) {
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    await answerExternalActionAccountForHome(homes, 'server-route-1', { machineId: 'machine-1', actionId, tokenEpoch: 0, execute, ...sessionTarget });
  }

  /** A Send reads the host's Send schema, then delivers over the same custody; the Home acknowledgement stays `syncSubmitMessageSpy`. */
  async function seatMachineSendRelay() {
    // The owner's own Session: a shared recipient's ordinary Send is placed by the Home's Pending instead.
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner',
      access: createSessionAccessFixture('owner', { approveRuntimePermissions: false }) };
    await seatPresentUserHome();
    await answerReviewedHostAction('action.spec.get', () => ({ actionSpec: actionSpecToActionDefinitionV1(
      getActionSpec('session.message.send'), { surface: 'ui', includeOutputSchema: false }) }));
    await answerReviewedHostAction('session.message.send', async input => {
      const sent = SessionSendUserTextInputFieldsSchema.parse(input);
      // The receiving daemon names an input the caller did not.
      const localId = sent.localId ?? globalThis.crypto.randomUUID();
      const { messageMeta, structuredInput } = sent;
      const ack = await syncSubmitMessageSpy({ sid: 's1', localId, message: { t: 'plain', v: { role: 'user',
        content: { type: 'text', text: sent.message },
        meta: { ...messageMeta, ...(structuredInput ? { happierStructuredInputV1: structuredInput } : {}) } } } }) as { ok?: boolean };
      return ack.ok ? { status: 'accepted' as const, localId } : rejectUnavailableSessionInputV1('session.message.send.daemon');
    });
  }

  describe('persisted Agent continuation custody', () => {
    const currentAgentRow: AgentInputChipPickerOption = {
      id: 'engine:current', label: 'Current Agent', renderDetailContent: () => null,
    };

    beforeEach(async () => {
      await seatPresentUserHome();
      await answerReviewedHostAction('session.agent.transition', input => {
        const request = SessionAgentTransitionRequestV1Schema.parse({ v: 1, ...(input as Record<string, unknown>) });
        externalRpcRequests.push({ targetId: 'machine-1', method: RPC_METHODS.SESSION_AGENT_TRANSITION, payload: request });
        return agentTransitionReply?.(request) ?? { type: agentTransitionResult, localId: requireTransitionInput(request).localId };
      });
    });

    function targetKey(agentId: string): string {
      const entry = getResolvedBackendCatalogEntries({
        enabledAgentIds: ['claude', 'codex', 'gemini'],
        acpCatalogSnapshot: { status: 'ready', record: { v: 1, definitions: [] }, revision: 0 },
      }).find((candidate) => candidate.agentId === agentId);
      if (!entry) throw new Error(`Agent catalog entry ${agentId} is unavailable`);
      return entry.backendTargetKey;
    }

    function readArm(): SessionArmedAgentContinuation | null | undefined {
      return draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'routing.agentContinuation');
    }

    function readOptions(screen: Awaited<ReturnType<typeof renderSessionView>>): AgentInputChipPickerOption[] {
      return findAgentInput(screen).props.composeAgentPickerOptions([currentAgentRow]);
    }

    async function openPicker(screen: Awaited<ReturnType<typeof renderSessionView>>) {
      await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(true); });
      await settleDirectSessionView();
    }

    async function selectAgent(screen: Awaited<ReturnType<typeof renderSessionView>>, agentId: string) {
      // The real picker snapshots its rail at open. Wait for the background
      // Machine inspection while closed, just as a ready app surface does.
      await waitForHomeGovernance(() => expect(readOptions(screen)
        .some(row => row.id === targetKey(agentId))).toBe(true));
      await openPicker(screen);
      // Account-purpose discovery is demanded by the open picker.
      await waitForHomeGovernance(() => expect(readOptions(screen)
        .find(row => row.id === targetKey(agentId))?.onSelectImmediate).toEqual(expect.any(Function)));
      const option = readOptions(screen).find((row) => row.id === targetKey(agentId));
      if (!option?.onSelectImmediate) throw new Error(`Agent option ${agentId} is unavailable`);
      const select = option.onSelectImmediate;
      await act(async () => { select(); });
      expect(readArm()?.backendTargetKey).toBe(targetKey(agentId));
    }

    async function submitSwitch(screen: Awaited<ReturnType<typeof renderSessionView>>) {
      await selectAgent(screen, 'claude');
      await act(async () => { findAgentInput(screen).props.onChangeText('switch and send this'); });
      await act(async () => { await findAgentInput(screen).props.onSend(); });
      await settleDirectSessionView();
      const dispatch = externalRpcRequests.find((request) => request.method === RPC_METHODS.SESSION_AGENT_TRANSITION);
      if (!dispatch) throw new Error('Agent transition did not reach the Socket boundary');
      return requireTransitionInput(SessionAgentTransitionRequestV1Schema.parse(dispatch.payload)).localId;
    }

    async function publishCustody(localId: string) {
      homes.answer(canonicalDraftScope.serverId, '/v2/sessions/s1/pending?includeDiscarded=1', { body: {
        pending: [{
          localId, content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'switch and send this' } } },
          messageRole: 'user', position: 0, createdAt: 1, updatedAt: 2,
          status: 'delivering', deliveryStatus: { status: 'delivering' },
        }],
      } });
      // A read still running from the page's opening may carry the answer from before.
      await vi.waitFor(async () => {
        await act(async () => { await sync.fetchPendingMessages('s1'); });
        expect(storage.getState().sessionPending.s1.messages).toEqual(expect.arrayContaining([
          expect.objectContaining({ localId, source: 'server_pending' }),
        ]));
      });
      await settleDirectSessionView();
    }

    beforeEach(async () => {
      useCanonicalDraftScope();
      settingsState.current = {
        backendEnabledByTargetKey: Object.fromEntries(['claude', 'codex', 'gemini'].map((id) => [targetKey(id), true])),
        featureToggles: { sessions: true, 'sessions.agentSwitching': true },
      };
      const features = createRootLayoutFeaturesResponse();
      for (const id of ['sessions', 'sessions.agentSwitching'] as const) {
        if (!tryWriteServerEnabledBitInPlace(features, id, true)) throw new Error(`Feature fixture ${id} is unavailable`);
      }
      homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
      homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
      const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
      storageState.sessions.s1 = {
        ...storageState.sessions.s1, metadata,
        accessLevel: 'owner',
        access: createSessionAccessFixture('owner', { approveRuntimePermissions: false }),
      };
      storageState.machines['machine-1'] = createMachineFixture({ activeAt: Date.now() });
      applyDirectSessionFixtures();
      const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
      const snapshot = await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
      const { resolveRuntimeFeatureDecisionFromSnapshot } = await import('@/sync/domains/features/featureDecisionRuntime');
      expect(resolveRuntimeFeatureDecisionFromSnapshot({
        featureId: 'sessions.agentSwitching', settings: storage.getState().settings, snapshot,
        scope: { scopeKind: 'spawn', serverId: canonicalDraftScope.serverId },
      })).toMatchObject({ state: 'enabled' });
    });

    it('consumes the accepted submission and offers selectable Agents after remount', async () => {
      const first = await renderSessionViewAndSettle();
      await submitSwitch(first);
      expect(readArm()).toBeNull();
      expect(readComposerText(findAgentInput(first))).toBe('');
      expect(readCurrentSessionDraftDocument()?.composer.text.value ?? '').toBe('');
      storageState.sessions.s1.metadata = { ...storageState.sessions.s1.metadata, flavor: 'claude' };
      await first.unmount();

      const second = await renderSessionViewAndSettle();
      await openPicker(second);
      expect(readArm()).toBeNull();
      expect(readOptions(second).map((row) => row.id)).toContain(targetKey('codex'));
      await selectAgent(second, 'codex');
    });

    it('offers Machine sign-in for a committed target refusal and consumes the admitted draft', async () => {
      agentTransitionReply = request => ({ type: 'partially_applied', applied: 'current_view_committed',
        code: 'target_start_failed', localId: requireTransitionInput(request).localId,
        errorDetail: { kind: 'launch_error', code: 'agent_signed_out', message: 'Sign in to the target Agent.',
          failureCause: { phase: 'authentication', failureReason: 'authentication_required', requestId: requireTransitionInput(request).localId } },
      });
      const screen = await renderSessionViewAndSettle();
      await submitSwitch(screen);
      expect(readArm()).toBeNull();
      expect(readComposerText(findAgentInput(screen))).toBe('');
      await expectMachineAgentSetupOffered('machineAgents.actionSignIn', canonicalDraftScope.serverId);
    });

    it('offers Agent and Team model choices when the Session Machine declaration arrives after mount', async () => {
      const selection: TeamCredentialProviderModelSelectionV1 = {
        kind: 'team_credential_provider_model', teamId: 'team-1', resourceId: 'resource-1',
        expectedResourceRevision: 7, deliveryMode: 'brokered',
        agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'team-model',
      };
      await installTeamModelSelectionHome(selection);
      settingsState.current.featureToggles['sessions'] = true;
      settingsState.current.featureToggles['sessions.agentSwitching'] = true;
      const features = createRootLayoutFeaturesResponse();
      for (const id of ['sessions', 'sessions.agentSwitching', 'providers', 'teams', 'teams.credentialResources'] as const) {
        if (!tryWriteServerEnabledBitInPlace(features, id, true)) throw new Error(`Missing feature fixture ${id}`);
      }
      homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
      homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
      const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
      await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
      storageState.sessions.s1 = { ...storageState.sessions.s1,
        metadata: { ...storageState.sessions.s1.metadata, machineId: 'late-declaration-machine' } };
      pendingProjectionReceipt = createDeferred();
      const screen = await renderSessionViewAndSettle();
      const detail = await renderScreen(findAgentInput(screen).props.modelContentOverride);
      const { SelectionList } = await import('@/components/ui/selectionList/SelectionList');
      const { sessionModelSelectionKey } = await import('@/components/sessions/modelPicker/sessionModelSelectionKey');
      const readTeamOption = () => detail.root.findByType(SelectionList).props.rootStep.sections
        .flatMap(section => section.kind === 'static' ? section.options : [])
        .find(option => option.id === sessionModelSelectionKey(selection));
      expect(detail.root.findByType(SessionModelPicker).props.teamCredentialResources
        ?.flatMap((resource: { providerModels: unknown[] }) => resource.providerModels)).toEqual([]);
      expect(readTeamOption()).toBeUndefined();

      await act(async () => { pendingProjectionReceipt!.resolve(
        DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
          projection: readyAgentInventory.projection })); });
      // The open picker demands Account-purpose discovery, which makes a row selectable.
      await openPicker(screen);
      await waitForHomeGovernance(async () => {
        expect(readOptions(screen).find(row => row.id === targetKey('claude'))?.onSelectImmediate).toEqual(expect.any(Function));
        await detail.update(findAgentInput(screen).props.modelContentOverride);
        expect(detail.root.findByType(SessionModelPicker).props.teamCredentialResources).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: selection.resourceId,
            providerModels: expect.arrayContaining([expect.objectContaining({ selection })]) }),
        ]));
        expect(readTeamOption()).toEqual(expect.objectContaining({ id: sessionModelSelectionKey(selection) }));
        expect(readTeamOption()?.disabled).not.toBe(true);
      });
    });

    it.each([
      ['primary', false], ['primary', true], ['embedded', false], ['embedded', true],
    ] as const)('retains unknown submission identity through remount and consumes delayed custody while preserving newer text (%s, newer mode: %s)', async (kind, chooseNewerMode) => {
      agentTransitionResult = 'outcome_unknown';
      settingsState.current = { ...settingsState.current, sessionPermissionModeApplyTiming: 'next_prompt' };
      storageState.sessions.s1 = {
        ...storageState.sessions.s1,
        permissionMode: 'read-only', permissionModeUpdatedAt: 20,
        metadata: { ...storageState.sessions.s1.metadata, permissionMode: 'default', permissionModeUpdatedAt: 1 },
      };
      const presentation: SessionViewPresentation = kind === 'embedded'
        ? { kind: 'embedded', composer: 'auto', permissionModePicker: ['default', 'read-only'] }
        : { kind: 'primary' };
      // Agent switching is authored in the primary view; embedded views recover the same retained draft.
      homes.answer(canonicalDraftScope.serverId, '/v1/account/entity-rows/connected-accounts/purposes', { body: {
        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } },
      } });
      const first = await renderSessionViewAndSettle();
      await act(async () => { findAgentInput(first).props.onPermissionModeChange('read-only'); });
      await settleDirectSessionView();
      const capturedModeRevision = readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.mutationId;
      expect(capturedModeRevision).toEqual(expect.any(String));
      const localId = await submitSwitch(first);
      expect(readArm()?.submission).toMatchObject({
        localId, currentness: { text: 'switch and send this', mentions: [], composerAttachments: [], attachmentDraftIds: [] },
      });
      storageState.sessions.s1.metadata = { ...storageState.sessions.s1.metadata, flavor: 'claude' };
      await first.unmount();

      const second = await renderSessionViewAndSettle({ presentation });
      expect(readArm()?.submission?.localId).toBe(localId);
      expect(readComposerText(findAgentInput(second))).toBe('switch and send this');
      if (kind === 'primary') expect(readOptions(second).map((row) => row.id)).not.toContain(targetKey('codex'));
      await act(async () => {
        findAgentInput(second).props.onChangeText('a newer draft');
        storage.getState().updateSessionPermissionMode('s1', 'yolo');
      });
      if (chooseNewerMode) {
        // Choosing the same value after another choice must still protect its newer revision.
        await act(async () => { findAgentInput(second).props.onPermissionModeChange('default'); });
        await act(async () => { findAgentInput(second).props.onPermissionModeChange('read-only'); });
        expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.mutationId).not.toBe(capturedModeRevision);
      }
      expect(readArm()?.submission?.input.meta.permissionMode).toBe('read-only');
      const patchesBefore = homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success).length;
      await publishCustody(localId);
      expect(storage.getState().sessions.s1.permissionMode).toBe('yolo');
      // Owner display maintenance patches the Session as it mounts; consuming the custody must add none.
      expect(homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success).length).toBe(patchesBefore);

      expect(readArm()).toBeNull();
      const retainedMode = readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1;
      if (chooseNewerMode) expect(retainedMode?.value).toBe('read-only');
      else expect(retainedMode).toBeUndefined();
      expect(readComposerText(findAgentInput(second))).toBe('a newer draft');
      if (kind === 'primary') {
        await openPicker(second);
        expect(readOptions(second).map((row) => row.id)).toContain(targetKey('codex'));
        await selectAgent(second, 'codex');
      }
    });

    it('preserves a newer armed Agent and composer when an older submission reaches custody', async () => {
      agentTransitionResult = 'outcome_unknown';
      const screen = await renderSessionViewAndSettle();
      const previousLocalId = await submitSwitch(screen);
      await selectAgent(screen, 'gemini');
      await act(async () => { findAgentInput(screen).props.onChangeText('send this to Gemini'); });
      const newerArm = readArm();
      expect(newerArm?.submission).toBeUndefined();

      await publishCustody(previousLocalId);

      expect(readArm()).toEqual(newerArm);
      expect(findAgentInput(screen).props.agentPickerSelectedOptionId).toBe(targetKey('gemini'));
      expect(readComposerText(findAgentInput(screen))).toBe('send this to Gemini');
    });

    it.each(['work', 'missing-profile'])('presents the armed Claude auth default through the real SessionView (%s)', async (profileId) => {
      const consumer = { pluginId: 'happier.agent.claude', localId: 'claude' };
      const service = { pluginId: 'happier.agent.claude', localId: 'anthropic' };
      connectedAccountProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
        protocolVersion: 1,
        projection: { v: 2, generation: 1, familiesById: {}, agentsById: {
          claude: {
            ...readyAgentInventory.projection.agentsById.claude,
            id: 'claude', identity: consumer, catalogAgentId: 'claude', isBuiltIn: true,
            connectedAccounts: [{ purpose: 'primary', service }],
          },
          codex: {
            ...readyAgentInventory.projection.agentsById.codex,
            id: 'codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' }, catalogAgentId: 'codex', isBuiltIn: true,
            connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }],
          },
        } },
      });
      homes.answer(canonicalDraftScope.serverId, '/v1/account/entity-rows/connected-accounts/purposes', { body: {
        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: {
        v: 1, bindings: [{ purpose: { consumer, purpose: 'primary' },
          target: { kind: 'account', account: { service, accountId: profileId } },
        }],
      } } },
      } });
      storageState.profile = AccountProfileSchema.parse({ ...storage.getState().profile, connectedAccountsV4: [{
        revisionSemantics: 'legacy_unfenced', ref: { service, accountId: 'work' }, status: 'connected',
        authenticationModeId: null, configurationReady: true, configurationRevision: null,
        credentialRevision: null, kind: 'token', expiresAt: null, lastUsedAt: null,
        providerIdentity: {}, displayName: 'Work',
      }] });
      const screen = await renderSessionViewAndSettle();
      const readAuthChip = () => {
        const chip = (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
          .find((candidate) => candidate.controlId === 'connectedServices');
        if (!chip?.collapsedContentPopover) throw new Error('Expected canonical Session auth chip');
        return chip.collapsedContentPopover;
      };
      await vi.waitFor(async () => {
        await settleDirectSessionView();
        expect(readAuthChip().label).not.toContain('Work');
      });
      await selectAgent(screen, 'claude');
      expect(readAuthChip().label).toContain(profileId === 'work' ? 'Work' : 'common.unavailable');
      expect(readAuthChip().label).not.toContain('missing-profile');
      const renderContent = readAuthChip().renderContent;
      if (typeof renderContent !== 'function') throw new Error('Expected target auth content renderer');
      const content = renderContent({ requestClose: () => {}, maxHeight: 320 });
      // An armed Agent that has not been submitted yet lets the person choose its account; only a
      // submitted continuation holds it read-only.
      const { NewSessionConnectedServicesSelectionContent } = await import('@/components/sessions/new/components/NewSessionConnectedServicesSelectionContent');
      if (!React.isValidElement<{ setBindingForService: unknown }>(content)) throw new Error('Expected target auth content');
      expect(content.type).toBe(NewSessionConnectedServicesSelectionContent);
      expect(content.props.setBindingForService).toEqual(expect.any(Function));
    });

    it('retains the authored next-prompt permission in the real persisted transition input', async () => {
      agentTransitionResult = 'outcome_unknown';
      settingsState.current = { ...settingsState.current, sessionPermissionModeApplyTiming: 'next_prompt' };
      storageState.sessions.s1 = {
        ...storageState.sessions.s1,
        permissionMode: 'read-only', permissionModeUpdatedAt: 20,
        metadata: { ...storageState.sessions.s1.metadata, permissionMode: 'default', permissionModeUpdatedAt: 1 },
      };
      const screen = await renderSessionViewAndSettle();
      await act(async () => { findAgentInput(screen).props.onPermissionModeChange('read-only'); });
      expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.value).toBe('read-only');
      const localId = await submitSwitch(screen);
      const dispatch = externalRpcRequests.find((request) => request.method === RPC_METHODS.SESSION_AGENT_TRANSITION);
      expect(requireTransitionInput(SessionAgentTransitionRequestV1Schema.parse(dispatch?.payload)).meta.permissionMode).toBe('read-only');
      expect(readArm()?.submission).toMatchObject({ localId, input: { meta: { permissionMode: 'read-only' } } });
      const patchesBefore = homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success).length;
      await publishCustody(localId);
      expect(readArm()).toBeNull();
      expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1).toBeUndefined();
      expect(readComposerText(findAgentInput(screen))).toBe('');
      // Owner display maintenance patches the Session as it mounts; consuming the custody must add none.
      expect(homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success).length).toBe(patchesBefore);
      const { readSessionOwnerMetadataView } = await import('@/sync/domains/session/readSessionOwnerMetadataView');
      expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)?.permissionMode).toBe('default');
    });

    it.each(['Run', 'Session'] as const)('asks how to interrupt a busy Session only for its own message: %s', async (destination) => {
      settingsState.current = {
        ...settingsState.current,
        sessionNonSteerableSendPrompt: 'on', sessionBusySteerSendPolicy: 'steer_immediately',
        sessionPermissionModeApplyTiming: 'current_turn',
      };
      await seatMachineSendRelay();
      if (destination === 'Run') writeCanonicalSessionDraft({ recipient: { kind: 'execution_run', runId: 'run-1' } });
      const screen = await renderSessionViewAndSettle();
      await act(async () => {
        storage.getState().applySessions([{
          ...storage.getState().sessions.s1,
          active: true, activeAt: Date.now(), presence: 'online', thinking: true, thinkingAt: Date.now(),
          permissionMode: 'read-only', permissionModeUpdatedAt: Date.now(),
          metadata: { ...storage.getState().sessions.s1.metadata!, version: '999.0.0', permissionMode: 'default', permissionModeUpdatedAt: 1 },
          agentState: { controlledByUser: false, capabilities: { inFlightSteer: true } },
          agentStateVersion: storage.getState().sessions.s1.agentStateVersion + 1,
        }]);
        storage.getState().updateSessionPermissionMode('s1', 'read-only');
        findAgentInput(screen).props.onChangeText('one more thing');
      });
      const { Modal } = await import('@/modal');
      const ask = vi.spyOn(Modal, 'alertAsync').mockReturnValue(new Promise<void>(() => {}));
      onTestFinished(() => ask.mockRestore());
      // A question that waits for the person keeps the send open, so it is not awaited here.
      await act(async () => { void findAgentInput(screen).props.onSend(); });
      await settleDirectSessionView();
      const { t } = await import('@/text');
      const asked = ask.mock.calls.map(([title]) => title);
      if (destination === 'Run') {
        expect(asked).toEqual([]);
        await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/session.message.send'),
          JSON.stringify(modalAlertSpy.mock.calls)).toHaveLength(1));
        const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(homes.requestsFor('/v1/actions/session.message.send')[0]!.input);
        expect('input' in envelope ? envelope.input : null).toMatchObject({ message: 'one more thing', recipient: { kind: 'execution_run', runId: 'run-1' } });
      } else {
        expect(asked).toEqual([t('agentInput.nonSteerableSend.title')]);
        expect(homes.requestsFor('/v1/actions/session.message.send')).toEqual([]);
      }
    });

    it('dispatches an armed destination without presenting a source-runtime steer choice', async () => {
      settingsState.current = {
        ...settingsState.current,
        sessionNonSteerableSendPrompt: 'on', sessionBusySteerSendPolicy: 'steer_immediately',
        sessionPermissionModeApplyTiming: 'current_turn',
      };
      const screen = await renderSessionViewAndSettle();
      await selectAgent(screen, 'claude');
      await act(async () => {
        storage.getState().applySessions([{
          ...storage.getState().sessions.s1,
          active: true, activeAt: Date.now(), presence: 'online', thinking: true, thinkingAt: Date.now(),
          permissionMode: 'read-only', permissionModeUpdatedAt: Date.now(),
          metadata: { ...storage.getState().sessions.s1.metadata!, version: '999.0.0', permissionMode: 'default', permissionModeUpdatedAt: 1 },
          agentState: { controlledByUser: false, capabilities: { inFlightSteer: true } },
          agentStateVersion: storage.getState().sessions.s1.agentStateVersion + 1,
        }]);
        storage.getState().updateSessionPermissionMode('s1', 'read-only');
        findAgentInput(screen).props.onChangeText('continue this with Claude');
      });
      const { decideSessionMessageDelivery } = await import('@/sync/domains/session/control/submitMode');
      expect(decideSessionMessageDelivery({
        session: storage.getState().sessions.s1, configuredMode: 'agent_queue',
        busySteerSendPolicy: 'steer_immediately', permissionModeApplyTiming: 'current_turn',
        nonSteerableSendPrompt: 'on', text: 'continue this with Claude', nowMs: Date.now(),
      }).nonSteerablePayloadReason).toBe('mode_change_refused');
      await act(async () => { await findAgentInput(screen).props.onSend(); });
      await settleDirectSessionView();

      expect(externalRpcRequests.filter(({ method }) => method === RPC_METHODS.SESSION_AGENT_TRANSITION)).toHaveLength(1);
      expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    });

    it('preserves an unsubmitted arm and draft when the released daemon cannot transfer a changed permission intent', async () => {
      inputPermissionCapability = 'unknown';
      settingsState.current = { ...settingsState.current, sessionPermissionModeApplyTiming: 'next_prompt' };
      storageState.sessions.s1 = {
        ...storageState.sessions.s1,
        permissionMode: 'read-only', permissionModeUpdatedAt: 20,
        metadata: { ...storageState.sessions.s1.metadata, permissionMode: 'default', permissionModeUpdatedAt: 1 },
      };
      const screen = await renderSessionViewAndSettle();
      await selectAgent(screen, 'claude');
      await act(async () => { findAgentInput(screen).props.onChangeText('keep this permission and message'); });
      await act(async () => { await findAgentInput(screen).props.onSend(); });
      await settleDirectSessionView();

      expect(externalRpcRequests.filter(({ method }) => method === RPC_METHODS.SESSION_AGENT_TRANSITION)).toEqual([]);
      expect(readArm()?.submission).toBeUndefined();
      expect(readArm()?.backendTargetKey).toBe(targetKey('claude'));
      expect(readComposerText(findAgentInput(screen))).toBe('keep this permission and message');
    });
  });

  function writeCanonicalSessionDraft(input: Readonly<{
    recipient?: unknown;
    executionRunDelivery?: unknown;
  }>) {
    writeExistingSessionDraft({
      scope: canonicalDraftScope,
      sessionId: 's1',
      patch: {
        routing: {
          ...(input.recipient === undefined
            ? {}
            : { recipient: StrictJsonValueSchema.parse({ mode: 'manual', recipient: input.recipient }) }),
          ...(input.executionRunDelivery === undefined
            ? {}
            : { executionRunDelivery: StrictJsonValueSchema.parse(input.executionRunDelivery) }),
        },
      },
    });
  }

  function readCanonicalDraftRecipient(): unknown {
    const document = getSessionDraftSnapshot(canonicalDraftScope, { kind: 'session', sessionId: 's1' })?.document;
    if (!document || document.target.kind !== 'session') return undefined;
    const value = document.target.routing.recipient.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const candidate = value as Readonly<Record<string, unknown>>;
    return candidate.mode === 'manual' ? candidate.recipient : undefined;
  }

  function readCanonicalDraftDelivery(): unknown {
    const document = getSessionDraftSnapshot(canonicalDraftScope, { kind: 'session', sessionId: 's1' })?.document;
    return document?.target.kind === 'session'
      ? document.target.routing.executionRunDelivery.value
      : undefined;
  }

  function clearCanonicalSessionDraft() {
    return deleteSessionDraft({
      scope: canonicalDraftScope,
      address: { kind: 'session', sessionId: 's1' },
    });
  }

  function applyDirectSessionFixtures(pendingRowsBySessionId: Readonly<Record<string, readonly unknown[]>> = {}) {
    const state = storage.getState();
    const fixtureProfile = AccountProfileSchema.parse({ ...state.profile, ...storageState.profile });
    // Bootstrap and later profile refreshes must read the same Account facts as
    // the mounted Session, rather than replacing its pools with an empty profile.
    homes.answer(canonicalDraftScope.serverId, '/v1/account/profile', { body: fixtureProfile });
    const fixtureSettings = {
      ...settingsDefaults,
      experiments: true,
      featureToggles: {},
      codexBackendMode: 'acp',
      sessionMessageSendMode: 'agent_queue',
      ...settingsState.current,
      ...settingByKeyState.current,
    };
    let settingsSnapshot = AccountSettingsV2GetResponseSchema.parse({
      content: { t: 'plain', v: fixtureSettings }, version: (state.settingsVersion ?? 0) + 1,
    });
    homes.answer(canonicalDraftScope.serverId, '/v2/account/settings', { select: () => ({ body: settingsSnapshot }) });
    homes.answer(canonicalDraftScope.serverId, 'POST /v2/account/settings', { select: (input) => {
      const request = AccountSettingsV2UpdateRequestSchema.parse(input);
      if (request.expectedVersion !== settingsSnapshot.version) return { body: {
        success: false, error: 'version-mismatch', currentVersion: settingsSnapshot.version,
        currentContent: settingsSnapshot.content,
      } };
      settingsSnapshot = { content: request.content, version: settingsSnapshot.version + 1 };
      return { body: { success: true, version: settingsSnapshot.version } };
    } });
    state.applySettings(fixtureSettings, settingsSnapshot.version);
    state.applyLocalSettings({
      ...localSettingsDefaults,
      uiMultiPanePanelsEnabled: true,
      detailsPaneTabsBehavior: 'preview',
    }, { persist: false });
    const sessions = Object.fromEntries(Object.entries(storageState.sessions).map(([id, session]) => [
      id,
      createSessionFixture(session),
    ]));
    for (const session of Object.values(sessions)) {
      const serverId = session.serverId ?? canonicalDraftScope.serverId;
      const machineId = session.metadata?.machineId ?? 'machine-1';
      homes.answer(serverId, `/v1/machines/${machineId}`, {
        body: { machine: createPlainMachineRowFixture({ id: machineId, accountId: canonicalDraftScope.accountId }) },
      });
      const {
        ownerMetadataView: _ownerMetadataView,
        composerOptionsInput: _composerOptionsInput,
        ...sessionWireInput
      } = session;
      let wireSession = SessionCurrentProjectionRecordV1Schema.parse({
        ...sessionWireInput,
        metadataLayoutVersion: 0,
        metadata: JSON.stringify(session.metadata),
        agentState: session.agentState == null ? null : JSON.stringify(session.agentState),
        effectiveAccess: {
          v: 1,
          level: session.access!.level,
          sources: [session.access!.role === 'owner'
            ? { kind: 'owner' }
            : { kind: 'direct', shareId: `share-${session.id}` }],
          capabilities: session.access!.capabilities,
        },
        responsibleAccountId: session.responsibleAccountId ?? null,
        responsibleAccount: session.responsibleAccount ?? null,
        share: null,
        archivedAt: session.archivedAt ?? null,
        dataEncryptionKey: null,
        pendingCount: session.pendingCount ?? 0,
        pendingVersion: session.pendingVersion ?? 2,
      });
      for (const path of [`/v2/sessions/${session.id}`, `/v2/sessions/${session.id}?accessProjectionVersion=1`]) {
        homes.answer(serverId, path, { select: () => ({ body: { session: wireSession } }) });
        homes.answer(serverId, `PATCH ${path}`, { select: (input) => {
          const teamPatch = SessionTeamCredentialBindingMetadataPatchV1Schema.safeParse(input);
          const patch = teamPatch.success ? teamPatch.data : SessionMetadataTuplePatchV1Schema.parse(input);
          const expectedTupleMatches = patch.mode === 'owner_migration'
            ? wireSession.metadataLayoutVersion === 0
              && patch.source.metadata.version === wireSession.metadataVersion
              && patch.source.metadata.ciphertext === wireSession.metadata
              && patch.source.agentState.version === wireSession.agentStateVersion
              && patch.source.agentState.ciphertext === wireSession.agentState
            : wireSession.metadataLayoutVersion === 1
              && patch.sharedMetadata.expectedVersion === wireSession.metadataVersion
              && (patch.mode === 'shared_editor'
                || (patch.agentState.expectedVersion === wireSession.agentStateVersion
                  && JSON.stringify(patch.expectedOwnerMetadata) === JSON.stringify(wireSession.ownerMetadata)));
          if (!expectedTupleMatches) {
            return { status: 409, body: SessionMetadataVersionConflictV1Schema.parse({
              code: 'session_metadata_version_conflict',
              metadataLayoutVersion: 1,
              sharedMetadata: { version: wireSession.metadataVersion },
              agentState: { version: wireSession.agentStateVersion },
            }) };
          }
          if (patch.mode === 'shared_editor') {
            wireSession = SessionCurrentProjectionRecordV1Schema.parse({
              ...wireSession,
              metadata: patch.sharedMetadata.ciphertext,
              metadataVersion: wireSession.metadataVersion + 1,
            });
          } else {
            const target = patch.mode === 'owner_migration' ? patch.target : patch;
            wireSession = SessionCurrentProjectionRecordV1Schema.parse({
              ...wireSession,
              metadataLayoutVersion: 1,
              metadata: target.sharedMetadata.ciphertext,
              ownerMetadata: target.ownerMetadata,
              agentState: target.agentState.ciphertext,
              metadataVersion: wireSession.metadataVersion + 1,
              agentStateVersion: (wireSession.agentStateVersion ?? 0) + 1,
            });
          }
          return { body: SessionMetadataTuplePatchSuccessV1Schema.parse({
            success: true,
            metadataLayoutVersion: 1,
            sharedMetadata: { version: wireSession.metadataVersion },
            agentState: { version: wireSession.agentStateVersion },
          }) };
        } });
      }
      for (const path of [`/v2/sessions/${session.id}/pending`, `/v2/sessions/${session.id}/pending?includeDiscarded=1`]) {
        homes.answer(serverId, path, { body: { pending: pendingRowsBySessionId[session.id] ?? [] } });
      }
      for (const path of [`/v1/sessions/${session.id}/messages`, `/v1/sessions/${session.id}/messages?scope=main`]) {
        homes.answer(serverId, path, { body: { messages: [], hasMore: false, nextBeforeSeq: null } });
      }
    }
    storage.setState({
      isDataReady: true,
      profile: fixtureProfile,
      sessionPending: storageState.sessionPending,
      sessionMessages: Object.fromEntries(Object.keys(sessions).map((id) => [id,
        createSessionMessagesFixture({
          isLoaded: true,
          ...(id === 's1' ? {
            messagesById: Object.fromEntries(sessionMessagesState.current.map((message) => [message.id, message])),
            messageIdsOldestFirst: sessionMessagesState.current.map((message) => message.id),
          } : {}),
          ...storageState.sessionMessages[id],
        }),
      ])),
      sessionListRowsByServerId: storageState.sessionListRowsByServerId,
      ordinarySessionListMembershipByServerId: storageState.ordinarySessionListMembershipByServerId,
      reviewCommentsDraftsBySessionId: {},
    });
    state.applyArtifacts(Object.values(storageState.artifacts), storage.getState().artifacts);
    storage.setState({ sessions: {} });
    storage.getState().applySessions(Object.values(sessions));
    const machines = Object.fromEntries(Object.values(sessions).map((session) => {
      const id = session.metadata?.machineId ?? 'machine-1';
      return [id, createMachineFixture({
        id,
        activeAt: Date.now(),
        storageMode: 'plain',
        metadata: {
          ...createMachineFixture().metadata!,
          host: session.metadata?.host ?? 'happy-host',
          homeDir: session.metadata?.homeDir ?? '/tmp',
        },
        ...storageState.machines[id],
      })];
    }));
    for (const machine of Object.values(storageState.machines)) {
      machines[machine.id] = createMachineFixture({ storageMode: 'plain', ...machine });
    }
    storage.setState({ machines: {}, machineListByServerId: {} });
    state.applyMachines(Object.values(machines), true, { sourceServerId: canonicalDraftScope.serverId });
    for (const serverId of new Set(Object.values(sessions).map((session) => session.serverId ?? canonicalDraftScope.serverId))) {
      if (serverId === canonicalDraftScope.serverId) continue;
      const ids = new Set(Object.values(sessions)
        .filter((session) => session.serverId === serverId)
        .map((session) => session.metadata?.machineId ?? 'machine-1'));
      state.applyMachines(Object.values(machines).filter((machine) => ids.has(machine.id)), true, { sourceServerId: serverId });
    }
    const reviewScope = resolveWorkspaceTargetForSessionFromState(storage.getState(), {
      serverId: sessions.s1?.serverId ?? canonicalDraftScope.serverId,
      sessionId: 's1',
    });
    storage.setState({ reviewCommentsDraftsByWorkspaceCacheKey: reviewScope
      ? { [reviewScope.workspaceCacheKey]: reviewCommentDraftsState.current }
      : {},
    });
    // Fixture mutations and public store reads address the same Session records.
    Object.assign(storageState.sessions, storage.getState().sessions);
  }

  async function renderSessionView(props: {
    sessionId?: string;
    routeServerId?: string;
    jumpToSeq?: number | null;
    presentation?: SessionViewPresentation;
    browserContextStateForComposer?: import('@/sync/domains/browser/context').BrowserContextState;
    initialAttachmentDrafts?: readonly AttachmentDraft[];
    renderComposer?: import('@/components/sessions/composer/sessionComposerModel').SessionComposerRenderer;
    surfaceFocusedOverride?: boolean;
    surfaceVisibleOverride?: boolean;
    pendingRowsBySessionId?: Readonly<Record<string, readonly unknown[]>>;
    wrapper?: React.ComponentType<React.PropsWithChildren>;
  } = {}) {
    const sessionId = props.sessionId ?? 's1';
    const routeServerId = props.routeServerId?.trim();
    const sessions = storageState.sessions as Record<string, any>;
    if (routeServerId && sessions[sessionId]) {
      sessions[sessionId] = {
        ...sessions[sessionId],
        serverId: routeServerId,
      };
    }
    applyDirectSessionFixtures(props.pendingRowsBySessionId);
    return renderScreen(
      <InjectedAuthProvider credentials={accountConnection!.credentials}>
      <AppPaneProvider>
        <SessionView
          id={sessionId}
          routeServerId={props.routeServerId ?? (sessions[sessionId]?.serverId as string | undefined)}
          jumpToSeq={props.jumpToSeq}
          presentation={props.presentation}
          browserContextStateForComposer={props.browserContextStateForComposer}
          initialAttachmentDrafts={props.initialAttachmentDrafts}
          renderComposer={props.renderComposer}
          surfaceFocusedOverride={props.surfaceFocusedOverride}
          surfaceVisibleOverride={props.surfaceVisibleOverride}
        />
      </AppPaneProvider>
      </InjectedAuthProvider>,
      { wrapper: props.wrapper },
    );
  }

  async function renderSessionViewAndSettle(props: Parameters<typeof renderSessionView>[0] = {}) {
    // Match the app bootstrap's persisted-draft preparation before mounting the real composer.
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    const screen = await renderSessionView(props);
    await settleDirectSessionView();
    return screen;
  }

  async function updateSessionView(
    screen: Awaited<ReturnType<typeof renderSessionView>>,
    props: {
      sessionId?: string;
      routeServerId?: string;
      jumpToSeq?: number | null;
    } = {},
  ) {
    const sessionId = props.sessionId ?? 's1';
    const routeServerId = props.routeServerId?.trim();
    const sessions = storageState.sessions as Record<string, any>;
    if (routeServerId && sessions[sessionId]) {
      sessions[sessionId] = {
        ...sessions[sessionId],
        serverId: routeServerId,
      };
    }
    await act(async () => {
      applyDirectSessionFixtures();
      await screen.update(
        <InjectedAuthProvider credentials={accountConnection!.credentials}>
        <AppPaneProvider>
          <SessionView
            id={sessionId}
            routeServerId={props.routeServerId ?? (sessions[sessionId]?.serverId as string | undefined)}
            jumpToSeq={props.jumpToSeq}
          />
        </AppPaneProvider>
        </InjectedAuthProvider>,
      );
    });
  }

  async function updateSessionViewAndSettle(
    screen: Awaited<ReturnType<typeof renderSessionView>>,
    props: {
      sessionId?: string;
      routeServerId?: string;
      jumpToSeq?: number | null;
    } = {},
  ) {
    await updateSessionView(screen, props);
    await settleDirectSessionView();
  }

  async function settleDirectSessionView() {
    await flushHookEffects({ cycles: 1, turns: 2 });
  }

  function sleep(ms: number) {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  function findAgentInput(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    return screen.findByTestId('session-agent-input') as any;
  }

  // The Provider binding family speaks on the composer's status line (title, detail, one recovery).
  const PROVIDER_BINDING_LINE_TEXTS = new Set([
    'session.providerBinding.changedTitle',
    'session.providerBinding.unavailableTitle',
    'session.providerBinding.disabledTitle',
    'session.providerBinding.incompatibleTitle',
    'session.providerBinding.modelChangeUnavailableTitle',
    'settingsProviders.errors.unreachableTitle',
    'teams.credentials.sessionDeniedTitle',
  ]);
  function findProviderBindingLine(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    const status = findAgentInput(screen).props.connectionStatus as
      | { text: string; detail?: string; action?: { label: string; onPress: () => unknown } }
      | undefined;
    return status && PROVIDER_BINDING_LINE_TEXTS.has(status.text) ? status : null;
  }

  async function mountSessionModelPicker(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    const content: unknown = findAgentInput(screen).props.modelContentOverride;
    if (!React.isValidElement(content)) throw new Error('Expected deferred Session model detail');
    // The lightweight composer boundary does not open its deferred detail.
    // Mount the supplied element so discovery and its real picker remain the
    // canonical owners of model facts and selection callbacks.
    const detail = await renderScreen(content);
    return detail.root.findByType(SessionModelPicker);
  }

  function findUsageLimitStatusBadge(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    return findAgentInput(screen).props.statusBadges.find((badge: { key?: string }) =>
      badge.key === 'usage-limit-recovery');
  }

  function findStaleRunnerStatusBadge(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    return findAgentInput(screen).props.statusBadges.find((badge: { key?: string }) =>
      badge.key === 'stale-session-runner');
  }

  function findProviderUsageGauge(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    return findAgentInput(screen).props.instrumentQuota?.viewModel;
  }

  function findProviderUsageRecoveryAction(screen: Awaited<ReturnType<typeof renderSessionView>>) {
    return findAgentInput(screen).props.instrumentQuota?.onRecoveryCreditPress;
  }

  function buildSessionRunnerRuntimeStatus(input: Readonly<{
    sessionId: string;
    machineId: string;
    versionState: 'current' | 'stale';
    pid?: number;
    runtimeId?: string;
  }>): SessionRunnerRuntimeStateV1 {
    const current = input.versionState === 'current';
    return {
      v: 1,
      sessionId: input.sessionId,
      machineId: input.machineId,
      observedAtMs: current ? 2 : 1,
      runner: {
        pid: input.pid ?? 123,
        runtimeId: input.runtimeId ?? (current ? 'version:cli-new' : 'version:cli-old'),
        processCommandHash: current ? 'hash-new' : 'hash-old',
        entrypointVersion: current ? 'cli-new' : 'cli-old',
        entrypointSource: 'process_command',
        startedBy: 'daemon',
        startingMode: 'remote',
      },
      daemon: {
        currentEntrypointVersion: 'version:cli-new',
        currentEntrypointSource: 'launch_spec',
      },
      versionState: input.versionState,
      statusSource: 'daemon_tracking',
      plannedRestart: {
        supported: true,
        eligible: !current,
      },
    };
  }

  function installStaleSessionRunnerStatus() {
    storageState.machines['machine-1'] = {
      id: 'machine-1',
      active: true,
      metadata: { host: 'happy-host', homeDir: '/tmp' },
    } as any;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      metadata: {
        ...storageState.sessions.s1.metadata,
        [SESSION_RUNNER_RUNTIME_METADATA_KEY]: buildSessionRunnerRuntimeStatus({
          sessionId: 's1',
          machineId: 'machine-1',
          versionState: 'stale',
        }),
      },
    };
  }

  function installUnknownIdentityStaleSessionRunnerStatus() {
    installStaleSessionRunnerStatus();
    const metadata = storageState.sessions.s1.metadata as Record<string, any>;
    metadata[SESSION_RUNNER_RUNTIME_METADATA_KEY] = {
      ...metadata[SESSION_RUNNER_RUNTIME_METADATA_KEY],
      daemon: {
        currentEntrypointVersion: null,
        currentEntrypointSource: 'unknown',
      },
    };
  }

  function buildOpenAiCodexWorkQuotaSnapshot(params: Readonly<{
    fetchedAt: number;
    used: number;
    profileId?: string;
    accountLabel?: string;
    recoveryCredits?: unknown;
  }>) {
    return ConnectedServiceQuotaSnapshotV1Schema.parse({
      v: 1,
      serviceId: 'openai-codex',
      profileId: params.profileId ?? 'work',
      fetchedAt: params.fetchedAt,
      staleAfterMs: 60_000,
      planLabel: null,
      accountLabel: params.accountLabel ?? null,
      ...(typeof params.recoveryCredits !== 'undefined'
        ? { recoveryCredits: normalizeRecoveryCreditsFixture(params.recoveryCredits) }
        : {}),
      meters: [{
        meterId: 'weekly',
        label: 'Weekly',
        used: params.used,
        limit: 100,
        unit: 'count',
        utilizationPct: null,
        remainingPct: null,
        resetsAt: null,
        status: 'ok',
        details: {},
      }],
    });
  }

  function buildProviderAccountUsageSnapshot(params: Readonly<{
    accountSubjectId?: string;
    accountLabel?: string;
    used: number;
    recoveryCredits?: unknown;
  }>): ProviderAccountUsageSnapshotV1 {
    const accountSubjectId = params.accountSubjectId ?? 'provider-account-1';
    const recordKey = {
      providerId: 'codex',
      accountSubjectId,
      subjectKind: 'account',
      quotaScope: 'account',
    } as const;
    return ProviderAccountUsageSnapshotV1Schema.parse({
      v: 1,
      recordId: buildProviderAccountUsageRecordId(recordKey),
      recordKey,
      providerId: 'codex',
      accountSubject: { kind: 'providerSubject', id: accountSubjectId },
      observedAtMs: 1_000,
      fetchedAtMs: 1_000,
      staleAfterMs: 60_000,
      source: 'providerHttp',
      confidence: 'confirmed',
      state: 'loaded_data',
      planLabel: 'Pro',
      accountLabel: params.accountLabel ?? 'Provider account',
      ...(typeof params.recoveryCredits !== 'undefined'
        ? { recoveryCredits: normalizeRecoveryCreditsFixture(params.recoveryCredits) }
        : {}),
      meters: [{
        meterId: 'weekly',
        label: 'Weekly',
        used: params.used,
        limit: 100,
        unit: 'count',
        utilizationPct: null,
        remainingPct: null,
        resetsAt: null,
        status: 'ok',
        details: { limitCategory: 'usage_limit' },
      }],
    });
  }

  function normalizeRecoveryCreditsFixture(value: unknown): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const { kind: _legacyKind, credits, ...rest } = value as Record<string, unknown>;
    if (!Array.isArray(credits)) return rest;
    return {
      ...rest,
      credits: credits.map((credit, index) => {
        if (!credit || typeof credit !== 'object' || Array.isArray(credit)) return credit;
        const record = credit as Record<string, unknown>;
        return {
          id: typeof record.id === 'string' && record.id.trim().length > 0
            ? record.id
            : `reset-credit-${index + 1}`,
          ...record,
        };
      }),
    };
  }

  function installConnectedServiceWorkProfileRecoveryCreditSession(machineAccess: 'custodian' | 'shared' = 'custodian') {
    installCodexAgentProjection({
      connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }],
      capabilities: { sessions: {
        open: ['resume'], delivery: ['newTurn'], cancel: true,
        usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] },
      } },
    });
    const machine = machineAccess === 'custodian'
      ? createPlainMachineRowFixture({ id: 'machine-1', accountId: canonicalDraftScope.accountId })
      : createPlainSharedMachineRowFixture({ id: 'machine-1', custodianAccountId: 'other-machine-custodian', role: 'use' });
    storageState.machines['machine-1'] = createMachineFixture({
      id: machine.id, storageMode: 'plain', activeAt: Date.now(), access: machine.access,
      isShared: machineAccess === 'shared',
      installationId: machine.installationId, dataEncryptionKey: null,
    });
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      accessLevel: 'owner',
      access: createSessionAccessFixture('owner', { approveRuntimePermissions: false }),
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: {
          v: 2,
          bindingsByServiceId: {
            'happier.agent.codex/openai-codex': {
              source: 'connected',
              selection: 'profile',
              profileId: 'work',
            },
          },
        },
        sessionUsageLimitRecoveryV1: {
          v: 1,
          status: 'exhausted',
          issueFingerprint: 'usage-limit:codex:unknown-turn:1:no-reset',
          armedAtMs: 1,
          resetAtMs: null,
          nextCheckAtMs: null,
          attemptCount: 1,
          maxAttempts: 1,
          lastProbeError: null,
          selectedAuth: {
            kind: 'profile',
            serviceId: 'openai-codex',
            profileId: 'work',
          },
          recoveryCredits: normalizeRecoveryCreditsFixture({
            kind: 'usage_limit_resets',
            availableCount: 1,
            credits: [{ kind: 'usage_limit_reset', status: 'available' }],
          }),
        },
      },
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'manual',
          quotaSnapshotRef: {
            serviceId: 'openai-codex',
            profileId: 'work',
            fetchedAtMs: 1,
          },
        },
      },
    };
  }

  function installRunnerActiveDirectSubmitStatus() {
    machineDirectSessionStatusGetSpy.mockResolvedValue({
      ok: true,
      machineOnline: true,
      runnerActive: true,
      activity: 'running',
      canTakeOverDirect: false,
      canTakeOverPersist: false,
      canForceStop: false,
    });
  }

  beforeEach(async () => {
    // Home fixtures replace routing identities between cases. Retire their
    // real derived project index together with the Session fixture state.
    projectManager.clear();
    externalRpcRequests.length = 0;
    composerMediaCaptureIds.clear();
    legacyAttachmentUpload = undefined;
    agentTransitionResult = 'accepted';
    agentTransitionReply = undefined;
    inputPermissionCapability = 'supported';
    connectedAccountProjection = null;
    pendingProjectionReceipt = null;
    goalRpcFailure = null;
    pendingGoalReceipt = null;
    pendingRestartReceipt = null;
    confirmedRestartUnsupported = false;
    await homes.reset();
    await homes.addHome({ name: 'Active Home', serverUrl: 'https://server-1', accountId: 'account-route-1', active: false });
    for (const serverId of ['server-a', 'server-b', 'server-route-2', 'server-route-1-cleared', 'server-runtime-refresh', 'server-route-polled']) {
      await homes.addHome({ name: serverId, serverUrl: `https://${serverId}`, accountId: 'account-route-1', active: false });
    }
    await homes.addHome({ name: 'Session Home', serverUrl: 'https://server-route-1', accountId: 'account-route-1' });
    homes.answer('server-route-1', '/v1/account/encryption/currentness', {
      body: createPlainAccountEncryptionCurrentnessFixture(),
    });
    accountConnection = await restoreServerAccountForTest({
      serverUrl: 'https://server-route-1',
      accountId: 'account-route-1',
      request: homes.request,
    });
    canonicalDraftScope = { serverId: accountConnection.serverId, accountId: 'account-route-1' };
    // This suite has several real saved Homes. Keep readiness and captured
    // request authorities on the same endpoint-bound external HTTP answers,
    // rather than the single-Home adapter installed during Account restoration.
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    setRuntimeFetch(homes.request);
    await waitForHomeGovernance(() => expect(storage.getState().endpointStatus).toBe('online'));
    // IndexedDB's preparation must complete before a case installs a fake clock.
    // The application performs this bootstrap before a Composer can be edited.
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    chatListPropsSpy.mockReset();
    sessionChatFooterPropsSpy.mockReset();
    chatHeaderPropsSpy.mockReset();
    voiceSurfacePropsSpy.mockReset();
    renderRealAgentInputPermissionSurfaceState.current = false;
    featureEnabledState['execution.runs'] = false;
    featureEnabledState.providers = false;
    featureEnabledState.voice = false;
    featureEnabledState['agents.goals'] = false;
    featureEnabledState['files.reviewComments'] = false;
    featureEnabledState['attachments.uploads'] = false;
    featureEnabledState['sessions.usageLimitRecovery'] = false;
    featureEnabledState['connectedServices.quotas'] = false;
    featureEnabledState['connectedServices.poolQuotaLimitSelection'] = false;
    featureEnabledState['teams.credentialResources'] = false;
    keyboardAvoidanceState.availablePanelHeight = undefined;
    keyboardAvoidanceState.keyboardHeight = 0;
    settingsState.current = {};
    settingByKeyState.current = {};
    modalAlertSpy.mockReset();
    modalConfirmSpy.mockReset();
    modalConfirmSpy.mockResolvedValue(true);
    actionExecuteSpy.mockReset();
    actionExecutions.length = 0;
    modelTransitionReply = undefined;
    modelUnarmReply = undefined;
    providerBindingStatusReply = undefined;
    syncSubmitMessageSpy.mockReset();
    syncSubmitMessageSpy.mockImplementation(async (...args: unknown[]) => {
      const payload = args[0] as Readonly<{ localId: string }>;
      return { ok: true, id: 'direct-message-1', seq: 2, localId: payload.localId, didWrite: true };
    });
    resumeSessionSpy.mockReset();
    resumeSessionSpy.mockResolvedValue({ type: 'success', sessionId: 's1' });
    sessionUsageLimitWaitResumeEnableSpy.mockClear();
    sessionUsageLimitWaitResumeCancelSpy.mockClear();
    sessionUsageLimitCheckNowSpy.mockClear();
    sessionUsageLimitSwitchAccountNowSpy.mockClear();
    sessionUsageLimitConsumeResetCreditSpy.mockReset();
    sessionUsageLimitConsumeResetCreditSpy.mockResolvedValue({ ok: true });
    restartStaleSessionRunnerSpy.mockReset();
    restartStaleSessionRunnerSpy.mockResolvedValue({ ok: true, status: 'restarted', sessionId: 's1' });
    restartProviderBindingSessionRunnerSpy.mockReset();
    restartProviderBindingSessionRunnerSpy.mockResolvedValue({ ok: true, status: 'restarted', sessionId: 's1' });
    getSessionRunnerRuntimeStatusSpy.mockReset();
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue(null);
    sessionRunnerRuntimeStatusRetention.clearForTests();
    usageLimitBoundaryStatus = null;
    machineDirectSessionTakeoverSpy.mockReset();
    machineDirectSessionTakeoverSpy.mockImplementation(async (input: unknown) => takeoverAdmissionResponse(input));
    machineDirectSessionTakeoverPersistSpy.mockReset();
    machineDirectSessionTakeoverPersistSpy.mockImplementation(async (input: unknown) => takeoverAdmissionResponse(input));
    machineDirectSessionStatusGetSpy.mockReset();
    showDirectSessionTakeoverDialogSpy.mockReset();
    sendVoiceSessionComposerTextSpy.mockReset();
    sendVoiceSessionComposerTextSpy.mockResolvedValue({ ok: false, reason: 'not_voice_session' });
    resolveVoiceSessionComposerRoutingSpy.mockReset();
    resolveVoiceSessionComposerRoutingSpy.mockReturnValue(null);
    reviewCommentDraftsState.current = [];
    sessionMessagesState.current = [];
    quotaSnapshotsState.current = {};
    quotaSnapshotsState.requestedProfiles = [];
    providerAccountUsageSnapshotsState.current = {};
    providerAccountUsageSnapshotsState.requestedRecordIds = [];
    providerModelProjectionState.value = {
      data: null,
      error: null,
      loading: false,
      status: 'disabled',
      refresh: vi.fn(async () => {}),
    };
    for (const sessionId of Object.keys(storageState.sessions)) {
      delete (storageState.sessions as Record<string, unknown>)[sessionId];
    }
    storageState.sessions.s1 = {
      id: 's1',
      seq: 1,
      // A Session row names the Home it belongs to, and the surface is always
      // mounted from that Home's route.
      serverId: 'server-route-1',
      encryptionMode: 'plain',
      presence: 'online',
      active: true,
      pendingVersion: 2,
      agentStateVersion: 1,
      accessLevel: 'edit',
      canApprovePermissions: false,
      // `SessionView` reads write capability from `access.capabilities`, not
      // from the legacy `accessLevel` field, so the row has to carry the same
      // projection the canonical fixture owner derives.
      access: createSessionAccessFixture('edit', { approveRuntimePermissions: false }),
      metadata: {
        machineId: 'machine-1',
        host: 'happy-host',
        flavor: 'codex',
        version: '0.0.0',
        path: '/tmp',
        homeDir: '/tmp',
        directSessionV1: {
          v: 1,
          providerId: 'codex',
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          source: { kind: 'codexHome', home: 'user' },
        },
      },
      agentState: {},
      lastRuntimeIssue: null,
    };
    delete (storageState.sessions as Record<string, any>).s2;
    storageState.artifacts = {};
    storageState.profile = {
      connectedServicesV2: [],
    };
    for (const key of Object.keys(storageState.sessionPending)) {
      delete storageState.sessionPending[key];
    }
    for (const key of Object.keys(storageState.sessionMessages)) {
      delete storageState.sessionMessages[key];
    }
    // Clear the stable container references in place (see hoisted storageState
    // notes) so per-test mutations remain visible through the storage snapshot.
    for (const key of Object.keys(storageState.sessionListRowsByServerId)) {
      delete storageState.sessionListRowsByServerId[key];
    }
    for (const key of Object.keys(storageState.ordinarySessionListMembershipByServerId)) {
      delete storageState.ordinarySessionListMembershipByServerId[key];
    }
    for (const key of Object.keys(storageState.machines)) {
      delete storageState.machines[key];
    }
    showDirectSessionTakeoverDialogSpy.mockResolvedValue({ action: null });
    machineDirectSessionStatusGetSpy.mockResolvedValue({
      ok: true,
      machineOnline: true,
      runnerActive: false,
      activity: 'running',
      canTakeOverDirect: true,
      canTakeOverPersist: true,
      canForceStop: false,
    });
    applyDirectSessionFixtures();
  });

  afterEach(async () => {
    standardCleanup();
    restoreViewportBoundary?.();
    restoreViewportBoundary = null;
    // Join the real composer's unmount flush before clearing its repository tracking.
    await flushSessionDraft({
      scope: canonicalDraftScope,
      address: { kind: 'session', sessionId: 's1' },
    });
    await clearCanonicalSessionDraft();
    resetSessionDraftRepositoryForTests();
    // A Send through the real Pending owner leaves its durable outbox row. The next Session
    // starts without the previous case's queued input.
    const outbox = await import('@/sync/domains/state/pendingOutboxPersistence');
    for (const sessionId of await outbox.listPendingOutboxSessionIds(canonicalDraftScope)) {
      for (const row of await outbox.loadPendingOutboxForSession(sessionId, canonicalDraftScope)) {
        await outbox.removePendingOutboxMessage(sessionId, row.localId, canonicalDraftScope);
      }
    }
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.clearAllMocks();
    await accountConnection?.dispose();
    accountConnection = null;
    await homes.reset();
  });

  it('renders a stopped session while its Agent identity is unavailable', async () => {
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1,
      active: false,
      metadata: { machineId: 'machine-1', host: 'happy-host', path: '/tmp' },
    });

    const screen = await renderSessionViewAndSettle();

    expect(screen.findByTestId('session-agent-input')).not.toBeNull();
  });

  it('returns a stopped Session to Home on unclaimed Escape, after overlays and outside editable input', async () => {
    const { dispatchEscapeToLayerStack, registerEscapeLayer, ESCAPE_LAYER_PRIORITIES } = await import('@/keyboard/escape');
    const { router } = await import('expo-router');
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1,
      active: false,
      metadata: writeSessionExplicitStopV1ToMetadata({
        machineId: 'machine-1', host: 'happy-host', path: '/tmp',
        flavor: 'codex', codexSessionId: 'native-session-1',
      }, { v: 1, cause: 'explicit_stop', requestId: 'escape-stop', requestedAtMs: 1000 }),
    });
    const screen = await renderSessionViewAndSettle();
    vi.mocked(router.replace).mockClear();
    const dismissOverlay = vi.fn();
    const unregister = registerEscapeLayer({ priority: ESCAPE_LAYER_PRIORITIES.popover, onEscape: dismissOverlay });
    try {
      await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
      expect(dismissOverlay).toHaveBeenCalledOnce();
      expect(router.replace).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape', target: { tagName: 'TEXTAREA' } }); });
    expect(router.replace).not.toHaveBeenCalled();
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape', isComposing: true }); });
    expect(router.replace).not.toHaveBeenCalled();
    for (const modifiers of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { repeat: true }]) {
      await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape', ...modifiers }); });
      expect(router.replace).not.toHaveBeenCalled();
    }
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(vi.mocked(router.replace).mock.calls[0]?.[0]).toBe('/');
    await screen.unmount();
    vi.mocked(router.replace).mockClear();
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('leaves Escape navigation to the host of an embedded Session', async () => {
    const { dispatchEscapeToLayerStack } = await import('@/keyboard/escape');
    const { router } = await import('expo-router');
    await renderSessionViewAndSettle({ presentation: { kind: 'embedded', composer: 'auto' } });
    vi.mocked(router.replace).mockClear();
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    { surfaceFocusedOverride: false, surfaceVisibleOverride: true },
    { surfaceFocusedOverride: true, surfaceVisibleOverride: false },
  ])('does not navigate a background Session on Escape (%j)', async (presentation) => {
    const { dispatchEscapeToLayerStack } = await import('@/keyboard/escape');
    const { router } = await import('expo-router');
    await renderSessionViewAndSettle(presentation);
    vi.mocked(router.replace).mockClear();
    await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('seats exactly one composer for a Session open as the focused route and as a pane, and hands it to the pane when the route leaves', async () => {
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    applyDirectSessionFixtures();
    const routeServerId = (storageState.sessions as Record<string, any>).s1?.serverId as string | undefined;
    const tree = (routeMounted: boolean) => (
      <InjectedAuthProvider credentials={accountConnection!.credentials}>
        <AppPaneProvider>
          {routeMounted ? <SessionView id="s1" routeServerId={routeServerId} surfaceFocusedOverride surfaceVisibleOverride /> : null}
          <SessionView id="s1" routeServerId={routeServerId} presentation={{ kind: 'embedded', composer: 'auto', panePlacement: 'peek' }}
            surfaceFocusedOverride={!routeMounted} surfaceVisibleOverride />
        </AppPaneProvider>
      </InjectedAuthProvider>
    );
    const screen = await renderScreen(tree(true));
    await settleDirectSessionView();
    const inputs = () => screen.tree.findAllByType('AgentInput' as never);
    expect(inputs()).toHaveLength(1);
    await act(async () => { await screen.update(tree(false)); });
    await settleDirectSessionView();
    expect(inputs()).toHaveLength(1);
    await act(async () => { await screen.unmount(); });
  });

  it.each([
    ['their own computer', false],
    ['a shared computer whose folder they were not told', true],
  ] as const)('binds empty-queue person Resume to the existing present-user Session open action (%s)', async (_computer, shared) => {
    // This shell harness inherits presentation/reachability stubs. The companion real-owner
    // selection test proves those policies; this case only proves the actual composer binding.
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1,
      active: false, accessLevel: undefined, access: createSessionAccessFixture('owner'),
      metadata: writeSessionExplicitStopV1ToMetadata({
        machineId: 'machine-1', host: 'happy-host', ...(shared ? { sessionDirectoryV1: { v: 1, kind: 'managed' } } : { path: '/tmp' }),
        flavor: 'codex', codexSessionId: 'native-session-1',
      }, { v: 1, cause: 'explicit_stop', requestId: 'person-stop-1', requestedAtMs: 1000 }),
    });
    if (shared) storageState.machines['machine-1'] = createMachineFixture({ activeAt: Date.now(), access: {
      custodian: { accountId: 'bob', displayName: 'Bob' }, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' } });
    const screen = await renderSessionViewAndSettle();
    const action = findAgentInput(screen).props.connectionStatus?.action;
    expect(action?.label).toBe((await import('@/text')).t('session.pendingActivation.actions.resume'));
    expect(storage.getState().sessionPending.s1?.messages ?? []).toEqual([]);
    expect(storage.getState().sessions.s1.metadata?.sessionExplicitStopV1).toMatchObject({ requestId: 'person-stop-1' });
    await act(async () => { await action.onPress(); });
    await waitForHomeGovernance(() => expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.open',
      expect.objectContaining({ sessionId: 's1', serverId: 'server-route-1', intent: 'resume' }),
      expect.objectContaining({ authority: 'present_user', actionCaller: { kind: 'host' } }),
    ));
  });

  it('shows Resuming from the press on, while the Home has not answered yet', async () => {
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1, active: false, accessLevel: undefined, access: createSessionAccessFixture('owner'),
      metadata: { machineId: 'machine-1', host: 'happy-host', path: '/tmp', flavor: 'codex', codexSessionId: 'native-session-1' },
    });
    const screen = await renderSessionViewAndSettle();
    const { t } = await import('@/text');
    const readAnswer = createDeferred<void>();
    for (const path of ['/v2/sessions/s1', '/v2/sessions/s1?accessProjectionVersion=1']) homes.answer('server-route-1', path, {
      status: 503, body: { error: 'unavailable' }, respondAfter: readAnswer.promise });
    const line = () => findAgentInput(screen).props.connectionStatus;
    expect(line().action?.label).toBe(t('session.pendingActivation.actions.resume'));

    act(() => { line().action.onPress(); });
    expect(line().text).toBe(t('session.resuming'));
    expect(line().action).toBeUndefined();

    // A failed start gives the button back with its reason.
    await act(async () => { readAnswer.resolve(); });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalled());
    expect(line().action?.label).toBe(t('session.pendingActivation.actions.resume'));
    await act(async () => { await screen.unmount(); });
  });

  it('resumes a cloud Session that has no computer', async () => {
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1,
      active: false, runtimePlacement: { kind: 'home' }, encryptionMode: 'plain',
      metadata: {
        path: '', host: '', flavor: 'devin',
        runtimeDescriptorV1: { v: 1, agentId: 'devin', agent: { source: 'cloud', providerSessionId: 'devin-session-1' } },
      },
    });
    const screen = await renderSessionViewAndSettle();
    const { emitSessionResumeRequest } = await import('@/components/sessions/model/sessionResumeRequests');
    await act(async () => { await emitSessionResumeRequest('s1', 'server-route-1'); });
    await waitForHomeGovernance(() => expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.open',
      expect.objectContaining({ sessionId: 's1', serverId: 'server-route-1', intent: 'resume' }),
      expect.objectContaining({ authority: 'present_user' }),
    ));
    await act(async () => { await screen.unmount(); });
  });

  const teamSource = (teamId: string) => ({ kind: 'team' as const, teamId, requiredByTeamPolicy: false });
  const teamRefusal = { status: 403, body: { error: 'team_authentication_required' } };
  it.each([
    // Home refuses the person's own read of the Session, before the computer or the cloud is asked.
    { name: 'a computer Session', cloud: false, sources: [teamSource('team-a')], read: teamRefusal, signInTeam: 'team-a' },
    { name: 'a cloud Session', cloud: true, sources: [teamSource('team-a')], read: teamRefusal, signInTeam: 'team-a' },
    // Home's refusal of the cloud Resume names the Team itself.
    { name: 'a cloud Resume whose refusal names the Team', cloud: true, sources: [teamSource('team-a'), teamSource('team-b')], read: null, signInTeam: 'team-b' },
    { name: 'a Session shared through two Teams', cloud: false, sources: [teamSource('team-a'), teamSource('team-b')], read: teamRefusal, signInTeam: null },
  ])('says that Resume needs the Team sign-in and offers it for $name', async ({ cloud, sources, read, signInTeam }) => {
    const { router } = await import('expo-router');
    const { t } = await import('@/text');
    const access = { ...createSessionAccessFixture('edit'), sources };
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1, active: false, accessLevel: 'edit', access, encryptionMode: 'plain',
      ...(cloud ? { runtimePlacement: { kind: 'home' as const }, metadata: {
        path: '', host: '', flavor: 'devin',
        runtimeDescriptorV1: { v: 1, agentId: 'devin', agent: { source: 'cloud', providerSessionId: 'devin-session-1' } },
      } } : { metadata: { machineId: 'machine-1', host: 'happy-host', path: '/tmp', flavor: 'codex', codexSessionId: 'native-session-1' } }),
    });
    const screen = await renderSessionViewAndSettle();
    act(() => { storage.setState(state => ({ sessions: { ...state.sessions, s1: { ...state.sessions.s1!, access } } })); });
    if (read) for (const path of ['/v2/sessions/s1', '/v2/sessions/s1?accessProjectionVersion=1']) homes.answer('server-route-1', path, read);
    homes.answer('server-route-1', '/v1/actions/session.open', { select: input => ({ body: projectExternalActionResponseEnvelopeV1({
      v: 1, actionId: 'session.open', requestId: ExternalActionRequestEnvelopeV1Schema.parse(input).requestId,
      execution: { ok: false, errorCode: 'team_authentication_required', error: 'team_authentication_required', details: { signInTeamId: 'team-b' } },
    }) }) });
    vi.mocked(router.push).mockClear();

    const { emitSessionResumeRequest } = await import('@/components/sessions/model/sessionResumeRequests');
    await act(async () => { await emitSessionResumeRequest('s1', 'server-route-1'); });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalled());

    const [, message, buttons] = modalAlertSpy.mock.calls[0]!;
    expect(message).toBe(t('session.access.authenticationRequired'));
    const signIn = buttons.find((button: import('@/modal/types').AlertButton) => button.text === t('teams.errors.signInRequiredAction'));
    if (signInTeam === null) expect(signIn).toBeUndefined();
    else {
      await act(async () => { signIn.onPress(); });
      expect(vi.mocked(router.push).mock.calls.map(([href]) => String(href))).toEqual([
        expect.stringMatching(new RegExp(`^/teams/${signInTeam}/sign-in\\?.*serverId=server-route-1`)),
      ]);
    }
    expect(resumeSessionSpy).not.toHaveBeenCalled();
    await act(async () => { await screen.unmount(); });
  });

  it('keeps a refused Home Resume held and exposes its original Action code in Technical details', async () => {
    const { setServerProfileIdentityForUrl } = await import('@/sync/domains/server/serverProfiles');
    await setServerProfileIdentityForUrl('https://server-route-1', 'srv_resume_original_home');
    storageState.sessions.s1 = createSessionFixture({
      ...storageState.sessions.s1, active: false, accessLevel: undefined, access: createSessionAccessFixture('owner'),
      metadata: writeSessionExplicitStopV1ToMetadata({
        machineId: 'machine-1', host: 'happy-host', path: '/tmp',
        flavor: 'codex', codexSessionId: 'native-session-1',
      }, { v: 1, cause: 'explicit_stop', requestId: 'held-resume-1', requestedAtMs: 1000 }),
    });
    const screen = await renderSessionViewAndSettle();
    const action = findAgentInput(screen).props.connectionStatus?.action;
    expect(action?.label).toBe((await import('@/text')).t('session.pendingActivation.actions.resume'));
    // Home reachability is an independent real store fact, not Machine activity. The real
    // scoped request owner must refuse before any native dispatch; no executor is substituted.
    storage.setState({ endpointStatus: 'offline' });
    await act(async () => { await action.onPress(); });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalled());
    const { t } = await import('@/text');
    const buttons = modalAlertSpy.mock.calls[0]?.[2];
    expect(Array.isArray(buttons)).toBe(true);
    const details = buttons.find((button: import('@/modal/types').AlertButton) => button.text === t('approvals.technicalDetails'));
    expect(details).toBeTruthy();
    await act(async () => { details.onPress(); });
    expect(readActionFailureDetails(modalAlertSpy.mock.calls[1]?.[1])).toEqual({
      code: 'server_unreachable', phase: 'session.open', targetHome: 'srv_resume_original_home',
    });
    expect(storage.getState().sessions.s1.active).toBe(false);
    expect(storage.getState().sessions.s1.metadata?.sessionExplicitStopV1).toMatchObject({ requestId: 'held-resume-1' });
    expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.SPAWN_HAPPY_SESSION
      || request.method === RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE)).toEqual([]);
    expect(resumeSessionSpy).not.toHaveBeenCalled();
  });

  it('surfaces generic usage-limit recovery actions and status for provider runtime issues', async () => {
    await enableUsageLimitRecoveryHome();
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
    // The expanded banner speaks alone; its badge stands in only once it is hidden.
    expect(findUsageLimitStatusBadge(screen)).toBeUndefined();

    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-remember'));

    expect(sessionUsageLimitWaitResumeEnableSpy).toHaveBeenCalledTimes(1);
    // The session UI has no per-operation resume-prompt control, so the account
    // setting must NOT be sent as the explicit per-operation value: stored
    // intent and group policy would otherwise never win the precedence.
    expect(sessionUsageLimitWaitResumeEnableSpy).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({
        issueFingerprint: buildUsageLimitIssueFingerprint(storageState.sessions.s1.lastRuntimeIssue),
        resumePromptMode: 'off',
      }),
      expect.objectContaining({ serverId: 'server-route-1' }),
    );
    expect(sessionUsageLimitCheckNowSpy).not.toHaveBeenCalled();
    expect(modalAlertSpy.mock.calls).toEqual([]);
    await waitForHomeGovernance(() => expect(storage.getState().settings.usageLimitRecoverySettingsV1).toEqual(expect.objectContaining({
      v: 1,
      mode: 'auto_wait',
      resumePromptMode: 'off',
    })));
  });

  it('renders the stale-runner composer notice, or its badge once hidden, from canonical daemon status', async () => {
    installStaleSessionRunnerStatus();

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-staleRunner-version')).toBeTruthy();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();

    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-version-hide'));

    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
    expect(findStaleRunnerStatusBadge(screen)).toEqual(expect.objectContaining({
      testID: 'session-staleRunner-status-badge',
      tone: 'warning',
    }));
  });

  it('leaves the stale-runner notice and its badge out while Restart could not be pressed', async () => {
    installStaleSessionRunnerStatus();
    const metadata = storageState.sessions.s1.metadata as Record<string, any>;
    metadata[SESSION_RUNNER_RUNTIME_METADATA_KEY] = {
      ...metadata[SESSION_RUNNER_RUNTIME_METADATA_KEY],
      plannedRestart: {
        supported: true,
        eligible: false,
        disabledReason: 'turn_in_progress',
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();
  });

  it('renders stale-runner composer notice from daemon status RPC for an active session when metadata is not seeded', async () => {
    storageState.machines['machine-1'] = {
      id: 'machine-1',
      active: true,
      metadata: { host: 'happy-host', homeDir: '/tmp' },
    } as any;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      metadata: {
        ...storageState.sessions.s1.metadata,
        machineId: 'machine-1',
      },
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      v: 1,
      sessionId: 's1',
      machineId: 'machine-1',
      observedAtMs: 1,
      runner: {
        pid: 123,
        runtimeId: 'version:cli-old',
        processCommandHash: 'hash-old',
        entrypointVersion: 'cli-old',
        entrypointSource: 'process_command',
        startedBy: 'daemon',
        startingMode: 'remote',
      },
      daemon: {
        currentEntrypointVersion: 'version:cli-new',
        currentEntrypointSource: 'launch_spec',
      },
      versionState: 'stale',
      statusSource: 'daemon_tracking',
      plannedRestart: {
        supported: true,
        eligible: true,
      },
    });

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await settleDirectSessionView();

    expect(getSessionRunnerRuntimeStatusSpy).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
      sessionId: 's1',
      machineId: 'machine-1',
      serverId: 'server-route-1',
    });
    expect(screen.findByTestId('session-staleRunner-version')).toBeTruthy();
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));
    expect(restartStaleSessionRunnerSpy).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
      serverId: 'server-route-1',
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
      runtimeState: expect.objectContaining({
        sessionId: 's1',
        machineId: 'machine-1',
        runner: expect.objectContaining({
          pid: 123,
          processCommandHash: 'hash-old',
          runtimeId: 'version:cli-old',
        }),
      }),
    });
  });

  it('retains validated stale-runner status across a full remount when refresh is unavailable without leaking identities', async () => {
    storageState.machines['machine-1'] = {
      id: 'machine-1',
      active: true,
      metadata: { host: 'happy-host-a', homeDir: '/tmp/a' },
    } as any;
    storageState.machines['machine-2'] = {
      id: 'machine-2',
      active: true,
      metadata: { host: 'happy-host-b', homeDir: '/tmp/b' },
    } as any;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      serverId: 'server-a',
      metadata: {
        ...storageState.sessions.s1.metadata,
        machineId: 'machine-1',
        host: 'happy-host-a',
        homeDir: '/tmp/a',
        path: '/tmp/a/project',
      },
    };
    (storageState.sessions as Record<string, any>).s2 = {
      ...storageState.sessions.s1,
      id: 's2',
      serverId: 'server-b',
      metadata: {
        ...storageState.sessions.s1.metadata,
        machineId: 'machine-2',
        host: 'happy-host-b',
        homeDir: '/tmp/b',
        path: '/tmp/b/project',
        directSessionV1: {
          ...storageState.sessions.s1.metadata.directSessionV1,
          machineId: 'machine-2',
          remoteSessionId: 'vendor-session-2',
        },
      },
    };

    const sessionBRefresh = createDeferred<unknown>();
    const returnedSessionARefresh = createDeferred<unknown>();
    let sessionARefreshCount = 0;
    getSessionRunnerRuntimeStatusSpy.mockImplementation(async (request: any) => {
      if (request.sessionId === 's2') {
        return sessionBRefresh.promise;
      }
      sessionARefreshCount += 1;
      if (sessionARefreshCount === 1) {
        return buildSessionRunnerRuntimeStatus({
          sessionId: 's1',
          machineId: 'machine-1',
          versionState: 'stale',
        });
      }
      return returnedSessionARefresh.promise;
    });

    const firstSessionAScreen = await renderSessionViewAndSettle({
      sessionId: 's1',
      routeServerId: 'server-a',
    });
    expect(firstSessionAScreen.findByTestId('session-staleRunner-version')).toBeTruthy();
    await firstSessionAScreen.unmount();

    const sessionBScreen = await renderSessionView({
      sessionId: 's2',
      routeServerId: 'server-b',
    });
    expect(sessionBScreen.findByTestId('session-staleRunner-version')).toBeNull();

    sessionBRefresh.resolve(null);
    await settleDirectSessionView();
    expect(sessionBScreen.findByTestId('session-staleRunner-version')).toBeNull();
    await sessionBScreen.unmount();

    const returnedSessionAScreen = await renderSessionView({
      sessionId: 's1',
      routeServerId: 'server-a',
    });
    expect(returnedSessionAScreen.findByTestId('session-staleRunner-version')).toBeTruthy();

    returnedSessionARefresh.resolve(null);
    await settleDirectSessionView();
    expect(returnedSessionAScreen.findByTestId('session-staleRunner-version')).toBeTruthy();
  });

  it('does not render stale-runner composer notice when canonical identity is unknown', async () => {
    installUnknownIdentityStaleSessionRunnerStatus();

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();
  });

  it('lets the stale-runner notice hide itself and its status badge show it again', async () => {
    installStaleSessionRunnerStatus();

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-staleRunner-version')).toBeTruthy();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();

    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-version-hide'));
    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();

    await act(async () => {
      findStaleRunnerStatusBadge(screen).onPress();
    });
    expect(screen.findByTestId('session-staleRunner-version')).toBeTruthy();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();
  });

  it('invokes the daemon-owned stale-runner restart operation with expected runner identity', async () => {
    installStaleSessionRunnerStatus();
    restartStaleSessionRunnerSpy.mockResolvedValueOnce({ ok: true, status: 'restarted', sessionId: 's1' });

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(getSessionRunnerRuntimeStatusSpy).toHaveBeenCalled();
    const statusReadsBeforeRestart = getSessionRunnerRuntimeStatusSpy.mock.calls.length;
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));
    await settleDirectSessionView();

    expect(restartStaleSessionRunnerSpy).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
      serverId: 'server-route-1',
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
      runtimeState: expect.objectContaining({
        sessionId: 's1',
        machineId: 'machine-1',
        runner: expect.objectContaining({
          pid: 123,
          processCommandHash: 'hash-old',
          runtimeId: 'version:cli-old',
        }),
      }),
    });
    expect(getSessionRunnerRuntimeStatusSpy.mock.calls.length).toBeGreaterThan(statusReadsBeforeRestart);
    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
  });

  it.each([
    ['native background work', false, true, true, false],
    ['foreground plus native background work', true, true, true, false],
    ['cancelled background restart', false, true, false, false],
    ['no background work', false, false, true, false],
    ['missing confirmation method', false, true, true, true],
  ] as const)('confirms the banner restart through real RPC for %s', async (_name, foreground, active, accepted, missingConfirmationMethod) => {
    installStaleSessionRunnerStatus();
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      latestTurnStatus: foreground ? 'in_progress' : null,
      runtimeActivityState: active ? 'active' : 'idle', runtimeActivityActiveCount: active ? 1 : 0,
      runtimeActivityObservedAt: Date.now(), runtimeActivityRevision: 1,
    };
    const real = await vi.importActual<typeof import('@/sync/ops/sessionRunnerRestart')>('@/sync/ops/sessionRunnerRestart');
    restartStaleSessionRunnerSpy.mockImplementation(request => real.restartSessionRunnerOnCurrentRuntime(
      request as Parameters<typeof real.restartSessionRunnerOnCurrentRuntime>[0],
    ));
    modalConfirmSpy.mockResolvedValue(accepted);
    confirmedRestartUnsupported = missingConfirmationMethod;
    pendingRestartReceipt = createDeferred<unknown>();
    pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));
    await settleDirectSessionView();
    expect(modalConfirmSpy).toHaveBeenCalledTimes(active ? 1 : 0);
    const requests = externalRpcRequests.filter(request => request.method.startsWith('daemon.sessionRunner.restart'));
    expect(requests.map(request => request.method)).toEqual(!accepted ? [] : missingConfirmationMethod
      ? [RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_CONFIRMED_BACKGROUND, RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_V2]
      : [active ? RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_CONFIRMED_BACKGROUND : RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_V2]);
    if (!accepted) expect(screen.findByTestId('session-staleRunner-restart')).not.toBeNull();
  });

  async function expectMachineAgentSetupOffered(actionKey: 'machineAgents.actionSignIn' | 'machineAgents.setUp', serverId = 'server-route-1') {
    const { router } = await import('expo-router');
    expect(modalAlertSpy).toHaveBeenCalledTimes(1);
    const buttons = modalAlertSpy.mock.calls[0]?.[2] as { text: string; onPress?: () => void }[];
    expect(buttons.some(button => button.text === 'approvals.technicalDetails')).toBe(false);
    vi.mocked(router.push).mockClear();
    await act(async () => { buttons.find(button => button.text === actionKey)?.onPress?.(); });
    // The page of the Agent's own Machine, opened at that Agent, never the Home Account's `/restore`.
    expect(vi.mocked(router.push).mock.calls).toEqual([[`/machines/machine-1/agents?serverId=${serverId}&agentId=codex`]]);
  }

  it('leads the runner banner Restart refused with agent_signed_out to the Machine Agent setup', async () => {
    installStaleSessionRunnerStatus();
    const real = await vi.importActual<typeof import('@/sync/ops/sessionRunnerRestart')>('@/sync/ops/sessionRunnerRestart');
    restartStaleSessionRunnerSpy.mockImplementation(request => real.restartSessionRunnerOnCurrentRuntime(
      request as Parameters<typeof real.restartSessionRunnerOnCurrentRuntime>[0],
    ));
    pendingRestartReceipt = createDeferred<unknown>();
    pendingRestartReceipt.resolve({ ok: false, status: 'spawn_failed', sessionId: 's1', reasonCode: 'missing_credentials',
      diagnostics: { respawnTerminalReason: 'agent_signed_out', detail: 'agent_signed_out', errorCode: 'agent_signed_out' } });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));
    await settleDirectSessionView();
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalled());
    await expectMachineAgentSetupOffered('machineAgents.actionSignIn');
    // The refusal is presented once; the banner stays an ordinary Restart for after sign-in.
    expect(screen.findByTestId('session-staleRunner-restart')).not.toBeNull();
    expect(findAgentInput(screen).props.statusBadges?.find((badge: { key?: string }) => badge.key === 'stale-session-runner')?.label)
      .not.toBe('session.staleRunner.status.failed');
  });

  it('retires a deferred stale runner restart observation when leaving the screen', async () => {
    installStaleSessionRunnerStatus();
    const real = await vi.importActual<typeof import('@/sync/ops/sessionRunnerRestart')>('@/sync/ops/sessionRunnerRestart');
    let settled = false;
    let observation: Promise<RestartStaleSessionRunnerResult | null> | undefined;
    restartStaleSessionRunnerSpy.mockImplementation(request => observation = real.restartSessionRunnerOnCurrentRuntime(
      request as Parameters<typeof real.restartSessionRunnerOnCurrentRuntime>[0],
    ).finally(() => { settled = true; }));
    pendingRestartReceipt = createDeferred<unknown>();
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    let failure: unknown;
    const method = RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_V2;
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = Promise.resolve(screen.findByTestId('session-staleRunner-restart')!.props.onPress()).catch(error => { failure = error; });
    });
    try {
      await vi.waitFor(() => expect(externalRpcRequests.filter(request => request.method === method)).toHaveLength(1));
      expect(settled).toBe(false);
      const alertsBeforeLeaving = modalAlertSpy.mock.calls.length;
      await screen.unmount();
      await vi.waitFor(() => expect(settled).toBe(true));
      expect(failure).toBeUndefined();
      pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
      await pending;
      await settleDirectSessionView();
      expect(modalAlertSpy.mock.calls).toHaveLength(alertsBeforeLeaving);
      expect(externalRpcRequests.filter(request => request.method === method)).toHaveLength(1);
    } finally {
      pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
      await Promise.allSettled([pending, observation]);
    }
  });

  it('leaves the stale-runner notice out for view-only shared sessions', async () => {
    installStaleSessionRunnerStatus();
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      accessLevel: 'view',
      access: createSessionAccessFixture('view'),
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
    expect(findStaleRunnerStatusBadge(screen)).toBeUndefined();
  });

  it.each(['running', 'stopped', 'unknown resume', 'archived'] as const)(
    'opens one private question entry for a reader of a %s Session',
    async (state) => {
      featureEnabledState['execution.runs'] = true;
      const ownerAccountId = 'side-question-owner';
      expect(canonicalDraftScope.accountId).not.toBe(ownerAccountId);
      const ownerMetadata = { machineId: 'owner-computer', path: '/project', host: 'owner.test' };
      const stoppedMetadata = writeSessionExplicitStopV1ToMetadata(
        ownerMetadata,
        { v: 1, cause: 'explicit_stop', requestId: 'owner-stop', requestedAtMs: 1000 },
      );
      storageState.sessions.s1 = createSessionFixture({
        ...storageState.sessions.s1,
        active: state === 'running',
        presence: state === 'running' ? 'online' : 1000,
        archivedAt: state === 'archived' ? 1000 : null,
        accessLevel: 'view',
        access: createSessionAccessFixture('view'),
        responsibleAccountId: ownerAccountId,
        responsibleAccount: { kind: 'account', accountId: ownerAccountId, firstName: 'Owner', lastName: null, username: null, avatarUrl: null },
        metadata: state === 'unknown resume' ? null : state === 'running' ? ownerMetadata : stoppedMetadata,
      });

      const screen = await renderSessionViewAndSettle();
      const loaded = storage.getState().sessions.s1;
      expect(loaded).toMatchObject({
        active: state === 'running',
        archivedAt: state === 'archived' ? 1000 : null,
        responsibleAccountId: ownerAccountId,
        access: { capabilities: { submitAgentInput: false } },
      });
      if (state === 'unknown resume') expect(readSessionOwnerMetadataView(loaded)).toBeNull();
      expect(Boolean(findAgentInput(screen))).toBe(state === 'running');
      expect(screen.findAllHostsByTestId('session-side-question-entry')).toHaveLength(1);
      await pressTestInstanceAsync(screen.findByTestId('session-side-question-entry'));
      await waitForHomeGovernance(() => {
        expect(screen.findHostByTestId('session-side-question-ask-input')).not.toBeNull();
      });
      expect(screen.findAllHostsByTestId('session-side-question-chip')).toHaveLength(1);
    },
  );

  it('says why Send is off when the person may only view, since kept text hides the placeholder that says so', async () => {
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'view', access: createSessionAccessFixture('view') };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(findAgentInput(screen).props).toMatchObject({ isSendDisabled: true, submitDisabledReason: 'session.sharing.viewOnlyMode' });
  });

  it('dismisses the stale-runner notice when restart reports already current', async () => {
    installStaleSessionRunnerStatus();
    restartStaleSessionRunnerSpy.mockResolvedValueOnce({ ok: true, status: 'already_current', sessionId: 's1' });

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));

    expect(restartStaleSessionRunnerSpy).toHaveBeenCalledTimes(1);
    expect(screen.findByTestId('session-staleRunner-version')).toBeNull();
  });

  it('keeps the stale-runner notice visible with inline daemon restart failure state', async () => {
    installStaleSessionRunnerStatus();
    restartStaleSessionRunnerSpy.mockResolvedValueOnce({ ok: false, status: 'spawn_failed', sessionId: 's1' });

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-restart'));

    expect(restartStaleSessionRunnerSpy).toHaveBeenCalledTimes(1);
    expect(screen.findByTestId('session-staleRunner-version')).toBeTruthy();
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-version-hide'));
    expect(findStaleRunnerStatusBadge(screen)).toEqual(expect.objectContaining({
      label: 'session.staleRunner.status.failed',
    }));
  });

  it('keeps usage-limit status badge behavior when stale-runner status is also visible', async () => {
    installStaleSessionRunnerStatus();
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    // Hiding one banner leaves its own badge and never touches the other banner.
    await pressTestInstanceAsync(screen.findByTestId('session-staleRunner-version-hide'));
    expect(findStaleRunnerStatusBadge(screen)).toEqual(expect.objectContaining({
      key: 'stale-session-runner',
      testID: 'session-staleRunner-status-badge',
    }));
    expect(findUsageLimitStatusBadge(screen)).toBeUndefined();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();

    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-remember'));

    expect(sessionUsageLimitWaitResumeEnableSpy).toHaveBeenCalledTimes(1);
    expect(restartStaleSessionRunnerSpy).not.toHaveBeenCalled();
  });

  it('lets the usage-limit status badge collapse and reopen the recovery banner', async () => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
    expect(findUsageLimitStatusBadge(screen)).toBeUndefined();

    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    await settleDirectSessionView();

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeNull();
    const collapsedBadge = findUsageLimitStatusBadge(screen);
    expect(collapsedBadge).toEqual(expect.objectContaining({
      testID: 'session-usageLimit-status-badge',
      onPress: expect.any(Function),
    }));
    expect(collapsedBadge.renderPopover).toBeUndefined();

    await act(async () => {
      collapsedBadge.onPress();
    });
    await settleDirectSessionView();

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
  });

  it('keeps the usage-limit recovery banner collapsed when a different issue replaces the collapsed one', async () => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    await settleDirectSessionView();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeNull();

    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 2,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 18, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };
    await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1' });

    // Collapse is remembered per banner kind, not per issue: a replacement issue stays collapsed
    // and keeps its signal on the status badge until the user reopens it.
    const badgeForReplacementIssue = findUsageLimitStatusBadge(screen);
    expect(badgeForReplacementIssue).toBeTruthy();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeNull();

    await act(async () => {
      badgeForReplacementIssue.onPress();
    });
    await settleDirectSessionView();

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
  });

  it('preserves the stored custom resume prompt when remembering usage-limit recovery', async () => {
    await enableUsageLimitRecoveryHome();
    settingByKeyState.current.usageLimitRecoverySettingsV1 = {
      v: 1,
      mode: 'ask',
      promptMode: 'standard',
      resumePromptMode: 'custom',
      customResumePrompt: 'Resume from the last checklist item.',
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-remember'));
    expect(modalAlertSpy.mock.calls).toEqual([]);

    await waitForHomeGovernance(() => expect(storage.getState().settings.usageLimitRecoverySettingsV1).toEqual({
      v: 1,
      mode: 'auto_wait',
      promptMode: 'standard',
      resumePromptMode: 'custom',
      customResumePrompt: 'Resume from the last checklist item.',
    }));
  });

  it('preserves the stored custom resume prompt when forgetting usage-limit recovery', async () => {
    await enableUsageLimitRecoveryHome();
    settingByKeyState.current.usageLimitRecoverySettingsV1 = {
      v: 1,
      mode: 'auto_wait',
      promptMode: 'standard',
      resumePromptMode: 'custom',
      customResumePrompt: 'Resume from the last checklist item.',
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-forget'));
    expect(modalAlertSpy.mock.calls).toEqual([]);

    await waitForHomeGovernance(() => expect(storage.getState().settings.usageLimitRecoverySettingsV1).toEqual({
      v: 1,
      mode: 'ask',
      promptMode: 'standard',
      resumePromptMode: 'custom',
      customResumePrompt: 'Resume from the last checklist item.',
    }));
  });

  it('does not persist auto-wait preference when arming usage-limit wait resume fails', async () => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    sessionUsageLimitWaitResumeEnableSpy.mockResolvedValueOnce({
      ok: false,
      status: 'not_found',
      sessionId: 's1',
      errorCode: 'usage_limit_issue_unavailable',
    });
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'opencode',
        usageLimit: {
          v: 1,
          resetAtMs: Date.UTC(2026, 4, 17, 17, 30, 0),
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const recoverySettingsBeforeSend = storage.getState().settings.usageLimitRecoverySettingsV1;
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-remember'));

    expect(sessionUsageLimitWaitResumeEnableSpy).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy).toHaveBeenCalledTimes(1);
    expect(storage.getState().settings.usageLimitRecoverySettingsV1).toEqual(recoverySettingsBeforeSend);
  });

  it('clears inactive ready usage-limit recovery without surfacing a resume failure', async () => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true, usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] } } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    // A stopped Session has no runner to ask, so its own Machine checks under the person's signed Action.
    await seatPresentUserHome();
    // The Session moves to another saved Home below, so every Home's requests stay answered.
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    setRuntimeFetch(homes.request);
    const checkNow = vi.fn((_input: unknown) => ({ ok: true, status: 'ready', sessionId: 's1' }));
    await answerReviewedHostAction('session.usageLimit.checkNow', checkNow, { sessionId: 's1', requesterInvocation: 'required' });
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: false,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: 1,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };
    storageState.machines['machine-1'] = {
      id: 'machine-1',
      active: true,
      activeAt: Date.now(),
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-resumeNow'));
    await settleDirectSessionView();

    await vi.waitFor(() => expect(checkNow).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    expect(checkNow.mock.calls[0]![0]).toMatchObject({ sessionId: 's1', agentId: 'codex' });
    await settleDirectSessionView();
    expect(modalAlertSpy.mock.calls).toEqual([]);
    expect(sessionUsageLimitCheckNowSpy).not.toHaveBeenCalled();

    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      lastRuntimeIssue: null,
      serverId: 'server-route-1-cleared',
    };
    await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1-cleared' });

    expect(screen.findByTestId('session-usageLimit-recovery')).toBeNull();
  });

  it.each([
    ['ready', 'session.usageLimitRecovery.status.resumeReady'],
    ['resumed', 'session.usageLimitRecovery.status.waiting'],
    ['cancelled', 'session.usageLimitRecovery.status.ready'],
    ['not_found', 'session.usageLimitRecovery.status.ready'],
  ] as const)('keeps the usage-limit warning actionable after an active check-now returns %s', async (status, statusLabel) => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true, usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] } } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    const operations = await vi.importActual<typeof import('@/sync/ops/sessionUsageLimitRecovery')>('@/sync/ops/sessionUsageLimitRecovery');
    sessionUsageLimitCheckNowSpy.mockImplementationOnce(async (...args) => {
      const result = await operations.sessionUsageLimitCheckNow(...args);
      return result.ok ? result : { ...result, error: result.errorCode };
    });
    usageLimitBoundaryStatus = status;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-checkNow'));
    await settleDirectSessionView();

    expect(sessionUsageLimitCheckNowSpy).toHaveBeenCalledWith('s1', expect.objectContaining({
      provider: 'codex',
      serverId: 'server-route-1',
    }));
    expect(resumeSessionSpy).not.toHaveBeenCalled();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
    if (status === 'ready') expect(screen.findByTestId('session-usageLimit-recovery-resumeNow')).toBeTruthy();
    if (status === 'cancelled' || status === 'not_found') expect(modalAlertSpy).toHaveBeenCalled();
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    // The status badge stands in for the banner once it is hidden.
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    expect(findUsageLimitStatusBadge(screen)).toEqual(expect.objectContaining({ label: statusLabel }));
  });

  it('does not offer a resume-now action for an active reset-elapsed issue when no interrupted work remains', async () => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'auto_wait', resumePromptMode: 'standard' };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      metadata: {
        ...storageState.sessions.s1.metadata,
      },
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: 1,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-usageLimit-recovery-resumeNow')).toBeNull();
  });

  it.each(['resumed', 'switch_applied', 'switch_observed'] as const)('keeps a switchable group usage-limit warning after %s until provider confirmation', async (status) => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    const operations = await vi.importActual<typeof import('@/sync/ops/sessionUsageLimitRecovery')>('@/sync/ops/sessionUsageLimitRecovery');
    sessionUsageLimitSwitchAccountNowSpy.mockImplementationOnce(async (...args) => {
      const result = await operations.sessionUsageLimitSwitchAccountNow(...args);
      return result.ok ? result : { ...result, error: result.errorCode };
    });
    usageLimitBoundaryStatus = status;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'switch_account',
          connectedService: {
            serviceId: 'openai-codex',
            profileId: 'primary',
            groupId: 'codex-main',
            groupExhausted: true,
          },
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(screen.findByTestId('session-usageLimit-recovery-checkNow')).toBeNull();
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-switchFallbackNow'));
    await settleDirectSessionView();

    expect(sessionUsageLimitSwitchAccountNowSpy).toHaveBeenCalledWith('s1', expect.objectContaining({
      provider: 'codex',
      serverId: 'server-route-1',
    }));
    expect(sessionUsageLimitCheckNowSpy).not.toHaveBeenCalled();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    expect(findUsageLimitStatusBadge(screen)).toEqual(expect.objectContaining({ label: 'session.usageLimitRecovery.status.waiting' }));
  });

  it('surfaces switch-account recovery progress while the control request is in flight', async () => {
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    let resolveSwitchAccountNow: ((value: { ok: true; status: 'waiting' }) => void) | null = null;
    sessionUsageLimitSwitchAccountNowSpy.mockImplementationOnce(async () => (
      await new Promise<{ ok: true; status: 'waiting' }>((resolve) => {
        resolveSwitchAccountNow = resolve;
      })
    ));
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'switch_account',
          connectedService: {
            serviceId: 'openai-codex',
            profileId: 'primary',
            groupId: 'codex-main',
            groupExhausted: false,
          },
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await act(async () => {
      void screen.findByTestId('session-usageLimit-recovery-switchAccountNow')?.props.onPress?.();
      await Promise.resolve();
    });
    await settleDirectSessionView();

    expect(sessionUsageLimitSwitchAccountNowSpy).toHaveBeenCalledWith('s1', expect.objectContaining({
      provider: 'codex',
      serverId: 'server-route-1',
    }));
    expect(sessionUsageLimitCheckNowSpy).not.toHaveBeenCalled();
    // Hidden, the banner leaves its status badge carrying the in-flight progress.
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    expect(findUsageLimitStatusBadge(screen)).toEqual(expect.objectContaining({
      label: 'session.usageLimitRecovery.status.checking',
    }));

    await act(async () => {
      resolveSwitchAccountNow?.({ ok: true, status: 'waiting' });
      await Promise.resolve();
    });
    await settleDirectSessionView();
  });

  it('offers Check now beside Switch account now while the Session waits for its limit', async () => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true, usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] } } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    const resetAtMs = Date.now() + 3_600_000;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      metadata: {
        ...storageState.sessions.s1.metadata,
        sessionUsageLimitRecoveryV1: {
          v: 1, status: 'waiting', issueFingerprint: `usage-limit:codex:unknown-turn:1:${resetAtMs}`,
          armedAtMs: 1, resetAtMs, nextCheckAtMs: resetAtMs, attemptCount: 0, maxAttempts: 1, lastProbeError: null,
          selectedAuth: { kind: 'group', serviceId: 'openai-codex', groupId: 'codex-main', profileId: 'primary' },
        },
      },
      lastRuntimeIssue: {
        v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit', source: 'usage_limit', occurredAt: 1, agentId: 'codex',
        usageLimit: {
          v: 1, resetAtMs, retryAfterMs: null, quotaScope: 'account', recoverability: 'switch_account',
          connectedService: { serviceId: 'openai-codex', profileId: 'primary', groupId: 'codex-main', groupExhausted: false },
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(screen.findByTestId('session-usageLimit-recovery-cancel')).toBeTruthy();
    expect(screen.findByTestId('session-usageLimit-recovery-switch-account')).toBeTruthy();
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-checkNow'));
    await settleDirectSessionView();

    expect(sessionUsageLimitCheckNowSpy).toHaveBeenCalledWith('s1', expect.objectContaining({ serverId: 'server-route-1' }));
    expect(sessionUsageLimitSwitchAccountNowSpy).not.toHaveBeenCalled();
  });

  it('keeps the limit notice and its ways on after its owner cancels the wait', async () => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    const resetAtMs = Date.now() + 3_600_000;
    const recovery = {
      v: 1, status: 'waiting', issueFingerprint: `usage-limit:codex:unknown-turn:1:${resetAtMs}`,
      armedAtMs: 1, runtimeAuthRecoveryAttemptId: 'attempt-1', resetAtMs, nextCheckAtMs: resetAtMs, attemptCount: 0, maxAttempts: 1,
      lastProbeError: 'no_eligible_member', selectedAuth: { kind: 'group', serviceId: 'openai-codex', groupId: 'codex-main', profileId: 'primary' },
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      metadata: { ...storageState.sessions.s1.metadata, sessionUsageLimitRecoveryV1: recovery },
      lastRuntimeIssue: {
        v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit', source: 'usage_limit', occurredAt: 1, agentId: 'codex',
        usageLimit: {
          v: 1, resetAtMs, retryAfterMs: null, quotaScope: 'account', recoverability: 'switch_account',
          connectedService: { serviceId: 'openai-codex', profileId: 'primary', groupId: 'codex-main', groupExhausted: false },
        },
      },
    };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    sessionUsageLimitWaitResumeCancelSpy.mockResolvedValueOnce({ ok: true, status: 'cancelled', sessionId: 's1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-cancel'));
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata: { ...storageState.sessions.s1.metadata,
      sessionUsageLimitRecoveryV1: { ...recovery, status: 'cancelled', nextCheckAtMs: null } } };
    await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1' });

    expect(screen.findByTestId('session-usageLimit-recovery-cancel')).toBeNull();
    expect(screen.findByTestId('session-usageLimit-recovery-switchAccountNow')).toBeTruthy();
    expect(sessionUsageLimitWaitResumeEnableSpy).not.toHaveBeenCalled();
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-enable'));
    await settleDirectSessionView();
    expect(sessionUsageLimitWaitResumeEnableSpy).toHaveBeenCalledWith('s1', expect.objectContaining({ issueFingerprint: recovery.issueFingerprint }), expect.anything());
  });

  it.each([true, false])('lets a guest who can steer cancel the running wait, and check it only with the computer: %s', async mayUseComputer => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'custom' };
    const resetAtMs = Date.now() + 3_600_000;
    const issueFingerprint = `usage-limit:codex:unknown-turn:1:${resetAtMs}`;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true, metadataLayoutVersion: 1, ownerMetadataView: null,
      access: createSessionAccessFixture('edit', { approveRuntimePermissions: false }), accessLevel: 'edit',
      ...(mayUseComputer ? { computerMachineBinding: { homeId: storageState.sessions.s1.serverId, machineId: 'machine-1' } } : {}),
      metadata: { path: '', host: '', flavor: 'codex', usageLimitWaitV1: { status: 'waiting', issueFingerprint, armedAtMs: 7,
        runtimeAuthRecoveryAttemptId: 'attempt-1', resetAtMs, nextCheckAtMs: resetAtMs, attemptCount: 0 } },
      lastRuntimeIssue: {
        v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit', source: 'usage_limit', occurredAt: 1, agentId: 'codex',
        usageLimit: { v: 1, resetAtMs, retryAfterMs: null, quotaScope: 'account', recoverability: 'switch_account',
          connectedService: { serviceId: 'openai-codex', profileId: 'primary', groupId: null } },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const { t } = await import('@/text');
    expect(screen.getTextContent()).toContain(t('session.usageLimitRecovery.banner.waitingTitle'));
    for (const ownerOnly of ['enable', 'remember', 'switch-account', 'switchAccountNow']) {
      expect(screen.findByTestId(`session-usageLimit-recovery-${ownerOnly}`)).toBeNull();
    }
    if (mayUseComputer) {
      await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-checkNow'));
      await settleDirectSessionView();
      // The wait's own resume choice applies, never the guest's.
      expect(sessionUsageLimitCheckNowSpy).toHaveBeenCalledWith('s1', expect.not.objectContaining({ resumePromptMode: 'custom' }));
    } else {
      expect(screen.findByTestId('session-usageLimit-recovery-checkNow')).toBeNull();
    }
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-cancel'));
    await settleDirectSessionView();
    expect(sessionUsageLimitWaitResumeCancelSpy).toHaveBeenCalledWith('s1', expect.objectContaining({
      issueFingerprint, armedAtMs: 7, runtimeAuthRecoveryAttemptId: 'attempt-1' }));
  });

  it('shows a user-facing check-now error instead of raw recovery-control codes', async () => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true, usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] } } } });
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask' };
    sessionUsageLimitCheckNowSpy.mockResolvedValueOnce({
      ok: false,
      error: 'session_usage_limit_recovery_control_remote_unavailable',
      errorCode: 'session_usage_limit_recovery_control_remote_unavailable',
    });
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      active: true,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-checkNow'));

    expect(sessionUsageLimitCheckNowSpy).toHaveBeenCalledWith('s1', expect.objectContaining({
      provider: 'codex',
      serverId: 'server-route-1',
    }));
    expect(modalAlertSpy).toHaveBeenCalledTimes(1);
    const [, message] = modalAlertSpy.mock.calls[0] ?? [];
    expect(String(message ?? '')).not.toContain('session_usage_limit_recovery_control_remote_unavailable');
    expect(String(message ?? '')).not.toContain('_');
  });

  it('updates AgentInput runtime status from fresh heartbeat fields without replacing the shell session', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
      storageState.sessions.s1 = {
        ...storageState.sessions.s1,
        metadata,
        active: true,
        activeAt: 1_000_000,
        thinking: true,
        thinkingAt: 1,
        latestTurnStatus: null,
        latestTurnStatusObservedAt: null,
        presence: 'online',
      };

      const screen = await renderSessionViewAndSettle();

      const { t } = await import('@/text');
      expect(findAgentInput(screen).props.connectionStatus?.text).toBe(t('status.online'));
      expect(findAgentInput(screen).props.showAbortButton).toBe(false);

      await act(async () => {
        storage.getState().applySessions([createSessionFixture({
          ...storage.getState().sessions.s1,
          activeAt: 1_000_000,
          thinkingAt: 1_000_000,
          latestTurnStatusObservedAt: 1_000_000,
        })]);
      });

      expect(findAgentInput(screen).props.connectionStatus?.text).toBe(t('status.working'));
      expect(findAgentInput(screen).props.showAbortButton).toBe(true);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('shows background Activity in AgentInput status without exposing foreground Stop', async () => {
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata,
      active: true,
      activeAt: Date.now(),
      presence: 'online',
      thinking: false,
      latestTurnStatus: null,
      runtimeActivityState: 'active',
      runtimeActivityActiveCount: 1,
      runtimeActivityObservedAt: Date.now(),
      runtimeActivityRevision: 1,
    };

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.connectionStatus?.text).toBe((await import('@/text')).t('status.backgroundActive'));
    expect(findAgentInput(screen).props.showAbortButton).toBe(false);
  });

  it('shows the main status as restarting while quota recovery is switching accounts', async () => {
    const { directSessionV1: _link, ...ownMetadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: ownMetadata,
      active: false,
      presence: 'offline',
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: Date.now(),
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'switch_account',
          recoveryDecision: 'switching',
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.connectionStatus?.text).toBe('connectedServices.authSwitch.status.restarting');
    expect(findAgentInput(screen).props.connectionStatus?.isPulsing).toBe(true);
  });

  it('does not surface runtime quota evidence for a connected binding without a source-backed quota view', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'profile',
              profileId: 'launch-profile',
            },
          },
        },
      },
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 10_000,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'switch_account',
          quotaSnapshotRef: {
            serviceId: 'openai-codex',
            profileId: 'backup-profile',
            groupId: 'backup-account',
            fetchedAtMs: 10_000,
          },
          effectiveMeterId: 'weekly',
          effectiveRemainingPct: 42,
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(quotaSnapshotsState.requestedProfiles).toEqual([
      { serviceId: 'openai-codex', profileId: 'launch-profile' },
    ]);
    expect(findProviderUsageGauge(screen)).toBeUndefined();
  });

  it('does not take the Session’s usage account from a runtime issue when no binding names it', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 10_000,
        agentId: 'claude',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'wait',
          quotaSnapshotRef: {
            serviceId: 'claude-subscription',
            profileId: 'claude-backup',
            groupId: 'claude-backup',
            fetchedAtMs: 10_000,
          },
          effectiveMeterId: 'weekly',
          effectiveRemainingPct: 52,
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(quotaSnapshotsState.requestedProfiles).toEqual([]);
    expect(findProviderUsageGauge(screen)).toBeUndefined();
  });

  it.each([false, true])('uses only the linked session’s proven native record before takeover (published ref: %s)', async (hasOwnRecord) => {
    featureEnabledState['connectedServices.quotas'] = true;
    const snapshot = buildProviderAccountUsageSnapshot({
      used: 62,
      accountLabel: 'Native Codex account',
    });
    const otherLogin = buildProviderAccountUsageSnapshot({ accountSubjectId: 'other-login', used: 99 });
    providerAccountUsageSnapshotsState.current = {
      [otherLogin.recordId]: otherLogin,
      [snapshot.recordId]: snapshot,
    };
    const linkedSession = storageState.sessions.s1;
    (storageState.sessions as Record<string, typeof linkedSession>).s2 = {
      ...linkedSession,
      id: 's2',
      metadata: {
        ...linkedSession.metadata,
        providerAccountUsageRefsV1: { v: 1, recordIds: [otherLogin.recordId], updatedAtMs: 2_000 },
      },
    };
    if (hasOwnRecord) {
      storageState.sessions.s1 = {
        ...linkedSession,
        metadata: {
          ...linkedSession.metadata,
          connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': { source: 'native' } } },
          providerAccountUsageRefsV1: { v: 1, recordIds: [snapshot.recordId], updatedAtMs: 1_000 },
        },
      };
    }

    const screen = await renderSessionViewAndSettle();

    expect(providerAccountUsageSnapshotsState.requestedRecordIds).toEqual(hasOwnRecord ? [snapshot.recordId] : []);
    expect(quotaSnapshotsState.requestedProfiles).toEqual([]);
    expect(findProviderUsageGauge(screen)).toEqual(hasOwnRecord ? expect.objectContaining({
      serviceId: 'codex',
      activeAccountDisplayLabel: 'Native Codex account',
      ringValueLabel: '38',
    }) : undefined);
  });

  it('prefers the connected-service quota view ahead of connected account-usage metadata for connected bindings', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    const snapshot = buildProviderAccountUsageSnapshot({
      used: 64,
      accountLabel: 'Connected Codex account',
    });
    providerAccountUsageSnapshotsState.current = {
      [snapshot.recordId]: snapshot,
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'profile',
              profileId: 'work',
            },
          },
        },
        providerAccountUsageRefsV1: {
          v: 1,
          recordIds: [snapshot.recordId],
          updatedAtMs: 1_000,
        },
      },
    };
    quotaSnapshotsState.current = {
      'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
        fetchedAt: 2_000,
        used: 82,
        accountLabel: 'View-backed Codex account',
      }),
    };

    const screen = await renderSessionViewAndSettle();

    expect(providerAccountUsageSnapshotsState.requestedRecordIds).toEqual([]);
    expect(quotaSnapshotsState.requestedProfiles).toEqual([
      expect.objectContaining({
        serviceId: 'openai-codex',
        profileId: 'work',
      }),
    ]);
    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      serviceId: 'openai-codex',
      activeAccountDisplayLabel: 'View-backed Codex account',
      ringValueLabel: '18',
    }));
  });

  it('does not take a pool’s current member for the Session’s usage account', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    storageState.profile = {
      connectedServicesV2: [{
        serviceId: 'openai-codex',
        profiles: [{
          profileId: 'active-profile',
          status: 'connected',
          kind: 'oauth',
        }],
        groups: [{
          groupId: 'happier',
          activeProfileId: 'active-profile',
          memberProfileIds: ['active-profile'],
        }],
      }],
      connectedAccountGroupsV4: [{
        v: 1,
        ref: {
          service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
          groupId: 'happier',
        },
        incarnation: 'happier:1',
        displayName: 'Happier pool',
        policy: {
          v: 1,
          strategy: 'least_limited',
          autoSwitch: true,
          quotaLimitSelection: { mode: 'all', providerLimitIds: [] },
          switchOn: {
            usageLimit: true,
            authExpired: true,
            accountChanged: false,
            refreshFailure: true,
          },
        },
        activeConnectedAccountId: 'active-profile',
        generation: 7,
        runtimeStateRevision: 1,
        state: { status: 'ready' },
        createdAt: 0,
        updatedAt: 0,
        members: [{
          v: 1,
          connectedAccountId: 'active-profile',
          priority: 100,
          enabled: true,
          state: {},
          createdAt: 0,
          updatedAt: 0,
        }],
      }],
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'happier',
            },
          },
        },
      },
    };
    quotaSnapshotsState.current = {
      'openai-codex/active-profile': {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'active-profile',
        fetchedAt: Date.now(),
        staleAfterMs: 60_000,
        planLabel: null,
        accountLabel: 'Active Codex account',
        meters: [{
          meterId: 'weekly',
          label: 'Weekly',
          used: 35,
          limit: 100,
          unit: 'count',
          utilizationPct: null,
          remainingPct: null,
          resetsAt: null,
          status: 'ok',
          details: {},
        }],
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(quotaSnapshotsState.requestedProfiles).toEqual([]);
    expect(findProviderUsageGauge(screen)).toBeUndefined();
  });

  it('uses only the pool-selected allowance families in the session usage badge', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['connectedServices.poolQuotaLimitSelection'] = true;
    storageState.profile = {
      connectedServicesV2: [{
        serviceId: 'openai-codex',
        profiles: [{ profileId: 'active-profile', status: 'connected', kind: 'oauth' }],
        groups: [{
          groupId: 'happier',
          activeProfileId: 'active-profile',
          memberProfileIds: ['active-profile'],
        }],
      }],
      connectedAccountGroupsV4: [{
        v: 1,
        ref: {
          service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
          groupId: 'happier',
        },
        incarnation: 'happier:1',
        displayName: 'Happier pool',
        policy: {
          v: 1,
          strategy: 'least_limited',
          autoSwitch: true,
          quotaLimitSelection: { mode: 'selected', providerLimitIds: ['standard'] },
          switchOn: {
            usageLimit: true,
            authExpired: true,
            accountChanged: false,
            refreshFailure: true,
          },
        },
        activeConnectedAccountId: 'active-profile',
        generation: 7,
        runtimeStateRevision: 1,
        state: { status: 'ready' },
        createdAt: 0,
        updatedAt: 0,
        members: [{
          v: 1,
          connectedAccountId: 'active-profile',
          priority: 100,
          enabled: true,
          state: {},
          createdAt: 0,
          updatedAt: 0,
        }],
      }],
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'happier',
              appliedProfileId: 'active-profile',
            },
          },
        },
      },
    };
    quotaSnapshotsState.current = {
      'openai-codex/active-profile': {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'active-profile',
        fetchedAt: Date.now(),
        staleAfterMs: 60_000,
        planLabel: null,
        accountLabel: 'Active Codex account',
        meters: [
          { meterId: 'standard:primary', providerLimitId: 'standard', label: 'Session', used: 20, limit: 100, unit: 'count', utilizationPct: null, resetsAt: null, status: 'ok', details: {} },
          { meterId: 'spark:primary', providerLimitId: 'spark', label: 'Spark', used: 95, limit: 100, unit: 'count', utilizationPct: null, resetsAt: null, status: 'ok', details: {} },
        ],
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      ringValueLabel: '80',
    }));
  });

  it('removes stale session-metadata recovery credits when consume returns a fresh connected-service snapshot', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession();
    const beforeSnapshot = buildOpenAiCodexWorkQuotaSnapshot({
      fetchedAt: 1,
      used: 82,
      recoveryCredits: {
        kind: 'usage_limit_resets',
        availableCount: 1,
        credits: [{ id: 'guest-credit', kind: 'usage_limit_reset', status: 'available' }],
      },
    });
    const consumedSnapshot = buildOpenAiCodexWorkQuotaSnapshot({
      fetchedAt: 2,
      used: 45,
      recoveryCredits: {
        kind: 'usage_limit_resets',
        availableCount: 0,
        credits: [],
      },
    });
    quotaSnapshotsState.current = {
      'openai-codex/work': beforeSnapshot,
    };
    await answerReviewedHostAction('connectedServices.quota.reset', () => ({
      ok: true,
      receipt: {
        idempotencyKey: 'reset-credit-1',
        status: 'consumed',
      },
      snapshot: consumedSnapshot,
    }));

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      recoveryCreditSummary: expect.objectContaining({ availableCount: 1 }),
    }));
    expect(findProviderUsageRecoveryAction(screen)).toEqual(expect.any(Function));
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeTruthy();

    await act(async () => {
      await findProviderUsageRecoveryAction(screen)();
    });
    await settleDirectSessionView();

    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      ringValueLabel: '55',
      recoveryCreditSummary: null,
    }));
    expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeNull();
  });

  it('combines global windows with the bound account’s favorites and keeps them when a runtime issue names another account', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    installConnectedServiceWorkProfileRecoveryCreditSession();
    const snapshot = buildOpenAiCodexWorkQuotaSnapshot({ fetchedAt: 2_000, used: 82 });
    quotaSnapshotsState.current = {
      'openai-codex/work': { ...snapshot, meters: [
        ...snapshot.meters,
        { ...snapshot.meters[0]!, meterId: 'five_hour', label: '5-hour', windowDurationMs: 18_000_000, used: 30 },
        { ...snapshot.meters[0]!, meterId: 'daily', label: 'Daily', windowDurationMs: 86_400_000, used: 95 },
      ] },
    };

    settingByKeyState.current.connectedServicesQuotaPinnedMeterIdsByKey = { 'openai-codex/work': ['daily'] };
    settingByKeyState.current.sessionProviderUsageGaugeWindowModes = ['weekly', 'session'];

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)?.usageRings
      .map((ring: { meterId: string; ringValueLabel: string }) => [ring.meterId, ring.ringValueLabel]))
      .toEqual([['weekly', '18'], ['daily', '5'], ['five_hour', '70']]);
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      lastRuntimeIssue: {
        v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit',
        source: 'usage_limit', occurredAt: 10_000, provider: 'codex',
        usageLimit: {
          v: 1, resetAtMs: null, retryAfterMs: null, quotaScope: 'account', recoverability: 'switch_account',
          quotaSnapshotRef: { serviceId: 'openai-codex', profileId: 'backup-profile', fetchedAtMs: 10_000 },
          allWindows: [
            { meterId: 'weekly', scope: 'Weekly', remainingPct: 42 },
            { meterId: 'five_hour', scope: '5-hour', remainingPct: 70 },
            { meterId: 'backup_daily', scope: 'Daily', remainingPct: 55 },
          ],
        },
      },
    };
    settingByKeyState.current.connectedServicesQuotaPinnedMeterIdsByKey = {
      'openai-codex/work': ['daily'], 'openai-codex/backup-profile': ['backup_daily'],
    };
    await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)?.usageRings.map((ring: { meterId: string }) => ring.meterId))
      .toEqual(['weekly', 'daily', 'five_hour']);
  });

  it('uses connected-service reset-credit consumption from the connected-service quota view for connected-service-bound account usage', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession();
    const fetchedAt = Date.now();
    quotaSnapshotsState.current = {
      'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
        fetchedAt,
        used: 82,
        accountLabel: 'Connected Codex account',
        recoveryCredits: {
          kind: 'usage_limit_resets',
          availableCount: 1,
          credits: [{ id: 'guest-credit', kind: 'usage_limit_reset', status: 'available' }],
        },
      }),
    };
    const effect = vi.fn((_input: unknown) => ({
      ok: true, receipt: { idempotencyKey: 'fixture-reset', status: 'consumed' }, snapshot: null,
    }));
    await answerReviewedHostAction('connectedServices.quota.reset', effect);

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      activeAccountDisplayLabel: 'Connected Codex account',
      recoveryCreditSummary: expect.objectContaining({ availableCount: 1 }),
    }));
    await act(async () => { await findProviderUsageRecoveryAction(screen)(); });
    await settleDirectSessionView();

    expect(effect.mock.calls).toHaveLength(1);
    expect(effect.mock.calls[0]?.[0]).toEqual({
      machineId: 'machine-1', sessionId: 's1', serviceId: 'openai-codex', profileId: 'work',
      providerCreditId: 'guest-credit', sourceSnapshotFetchedAtMs: fetchedAt,
    });
    expect(sessionUsageLimitConsumeResetCreditSpy).not.toHaveBeenCalled();
  });

  it.each(['custodian', 'shared'] as const)('shows an aggregate-only reset offer to the Machine custodian, Machine access %s', async (machineAccess) => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession(machineAccess);
    const fetchedAt = Date.now();
    quotaSnapshotsState.current = {
      'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
        fetchedAt, used: 82, accountLabel: 'Connected Codex account',
        recoveryCredits: { kind: 'usage_limit_resets', availableCount: 1, credits: [] },
      }),
    };
    const effect = vi.fn((_input: unknown) => ({
      ok: true, receipt: { idempotencyKey: 'fixture-reset', status: 'consumed' }, snapshot: null,
    }));
    await answerReviewedHostAction('connectedServices.quota.reset', effect);

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)?.recoveryCreditSummary?.availableCount).toBe(1);
    const applyFromGauge = findProviderUsageRecoveryAction(screen);
    const applyFromBanner = screen.findByTestId('session-usageLimit-recovery-consumeResetCredit');
    if (machineAccess === 'shared') {
      expect(applyFromBanner).toBeNull();
      expect(applyFromGauge).toBeUndefined();
      expect(effect).not.toHaveBeenCalled();
      return;
    }

    expect(applyFromBanner).not.toBeNull();
    expect(applyFromGauge).toBeTypeOf('function');
    await act(async () => { await applyFromGauge(); });
    await settleDirectSessionView();

    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect.mock.calls[0]?.[0]).toEqual({
      machineId: 'machine-1', sessionId: 's1', serviceId: 'openai-codex', profileId: 'work',
      sourceSnapshotFetchedAtMs: fetchedAt,
    });
    expect(sessionUsageLimitConsumeResetCreditSpy).not.toHaveBeenCalled();
  });

  it('uses connected-service reset-credit consumption from the recovery banner for connected-service-bound account usage', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession();
    quotaSnapshotsState.current = {
      'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
        fetchedAt: 2_000,
        used: 82,
        accountLabel: 'Connected Codex account',
        recoveryCredits: {
          kind: 'usage_limit_resets',
          availableCount: 1,
          credits: [{ id: 'guest-credit', kind: 'usage_limit_reset', status: 'available' }],
        },
      }),
    };
    await answerReviewedHostAction('connectedServices.quota.reset', () => ({
      ok: true,
      receipt: {
        idempotencyKey: 'reset-credit-1',
        status: 'consumed',
      },
      snapshot: null,
    }));

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit'));
    await settleDirectSessionView();

    expect(sessionUsageLimitConsumeResetCreditSpy).not.toHaveBeenCalled();
  });

  it.each(['rejected', 'transport_error'] as const)('settles Apply reset %s with the corresponding recovery action', async (failure) => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession();
    const observedAtMs = Date.now() - 1_000;
    quotaSnapshotsState.current = {
      'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
        fetchedAt: observedAtMs,
        used: 82,
        recoveryCredits: {
          kind: 'usage_limit_resets',
          availableCount: 1,
          credits: [{ id: 'guest-credit', kind: 'usage_limit_reset', status: 'available' }],
        },
      }),
    };
    let attempts = 0;
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    await answerExternalActionAccountForHome(homes, 'server-route-1', {
      machineId: 'machine-1', actionId: 'connectedServices.quota.reset', tokenEpoch: 0,
      execute: () => {
        attempts += 1;
        if (failure === 'transport_error') throw new Error('connection_lost');
        return { errorCode: 'no_recovery_credit_available', error: 'no_recovery_credit_available' };
      },
      failure: () => ({ errorCode: 'no_recovery_credit_available', error: 'no_recovery_credit_available' }),
    });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit'));
    await settleDirectSessionView();

    if (failure === 'transport_error') {
      const check = screen.findByTestId('session-account-usage-reset:check');
      expect(check).toBeTruthy();
      expect(modalAlertSpy).not.toHaveBeenCalled();
      expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeNull();
      expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();

      await pressTestInstanceAsync(check);
      await settleDirectSessionView();

      expect(actionExecuteSpy).toHaveBeenCalledWith('connectedServices.quota.refresh', {
        machineId: 'machine-1',
        account: { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'work' },
      }, expect.anything());
      expect(attempts).toBe(1);
      expect(screen.findByTestId('session-account-usage-reset:check')).toBeTruthy();
      quotaSnapshotsState.current = {
        'openai-codex/work': buildOpenAiCodexWorkQuotaSnapshot({
          fetchedAt: observedAtMs + 1,
          used: 10,
          recoveryCredits: { kind: 'usage_limit_resets', availableCount: 0, credits: [] },
        }),
      };
      await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1' });
      expect(screen.findByTestId('session-account-usage-reset:check')).toBeNull();
      expect(screen.findByTestId('session-account-usage-reset:used')).toBeNull();
      expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();
      return;
    }

    expect(modalAlertSpy).toHaveBeenCalled();
    expect(screen.findByTestId('session-usageLimit-recovery')).toBeTruthy();
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')?.props.disabled).not.toBe(true);
    await pressTestInstanceAsync(screen.findByTestId('session-usageLimit-recovery-hide'));
    expect(findUsageLimitStatusBadge(screen)?.label).toBeDefined();
    expect(findUsageLimitStatusBadge(screen)?.label).not.toBe('session.usageLimitRecovery.status.checking');
  });

  it('uses later polled quota after connected-service reset-credit consume returns no snapshot', async () => {
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    settingByKeyState.current.usageLimitRecoverySettingsV1 = { v: 1, mode: 'ask', resumePromptMode: 'off' };
    await seatPresentUserHome();
    installConnectedServiceWorkProfileRecoveryCreditSession();
    const beforeSnapshot = buildOpenAiCodexWorkQuotaSnapshot({
      fetchedAt: 1,
      used: 82,
      recoveryCredits: {
        kind: 'usage_limit_resets',
        availableCount: 1,
        credits: [{ id: 'guest-credit', kind: 'usage_limit_reset', status: 'available' }],
      },
    });
    const polledSnapshot = buildOpenAiCodexWorkQuotaSnapshot({
      fetchedAt: 2,
      used: 45,
      recoveryCredits: {
        kind: 'usage_limit_resets',
        availableCount: 0,
        credits: [],
      },
    });
    quotaSnapshotsState.current = {
      'openai-codex/work': beforeSnapshot,
    };
    await answerReviewedHostAction('connectedServices.quota.reset', () => ({
      ok: true,
      receipt: {
        idempotencyKey: 'reset-credit-1',
        status: 'consumed',
      },
      snapshot: null,
    }));

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      ringValueLabel: '18',
      recoveryCreditSummary: expect.objectContaining({ availableCount: 1 }),
    }));
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeTruthy();

    await act(async () => {
      await findProviderUsageRecoveryAction(screen)();
    });
    await settleDirectSessionView();


    quotaSnapshotsState.current = {
      'openai-codex/work': polledSnapshot,
    };
    await updateSessionViewAndSettle(screen, { routeServerId: 'server-route-1' });

    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      ringValueLabel: '55',
      recoveryCreditSummary: null,
    }));
    expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeNull();
  });

  it('shows native Codex credits without offering a reset on the quota gauge', async () => {
    installCodexAgentProjection({ capabilities: { sessions: { open: ['resume'], delivery: ['newTurn'], cancel: true, usageLimitRecovery: { active: ['checkNow'], inactive: ['checkNow'] } } } });
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    const snapshot = buildProviderAccountUsageSnapshot({
      used: 82,
      recoveryCredits: {
        kind: 'usage_limit_resets',
        availableCount: 1,
        credits: [{ kind: 'usage_limit_reset', status: 'available' }],
      },
    });
    providerAccountUsageSnapshotsState.current = {
      [snapshot.recordId]: snapshot,
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        connectedServices: { v: 2, bindingsByServiceId: {
          'happier.agent.codex/openai-codex': { source: 'native' },
        } },
        providerAccountUsageRefsV1: {
          v: 1,
          recordIds: [snapshot.recordId],
          updatedAtMs: 1_000,
        },
      },
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

    expect(providerAccountUsageSnapshotsState.requestedRecordIds).toEqual([snapshot.recordId]);
    expect(quotaSnapshotsState.requestedProfiles).toEqual([]);
    expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
      recoveryCreditSummary: expect.objectContaining({ availableCount: 1 }),
    }));
    expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();
    expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeNull();
  });

  it.each([
    { scenario: 'custodian without declared support', supportsConsume: false, guest: false, currentIssue: true },
    { scenario: 'Machine Use guest', supportsConsume: true, guest: true, currentIssue: true },
    { scenario: 'Machine Use guest of a stopped Session', supportsConsume: true, guest: true, currentIssue: true, stopped: true },
    { scenario: 'Session Editor who is the Machine custodian', supportsConsume: true, guest: false, currentIssue: true, editor: true },
    { scenario: 'custodian without a current issue', supportsConsume: true, guest: false, currentIssue: false },
    { scenario: 'custodian with a Connected Account issue before switching to native auth', supportsConsume: true, guest: false,
      currentIssue: true, connectedIssue: true },
    // The opened runtime publishes whether its mode can spend; Codex ACP says no and Cloud publishes nothing.
    { scenario: 'custodian of a Codex ACP Session', supportsConsume: true, guest: false, currentIssue: true, unsupportedMode: 'acp',
      published: 'unsupported' },
    { scenario: 'custodian of a Codex Cloud Session', supportsConsume: true, guest: false, currentIssue: true, unsupportedMode: 'cloud',
      published: null },
    { scenario: 'custodian of a native Session opened before its runtime published spending support', supportsConsume: true,
      guest: false, currentIssue: true, stopped: true, published: null },
    { scenario: 'custodian with a current issue', supportsConsume: true, guest: false, currentIssue: true },
    { scenario: 'custodian of a stopped native Session that published spending support', supportsConsume: true, guest: false,
      currentIssue: true, stopped: true },
    { scenario: 'custodian of a retained native Session without an explicit binding', supportsConsume: true, guest: false,
      currentIssue: true, legacyNative: true, stopped: true },
    { scenario: 'custodian whose settled reset could not resume the stopped Session', supportsConsume: true, guest: false,
      currentIssue: true, stopped: true, lifecycleErrorCode: 'session_usage_limit_recovery_resume_failed' },
    { scenario: 'custodian whose approved reset spent no credit', supportsConsume: true, guest: false,
      currentIssue: true, stopped: true, notUsed: true },
    { scenario: 'custodian whose unspent reset could not resume the stopped Session', supportsConsume: true, guest: false,
      currentIssue: true, stopped: true, notUsed: true, lifecycleErrorCode: 'session_usage_limit_recovery_resume_failed' },
  ])('offers native reset-credit consumption only to a supported custodian with a current issue ($scenario)', async ({
    supportsConsume, guest, editor, stopped, currentIssue, connectedIssue, legacyNative, unsupportedMode, notUsed, lifecycleErrorCode, published = 'supported',
  }) => {
    installCodexAgentProjection({ capabilities: { sessions: {
      open: ['resume'], delivery: ['newTurn'], cancel: true,
      usageLimitRecovery: supportsConsume
        ? { active: ['consumeResetCredit'], inactive: ['consumeResetCredit'] }
        : { active: ['checkNow'], inactive: ['checkNow'] },
    } } });
    featureEnabledState['connectedServices.quotas'] = true;
    featureEnabledState['sessions.usageLimitRecovery'] = true;
    const machine = createHydratedPlainMachineFixture({ id: 'machine-1',
      accountId: guest ? 'another-account' : canonicalDraftScope.accountId,
      machine: { activeAt: Date.now() },
    });
    storageState.machines[machine.id] = guest ? { ...machine, isShared: true, access: { ...machine.access!, role: 'use' } } : machine;
    const credits = {
      kind: 'usage_limit_resets',
      availableCount: 1,
      credits: [{ kind: 'usage_limit_reset', status: 'available' }],
    };
    const snapshot = buildProviderAccountUsageSnapshot({ used: 82, recoveryCredits: credits });
    providerAccountUsageSnapshotsState.current = { [snapshot.recordId]: snapshot };
    const issueFingerprint = 'usage-limit:codex:unknown-turn:1:no-reset';
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture(editor ? 'edit' : 'owner'),
      accessLevel: editor ? 'edit' : 'owner',
      active: !stopped,
      metadata: {
        ...storageState.sessions.s1.metadata,
        ...(legacyNative ? { codexBackendMode: 'appServer' } : {
          runtimeDescriptorV1: buildCodexAgentRuntimeDescriptorV1({
            backendMode: unsupportedMode === 'acp' ? 'acp' : 'appServer',
            ...(unsupportedMode === 'cloud' ? { appServerTransport: 'cloud' } : {}),
          }),
          connectedServices: { v: 2, bindingsByServiceId: {
            'happier.agent.codex/openai-codex': { source: 'native' },
          } },
        }),
        providerAccountUsageRefsV1: { v: 1, recordIds: [snapshot.recordId], updatedAtMs: 1_000 },
        ...(published ? { agentRuntimeCapabilitiesV1: { sessionCapabilities: {
          sessionListing: 'supported',
          sessionFork: { conversation: 'supported', fromMessage: 'supported' },
          sessionRollback: { conversation: 'supported' },
          usageLimitRecovery: { checkNow: 'supported', consumeResetCredit: published },
        } } } : {}),
        ...(currentIssue ? { sessionUsageLimitRecoveryV1: {
          v: 1,
          status: 'exhausted',
          issueFingerprint,
          armedAtMs: 1,
          resetAtMs: null,
          nextCheckAtMs: null,
          attemptCount: 1,
          maxAttempts: 1,
          lastProbeError: null,
          selectedAuth: connectedIssue ? {
            kind: 'profile',
            serviceId: 'openai-codex',
            profileId: 'work',
          } : {
            kind: 'native',
            serviceId: 'openai-codex',
          },
          recoveryCredits: normalizeRecoveryCreditsFixture(credits),
        } } : {}),
      },
      lastRuntimeIssue: currentIssue ? {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: 'usage_limit',
        source: 'usage_limit',
        occurredAt: 1,
        agentId: 'codex',
        usageLimit: {
          v: 1,
          resetAtMs: null,
          retryAfterMs: null,
          quotaScope: 'account',
          recoverability: 'manual',
          quotaSnapshotRef: {
            serviceId: 'openai-codex',
            profileId: 'native',
            fetchedAtMs: 1,
          },
          effectiveMeterId: 'weekly',
          effectiveRemainingPct: 4,
        },
      } : null,
    };
    // The Machine settled the request; what it spent and what failed afterwards travel beside the result.
    const diagnostics = { ...(notUsed ? { diagnosticCode: 'codex_reset_credit_not_used' } : {}),
      ...(lifecycleErrorCode ? { recoveryLifecycleErrorCode: lifecycleErrorCode } : {}) };
    sessionUsageLimitConsumeResetCreditSpy.mockResolvedValue({ ok: true, status: 'ready',
      ...(Object.keys(diagnostics).length ? { diagnostics } : {}) });

    const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId });
    if (!legacyNative) {
      expect(findProviderUsageGauge(screen)).toEqual(expect.objectContaining({
        recoveryCreditSummary: expect.objectContaining({ availableCount: 1 }),
      }));
    }

    if (!supportsConsume || guest || editor || !currentIssue || connectedIssue || unsupportedMode || published !== 'supported') {
      expect(screen.findByTestId('session-usageLimit-recovery-consumeResetCredit')).toBeNull();
      expect(findProviderUsageRecoveryAction(screen)).toBeUndefined();
      return;
    }
    const transcriptResetCreditAction = screen.findByTestId('session-usageLimit-recovery-consumeResetCredit');
    expect(transcriptResetCreditAction).toBeTruthy();
    if (legacyNative) {
      await pressTestInstanceAsync(transcriptResetCreditAction);
    } else {
      await act(async () => { await findProviderUsageRecoveryAction(screen)(); });
    }
    await settleDirectSessionView();

    expect(sessionUsageLimitConsumeResetCreditSpy).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({
        serverId: canonicalDraftScope.serverId,
        provider: 'codex',
        issueFingerprint,
        refreshMachineTargets: expect.any(Function),
      }),
    );
    const { t } = await import('@/text');
    const alertBodies = modalAlertSpy.mock.calls.map(call => call[1]);
    const said = lifecycleErrorCode
      ? notUsed ? 'session.usageLimitRecovery.resetCreditNotUsedFollowUpFailed' as const : 'session.usageLimitRecovery.resetCreditFollowUpFailed' as const
      : notUsed ? 'session.usageLimitRecovery.resetCreditNotUsed' as const : null;
    if (said) expect(alertBodies).toEqual([t(said)]);
    else {
      expect(alertBodies).not.toContain(t('session.usageLimitRecovery.resetCreditFollowUpFailed'));
      expect(alertBodies).not.toContain(t('session.usageLimitRecovery.resetCreditNotUsed'));
    }
  });

  it('offers the takeover without an import that its Machine allows', async () => {
    machineDirectSessionStatusGetSpy.mockResolvedValue({ ok: true, machineOnline: true, runnerActive: false,
      activity: 'running', canTakeOverDirect: true, canTakeOverPersist: false, canForceStop: false });
    await renderSessionViewAndSettle();

    const latestChatListProps = sessionChatFooterPropsSpy.mock.calls.at(-1)?.[0];
    expect(machineDirectSessionStatusGetSpy).toHaveBeenCalled();
    expect(latestChatListProps?.externalControl).toMatchObject({ canTakeOverDirect: true, canTakeOverPersist: false,
      onRequestTakeoverPreflight: expect.any(Function) });
    expect(machineDirectSessionTakeoverSpy).not.toHaveBeenCalled();
  });

  it('keeps Import into Happier visible but off while the Machine catalog offers no transcript', async () => {
    const current = storageState.sessions.s1;
    const {
      directSessionV1: _releasedLink,
      ...metadata
    } = current.metadata;
    storageState.sessions.s1 = {
      ...current,
      currentStorageState: 'machine_only',
      metadata: {
        ...metadata,
        externalSessionV1: {
          v: 1,
          agentId: 'codex',
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          source: { kind: 'codexHome', home: 'user' },
          linkedAtMs: 42,
        },
      },
    };

    await renderSessionView();

    const latestChatListProps = sessionChatFooterPropsSpy.mock.calls.at(-1)?.[0];
    expect(latestChatListProps?.externalControl?.materialize).toEqual({
      requestEnabled: false,
      inFlight: false,
      onRequest: expect.any(Function),
    });
  });

  it('says that a Direct Session works, offers its Stop, and says Stopped afterwards', async () => {
    const { directSessionV1: _releasedLink, ...metadata } = storageState.sessions.s1.metadata;
    // Read once when the page opened, before the Session's own Agent ran.
    machineDirectSessionStatusGetSpy.mockResolvedValue({ ok: true, machineOnline: true, runnerActive: false,
      activity: 'idle', canTakeOverDirect: false, canTakeOverPersist: false, canForceStop: false });
    const now = Date.now();
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      currentStorageState: 'machine_only',
      active: true, activeAt: now, presence: 'online', thinking: true, thinkingAt: now,
      latestTurnId: 'turn-1', latestTurnStatus: 'in_progress', latestTurnStatusObservedAt: now,
      metadata: {
        ...metadata,
        startedBy: 'daemon',
        externalSessionV1: { v: 1, agentId: 'codex', machineId: 'machine-1', remoteSessionId: 'vendor-session-1',
          source: { kind: 'codexHome', home: 'user' }, linkedAtMs: 42 },
      },
    };

    const screen = await renderSessionViewAndSettle();
    const { t } = await import('@/text');
    expect(findAgentInput(screen).props.showAbortButton).toBe(true);
    expect(findAgentInput(screen).props.connectionStatus?.text).toBe(t('status.working'));
    expect(sessionChatFooterPropsSpy.mock.calls.at(-1)?.[0]?.externalControl ?? null).toBeNull();

    await act(async () => {
      const current = storage.getState().sessions.s1;
      if (!current?.metadata) throw new Error('Expected Direct Session metadata');
      storage.getState().applySessions([createSessionFixture({ ...current,
        active: false, presence: now + 1, activeAt: now + 1, thinking: false, thinkingAt: now + 1,
        latestTurnStatus: 'cancelled', latestTurnStatusObservedAt: now + 1,
        metadata: writeSessionExplicitStopV1ToMetadata(current.metadata,
          { v: 1, cause: 'explicit_stop', requestId: 'direct-stop', requestedAtMs: now + 1 }),
      })]);
    });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.showAbortButton).toBe(false);
    expect(sessionChatFooterPropsSpy.mock.calls.at(-1)?.[0]?.externalControl?.materialize).toBeTruthy();
    expect(findAgentInput(screen).props.connectionStatus?.text).toBe(t('sessionWork.states.stopped'));
  });

  it('does not pass pending user action requests to AgentInput', async () => {
    const { storage } = await import('@/sync/domains/state/storage');
    storage.getState().sessions.s1.agentState = {
      requests: {
        req_question_1: {
          tool: 'AskUserQuestion',
          kind: 'user_action',
          arguments: {
            questions: [
              {
                header: 'Mode',
                question: 'Should I create files or only inspect files?',
                options: [
                  { label: 'Create', description: 'Create the requested file(s)' },
                  { label: 'Inspect only', description: 'Only inspect/read files' },
                ],
                multiSelect: false,
              },
            ],
          },
          createdAt: 1,
        },
      },
      completedRequests: {},
    } as any;

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.userActionRequests).toBeUndefined();
  });

  it('passes scaffold available panel height to AgentInput when already below the session composer cap', async () => {
    keyboardAvoidanceState.availablePanelHeight = 300;

    const screen = await renderSessionViewAndSettle({ wrapper: KeyboardScaffoldFixture });

    expect(findAgentInput(screen).props.maxPanelHeight).toBe(300);
  });

  it('gives the input only the room the cards stacked above it leave (owner 2026-11-11)', async () => {
    keyboardAvoidanceState.availablePanelHeight = 300;

    const screen = await renderSessionViewAndSettle({ wrapper: KeyboardScaffoldFixture });
    const cards = screen.findByTestId('session-composer-cards') as any;
    await act(async () => {
      cards.props.onContentSizeChange(390, 120);
    });

    // A draft conflict (or a notice) above the input is part of the composer's column: the panel gets the rest.
    expect(findAgentInput(screen).props.maxPanelHeight).toBe(180);
    expect(findAgentInput(screen).props.inputMaxHeight).toBeLessThanOrEqual(180);
  });

  it('caps the existing-session text input viewport while preserving the scaffold panel height', async () => {
    const viewport = vi.spyOn(await import('react-native'), 'useWindowDimensions').mockReturnValue({ width: 1200, height: 800, scale: 1, fontScale: 1 });
    restoreViewportBoundary = () => viewport.mockRestore();
    keyboardAvoidanceState.availablePanelHeight = 900;

    const screen = await renderSessionViewAndSettle({ wrapper: KeyboardScaffoldFixture });

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.maxPanelHeight).toBe(900);
    expect(agentInput.props.inputMaxHeight).toBe(200);
  });

  it('tightens the collapsed existing-session text input cap while the keyboard is open', async () => {
    const viewport = vi.spyOn(await import('react-native'), 'useWindowDimensions').mockReturnValue({ width: 1200, height: 800, scale: 1, fontScale: 1 });
    restoreViewportBoundary = () => viewport.mockRestore();
    keyboardAvoidanceState.availablePanelHeight = 900;
    keyboardAvoidanceState.keyboardHeight = 320;

    const screen = await renderSessionViewAndSettle({ wrapper: KeyboardScaffoldFixture });

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.maxPanelHeight).toBe(900);
    expect(agentInput.props.inputMaxHeight).toBe(120);
  });

  it('passes pending transcript-backed permission requests to AgentInput', async () => {
    storageState.sessions.s1.agentState = null;
    sessionMessagesState.current = [
      {
        kind: 'tool-call',
        id: 'm-tool-1',
        localId: null,
        createdAt: 2,
        children: [],
        tool: {
          id: 'tool-permission-1',
          name: 'Bash',
          state: 'running',
          input: { command: 'rm -rf /tmp/session-permission-fixture' },
          createdAt: 2,
          startedAt: 2,
          completedAt: null,
          description: 'Remove temporary directory',
          permission: {
            id: 'tool-permission-1',
            status: 'pending',
            kind: 'permission',
          },
        },
      },
    ];

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.sessionId).toBe('s1');
    expect(agentInput.props.permissionRequests).toEqual([
      expect.objectContaining({
        id: 'tool-permission-1',
        tool: 'Bash',
        kind: 'permission',
        arguments: { command: 'rm -rf /tmp/session-permission-fixture' },
      }),
    ]);
  });

  it.each([
    {
      decision: 'approve',
      actionTestId: 'permission-footer.allow',
      approved: true,
      providerDecision: 'approved',
    },
    {
      decision: 'deny',
      actionTestId: 'permission-footer.deny',
      approved: false,
      providerDecision: 'denied',
    },
  ] as const)(
    'keeps a hidden post-End Voice permission actionable through the ordinary session composer for $decision',
    async ({ actionTestId, approved, providerDecision }) => {
      featureEnabledState.voice = true;
      settingsState.current = {
        voice: {
          providerId: 'local_conversation',
        },
      };
      settingByKeyState.current = {
        voice: {
          providerId: 'local_conversation',
        },
        toolViewDetailLevelDefault: 'title',
      };
      renderRealAgentInputPermissionSurfaceState.current = true;
      installCodexAgentProjection({
        ui: { behavior: { permissions: { promptProtocol: 'codexDecision' } } },
      });

      const session = storageState.sessions.s1 as any;
      session.serverId = 'server-a';
      session.canApprovePermissions = true;
      session.access = createSessionAccessFixture('edit', { approveRuntimePermissions: true });
      session.metadata = {
        ...session.metadata,
        ...buildSystemSessionMetadataV1({ key: 'voice_conversation', hidden: true }),
      };
      session.agentState = null;
      sessionMessagesState.current = [
        {
          kind: 'tool-call',
          id: 'm-hidden-voice-permission',
          localId: null,
          createdAt: 2,
          children: [],
          tool: {
            id: 'hidden-voice-permission',
            name: 'Bash',
            state: 'running',
            input: { command: 'git status' },
            createdAt: 2,
            startedAt: 2,
            completedAt: null,
            description: 'Inspect repository status',
            permission: {
              id: 'hidden-voice-permission',
              status: 'pending',
              kind: 'permission',
            },
          },
        },
      ];

      const screen = await renderSessionViewAndSettle({ routeServerId: 'server-a' });
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId(actionTestId)).toBeTruthy();
      });

      expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();
      expect(screen.findByTestId('agentInput.permissionRequests.chrome')).toBeTruthy();
      expect(screen.findByTestId('permission-prompt-card')).toBeTruthy();
      expect(findAgentInput(screen).props.permissionRequests).toEqual([
        expect.objectContaining({
          id: 'hidden-voice-permission',
          tool: 'Bash',
          kind: 'permission',
          arguments: { command: 'git status' },
        }),
      ]);

      await screen.pressByTestIdAsync(actionTestId);

      expect(screen.findByTestId('permission-footer.action-error')).toBeNull();
      expect(externalRpcRequests.filter((request) => request.method === RPC_METHODS.SESSION_PERMISSION_RESPOND)).toEqual([{
        serverUrl: 'https://server-a',
        targetId: 's1',
        method: RPC_METHODS.SESSION_PERMISSION_RESPOND,
        payload: expect.objectContaining({
          id: 'hidden-voice-permission',
          approved,
          decision: providerDecision,
        }),
      }]);
      expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();
      expect(sendVoiceSessionComposerTextSpy).not.toHaveBeenCalled();
    },
  );

  it('keeps the exact Session composer without a duplicate inline Voice surface when next-start is Off', async () => {
    /*
     * Voice experience VE-04 moved persistent attempt controls to the shell presence
     * container and Companion. SessionView must not recreate the retired inline vessel;
     * the attempt-control owner separately proves a running provider survives selecting Off.
     */
    featureEnabledState.voice = true;
    settingsState.current = { voice: { providerId: 'off' } };
    settingByKeyState.current = {
      voice: { providerId: 'off' },
      toolViewDetailLevelDefault: 'title',
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-b' });

    expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();
    expect(screen.findByTestId('session-agent-input')?.props.sessionAddress).toEqual({
        serverId: 'server-b',
        sessionId: 's1',
    });
  });

  it('passes session-scoped open approval artifacts to AgentInput', async () => {
    const artifactSnapshot = createDeferred<void>();
    homes.answer('server-route-1', 'GET /v1/artifacts', { body: [], respondAfter: artifactSnapshot.promise });
    const approval = StoredApprovalRequestSchema.parse({
      v: 1, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
      actionId: 'session.list', actionArgs: {}, summary: 'List sessions',
    });
    storageState.artifacts = {
      approval_1: {
        id: 'approval_1',
        header: buildApprovalRequestArtifactHeaderV1(approval, { legacyServerId: 'server-route-1' }),
        title: approval.summary,
        body: JSON.stringify(approval),
        headerVersion: 1,
        bodyVersion: 1,
        seq: 1,
        createdAt: 1,
        updatedAt: 1,
        isDecrypted: true,
      },
    };

    try {
      const screen = await renderSessionViewAndSettle();

      const agentInput = findAgentInput(screen);
      expect(agentInput.props.approvalRequests).toEqual([
        expect.objectContaining({
          artifact: expect.objectContaining({ id: 'approval_1' }),
          approval: expect.objectContaining({
            actionId: 'session.list',
            summary: 'List sessions',
          }),
        }),
      ]);
    } finally {
      artifactSnapshot.resolve();
    }
  });

  it('keeps a settled failed effect in the composer attention tray', async () => {
    const artifactSnapshot = createDeferred<void>();
    homes.answer('server-route-1', 'GET /v1/artifacts', { body: [], respondAfter: artifactSnapshot.promise });
    const approval = StoredApprovalRequestSchema.parse({
      v: 2, status: 'executed', createdAtMs: 1, updatedAtMs: 3,
      createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
      actionId: 'daemon.filesystem.writeFile',
      actionArgs: { rootPath: '/home/happier/mqa2-c14-clone', path: '.', content: '' },
      summary: 'Write file',
      origin: { kind: 'transcript_tool_call', sessionId: 's1', toolCallId: '2', mcpRequestId: '2', toolName: 'action_execute' },
      executionOriginV1: {
        v: 1,
        authority: 'account_automation',
        surface: 'agent',
        caller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 },
        serverId: 'server-route-1',
        sessionId: 's1',
        actionId: 'daemon.filesystem.writeFile',
        requestId: 'bba3f744-3d49-4e65-a4f5-7abf18ea7b10',
      },
      decision: { kind: 'approve', decidedAtMs: 2 },
      execution: {
        executedAtMs: 3,
        ok: true,
        result: { success: false, error: "EISDIR: illegal operation on a directory, open '/home/happier/mqa2-c14-clone'" },
      },
    });
    storageState.artifacts = {
      failed_effect: {
        id: 'failed_effect',
        header: buildApprovalRequestArtifactHeaderV1(approval, { legacyServerId: 'server-route-1' }),
        title: approval.summary,
        body: JSON.stringify(approval),
        headerVersion: 1,
        bodyVersion: 1,
        seq: 1,
        createdAt: 1,
        updatedAt: 3,
        isDecrypted: true,
      },
    };

    try {
      const screen = await renderSessionViewAndSettle();

      expect(findAgentInput(screen).props.approvalRequests).toEqual([
        expect.objectContaining({
          artifact: expect.objectContaining({ id: 'failed_effect' }),
          approval: expect.objectContaining({ status: 'executed', actionId: 'daemon.filesystem.writeFile' }),
        }),
      ]);
    } finally {
      artifactSnapshot.resolve();
    }
  });

  it('does not index or expose a bodyless approval header to AgentInput before its body is hydrated', async () => {
    const artifactSnapshot = createDeferred<void>();
    homes.answer('server-route-1', 'GET /v1/artifacts', { body: [], respondAfter: artifactSnapshot.promise });
    const approval = StoredApprovalRequestSchema.parse({
      v: 1, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
      actionId: 'session.list', actionArgs: {}, summary: 'Approve session list',
    });
    storageState.artifacts = {
      approval_1: {
        id: 'approval_1',
        header: buildApprovalRequestArtifactHeaderV1(approval, { legacyServerId: 'server-route-1' }),
        title: 'Approve session list',
        body: undefined,
        headerVersion: 1,
        bodyVersion: undefined,
        seq: 1,
        createdAt: 1,
        updatedAt: 1,
        isDecrypted: true,
      },
    };

    try {
      const screen = await renderSessionViewAndSettle();

      const agentInput = findAgentInput(screen);
      expect(agentInput.props.approvalRequests).toEqual([]);
      const { collectOpenApprovalSessionReferences } = await import('@/sync/domains/artifacts/approvalArtifacts');
      // A bodyless header is not admitted: it is neither indexed nor offered until its authoritative body is hydrated.
      expect(collectOpenApprovalSessionReferences(Object.values(storage.getState().artifacts))).toEqual([]);
    } finally {
      artifactSnapshot.resolve();
    }
  });

  it('passes live engine control props directly to AgentInput instead of custom agent picker options', async () => {
    // ACP intent is owner-private metadata, so this positive publishing case
    // supplies the owner's current access projection rather than an editor row.
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      canApprovePermissions: true,
    };
    const session = storageState.sessions.s1;
    session.metadata = {
      ...session.metadata,
      sessionModesV1: {
        v: 1,
        agentId: 'codex',
        updatedAt: 1,
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan', description: 'Think first' },
        ],
      },
      sessionConfigOptionsV1: {
        v: 1,
        agentId: 'codex',
        updatedAt: 1,
        configOptions: [
          {
            id: 'thinking',
            name: 'Thinking',
            type: 'select',
            currentValue: 'medium',
            options: [
              { value: 'low', name: 'Low' },
              { value: 'medium', name: 'Medium' },
              { value: 'high', name: 'High' },
            ],
          },
        ],
      },
    };

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.agentType).toBe('codex');
    expect(agentInput.props.agentPickerOptions).toBeUndefined();
    expect(agentInput.props.agentPickerApplyLabel).toBeUndefined();
    // The in-session Agent catalog extends the composer's own row rather than replacing
    // the projection, and selects nothing of its own until a continuation is armed.
    expect(typeof agentInput.props.composeAgentPickerOptions).toBe('function');
    expect(agentInput.props.agentPickerSelectedOptionId).toBeNull();
    expect(agentInput.props.metadata).toEqual(session.metadata);
    expect(typeof agentInput.props.onModelModeChange).toBe('function');
    expect(typeof agentInput.props.onAcpSessionModeChange).toBe('function');
    expect(typeof agentInput.props.onAcpConfigOptionChange).toBe('function');

    await act(async () => {
      agentInput.props.onAcpSessionModeChange('plan');
      agentInput.props.onAcpConfigOptionChange('thinking', 'high');
    });

    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.mode.set',
      { sessionId: 's1', modeId: 'plan' },
      expect.objectContaining({ surface: 'ui', defaultSessionId: 's1' }),
    );
    expect(actionExecuteSpy).toHaveBeenCalledWith(
      SESSION_CONFIG_OPTION_SET_ACTION_ID_V1,
      { sessionId: 's1', configId: 'thinking', valueId: 'high' },
      expect.objectContaining({ surface: 'ui', defaultSessionId: 's1' }),
    );

    await waitForHomeGovernance(() => {
      const metadata = readSessionOwnerMetadataView(storage.getState().sessions.s1);
      expect(metadata?.acpSessionModeOverrideV1).toEqual(expect.objectContaining({ modeId: 'plan' }));
      expect(metadata?.acpConfigOptionOverridesV1).toEqual(expect.objectContaining({
        overrides: { thinking: expect.objectContaining({ value: 'high' }) },
      }));
    });
  });

  it('keeps an Action-set non-default mode visible and resettable while its native catalog is unavailable', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      metadata: {
        ...storageState.sessions.s1.metadata,
        sessionModeOverrideV1: { v: 1, updatedAt: 2, modeId: 'plan' },
      },
    };

    const screen = await renderSessionViewAndSettle();
    const agentInput = findAgentInput(screen);
    expect(typeof agentInput.props.onAcpSessionModeChange).toBe('function');

    await act(async () => {
      agentInput.props.onAcpSessionModeChange('default');
    });

    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.mode.set',
      { sessionId: 's1', modeId: '' },
      expect.objectContaining({ surface: 'ui', defaultSessionId: 's1' }),
    );
  });

  it('projects a goal Action write from canonical session state into the composer chip', async () => {
    featureEnabledState['agents.goals'] = true;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      agentState: {
        capabilities: {
          sessionGoalSetSupported: true,
          sessionGoalClearSupported: true,
        },
      },
    };
    storageState.machines['machine-1'] = {
      metadata: { daemonSessionGoalControlsSupported: true },
    };

    const screen = await renderSessionViewAndSettle();
    const readGoalChip = () => (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
      .find((candidate) => candidate.controlId === 'goal');
    const initialChip = readGoalChip();
    expect(initialChip?.collapsedContentPopover?.label).toBe('session.workState.goal.set');
    const renderContent = initialChip?.collapsedContentPopover?.renderContent;
    if (typeof renderContent !== 'function') throw new Error('Expected canonical goal chip content');
    const content = renderContent({ requestClose: () => {}, maxHeight: 420 });
    if (!React.isValidElement<{ onSetGoal?: (request: { objective: string }) => Promise<unknown> }>(content)
      || typeof content.props.onSetGoal !== 'function') {
      throw new Error('Expected goal Action writer');
    }

    let writeResult: unknown;
    await act(async () => {
      writeResult = await content.props.onSetGoal?.({ objective: 'Ship canonical goal state' });
    });
    expect(writeResult).toEqual({ ok: true });
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 's1',
      method: SESSION_RPC_METHODS.SESSION_GOAL_SET,
      payload: { objective: 'Ship canonical goal state' },
    }));
    expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)?.sessionWorkStateV1)
      .toMatchObject({ items: [{ kind: 'goal', title: 'Ship canonical goal state' }] });

    await vi.waitFor(async () => {
      await settleDirectSessionView();
      expect(readGoalChip()?.collapsedContentPopover?.label).toBe('Ship canonical goal state');
    });
    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.goal.set',
      { sessionId: 's1', objective: 'Ship canonical goal state' },
      expect.objectContaining({ surface: 'ui', defaultSessionId: 's1' }),
    );

    const activeRenderContent = readGoalChip()?.collapsedContentPopover?.renderContent;
    if (typeof activeRenderContent !== 'function') throw new Error('Expected active goal chip content');
    const activeContent = activeRenderContent({ requestClose: () => {}, maxHeight: 420 });
    if (!React.isValidElement<{ onClearGoal?: () => Promise<unknown> }>(activeContent)
      || typeof activeContent.props.onClearGoal !== 'function') {
      throw new Error('Expected goal clear Action writer');
    }
    let clearResult: unknown;
    await act(async () => {
      clearResult = await activeContent.props.onClearGoal?.();
    });
    expect(clearResult).toEqual({ ok: true });
    await vi.waitFor(async () => {
      await settleDirectSessionView();
      expect(readGoalChip()?.collapsedContentPopover?.label).toBe('session.workState.goal.set');
    });
    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.goal.clear',
      { sessionId: 's1' },
      expect.objectContaining({ surface: 'ui', defaultSessionId: 's1' }),
    );
  });

  it('presents the localized Goal Pause refusal and retains the command', async () => {
    featureEnabledState['agents.goals'] = true;
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      metadata: { ...metadata, flavor: 'claude' },
      agentState: { capabilities: { sessionGoalSetSupported: true } },
    };
    storageState.machines['machine-1'] = { metadata: { daemonSessionGoalControlsSupported: true } };
    goalRpcFailure = { ok: false, error: 'Claude could not change the goal', errorCode: 'claude_goal_mutation_unsupported' };

    const screen = await renderSessionViewAndSettle();
    await act(async () => { findAgentInput(screen).props.onChangeText('/goal pause'); });
    await act(async () => { await findAgentInput(screen).props.onSend(); });

    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 's1',
      method: SESSION_RPC_METHODS.SESSION_GOAL_SET,
      payload: { status: 'paused' },
    }));
    expect(readComposerText(findAgentInput(screen))).toBe('/goal pause');
    expect(modalAlertSpy).toHaveBeenCalledWith('session.workState.notChangedTitle', 'session.workState.notChangedMessage');
  });

  it.each(['panel', 'view'] as const)('finishes confirmed Clear from the mounted Goal chip after %s dismissal', async (dismissal) => {
    featureEnabledState['agents.goals'] = true;
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'), accessLevel: 'owner',
      agentState: { capabilities: { sessionGoalSetSupported: true, sessionGoalClearSupported: true } } };
    storageState.machines['machine-1'] = { metadata: { daemonSessionGoalControlsSupported: true } };
    const screen = await renderSessionViewAndSettle();
    const readGoalChip = () => (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
      .find(candidate => candidate.controlId === 'goal');
    const initialRenderContent = readGoalChip()?.collapsedContentPopover?.renderContent;
    if (typeof initialRenderContent !== 'function') throw new Error('Expected canonical goal content');
    const initialContent = initialRenderContent({ requestClose: () => {}, maxHeight: 420 });
    if (!React.isValidElement<{ onSetGoal: (request: { objective: string }) => Promise<unknown> }>(initialContent)) {
      throw new Error('Expected goal Action writer');
    }
    await act(async () => {
      await expect(initialContent.props.onSetGoal({ objective: 'Finish the accepted Clear' })).resolves.toEqual({ ok: true });
    });
    await vi.waitFor(async () => {
      await settleDirectSessionView();
      expect(readGoalChip()?.collapsedContentPopover?.label).toBe('Finish the accepted Clear');
    });
    const renderContent = readGoalChip()?.collapsedContentPopover?.renderContent;
    if (typeof renderContent !== 'function') throw new Error('Expected active goal content');
    const goalScreen = await renderScreen(<>{renderContent({ requestClose: () => {}, maxHeight: 420 })}</>);
    pendingGoalReceipt = createDeferred<unknown>();
    const receipt = pendingGoalReceipt;
    let clearExecution: typeof actionExecutions[number] | undefined;
    try {
      act(() => goalScreen.pressByTestId('session-goal-actions-overflow'));
      await act(async () => { goalScreen.pressByTestId('session-goal-clear-button'); });
      await vi.waitFor(() => expect(externalRpcRequests).toContainEqual(expect.objectContaining({
        method: SESSION_RPC_METHODS.SESSION_GOAL_CLEAR,
      })));
      expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)?.sessionWorkStateV1)
        .toMatchObject({ primaryItemId: null, items: [] });
      clearExecution = actionExecutions.find(execution => execution.actionId === 'session.goal.clear');
      expect(clearExecution).toBeDefined();
      await act(async () => {
        if (dismissal === 'panel') goalScreen.unmount();
        else screen.unmount();
      });
      receipt.resolve({ ok: true, result: { ok: true } });
      await expect(clearExecution?.result).resolves.toMatchObject({ ok: true, result: { ok: true } });
    } finally {
      receipt.resolve({ ok: true, result: { ok: true } });
      await clearExecution?.result.catch(() => {});
    }
  });

  it.each((['set', 'clear'] as const).flatMap(operation =>
    (['unmount', 'editor', 'account'] as const).map(retirement => ({ operation, retirement }))))(
    'settles a pending Goal $operation acknowledgement after $retirement retirement', async ({ operation, retirement }) => {
    featureEnabledState['agents.goals'] = true;
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'), accessLevel: 'owner',
      agentState: { capabilities: { sessionGoalSetSupported: true, sessionGoalClearSupported: true } } };
    storageState.machines['machine-1'] = { metadata: { daemonSessionGoalControlsSupported: true } };
    pendingGoalReceipt = createDeferred<unknown>();
    const receipt = pendingGoalReceipt;
    const screen = await renderSessionViewAndSettle();
    const chip = (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
      .find(candidate => candidate.controlId === 'goal');
    const renderContent = chip?.collapsedContentPopover?.renderContent;
    if (typeof renderContent !== 'function') throw new Error('Expected canonical goal content');
    const content = renderContent({ requestClose: () => {}, maxHeight: 420 });
    if (!React.isValidElement<{
      onSetGoal: (request: { objective: string }, signal?: AbortSignal) => Promise<unknown>;
      onClearGoal: (signal?: AbortSignal) => Promise<unknown>;
    }>(content)) throw new Error('Expected goal Action content');
    let settled = false;
    const editor = new AbortController();
    const pending = (operation === 'set' ? content.props.onSetGoal({ objective: 'Retire the caller' }, editor.signal) : content.props.onClearGoal(editor.signal))
      .then(result => ({ status: 'fulfilled' as const, result }), error => ({ status: 'rejected' as const, error }))
      .then(outcome => { settled = true; return outcome; });
    try {
      await vi.waitFor(() => expect(externalRpcRequests).toContainEqual(expect.objectContaining({
        method: operation === 'set' ? SESSION_RPC_METHODS.SESSION_GOAL_SET : SESSION_RPC_METHODS.SESSION_GOAL_CLEAR,
      })));
      await act(async () => {
        if (retirement === 'unmount') screen.unmount();
        else if (retirement === 'editor') editor.abort();
        else {
          const { TokenStorage } = await import('@/auth/storage/tokenStorage');
          await TokenStorage.removeCredentialsForServerUrl('https://server-route-1', { serverId: accountConnection!.serverId });
        }
      });
      if (operation === 'clear' && retirement !== 'account') {
        receipt.resolve({ ok: true, result: { ok: true } });
        await expect(pending).resolves.toEqual({ status: 'fulfilled', result: { ok: true } });
      } else {
        await vi.waitFor(() => expect(settled, 'Retirement must release the caller-owned acknowledgement wait').toBe(true));
      }
    } finally {
      receipt.resolve({ ok: true, result: { ok: true } });
      await pending;
    }
  });

  it.each(['set', 'clear'] as const)('settles a Goal %s failure inside an accepted Action envelope', async (operation) => {
    featureEnabledState['agents.goals'] = true;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      agentState: { capabilities: { sessionGoalSetSupported: true, sessionGoalClearSupported: true } },
    };
    storageState.machines['machine-1'] = { metadata: { daemonSessionGoalControlsSupported: true } };
    goalRpcFailure = { ok: false, error: 'Machine RPC timed out after 30000ms' };

    const screen = await renderSessionViewAndSettle();
    const chip = (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
      .find((candidate) => candidate.controlId === 'goal');
    const renderContent = chip?.collapsedContentPopover?.renderContent;
    if (typeof renderContent !== 'function') throw new Error('Expected canonical goal chip content');
    const requestClose = vi.fn();
    const content = renderContent({ requestClose, maxHeight: 420 });
    if (!React.isValidElement<{
      onSetGoal: (request: { objective: string }) => Promise<unknown>;
      onClearGoal: () => Promise<unknown>;
    }>(content)) throw new Error('Expected goal Action content');

    if (operation === 'clear') {
      await expect(content.props.onClearGoal()).resolves.toEqual(goalRpcFailure);
      return;
    }

    // Mount the real chip content/controller: the Action envelope must not become a pending success.
    const goalScreen = await renderScreen(content);
    act(() => goalScreen.changeTextByTestId('session-goal-objective-input', 'Ship canonical goal state'));
    await goalScreen.pressByTestIdAsync('session-goal-save-button');
    await vi.waitFor(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', goalRpcFailure?.error));
    expect(requestClose).toHaveBeenCalledOnce();
    expect(goalScreen.findAllByTestId('session-goal-pending')).toHaveLength(0);
  });

  it('supplies the canonical native-only SessionModelPicker when Providers are feature-disabled', async () => {
    const screen = await renderSessionViewAndSettle();

    expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toHaveLength(0);
    const modelContentOverride = await mountSessionModelPicker(screen);
    expect(modelContentOverride).toBeTruthy();
    expect(modelContentOverride.props.agentTargetKey).toBe('agent:happier.agent.codex/codex');
    expect(modelContentOverride.props.providerGroups).toEqual([]);
    expect(modelContentOverride.props.hiddenNativeModelKeys).toEqual(new Set());
  });

  it('projects a uniquely resolved unqualified native selection onto its advertised existing-session row', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'gpt-5.6-luna',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'openai-codex/gpt-5.6-luna',
          availableModels: [{
            id: 'openai-codex/gpt-5.6-luna',
            name: 'GPT-5.6 Luna',
            modelOptions: [{
              id: 'reasoning_effort',
              name: 'Thinking',
              type: 'select',
              currentValue: 'medium',
              options: [
                { value: 'low', name: 'Low' },
                { value: 'medium', name: 'Medium' },
              ],
            }],
          }],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();
    const picker = await mountSessionModelPicker(screen);

    expect(picker.props.selected).toEqual({
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: null,
      modelId: 'openai-codex/gpt-5.6-luna',
    });
    expect(picker.props.selectedOptionControls).toEqual([
      expect.objectContaining({ option: expect.objectContaining({ id: 'reasoning_effort' }) }),
    ]);
  });

  it.each([
    {
      label: 'Provider model',
      selection: {
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
        modelId: 'provider-model',
      },
      expectedInput: {
        sessionId: 's1',
        providerConnectionId: 'pc_work',
        modelId: 'provider-model',
      },
    },
    {
      label: 'native default',
      selection: null,
      expectedInput: {
        sessionId: 's1',
        providerConnectionId: null,
        modelId: 'default',
      },
    },
  ])('routes an existing-session $label selection through session.model.set', async ({
    selection,
    expectedInput,
  }) => {
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const modelContentOverride = await mountSessionModelPicker(screen);

    await act(async () => {
      modelContentOverride.props.onSelect(selection);
      await Promise.resolve();
    });

    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.model.set',
      { ...expectedInput, applyTiming: 'next_prompt' },
      {
        surface: 'ui',
        defaultSessionId: 's1',
        serverId: 'server-route-1',
      },
    );
    expect(homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success)).toEqual([]);
  });

  it.each([
    ['muse', 'meta/muse-spark-1.3-contributor', 'meta/muse-spark-1.2-contributor'],
    ['codex', 'gpt-6.1-luna', 'gpt-6-luna'],
  ])('checks the next model in a settled %s Session as soon as the runner arms it', async (agentId, before, after) => {
    const agentTargetKey = `agent:happier.agent.${agentId}/${agentId}`;
    const activeSelection = { agentTargetKey, providerConnectionId: null, modelId: before };
    const requestedSelection = { ...activeSelection, modelId: after };
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      latestTurnStatus: 'completed',
      latestTurnStatusObservedAt: 12,
      runtimeActivityState: 'idle',
      runtimeActivityActiveCount: 0,
      runtimeActivityObservedAt: 12,
      runtimeActivityRevision: 1,
      metadata: {
        ...metadata,
        flavor: agentId,
        modelSelectionIntentV2: { v: 2, updatedAt: 10, ref: { source: 'native', agentTargetKey, modelId: before } },
        sessionModelsV1: { v: 1, agentId, updatedAt: 11, currentModelId: before, availableModels: [
          { id: before, name: 'Previous model' },
          { id: after, name: 'Next model' },
        ] },
      },
    };
    modelTransitionReply = async request => {
      expect(request).toMatchObject({ selection: requestedSelection, applyTiming: 'next_prompt' });
      return { ok: true, status: 'armed', activeSelection, requestedSelection };
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const picker = await mountSessionModelPicker(screen);
    expect(picker.props.selected).toEqual(activeSelection);
    await act(async () => { expect(await picker.props.onSelect(requestedSelection)).toBe(true); });

    const reopened = await mountSessionModelPicker(screen);
    expect(reopened.props.selected).toEqual(requestedSelection);
    expect(reopened.props.reportedModel).toMatchObject({ ref: activeSelection });
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
  });

  it('keeps same-model native and brokered favorites distinct through the mounted palette', async () => {
    const { buildCommandPaletteCommands } = await import('@/components/appShell/commandPalette/buildCommandPaletteCommands');
    const { readSessionComposerModelFavorites } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
    const agentTargetKey = 'agent:happier.agent.muse/muse';
    const modelId = 'meta/muse-spark-1.3-contributor';
    const native = { agentTargetKey, providerConnectionId: null, modelId } as const;
    const connected = { source: 'connected_account' as const, agentTargetKey, modelId,
      endpointTemplateId: 'meta-responses',
      purpose: { consumer: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' }, purpose: 'meta-upstream' } };
    const runtimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1', machineId: 'machine-1', versionState: 'current',
    });
    const runnerProcessIdentity = { pid: runtimeState.runner.pid!, processStartTimeMs: 2_000 };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({ state: runtimeState, runnerProcessIdentity });
    settingsState.current = { ...settingsState.current, favoriteModelSelectionsV1: [
      { selection: { v: 1, updatedAt: 1, ref: native }, modelLabel: 'Native favorite' },
    ] };
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner', access: createSessionAccessFixture('owner'), metadata: {
      ...metadata, flavor: 'muse',
      modelSelectionIntentV1: { v: 1, updatedAt: 10, selection: native },
      sessionModelsV1: { v: 1, agentId: 'muse', updatedAt: 11, currentModelId: modelId,
        availableModels: [{ id: modelId, name: 'Muse Spark' }],
        activeSelectionV1: { v: 2, source: 'runtime_apply', runner: runnerProcessIdentity,
          selection: native, connectedAccountSelection: connected },
      },
    } };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const address = { sessionId: 's1', serverId: 'server-route-1' };
    const favorite = readSessionComposerModelFavorites(address).find(entry => entry.label === 'Native favorite');
    expect(favorite).toMatchObject({ current: false, requiresRestart: true });

    const picker = await mountSessionModelPicker(screen);
    expect(picker.props.selected).toEqual(connected);
    const { sessionModelSelectionKey } = await import('@/components/sessions/modelPicker/sessionModelSelectionKey');
    const brokeredKey = sessionModelSelectionKey(connected);
    const toggleFavorite = picker.props.onToggleFavorite;
    if (!toggleFavorite) throw new Error('Expected the model picker to support favorites');
    await act(async () => { toggleFavorite(connected); });
    const readSavedFavorite = () => readSessionComposerModelFavorites(address).find(entry => entry.key === brokeredKey);
    await waitForHomeGovernance(() => expect(readSavedFavorite()).toMatchObject({ current: true, requiresRestart: false }));

    modelTransitionReply = request => {
      expect(request.selection).toEqual(connected);
      return { ok: true, status: 'already_active', activeSelection: native };
    };
    const commands = buildCommandPaletteCommands({
      sessionsById: {}, activeSessionId: address.sessionId, activeSessionServerId: address.serverId,
      isDev: false, features: { executionRunsEnabled: false, voiceEnabled: false },
      nav: { push: () => {}, openNewSession: () => {}, navigateToSession: () => {} },
      actions: { execute: async () => ({ ok: true, result: {} }) }, alert: async () => {},
      sessionModelFavorites: readSessionComposerModelFavorites(address),
    });
    const favoriteCommands = commands.filter(entry => entry.id.startsWith('session.model.favorite:'));
    expect(new Set(favoriteCommands.map(entry => entry.id)).size).toBe(2);
    const command = favoriteCommands.find(entry => entry.id === `session.model.favorite:${brokeredKey}`);
    if (!command) throw new Error('Expected a palette command for the saved connected-account favorite');
    await act(async () => { await command.action(); });
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION, targetId: 's1',
      payload: expect.objectContaining({ selection: connected, applyTiming: 'next_prompt' }),
    }));
  });

  it('marks only the applied Team share current and keeps a withdrawn Team favorite in Search', async ({ onTestFinished }) => {
    const { CommandPaletteProvider } = await import('@/components/appShell/commandPalette/CommandPaletteProvider');
    const { useUniversalSearchRuntime } = await import('@/components/appShell/search/UniversalSearchRuntimeContext');
    await import('@/components/appShell/search/UniversalSearchModal');
    const { Modal } = await import('@/modal');
    const { JSDOM } = await import('jsdom');
    type SearchProps = import('@/components/appShell/search/UniversalSearchModal').UniversalSearchModalProps;
    const { readSessionComposerModelFavorites } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const modelId = 'team-model';
    const native = { agentTargetKey, providerConnectionId: null, modelId };
    const ref = { source: 'team_resource' as const, teamId: 'team-1', resourceId: 'share',
      expectedResourceRevision: 1, deliveryMode: 'brokered' as const, agentTargetKey, modelId };
    const { source: _source, ...team } = ref;
    const teamCredentialModel = { kind: 'team_credential_provider_model' as const, ...team };
    await installTeamModelSelectionHome(teamCredentialModel);
    const directory = createDeferred<void>();
    const declarations = createDeferred<ReturnType<typeof DaemonContributionRegistryProjectionDescribeResponseSchema.parse>>();
    pendingProjectionReceipt = declarations;
    const releaseDeclarations = () => declarations.resolve(
      DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
        protocolVersion: 1, projection: readyAgentInventory.projection,
      }),
    );
    onTestFinished(releaseDeclarations);
    homes.answer(canonicalDraftScope.serverId, '/v1/teams/list', { body: {
      items: [teamSummaryFixture({ id: ref.teamId, capabilities: teamCapabilitiesFixture({}) })], nextCursor: null,
    }, respondAfter: directory.promise });
    const runtimeState = buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' });
    const runner = { pid: runtimeState.runner.pid!, processStartTimeMs: 2_000 };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({ state: runtimeState, runnerProcessIdentity: runner });
    settingsState.current = { ...settingsState.current, favoriteModelSelectionsV1: [
      { selection: { v: 1, updatedAt: 1, ref: native }, modelLabel: 'Native favorite' },
      { selection: { v: 2, updatedAt: 2, ref }, modelLabel: 'Applied Team favorite' },
      { selection: { v: 2, updatedAt: 3, ref: { ...ref, resourceId: 'withdrawn-share' } }, modelLabel: 'Withdrawn Team favorite' },
    ] };
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner', access: createSessionAccessFixture('owner'), metadata: {
      ...metadata, flavor: 'codex',
      modelSelectionIntentV1: { v: 1, updatedAt: 10, selection: native },
      sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 11, currentModelId: modelId,
        availableModels: [{ id: modelId, name: 'Team model' }],
        activeSelectionV1: { v: 2, source: 'runtime_apply', runner,
          selection: native, teamCredentialModel },
      },
    } };

    const address = { sessionId: 's1', serverId: canonicalDraftScope.serverId };
    let openSearch!: () => unknown;
    function SearchOpener() {
      const search = useUniversalSearchRuntime();
      openSearch = () => search.open('Applied Team', {
        ...address, accountId: canonicalDraftScope.accountId, machineId: null, rootPath: null,
      });
      return null;
    }
    function Wrapper({ children }: React.PropsWithChildren) {
      return <InjectedAuthProvider credentials={accountConnection!.credentials}>
        <AppPaneProvider><CommandPaletteProvider><SearchOpener />{children}</CommandPaletteProvider></AppPaneProvider>
      </InjectedAuthProvider>;
    }
    // The web keyboard bridge registers on a browser Window. Keep its behavior
    // real while observing Search at the modal host's public boundary.
    // A web runtime takes Home custody under a Web Lock and reads it from the window's storage; a fresh window
    // would hide the credentials the suite already stored.
    const { installBrowserStorageLockBoundary } = await import('@/dev/testkit/harness/browserStorageLockBoundary');
    onTestFinished(installBrowserStorageLockBoundary());
    const browser = new JSDOM('', { url: 'https://server-route-1' });
    Object.defineProperty(browser.window, 'localStorage', { configurable: true, value: globalThis.localStorage });
    vi.stubGlobal('window', browser.window);
    vi.stubGlobal('document', browser.window.document);
    onTestFinished(() => { directory.resolve(); vi.unstubAllGlobals(); browser.window.close(); });
    vi.mocked(Modal.show).mockClear();
    vi.mocked(Modal.update).mockClear();
    await renderSessionViewAndSettle({ routeServerId: address.serverId, wrapper: Wrapper });
    const readFavorites = () => readSessionComposerModelFavorites(address);
    const readCurrent = () => readFavorites().find(entry => entry.label === 'Applied Team favorite');
    const readSearchCommand = () => {
      const props = (vi.mocked(Modal.update).mock.calls.at(-1)?.[1]
        ?? vi.mocked(Modal.show).mock.calls.at(-1)?.[0].props) as SearchProps | undefined;
      return props?.commands.find(entry => entry.id === `session.model.favorite:${readCurrent()?.key}`);
    };
    await act(async () => { await openSearch(); });
    await vi.waitFor(() => expect(readSearchCommand()?.subtitle).toContain('teams.directory.loading'), { timeout: 8_000 });
    await act(async () => { directory.resolve(); });
    const { getTeamCredentialResourceCatalogSnapshot } = await import('@/sync/store/teams/teamsSnapshots');
    // Generic Team discovery is Home-scoped; only an application projection carries the execution Machine.
    await waitForHomeGovernance(() => expect(getTeamCredentialResourceCatalogSnapshot(
      canonicalDraftScope, { serverId: address.serverId, teamId: ref.teamId },
    )).toMatchObject({ status: 'ready' }));
    expect(readSearchCommand()?.subtitle).toContain('teams.directory.loading');
    await act(async () => { releaseDeclarations(); });
    await vi.waitFor(() => {
      expect(readCurrent()).toMatchObject({ current: true });
      expect(readCurrent()?.unavailableReason).toBeUndefined();
    }, { timeout: 8_000 });
    await vi.waitFor(() => expect(readSearchCommand()?.subtitle).toBe(
      'commandPalette.commands.favoriteModelCurrent · commandPalette.commands.favoriteModelVia',
    ), { timeout: 8_000 });
    const favorites = readFavorites();
    expect(favorites.find(entry => entry.label === 'Native favorite')).toMatchObject({ current: false, requiresRestart: true });
    expect(favorites.find(entry => entry.label === 'Applied Team favorite')).toMatchObject({ current: true, requiresRestart: false });
    const command = readSearchCommand();
    if (!command) throw new Error('Expected a Search command for the applied Team favorite');
    await act(async () => { await command.action(); });
    expect(modalAlertSpy).toHaveBeenCalledWith('Applied Team favorite', 'commandPalette.commands.favoriteModelCurrent');
    expect(actionExecuteSpy.mock.calls.filter(([id]) => id === 'session.model.set')).toEqual([]);

    const withdrawn = favorites.find(entry => entry.label === 'Withdrawn Team favorite');
    expect(withdrawn).toMatchObject({ current: false, unavailableReason: 'teams.credentials.detail.notFound' });
    const executeOrdinaryChildAction = vi.fn();
    expect(await readCurrent()?.invokeAction?.({ executeOrdinaryChildAction }))
      .toEqual({ ok: true, result: { status: 'already_active' } });
    expect(await withdrawn?.invokeAction?.({ executeOrdinaryChildAction }))
      .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    expect(executeOrdinaryChildAction).not.toHaveBeenCalled();
  });

  it('applies the ordinary mounted Sonnet 5 / High App command', async () => {
    const { buildCommandPaletteCommands } = await import('@/components/appShell/commandPalette/buildCommandPaletteCommands');
    const { readSessionComposerModelFavorites } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
    const agentTargetKey = 'agent:happier.agent.claude/claude';
    const modelId = 'claude-sonnet-5';
    const native = { agentTargetKey, providerConnectionId: null, modelId } as const;
    settingsState.current = { ...settingsState.current, favoriteModelSelectionsV1: [
      { selection: { v: 1, updatedAt: 1, ref: native }, modelLabel: 'Sonnet 5', reasoningEffort: 'high' },
    ] };
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner', access: createSessionAccessFixture('owner'), metadata: {
      ...metadata, flavor: 'claude',
      modelSelectionIntentV1: { v: 1, updatedAt: 10, selection: native },
      sessionModelsV1: { v: 1, agentId: 'claude', updatedAt: 11, currentModelId: modelId,
        availableModels: [{ id: modelId, name: 'Sonnet 5', modelOptions: [{
          id: 'reasoning_effort', name: 'Thinking', type: 'select', currentValue: 'low',
          options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }],
        }] }],
      },
    } };

    modelTransitionReply = () => ({ ok: true, status: 'already_active', activeSelection: native });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect((await mountSessionModelPicker(screen)).props.nativeModels)
      .toEqual(expect.arrayContaining([expect.objectContaining({ value: modelId })]));
    const commands = buildCommandPaletteCommands({
      sessionsById: {}, activeSessionId: 's1', activeSessionServerId: 'server-route-1',
      isDev: false, features: { executionRunsEnabled: false, voiceEnabled: false },
      nav: { push: () => {}, openNewSession: () => {}, navigateToSession: () => {} },
      actions: { execute: async () => ({ ok: true, result: {} }) }, alert: async () => {},
      sessionModelFavorites: readSessionComposerModelFavorites({ sessionId: 's1', serverId: 'server-route-1' }),
    });
    const command = commands.find(entry => entry.id.startsWith('session.model.favorite:'));
    if (!command) throw new Error('Expected the mounted Sonnet favorite command');
    await act(async () => { await command.action(); });
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION, targetId: 's1',
      payload: expect.objectContaining({ selection: native, applyTiming: 'next_prompt' }),
    }));
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: RPC_METHODS.DAEMON_SESSION_CONFIG_OPTION_SET, targetId: 'machine-1',
      payload: { sessionId: 's1', configId: 'reasoning_effort', valueId: 'high' },
    }));
    expect(modalAlertSpy).not.toHaveBeenCalled();
  });

  describe('model card options in an existing Session', () => {
    const providerRef = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
      modelId: 'provider-model',
    };
    const installProviderBoundSession = (extraMetadata: Record<string, unknown> = {}) => {
      storageState.sessions.s1 = {
        ...storageState.sessions.s1,
        metadata: {
          ...storageState.sessions.s1.metadata,
          modelSelectionIntentV1: { v: 1, updatedAt: 11, selection: providerRef },
          ...extraMetadata,
        },
      };
    };

    it('gives the picker the Session\'s editable option intent and routes a Provider card\'s effort to the Action', async () => {
      featureEnabledState.providers = true;
      installProviderBoundSession({
        acpConfigOptionOverridesV1: { v: 1, updatedAt: 12, overrides: { reasoning_effort: { value: 'low', updatedAt: 12 } } },
      });
      const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
      const picker = await mountSessionModelPicker(screen);

      expect(picker.props.modelOptionOverrides).toEqual({ reasoning_effort: 'low' });
      actionExecuteSpy.mockImplementation(() => undefined);
      const onSelectOptionControlValue = picker.props.onSelectOptionControlValue;
      if (typeof onSelectOptionControlValue !== 'function') {
        throw new Error('Expected an editable model option control');
      }
      await act(async () => { onSelectOptionControlValue('reasoning_effort', 'medium'); });

      // The Action owner's suite proves it accepts and writes the declared value (defaultActionExecutor.planMode).
      expect(actionExecuteSpy).toHaveBeenCalledWith(SESSION_CONFIG_OPTION_SET_ACTION_ID_V1,
        { sessionId: 's1', configId: 'reasoning_effort', valueId: 'medium' }, expect.objectContaining({ surface: 'ui' }));
    });

    it('tells the picker whether a card\'s model was accepted, so a refused one drops its value', async () => {
      featureEnabledState.providers = true;
      installProviderBoundSession();
      const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
      const picker = await mountSessionModelPicker(screen);

      let accepted: unknown;
      await act(async () => { accepted = await picker.props.onSelect({ ...providerRef, modelId: 'other-provider-model' }); });
      expect(accepted).toBe(true);

      // A session with an unreadable Provider state refuses before the transition runs.
      actionExecuteSpy.mockImplementationOnce(() => { throw new Error('refused'); });
      await act(async () => { accepted = await picker.props.onSelect({ ...providerRef, modelId: 'third-provider-model' }); });
      expect(accepted).toBe(false);
      expect(modalAlertSpy).toHaveBeenCalledTimes(1);
    });

    it('offers no options to a viewer who may only change the model', async () => {
      featureEnabledState.providers = true;
      installProviderBoundSession();
      storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'view', access: createSessionAccessFixture('view') };
      const screen = await renderSessionViewAndSettle({
        routeServerId: 'server-route-1',
        presentation: { kind: 'embedded', composer: 'auto', modelPicker: true, modelSelectionGranted: true },
      });
      const picker = await mountSessionModelPicker(screen);

      expect(picker.props.modelOptionOverrides).toBeUndefined();
    });
  });

  it('admits an embed\'s granted model change without Send in a controls-only composer', async () => {
    // Send off, Change model on: the credential grants `session.model.set` on its own, so the
    // model control is reachable and its mutation is admitted without text submission.
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      accessLevel: 'view',
      access: createSessionAccessFixture('view'),
    };
    const screen = await renderSessionViewAndSettle({
      routeServerId: 'server-route-1',
      presentation: { kind: 'embedded', composer: 'auto', modelPicker: true, modelSelectionGranted: true },
    });
    const agentInput = findAgentInput(screen);
    expect(agentInput.props.inputPresentation).toBe('controlsOnly');
    const modelPicker = await mountSessionModelPicker(screen);

    await act(async () => {
      modelPicker.props.onSelect(null);
      await Promise.resolve();
    });

    expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.model.set',
      { sessionId: 's1', providerConnectionId: null, modelId: 'default', applyTiming: 'next_prompt' },
      { surface: 'ui', defaultSessionId: 's1', serverId: 'server-route-1' },
    );
  });

  it('keeps an embed without Send or a model grant composer-free', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      accessLevel: 'view',
      access: createSessionAccessFixture('view'),
    };
    const screen = await renderSessionViewAndSettle({
      routeServerId: 'server-route-1',
      // The picker alone (a host choice) is not authority to change the model.
      presentation: { kind: 'embedded', composer: 'auto', modelPicker: true },
    });

    expect(findAgentInput(screen)).toBeNull();
  });

  it.each(['personal_allowed', 'team_visibility_required'] as const)('applies a chosen Team model at once and sends the visibility it requires (%s)', async sessionUsePolicy => {
    const teamCredentialModel = {
      kind: 'team_credential_provider_model' as const,
      teamId: 'team-1',
      resourceId: 'resource-1',
      expectedResourceRevision: 7,
      deliveryMode: 'brokered' as const,
      agentTargetKey: 'agent:happier.agent.codex/codex',
      modelId: 'team-model',
    };
    await installTeamModelSelectionHome(teamCredentialModel, sessionUsePolicy);
    const { kind: _kind, ...savedRef } = teamCredentialModel;
    settingsState.current = { ...settingsState.current, favoriteModelSelectionsV1: [
      { selection: { v: 2, updatedAt: 1, ref: { source: 'team_resource', ...savedRef } }, modelLabel: 'Team favorite' },
    ] };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const modelContentOverride = await mountTeamModelPicker(screen, teamCredentialModel);
    // Search applies the same favourite, so its row says the same before it is chosen.
    const { readSessionComposerModelFavorites } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
    expect(readSessionComposerModelFavorites({ sessionId: 's1', serverId: 'server-route-1' })[0]?.consequence)
      .toBe(sessionUsePolicy === 'team_visibility_required' ? 'teams.credentials.usePolicy.visibilityNote' : undefined);

    await act(async () => {
      const onSelect = modelContentOverride.props.onSelectTeamCredentialModel;
      expect(onSelect).toEqual(expect.any(Function));
      if (!onSelect) throw new Error('Team resource selection callback is unavailable');
      onSelect(teamCredentialModel);
      await Promise.resolve();
    });

    await waitForHomeGovernance(() => expect(actionExecuteSpy).toHaveBeenCalledWith(
      'session.model.set',
      { sessionId: 's1', teamCredentialModel,
        ...(sessionUsePolicy === 'team_visibility_required' ? { teamVisibilityGrantConsent: { teamId: 'team-1' } } : {}) },
      { surface: 'ui', defaultSessionId: 's1', serverId: 'server-route-1' },
    ));
    expect(modalConfirmSpy).not.toHaveBeenCalled();
    expect(homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success)).toEqual([]);
  });

  it('arms a Team resource selection the Home committed', async () => {
    const teamCredentialModel = {
      kind: 'team_credential_provider_model' as const,
      teamId: 'team-1',
      resourceId: 'resource-1',
      expectedResourceRevision: 7,
      deliveryMode: 'brokered' as const,
      agentTargetKey: 'agent:happier.agent.codex/codex',
      modelId: 'team-model',
    };
    await installTeamModelSelectionHome(teamCredentialModel);

    const runtimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1', machineId: 'machine-1', versionState: 'current',
    });
    const runnerProcessIdentity = { pid: runtimeState.runner.pid!, processStartTimeMs: 2_000 };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({ state: runtimeState, runnerProcessIdentity });
    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner', access: createSessionAccessFixture('owner') };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    // Existing Team bindings require an owner tuple. Use its real migration,
    // rather than simulating a committed selection inside the Action.
    await act(async () => {
      await sync.migrateSessionMetadataOwnerLayout('s1', { serverId: canonicalDraftScope.serverId });
    });
    const modelContentOverride = await mountTeamModelPicker(screen, teamCredentialModel);
    let accepted: unknown;
    await act(async () => {
      const onSelect = modelContentOverride.props.onSelectTeamCredentialModel;
      expect(onSelect).toEqual(expect.any(Function));
      if (!onSelect) throw new Error('Team resource selection callback is unavailable');
      accepted = await onSelect(teamCredentialModel);
    });
    await settleDirectSessionView();
    expect(accepted).toBe(true);

    await waitForHomeGovernance(() => expect(homes.requests.some(({ input }) =>
      SessionTeamCredentialBindingMetadataPatchV1Schema.safeParse(input).success)).toBe(true));
    const committed = homes.requests.map(({ input }) => SessionTeamCredentialBindingMetadataPatchV1Schema.safeParse(input))
      .find((result) => result.success)?.data;
    expect(committed).toMatchObject({
      mode: 'owner_team_credential_binding', operation: 'session.model.set',
      teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, teamId: 'team-1',
        resourceId: 'resource-1', expectedResourceRevision: 7, deliveryMode: 'brokered' }],
      ownerMetadata: { t: 'plain', v: { runtime: { modelSelectionIntentV2: {
        v: 2, ref: { source: 'team_resource', teamId: 'team-1', resourceId: 'resource-1', modelId: 'team-model' },
      } } } },
    });
    // The committed selection awaits the next message through the single arm.
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
    expect(modalAlertSpy).not.toHaveBeenCalled();

    // Another device applies the committed Team intent. Publish its runtime
    // facts through the real store while retaining the committed owner tuple.
    const current = storage.getState().sessions.s1;
    const metadata = readSessionOwnerMetadataView(current);
    if (!metadata) throw new Error('Expected committed owner metadata');
    expect(metadata).toMatchObject({ modelSelectionIntentV2: {
      ref: { source: 'team_resource', modelId: 'team-model' },
    } });
    const applied = createSessionFixture({
      ...current,
      metadataVersion: current.metadataVersion + 1,
      ownerMetadataView: {
        ...metadata,
        sessionModelsV1: {
          v: 1, agentId: 'codex', updatedAt: Date.now(), currentModelId: teamCredentialModel.modelId,
          availableModels: [{ id: teamCredentialModel.modelId, name: 'Team model' }],
          activeSelectionV1: {
            v: 2, source: 'runtime_apply', runner: runnerProcessIdentity,
            selection: { agentTargetKey: teamCredentialModel.agentTargetKey,
              providerConnectionId: null, modelId: teamCredentialModel.modelId },
            teamCredentialModel,
          },
        },
      },
    });
    await act(async () => {
      storage.getState().applySessions([applied]);
    });
    await settleDirectSessionView();

    expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)?.sessionModelsV1?.activeSelectionV1)
      .toMatchObject({ v: 2, teamCredentialModel, runner: runnerProcessIdentity });
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('reports a Team resource selection the Home never committed as its own refusal', async () => {
    const teamCredentialModel = {
      kind: 'team_credential_provider_model' as const,
      teamId: 'team-1',
      resourceId: 'resource-1',
      expectedResourceRevision: 7,
      deliveryMode: 'brokered' as const,
      agentTargetKey: 'agent:happier.agent.codex/codex',
      modelId: 'team-model',
    };
    await installTeamModelSelectionHome(teamCredentialModel);

    storageState.sessions.s1 = { ...storageState.sessions.s1, accessLevel: 'owner', access: createSessionAccessFixture('owner') };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await act(async () => {
      await sync.migrateSessionMetadataOwnerLayout('s1', { serverId: canonicalDraftScope.serverId });
      // The projected inactive read loses to activation at the real Home boundary.
      storage.getState().applySessions([{ ...storage.getState().sessions.s1, active: false }]);
    });
    homes.answer(canonicalDraftScope.serverId, 'PATCH /v2/sessions/s1', { select: (input) => {
      const patch = SessionTeamCredentialBindingMetadataPatchV1Schema.parse(input);
      expect(patch.sessionExpectation).toEqual({ kind: 'inactive_model_intent' });
      return { status: 409, body: { code: 'session_active' } };
    } });
    const modelContentOverride = await mountTeamModelPicker(screen, teamCredentialModel);
    let accepted: unknown;
    await act(async () => {
      const onSelect = modelContentOverride.props.onSelectTeamCredentialModel;
      expect(onSelect).toEqual(expect.any(Function));
      if (!onSelect) throw new Error('Team resource selection callback is unavailable');
      accepted = await onSelect(teamCredentialModel);
    });
    await settleDirectSessionView();
    expect(accepted).toBe(false);

    // Nothing was saved, so there is nothing to restart into.
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
    expect(findProviderBindingLine(screen)).toBeNull();
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith(
      'common.error',
      'teams.credentials.selection.activeTransitionUnsupported',
    ));
  });

  it.each(['brokered', 'direct'] as const)(
    'preserves the exact %s route when restoring an existing-session Team model proposal',
    async (deliveryMode) => {
      const state = (await import('@/sync/domains/state/storage')).storage.getState();
      const session = state.sessions.s1 as any;
      storageState.sessions.s1 = {
        ...session,
        metadata: {
          ...session.metadata,
          modelSelectionIntentV2: {
            v: 2,
            updatedAt: 11,
            ref: {
              source: 'team_resource',
              teamId: 'team-1',
              resourceId: 'resource-1',
              expectedResourceRevision: 7,
              deliveryMode,
              agentTargetKey: 'agent:happier.agent.codex/codex',
              modelId: 'team-model',
            },
          },
        },
      };

      const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });

      expect((await mountSessionModelPicker(screen)).props.selectedTeamCredentialModel).toEqual({
        kind: 'team_credential_provider_model',
        teamId: 'team-1',
        resourceId: 'resource-1',
        expectedResourceRevision: 7,
        deliveryMode,
        agentTargetKey: 'agent:happier.agent.codex/codex',
        modelId: 'team-model',
      });
    },
  );

  it('lists the Team model a Session runs on only under its Team', async () => {
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const modelId = 'team-model';
    const native = { agentTargetKey, providerConnectionId: null, modelId };
    const team = { teamId: 'team-1', resourceId: 'resource-1', expectedResourceRevision: 7,
      deliveryMode: 'brokered' as const, agentTargetKey, modelId };
    const runtimeState = buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' });
    const runner = { pid: runtimeState.runner.pid!, processStartTimeMs: 2_000 };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({ state: runtimeState, runnerProcessIdentity: runner });
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: true, metadata: { ...metadata, flavor: 'codex',
      modelSelectionIntentV1: { v: 1, updatedAt: 10, selection: native },
      modelSelectionIntentV2: { v: 2, updatedAt: 10, ref: { source: 'team_resource', ...team } },
      sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 11, currentModelId: modelId, availableModels: [{ id: 'own-model', name: 'Own model' }],
        activeSelectionV1: { v: 2, source: 'runtime_apply', runner, selection: native,
          teamCredentialModel: { kind: 'team_credential_provider_model', ...team } },
      },
    } };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const picker = await mountSessionModelPicker(screen);

    expect(picker.props.selectedTeamCredentialModel).toMatchObject({ resourceId: 'resource-1', modelId });
    const nativeIds = (picker.props.nativeModels as readonly { value: string }[]).map((model) => model.value);
    expect(nativeIds).toContain('own-model');
    expect(nativeIds).not.toContain(modelId);
  });

  it('restores the arm after remount from the durable V2 Team model intent', async () => {
    const state = (await import('@/sync/domains/state/storage')).storage.getState();
    const session = state.sessions.s1;
    if (!session) throw new Error('expected session fixture');
    storageState.sessions.s1 = {
      ...session,
      active: true,
      metadata: {
        ...session.metadata,
        modelSelectionIntentV2: {
          v: 2,
          updatedAt: Date.now(),
          ref: {
            source: 'team_resource',
            teamId: 'team-1',
            resourceId: 'resource-1',
            expectedResourceRevision: 7,
            deliveryMode: 'brokered',
            agentTargetKey: 'agent:happier.agent.codex/codex',
            modelId: 'team-model',
          },
        },
      },
    };

    const firstScreen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findAgentInput(firstScreen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(firstScreen)).toBeNull();
    await firstScreen.unmount();

    const remountedScreen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findAgentInput(remountedScreen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(remountedScreen)).toBeNull();
    expect(
      (await mountSessionModelPicker(remountedScreen)).props.selectedTeamCredentialModel,
    ).toEqual({
      kind: 'team_credential_provider_model',
      teamId: 'team-1',
      resourceId: 'resource-1',
      expectedResourceRevision: 7,
      deliveryMode: 'brokered',
      agentTargetKey: 'agent:happier.agent.codex/codex',
      modelId: 'team-model',
    });
  });

  it('leaves active and proposed model facts unchanged when the transition owner is unavailable', async () => {
    modelTransitionReply = () => { throw new Error('Model transition owner unavailable'); };
    const screen = await renderSessionViewAndSettle();
    const modelContentOverride = await mountSessionModelPicker(screen);
    const modelModeBeforeSelection = storage.getState().sessions.s1.modelMode;

    await act(async () => {
      modelContentOverride.props.onSelect({
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
        modelId: 'provider-model',
      });
      await Promise.resolve();
    });

    expect(actionExecuteSpy.mock.calls.filter(([actionId]) => actionId === 'session.model.set')).toHaveLength(1);
    expect(storage.getState().sessions.s1.modelMode).toBe(modelModeBeforeSelection);
    expect(storageState.sessions.s1.metadata).not.toHaveProperty('modelSelectionIntentV1');
    expect(homes.requests.filter(({ input }) => SessionMetadataTuplePatchV1Schema.safeParse(input).success)).toEqual([]);
  });

  it('keeps a native model owner refusal inline without covering the composer or changing its draft', async () => {
    modelTransitionReply = request => SessionModelTransitionResultV1Schema.parse({
      ok: false, status: 'owner_unavailable', activeSelection: null,
      requestedSelection: request.selection, reason: 'native_owner_unavailable',
    });
    // The Session owner's model refusal is a persisted running Session's; a direct external Session passes takeover first.
    const { directSessionV1: _direct, ...persistedMetadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata: persistedMetadata };
    const screen = await renderSessionViewAndSettle();
    await act(async () => { findAgentInput(screen).props.onChangeText('Keep this draft'); });
    const picker = await mountSessionModelPicker(screen);
    await act(async () => {
      picker.props.onSelect({ agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: null, modelId: 'default' });
    });
    await waitForHomeGovernance(() => expect(modalAlertSpy.mock.calls.length > 0
      || findAgentInput(screen).props.connectionStatus?.text.startsWith('session.providerBinding.modelChangeUnavailableTitle')).toBe(true));
    const cause = 'modelTransitionFailure.cause.owner_unavailable';
    expect(findAgentInput(screen).props.connectionStatus).toMatchObject({
      text: expect.stringContaining(cause),
      wrapText: true,
      isPulsing: false,
      action: expect.objectContaining({ onPress: expect.any(Function) }),
    });
    // The open picker covers the status line, so it says the refusal too.
    expect((await mountSessionModelPicker(screen)).props.notes).toEqual([expect.stringContaining(cause)]);
    expect(modalAlertSpy).not.toHaveBeenCalled();
    expect(readComposerText(findAgentInput(screen))).toBe('Keep this draft');
    expect(storageState.sessions.s1.metadata).not.toHaveProperty('modelSelectionIntentV1');
    modelTransitionReply = request => SessionModelTransitionResultV1Schema.parse({
      ok: true, status: 'already_active', activeSelection: request.selection,
    });
    const retryPicker = await mountSessionModelPicker(screen);
    await act(async () => {
      retryPicker.props.onSelect({ agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: null, modelId: 'default' });
    });
    await waitForHomeGovernance(() => expect(findAgentInput(screen).props.connectionStatus?.text ?? '')
      .not.toContain('session.providerBinding.modelChangeUnavailableTitle'));
    expect((await mountSessionModelPicker(screen)).props.notes ?? []).toEqual([]);
    expect(readComposerText(findAgentInput(screen))).toBe('Keep this draft');
    expect(modalAlertSpy).not.toHaveBeenCalled();
  });

  describe('while the computer has not answered the model choice yet', () => {
    const agentTargetKey = 'agent:happier.agent.muse/muse';
    const before = { agentTargetKey, providerConnectionId: null, modelId: 'meta/muse-spark-1.3-contributor' };
    const chosen = { ...before, modelId: 'meta/muse-spark-1.2-contributor' };
    const noAnswer = () => SessionModelTransitionResultV1Schema.parse({ ok: false, status: 'owner_unavailable',
      activeSelection: null, requestedSelection: chosen, reason: 'rpc_timeout' });

    async function chooseWithoutAnswer(ref: Parameters<React.ComponentProps<typeof SessionModelPicker>['onSelect']>[0]) {
      const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
      storageState.sessions.s1 = { ...storageState.sessions.s1,
        latestTurnStatus: 'completed', latestTurnStatusObservedAt: 12,
        runtimeActivityState: 'idle', runtimeActivityActiveCount: 0, runtimeActivityObservedAt: 12, runtimeActivityRevision: 1,
        metadata: { ...metadata, flavor: 'muse',
          modelSelectionIntentV2: { v: 2, updatedAt: 10, ref: { source: 'native', agentTargetKey, modelId: before.modelId } },
          sessionModelsV1: { v: 1, agentId: 'muse', updatedAt: 11, currentModelId: before.modelId, availableModels: [
            { id: before.modelId, name: 'Previous model' }, { id: chosen.modelId, name: 'Next model' },
          ] } },
      };
      await seatMachineSendRelay();
      const answer = createDeferred<SessionModelTransitionResultV1>();
      modelTransitionReply = () => answer.promise;
      const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId });
      const picker = await mountSessionModelPicker(screen);
      let settled: unknown;
      await act(async () => { void Promise.resolve(picker.props.onSelect(ref)).then((value: unknown) => { settled = value; }); });
      await settleDirectSessionView();
      return { screen, answer: async (result: SessionModelTransitionResultV1) => {
        await act(async () => { answer.resolve(result); });
        await waitForHomeGovernance(() => expect(settled).toBeDefined());
        await settleDirectSessionView();
      } };
    }
    const sentMeta = () => (syncSubmitMessageSpy.mock.calls.at(-1)?.[0] as
      { message: { v: { meta: Record<string, unknown> } } }).message.v.meta;
    const send = async (screen: Awaited<ReturnType<typeof renderSessionView>>, text: string) => {
      await act(async () => { findAgentInput(screen).props.onChangeText(text); });
      await act(async () => { await findAgentInput(screen).props.onSend(); });
    };

    it('shows the choice at once and sends the next message with it, also when no answer comes', async () => {
      const { screen, answer } = await chooseWithoutAnswer(chosen);
      expect((await mountSessionModelPicker(screen)).props.selected).toEqual(chosen);
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();

      await send(screen, 'answer with the new model');
      expect(sentMeta()).toMatchObject({ model: chosen.modelId, modelSelectionV1: { v: 2, ref: { source: 'native', modelId: chosen.modelId } } });

      await answer(noAnswer());
      // The message already carries the choice, so nothing says that it was not changed.
      expect((await mountSessionModelPicker(screen)).props.notes ?? []).toEqual([]);
      expect((await mountSessionModelPicker(screen)).props.selected).toEqual(chosen);
      await send(screen, 'and the one after it');
      expect(sentMeta()).toMatchObject({ modelSelectionV1: { v: 2, ref: { source: 'native', modelId: chosen.modelId } } });
    });

    it('takes the choice back and says so when no answer comes and nothing was sent with it', async () => {
      const { screen, answer } = await chooseWithoutAnswer(chosen);
      await answer(noAnswer());
      const picker = await mountSessionModelPicker(screen);
      expect(picker.props.selected).toEqual(before);
      expect(picker.props.notes).toEqual([expect.stringContaining('modelTransitionFailure.cause.owner_unavailable')]);
    });

    it('drops the choice at once when the person takes it back', async () => {
      const { screen, answer } = await chooseWithoutAnswer(chosen);
      await act(async () => { findAgentInput(screen).props.onUnarmRoute(); });
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
      await send(screen, 'stay on the old model');
      expect(sentMeta()).toMatchObject({ modelSelectionV1: { ref: { modelId: before.modelId } } });
      await answer(SessionModelTransitionResultV1Schema.parse({ ok: true, status: 'armed', activeSelection: before, requestedSelection: chosen }));
      expect((await mountSessionModelPicker(screen)).props.selected).toEqual(before);
    });

    describe.each([
      ['Automatic', { ...before, modelId: 'default' }],
      ['another source', { ...before, providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'), modelId: 'gpt-5.6-luna' }],
    ] as const)('with a personal model choice: %s', (_name, ref) => {
      const expectedRef = ref.providerConnectionId === null
        ? { source: 'native', agentTargetKey: ref.agentTargetKey, modelId: ref.modelId }
        : { source: 'account_provider_connection', ...ref };

      it('sends the chosen model with the message while the computer has not answered', async () => {
        featureEnabledState.providers = true;
        const { screen, answer } = await chooseWithoutAnswer(ref);
        await send(screen, 'only for the new model');
        expect(syncSubmitMessageSpy).toHaveBeenCalledTimes(1);
        expect(sentMeta()).toMatchObject({ modelSelectionV1: { v: 2, ref: expectedRef } });
        expect(sentMeta()).not.toHaveProperty('model');
        expect(readComposerText(findAgentInput(screen))).toBe('');
        await answer(noAnswer());
        expect((await mountSessionModelPicker(screen)).props.notes ?? []).toEqual([]);
      });

      it('sends to the new model before the page has heard that the Session saved it', async () => {
        featureEnabledState.providers = true;
        const { screen, answer } = await chooseWithoutAnswer(ref);
        await answer(SessionModelTransitionResultV1Schema.parse({ ok: true, status: 'armed', activeSelection: before, requestedSelection: ref }));
        await send(screen, 'right after the answer');
        expect(sentMeta()).toMatchObject({ modelSelectionV1: { v: 2, ref: expectedRef } });
        expect(sentMeta()).not.toHaveProperty('model');
      });

      it.each(['Home', 'device outbox'] as const)('queues the chosen model in %s when the computer is unavailable', async destination => {
        featureEnabledState.providers = true;
        settingByKeyState.current.sessionMessageSendMode = 'server_pending';
        storageState.sessions.s1.metadata.version = '0.3.0';
        storageState.machines['machine-1'] = createMachineFixture({ id: 'machine-1', active: false, activeAt: 1 });
        const { screen, answer } = await chooseWithoutAnswer(ref);
        const { PENDING_INPUT_PROTOCOL_VERSION_V5 } = await import('@happier-dev/protocol/clientCompatibility/primitives');
        const features = createRootLayoutFeaturesResponse();
        features.capabilities.session.pendingInput = { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V5 };
        homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
        homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
        const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
        const { createSessionPendingHttpBoundary } = await import('@/dev/testkit/harness/sessionPendingHttpBoundary');
        const pending = createSessionPendingHttpBoundary('s1');
        homes.answer(canonicalDraftScope.serverId, 'POST /v2/sessions/s1/pending', destination === 'device outbox'
          ? { dispatchThenFail: true }
          : { select: async (_input, request) => {
            const response = pending.handle(request.url, request.init);
            if (!response) throw new Error('Expected the Session Pending enqueue request');
            return { body: await response.json() };
          } });

        await answer(noAnswer());
        expect((await mountSessionModelPicker(screen)).props.selected).toEqual(ref);
        await send(screen, 'wait for the computer with the chosen model');

        const submission = actionExecutions.find(request => request.actionId === 'session.message.send');
        await expect(submission?.result).resolves.toMatchObject({ ok: true });
        const { loadPendingOutboxForSession } = await import('@/sync/domains/state/pendingOutboxPersistence');
        const outbox = await loadPendingOutboxForSession('s1', canonicalDraftScope);
        const queues = destination === 'device outbox'
          ? outbox.map(row => JSON.parse(row.request.body))
          : [...pending.enqueued.values()];
        expect(queues).toMatchObject([{ content: { t: 'plain', v: {
          content: { text: 'wait for the computer with the chosen model' },
          meta: { modelSelectionV1: { v: 2, ref: expectedRef } },
        } } }]);
        expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
        expect(readComposerText(findAgentInput(screen))).toBe('');
      });

      it.each(['before', 'after'] as const)('sends to the old model once the choice is taken back, with the computer answering %s Send', async answered => {
        featureEnabledState.providers = true;
        const { screen, answer } = await chooseWithoutAnswer(ref);
        await act(async () => { findAgentInput(screen).props.onUnarmRoute(); });
        await settleDirectSessionView();
        expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
        const late = () => answer(SessionModelTransitionResultV1Schema.parse({ ok: true, status: 'armed', activeSelection: before, requestedSelection: ref }));
        if (answered === 'before') await late();
        await send(screen, 'stay on the old model');
        await settleDirectSessionView();
        expect(syncSubmitMessageSpy).toHaveBeenCalledTimes(1);
        expect(sentMeta()).toMatchObject({ modelSelectionV1: { ref: { modelId: before.modelId } } });
        if (answered === 'after') await late();
        expect(syncSubmitMessageSpy).toHaveBeenCalledTimes(1);
        expect(findAgentInput(screen).props).toMatchObject({ isSending: false });
        expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
        expect(readComposerText(findAgentInput(screen))).toBe('');
      });
    });
  });

  it('keeps an unarm owner refusal inline without dispatching or losing the draft', async () => {
    requireModelRestartAtSocketBoundary();
    featureEnabledState.providers = true;
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      latestTurnStatus: 'completed', latestTurnStatusObservedAt: 18,
      runtimeActivityState: 'idle', runtimeActivityActiveCount: 0,
      runtimeActivityObservedAt: 18, runtimeActivityRevision: 1,
    };
    const requestedSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
      modelId: 'gpt-5.6-luna',
    };
    modelTransitionReply = request => SessionModelTransitionResultV1Schema.parse({
      ok: false,
      status: 'restart_required',
      activeSelection: { agentTargetKey: requestedSelection.agentTargetKey, providerConnectionId: null, modelId: 'default' },
      requestedSelection: request.selection,
      reason: 'native_owner_unavailable',
    });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const picker = await mountSessionModelPicker(screen);
    await act(async () => { await picker.props.onSelect(requestedSelection); });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    await act(async () => { findAgentInput(screen).props.onChangeText('Continue on this route'); });
    modelUnarmReply = SessionModelTransitionResultV1Schema.parse({
      ok: false, status: 'owner_unavailable', activeSelection: null, requestedSelection,
      reason: 'publisher_authority_unavailable',
    });
    await act(async () => { findAgentInput(screen).props.onUnarmRoute(); });
    const execution = actionExecutions.find(entry => entry.actionId === 'session.model.unarm');
    await expect(execution?.result).resolves.toMatchObject({ ok: false, errorCode: 'owner_unavailable' });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.connectionStatus).toMatchObject({
      text: expect.stringContaining('modelTransitionFailure.cause.owner_unavailable'),
      isPulsing: false,
      action: expect.objectContaining({ onPress: expect.any(Function) }),
    });
    expect(readComposerText(findAgentInput(screen))).toBe('Continue on this route');
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(restartProviderBindingSessionRunnerSpy).not.toHaveBeenCalled();
    expect(modalAlertSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['restart_required', false, false],
    ['restart_required', true, false],
    ['armed', true, false],
    ['armed', true, true],
    ['reconciliation_required', false, false],
    ['reconciliation_required', false, false, true],
    ['reconciliation_required', false, false, false],
    ['restart_required', false, true],
  ] as const)('presents %s (empty Continue: %s, Connected Account: %s, retryable: %s)', async (status, emptyContinue, connectedAccount, retryable?: boolean) => {
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      latestTurnStatus: 'completed',
      latestTurnStatusObservedAt: 18,
      runtimeActivityState: 'idle',
      runtimeActivityActiveCount: 0,
      runtimeActivityObservedAt: 18,
      runtimeActivityRevision: 1,
      metadata: {
        ...metadata,
        // This older durable echo must not consume the new local ACK marker.
        modelSelectionIntentV2: {
          v: 2, updatedAt: 17,
          ref: { source: 'native', agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'default' },
        },
      },
    };
    featureEnabledState.providers = true;
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const requestedSelection = {
      agentTargetKey,
      providerConnectionId: connectedAccount ? null : ProviderConnectionIdSchema.parse('pc_work'),
      modelId: 'gpt-5.6-luna',
    };
    const purpose = { consumer: { pluginId: 'acme.gateway', localId: 'gateway' }, purpose: 'inference' };
    const service = { pluginId: 'acme.gateway', localId: 'accounts' };
    const connectedRef = { source: 'connected_account' as const, purpose, endpointTemplateId: 'api', agentTargetKey,
      modelId: requestedSelection.modelId };
    if (connectedAccount) storageState.sessions.s1.metadata.connectedServices = { v: 2, bindingsByServiceId: {
      'acme.gateway/accounts': { source: 'connected', selection: 'profile', profileId: 'fixture-account' },
    } };
    const transitions: Extract<SessionModelTransitionRequestV1, { selection: unknown }>[] = [];
    modelTransitionReply = async (request) => {
      transitions.push(request);
      const transitionStatus = status;
      return SessionModelTransitionResultV1Schema.parse({ ok: transitionStatus === 'armed', ...{
          status: transitionStatus,
          activeSelection: transitionStatus === 'reconciliation_required'
            ? retryable === false ? requestedSelection : null
            : {
                agentTargetKey: 'agent:happier.agent.codex/codex',
                providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
                modelId: 'gpt-6-luna',
              },
          requestedSelection,
          ...(retryable === undefined ? {} : { failureCause: {
            phase: 'turn_start', failureReason: 'unknown', retryable, httpStatus: retryable ? 503 : 403,
          } }),
        } });
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: {
        v: 1,
        sessionId: 's1',
        machineId: 'machine-1',
        observedAtMs: 1,
        runner: {
          pid: 123,
          runtimeId: 'version:cli-current',
          processCommandHash: 'hash-current',
          entrypointVersion: 'cli-current',
          entrypointSource: 'process_command',
          startedBy: 'daemon',
          startingMode: 'remote',
        },
        daemon: {
          currentEntrypointVersion: 'version:cli-current',
          currentEntrypointSource: 'launch_spec',
        },
        versionState: 'current',
        statusSource: 'daemon_tracking',
        plannedRestart: {
          supported: true,
          eligible: true,
        },
      },
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
    });

    if (connectedAccount) {
      const originalConnection = ProviderConnectionIdSchema.parse('pc_original');
      storageState.sessions.s1.metadata.modelSelectionIntentV2 = { v: 2, updatedAt: 17, ref: {
        source: 'account_provider_connection', agentTargetKey, providerConnectionId: originalConnection, modelId: 'original-model',
      } };
      storageState.sessions.s1.metadata.providerBindingV1 = {
        v: 1, connectionId: originalConnection, contributionKey: null, connectionRevision: 1,
        protocol: 'openai-responses', materialization: 'engineConfig',
        compatibilityFingerprint: 'compatibility:v1:original', bindingSecurityFingerprint: 'binding-security:v1:original',
        displaySnapshot: { providerName: 'Gateway', connectionName: 'Original', connectionRole: 'named',
          connectionDisplayNameMode: 'custom' },
      };
      providerBindingStatusReply = { status: 'changed', nextBindingSecurityFingerprint: 'binding-security:v1:rotated' };
    }
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    if (connectedAccount) {
      await waitForHomeGovernance(() => expect(externalRpcRequests.some(request => request.method === 'daemon.providers.binding.status')).toBe(true));
      await settleDirectSessionView();
    }
    const modelContentOverride = await mountSessionModelPicker(screen);
    const connectedAccountBinding = {
      purpose, target: { kind: 'account' as const, account: { service, accountId: 'fixture-account' } },
    };
    await act(async () => {
      await modelContentOverride.props.onSelect(connectedAccount ? connectedRef : requestedSelection,
        connectedAccount ? connectedAccountBinding : undefined);
    });
    await settleDirectSessionView();

    if (connectedAccount) {
      expect(transitions).toEqual([expect.objectContaining({
        selection: connectedRef, connectedAccountBinding, applyTiming: 'next_prompt',
      })]);
      if (status === 'armed') {
        expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
        await act(async () => {
          const current = storage.getState().sessions.s1;
          if (!current.metadata) throw new Error('Expected fixture Session metadata');
          storage.getState().applySessions([{ ...current, metadata: { ...current.metadata,
            modelSelectionIntentV2: { v: 2, updatedAt: 19, ref: connectedRef },
          } }]);
        });
        await settleDirectSessionView();
        expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
        modelUnarmReply = SessionModelTransitionResultV1Schema.parse({
          ok: true, status: 'applied', activeSelection: {
            agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse('pc_original'), modelId: 'original-model',
          },
        });
        await act(async () => { await findAgentInput(screen).props.onUnarmRoute(); });
        const unarmExecution = actionExecutions.find(entry => entry.actionId === 'session.model.unarm');
        await expect(unarmExecution?.result).resolves.toMatchObject({ ok: true });
        await act(async () => {
          const current = storage.getState().sessions.s1;
          if (!current.metadata) throw new Error('Expected fixture Session metadata');
          storage.getState().applySessions([{ ...current, metadata: { ...current.metadata,
            modelSelectionIntentV2: { v: 2, updatedAt: 20, ref: {
              source: 'account_provider_connection', agentTargetKey,
              providerConnectionId: ProviderConnectionIdSchema.parse('pc_original'), modelId: 'original-model',
            } },
          } }]);
        });
        await settleDirectSessionView();
        expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
        expect(actionExecuteSpy).toHaveBeenCalledWith('session.model.unarm', expect.objectContaining({ sessionId: 's1' }),
          expect.objectContaining({ surface: 'ui' }));
        return;
      }
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
      const recovery = findAgentInput(screen).props.connectionStatus?.action;
      expect(recovery).toMatchObject({ label: expect.stringMatching(/restart/i), onPress: expect.any(Function) });
      expect(actionExecuteSpy.mock.calls.some(([id]) => id === 'session.runtime.refresh')).toBe(false);
      await act(async () => { await recovery.onPress(); });
      expect(transitions).toHaveLength(1);
      expect(actionExecuteSpy).toHaveBeenCalledWith('session.runtime.refresh', expect.objectContaining({
        sessionId: 's1', machineId: 'machine-1', mode: 'force_current_cli',
        connectedAccountModel: { modelRef: connectedRef, binding: connectedAccountBinding },
      }), expect.objectContaining({ surface: 'ui' }));
      expect(actionExecuteSpy.mock.calls.some(([id]) => id === 'session.message.send')).toBe(false);
      return;
    }

    if (retryable === false) {
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
      expect((await mountSessionModelPicker(screen)).props.reportedModel).toMatchObject({
        ref: requestedSelection, status: 'running',
      });
      const recovery = findAgentInput(screen).props.connectionStatus?.action;
      expect(recovery).toMatchObject({ label: expect.stringMatching(/restart/i), onPress: expect.any(Function) });
      await act(async () => { await recovery.onPress(); });
      expect(transitions).toHaveLength(1);
      expect(actionExecuteSpy).toHaveBeenCalledWith('session.runtime.refresh', expect.objectContaining({
        sessionId: 's1', machineId: 'machine-1', mode: 'force_current_cli',
      }), expect.objectContaining({ surface: 'ui' }));
      expect(actionExecuteSpy.mock.calls.some(([actionId]) => actionId === 'session.message.send')).toBe(false);
      return;
    }
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
    if (!emptyContinue) await act(async () => { findAgentInput(screen).props.onChangeText('Continue on this route'); });
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    expect(transitions).toContainEqual(expect.objectContaining({
      applyTiming: 'next_prompt',
      selection: connectedAccount ? connectedRef : requestedSelection,
    }));
    expect(transitions).toHaveLength(1);
    expect(restartProviderBindingSessionRunnerSpy).not.toHaveBeenCalled();
    const sendActions = actionExecuteSpy.mock.calls.filter(([actionId]) => actionId === 'session.message.send');
    if (emptyContinue) expect(sendActions).toEqual([]);
    else expect(sendActions).toContainEqual([
      'session.message.send', expect.objectContaining({ sessionId: 's1', message: 'Continue on this route' }), expect.anything(),
    ]);
  });

  it.each([
    ['a favorite', true], ['a favorite', false], ['a row', true], ['a row', false],
  ] as const)('keeps the exact account of %s, running: %s', async (pick, running) => {
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const purpose = { consumer: { pluginId: 'acme.gateway', localId: 'gateway' }, purpose: 'inference' };
    const ref = { source: 'connected_account' as const, purpose, endpointTemplateId: 'api', agentTargetKey, modelId: 'gpt-5.6-luna' };
    const binding = { purpose, target: { kind: 'account' as const, account: {
      service: { pluginId: 'acme.gateway', localId: 'accounts' }, accountId: 'work' } } };
    featureEnabledState.providers = true;
    const saved: unknown[] = [];
    // The Session already runs this model on the other account of the same service.
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: running, accessLevel: 'owner', access: createSessionAccessFixture('owner'),
      metadata: { ...metadata, modelSelectionIntentV2: { v: 2, updatedAt: 17, ref },
        connectedServices: { v: 2, bindingsByServiceId: {
          'acme.gateway/accounts': { source: 'connected', selection: 'profile', profileId: 'personal' } } } } };
    const transitions: Extract<SessionModelTransitionRequestV1, { selection: unknown }>[] = [];
    modelTransitionReply = request => {
      transitions.push(request);
      const selection = { agentTargetKey, providerConnectionId: null, modelId: ref.modelId };
      return { ok: false, status: 'restart_required', reason: 'provider_binding_changed', activeSelection: selection, requestedSelection: selection };
    };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    if (!running) {
      await act(async () => {
        const { storage } = await import('@/sync/domains/state/storage');
        await sync.migrateSessionMetadataOwnerLayout('s1', { serverId: canonicalDraftScope.serverId });
        storage.getState().applySessions([{ ...storage.getState().sessions.s1, active: false }]);
      });
      homes.answer(canonicalDraftScope.serverId, 'PATCH /v2/sessions/s1', { select: (input) => {
        const patch = SessionMetadataInactiveModelIntentOwnerPatchV1Schema.parse(input);
        saved.push(patch.ownerMetadata.t === 'plain' ? patch.ownerMetadata.v : null);
        return { body: { success: true, metadataLayoutVersion: 1,
          sharedMetadata: { version: patch.sharedMetadata.expectedVersion + 1 }, agentState: { version: patch.agentState.expectedVersion + 1 } } };
      } });
      await settleDirectSessionView();
    }
    const picker = await mountSessionModelPicker(screen);
    await act(async () => {
      expect(await (pick === 'a favorite' ? picker.props.onSelectFavoriteModel?.(ref, undefined, binding)
        : picker.props.onSelect(ref, binding))).toBe(true);
    });
    await settleDirectSessionView();
    expect(transitions).toEqual(running ? [expect.objectContaining({ selection: ref, connectedAccountBinding: binding })] : []);
    expect(saved).toEqual(running ? [] : [expect.objectContaining({
      runtime: expect.objectContaining({ modelSelectionIntentV2: expect.objectContaining({ ref }) }),
      connectedServices: expect.objectContaining({ connectedServices: { v: 2, bindingsByServiceId: {
        'acme.gateway/accounts': { source: 'connected', selection: 'profile', profileId: 'work' } } } }) })]);
    expect(modalAlertSpy).not.toHaveBeenCalled();
  });

  function installBlockedProviderBindingFixture(latestTurnStatus: 'failed' | 'in_progress') {
    featureEnabledState.providers = true;
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    const connectionId = ProviderConnectionIdSchema.parse('pc_launch');
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      access: createSessionAccessFixture('owner'),
      latestTurnStatus, latestTurnStatusObservedAt: Date.now(), pendingCount: 1, pendingBlockedCount: 1,
      runtimeActivityState: 'idle', runtimeActivityActiveCount: 0,
      runtimeActivityObservedAt: Date.now(), runtimeActivityRevision: 1,
      lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', code: 'provider_binding_changed',
        source: 'agent_session_error', occurredAt: Date.now(), agentId: 'codex' },
      metadata: { ...metadata,
        modelSelectionIntentV1: { v: 1, updatedAt: 11, selection: {
          agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: connectionId, modelId: 'provider-model',
        } },
        providerBindingV1: {
          v: 1, connectionId, contributionKey: null, connectionRevision: 1,
          protocol: 'openai-responses', materialization: 'engineConfig',
          compatibilityFingerprint: 'compatibility:v1:launch', bindingSecurityFingerprint: 'binding-security:v1:launch',
          displaySnapshot: { providerName: 'Gateway', connectionName: 'Launch', connectionRole: 'named',
            connectionDisplayNameMode: 'custom' },
        },
      },
    };
    // Home-owned unread failure evidence: the default shell fixture has no committed failure anchor.
    storageState.sessions.s1.viewer = createSessionViewerFixture({
      latestFailureSeq: 1, readState: { state: 'tracking', lastViewedSessionSeq: 0, unreadSince: 1 },
      attention: { needsAttention: true, reasons: latestTurnStatus === 'failed' ? ['failed', 'pending_blocked'] : ['pending_blocked'],
        primary: latestTurnStatus === 'failed' ? 'failed' : 'pending_blocked', presentation: 'full' },
    });
    storageState.sessionPending.s1 = { messages: [{
      id: 'blocked-input', localId: 'blocked-input', text: 'Blocked input', createdAt: 1, updatedAt: 2,
      source: 'server_pending', pendingDeliveryStatus: 'blocked',
      pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance', rawRecord: {},
    }], discarded: [] };
    return connectionId;
  }

  it.each(['failed', 'in_progress'] as const)('offers Provider binding recovery after blocked input only when the turn is settled (%s)', async latestTurnStatus => {
    const connectionId = installBlockedProviderBindingFixture(latestTurnStatus);
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = { status: 'changed', nextBindingSecurityFingerprint: 'binding-security:v1:next' };
    pendingRestartReceipt = createDeferred<unknown>();
    pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: { ...buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' }),
        plannedRestart: { supported: true, eligible: true } },
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
    });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1', pendingRowsBySessionId: { s1: [{
      localId: 'blocked-input', messageRole: 'user',
      content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Blocked input' } } },
      status: 'queued', deliveryStatus: { status: 'blocked', reason: 'provider_rejected_before_acceptance',
        runtimeIssueV1: storageState.sessions.s1.lastRuntimeIssue },
      position: 0, createdAt: 1, updatedAt: 2,
    }, {
      localId: 'otherwise-blocked-input', messageRole: 'user',
      content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Blocked for another cause' } } },
      status: 'queued', deliveryStatus: { status: 'blocked', reason: 'provider_rejected_before_acceptance' },
      position: 1, createdAt: 3, updatedAt: 4,
    }] } });
    await act(async () => { await sync.fetchPendingMessages('s1'); });
    await waitForHomeGovernance(() => expect(externalRpcRequests.some(request => request.method === 'daemon.providers.binding.status')).toBe(true));
    await settleDirectSessionView();
    if (latestTurnStatus === 'in_progress') {
      expect(findAgentInput(screen).props.connectionStatus?.action?.label)
        .not.toBe('settingsProviders.errors.actions.reviewAndRestart');
      return;
    }
    const { getSessionStatus } = await import('@/utils/sessions/sessionUtils');
    expect(getSessionStatus(storage.getState().sessions.s1).state).toBe('failed');
    expect(findAgentInput(screen).props.connectionStatus?.action?.label)
      .toBe('settingsProviders.errors.actions.reviewAndRestart');
    const { t } = await import('@/text');
    expect(findAgentInput(screen).props.connectionStatus.text)
      .toBe(`${getSessionStatus(storage.getState().sessions.s1).statusText} · ${t('session.pendingMessages.indicator', { count: 2 })}`);
    expect(storage.getState().sessionPending.s1.messages).toHaveLength(2);
    await act(async () => { await findAgentInput(screen).props.connectionStatus.action.onPress(); });
    expect(actionExecuteSpy).toHaveBeenCalledWith('session.runtime.refresh', expect.objectContaining({
      sessionId: 's1', machineId: 'machine-1', mode: 'force_current_cli',
    }), expect.objectContaining({ surface: 'ui' }));
    // The restart answers the refusal, so the message it held goes out; one held for another cause stays.
    expect(actionExecuteSpy.mock.calls.filter(([id]) => id === 'session.pending.sendNow').map(([, input]) => input))
      .toEqual([expect.objectContaining({ sessionId: 's1', localId: 'blocked-input' })]);
  });

  it.each(['changed', 'current'] as const)('says a running Session needs a restart only when its provider really changed (%s)', async status => {
    installBlockedProviderBindingFixture('failed');
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: true, latestTurnStatus: 'completed', lastRuntimeIssue: null,
      pendingCount: 0, pendingBlockedCount: 0, viewer: createSessionViewerFixture() };
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = status === 'changed'
      ? { status, nextBindingSecurityFingerprint: 'binding-security:v1:next' } : { status };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await waitForHomeGovernance(() => expect(externalRpcRequests.some(request => request.method === 'daemon.providers.binding.status')).toBe(true));
    await settleDirectSessionView();
    const line = findProviderBindingLine(screen);
    if (status === 'current') expect(line).toBeNull();
    else expect(line).toMatchObject({ text: 'session.providerBinding.changedTitle',
      action: { label: 'settingsProviders.errors.actions.reviewAndRestart' } });
  });

  it.each(['running', 'stopped'] as const)('gives a message blocked behind an unconfirmed model a way on (%s)', async state => {
    installBlockedProviderBindingFixture('failed');
    const issue = { ...storageState.sessions.s1.lastRuntimeIssue, code: 'session_model_transition_reconciliation_required' };
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: state === 'running', lastRuntimeIssue: issue,
      ...(state === 'stopped' ? { metadata: writeSessionExplicitStopV1ToMetadata(
        { machineId: 'machine-1', host: 'happy-host', path: '/tmp', flavor: 'codex', codexSessionId: 'native-session-1' },
        { v: 1, cause: 'explicit_stop', requestId: 'person-stop-1', requestedAtMs: Date.now() }) } : {}) };
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = { status: 'current' };
    pendingRestartReceipt = createDeferred<unknown>();
    pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: { ...buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' }),
        plannedRestart: { supported: true, eligible: true } },
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
    });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1', pendingRowsBySessionId: { s1: [{
      localId: 'blocked-input', messageRole: 'user',
      content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Blocked input' } } },
      status: 'queued', deliveryStatus: { status: 'blocked', reason: 'runtime_config_blocked', runtimeIssueV1: issue },
      position: 0, createdAt: 1, updatedAt: 2,
    }] } });
    await act(async () => { await sync.fetchPendingMessages('s1'); });
    await settleDirectSessionView();
    const action = () => findAgentInput(screen).props.connectionStatus?.action;
    if (state === 'stopped') {
      // The next start opens the Session on the chosen model and takes the message along.
      expect(action()?.label).toBe('session.pendingMessages.actions.deliverAndResume');
      await act(async () => { await action().onPress(); });
      expect(actionExecuteSpy.mock.calls.filter(([id]) => id === 'session.pending.sendNow').map(([, input]) => input))
        .toEqual([expect.objectContaining({ sessionId: 's1', localId: 'blocked-input', deliveryIntent: 'deliver_and_resume' })]);
      return;
    }
    expect(action()?.label).toBe('session.providerBinding.restartAction');
    await act(async () => { await action().onPress(); });
    // The running Session refuses every model until it opens again, so it isn't asked for one.
    expect(actionExecuteSpy.mock.calls.some(([id]) => id === 'session.model.set')).toBe(false);
    expect(actionExecuteSpy).toHaveBeenCalledWith('session.runtime.refresh', expect.objectContaining({
      sessionId: 's1', machineId: 'machine-1', mode: 'force_current_cli',
    }), expect.objectContaining({ surface: 'ui' }));
    expect(actionExecuteSpy.mock.calls.filter(([id]) => id === 'session.pending.sendNow').map(([, input]) => input))
      .toEqual([expect.objectContaining({ sessionId: 's1', localId: 'blocked-input' })]);
  });

  it('asks for no restart in a stopped Session whose Provider changed: it goes on with the change', async () => {
    installBlockedProviderBindingFixture('failed');
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: false };
    providerBindingStatusReply = { status: 'changed', nextBindingSecurityFingerprint: 'binding-security:v1:next' };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await waitForHomeGovernance(() => expect(externalRpcRequests.some(request => request.method === 'daemon.providers.binding.status')).toBe(true));
    await settleDirectSessionView();
    expect(findProviderBindingLine(screen)).toBeNull();
    expect(findAgentInput(screen).props.connectionStatus?.action?.label)
      .not.toBe('settingsProviders.errors.actions.reviewAndRestart');
  });

  it.each(['stopped Session', 'queued message'] as const)('leads a %s whose Provider is off to where it is turned on', async kind => {
    const connectionId = installBlockedProviderBindingFixture('failed');
    const queued = kind === 'queued message';
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: false, lastRuntimeIssue: null, ...(queued ? {
      pendingActivationAuthorization: { status: 'failed', requestId: 'blocked-input', requestedAt: 2, failureCode: 'runtime_start_failed' },
      pendingActivationFailureDetails: { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED', runtimeReason: 'provider_machine_grant_stale' },
    } : { pendingCount: 0, pendingBlockedCount: 0 }) };
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = queued ? { status: 'current' }
      : { status: 'grant_stale', error: createProviderErrorV1('provider_machine_grant_stale', { connectionId, machineId: 'machine-1' }) };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1', pendingRowsBySessionId: { s1: queued ? [{
      localId: 'blocked-input', messageRole: 'user',
      content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Blocked input' } } },
      status: 'queued', deliveryStatus: { status: 'blocked', reason: 'runtime_config_blocked' }, position: 0, createdAt: 1, updatedAt: 2,
    }] : [] } });
    if (queued) await act(async () => { await sync.fetchPendingMessages('s1'); });
    await waitForHomeGovernance(() => expect(findAgentInput(screen).props.connectionStatus?.action?.label)
      .toBe('settingsProviders.errors.actions.reviewConnection'));
    const { router } = await import('expo-router');
    vi.mocked(router.push).mockClear();
    await act(async () => { await findAgentInput(screen).props.connectionStatus.action.onPress(); });
    await waitForHomeGovernance(() => expect(vi.mocked(router.push).mock.calls.map(([href]) => String(href)))
      .toEqual([expect.stringContaining(`/settings/providers/${connectionId}`)]));
  });

  it('counts only the messages still waiting in the queue, not the one being delivered', async () => {
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1', pendingRowsBySessionId: { s1: [
      { localId: 'delivering-input', messageRole: 'user',
        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'First' } } },
        status: 'queued', deliveryStatus: { status: 'delivering' }, position: 0, createdAt: 1, updatedAt: 2 },
      { localId: 'queued-input', messageRole: 'user',
        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Second' } } },
        status: 'queued', deliveryStatus: { status: 'queued' }, position: 1, createdAt: 3, updatedAt: 4 },
    ] } });
    await act(async () => { await sync.fetchPendingMessages('s1'); });
    await settleDirectSessionView();
    const { t } = await import('@/text');
    const text: string = findAgentInput(screen).props.connectionStatus?.text ?? '';
    expect(text).toContain(t('session.pendingMessages.indicator', { count: 1 }));
    expect(text).not.toContain(t('session.pendingMessages.indicator', { count: 2 }));
  });

  it.each([
    { phase: 'started', active: true, offersStop: true },
    { phase: 'completed', active: true, offersStop: false },
    { phase: 'started', active: false, offersStop: false },
  ])('offers Stop between turns while the context is compacting ($phase, running: $active)', async ({ phase, active, offersStop }) => {
    storageState.sessions.s1 = { ...storageState.sessions.s1, active, presence: active ? 'online' : 1, thinking: false,
      latestTurnId: 'turn-1', latestTurnStatus: 'completed', latestTurnStatusObservedAt: 2 };
    sessionMessagesState.current = [{ kind: 'agent-event', id: 'compaction-row', localId: null, createdAt: 2,
      event: { type: 'context-compaction', phase, trigger: 'manual', lifecycleId: 'compaction-1' } }];
    const screen = await renderSessionViewAndSettle();
    expect(findAgentInput(screen).props.showAbortButton).toBe(offersStop);
  });

  it('names the current Provider in the Session route before the runner publishes its applied model', async () => {
    const connectionId = installBlockedProviderBindingFixture('failed');
    connectedAccountProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
      protocolVersion: 1,
      projection: { ...readyAgentInventory.projection, agentsById: {
        ...readyAgentInventory.projection.agentsById,
        codex: { ...readyAgentInventory.projection.agentsById.codex,
          connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }],
        },
      } },
    });
    const session = storageState.sessions.s1;
    storageState.sessions.s1 = { ...session, active: true, lastRuntimeIssue: null,
      pendingCount: 0, pendingBlockedCount: 0, viewer: createSessionViewerFixture(),
      metadata: { ...session.metadata, modelSelectionIntentV1: undefined,
        modelSelectionIntentV2: { v: 2, updatedAt: 11, ref: {
          source: 'account_provider_connection', agentTargetKey: 'agent:happier.agent.codex/codex',
          providerConnectionId: connectionId, modelId: 'provider-model',
        } },
      },
    };
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = { status: 'current' };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await waitForHomeGovernance(() => expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: RPC_METHODS.DAEMON_PROVIDERS_BINDING_STATUS,
    })));
    await settleDirectSessionView();
    const routeChip = (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
      .find(chip => chip.controlId === 'connectedServices');
    expect(routeChip?.collapsedContentPopover?.label).toBe((await import('@/text')).t('connectedServices.authChip.runsThrough', {
      source: 'Gateway · Launch',
    }));
  });

  it.each([
    { newerChoice: false },
    { newerChoice: true },
  ])('settles Continue for the applied Connected Account model (newer choice after Send: $newerChoice)', async ({ newerChoice }) => {
    featureEnabledState.providers = true;
    if (newerChoice) {
      await seatMachineSendRelay();
      installRunnerActiveDirectSubmitStatus();
    }
    connectedAccountProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
      protocolVersion: 1,
      projection: { ...readyAgentInventory.projection, agentsById: {
        ...readyAgentInventory.projection.agentsById,
        codex: { ...readyAgentInventory.projection.agentsById.codex,
          connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }],
        },
      } },
    });
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const modelId = 'openai/gpt-5';
    const connected = { source: 'connected_account' as const, agentTargetKey, modelId, endpointTemplateId: 'cliproxyapi-openai-responses',
      purpose: { consumer: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' }, purpose: 'openrouter-upstream' } };
    const service = { pluginId: 'happier.provider.openrouter', localId: 'openrouter-api-key' };
    const runtimeState = buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' });
    const runner = { pid: runtimeState.runner.pid!, processStartTimeMs: 2_000 };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({ state: runtimeState, runnerProcessIdentity: runner });
    storageState.profile = AccountProfileSchema.parse({ ...storage.getState().profile, connectedAccountsV4: [{
      revisionSemantics: 'legacy_unfenced', ref: { service, accountId: 'mine' }, status: 'connected',
      authenticationModeId: null, configurationReady: true, configurationRevision: null,
      credentialRevision: null, kind: 'token', expiresAt: null, lastUsedAt: null,
      providerIdentity: {}, displayName: 'My OpenRouter key',
    }] });
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    // What such a Session really stores: no Provider binding snapshot, only its model and its account bindings.
    storageState.sessions.s1 = { ...storageState.sessions.s1, active: true, accessLevel: 'owner', access: createSessionAccessFixture('owner'),
      viewer: createSessionViewerFixture(), metadata: { ...metadata, flavor: 'codex',
        connectedServices: { v: 2, bindingsByServiceId: {
          'happier.provider.openrouter/openrouter-api-key': { source: 'connected', selection: 'profile', profileId: 'mine' },
        } },
        modelSelectionIntentV2: { v: 2, updatedAt: 10, ref: connected },
        sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 11, currentModelId: modelId, availableModels: [{ id: modelId, name: 'GPT-5' }],
          activeSelectionV1: { v: 2, source: 'runtime_apply', runner,
            selection: { agentTargetKey, providerConnectionId: null, modelId }, connectedAccountSelection: connected },
        },
      } };

    const screen = await renderSessionViewAndSettle({ routeServerId: newerChoice ? canonicalDraftScope.serverId : 'server-route-1' });
    const { t } = await import('@/text');
    await waitForHomeGovernance(() => {
      const routeChip = (findAgentInput(screen).props.extraActionChips as readonly AgentInputExtraActionChip[])
        .find(chip => chip.controlId === 'connectedServices');
      expect(routeChip?.collapsedContentPopover?.label)
        .toBe(t('connectedServices.authChip.runsThrough', { source: 'My OpenRouter key' }));
    });
    const next = { ...connected, modelId: 'next-model' };
    const binding = { purpose: connected.purpose, target: { kind: 'account' as const, account: { service, accountId: 'mine' } } };
    const tuple = (modelId: string) => ({ agentTargetKey, providerConnectionId: null, modelId });
    modelTransitionReply = () => SessionModelTransitionResultV1Schema.parse({ ok: true, status: 'armed',
      activeSelection: tuple(modelId), requestedSelection: tuple(next.modelId) });
    const picker = await mountSessionModelPicker(screen);
    await act(async () => { await picker.props.onSelect(next, binding); });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();

    await act(async () => {
      const current = storage.getState().sessions.s1;
      storage.getState().applySessions([{ ...current, metadata: { ...current.metadata,
        modelSelectionIntentV2: { v: 2, updatedAt: 12, ref: next },
      } }]);
    });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();

    const later = { ...next, modelId: 'later-model' };
    if (newerChoice) {
      await act(async () => { findAgentInput(screen).props.onChangeText('Send with the first choice'); });
      await act(async () => { await findAgentInput(screen).props.onSend(); });
      expect(syncSubmitMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ message: {
        t: 'plain', v: expect.objectContaining({ meta: expect.objectContaining({
          modelSelectionV1: { v: 2, updatedAt: 12, ref: next },
        }) }),
      } }));
      modelTransitionReply = () => SessionModelTransitionResultV1Schema.parse({ ok: true, status: 'armed',
        activeSelection: tuple(modelId), requestedSelection: tuple(later.modelId) });
      const laterPicker = await mountSessionModelPicker(screen);
      await act(async () => { await laterPicker.props.onSelect(later, binding); });
      await settleDirectSessionView();
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    }

    await act(async () => {
      const current = storage.getState().sessions.s1;
      storage.getState().applySessions([{ ...current, metadata: { ...current.metadata,
        sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 13, currentModelId: next.modelId,
          availableModels: [{ id: next.modelId, name: 'Next model' }],
          activeSelectionV1: { v: 2, source: 'runtime_readback', runner,
            selection: tuple(next.modelId), connectedAccountSelection: next },
        },
      } }]);
    });
    await settleDirectSessionView();
    if (newerChoice) {
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
      expect((await mountSessionModelPicker(screen)).props.selected).toEqual(later);
    } else {
      expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
    }
  });

  it('rechecks a mounted current Provider binding after a pushed binding refusal without a catalog change', async () => {
    const connectionId = installBlockedProviderBindingFixture('failed');
    const failedSession = createSessionFixture(storageState.sessions.s1);
    const blockedPending = storageState.sessionPending.s1;
    storageState.sessions.s1 = { ...failedSession, latestTurnStatus: 'completed', lastRuntimeIssue: null,
      pendingCount: 0, pendingBlockedCount: 0, viewer: createSessionViewerFixture() };
    storageState.sessionPending.s1 = { messages: [], discarded: [] };
    providerBindingStatusReply = { status: 'current' };
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    const bindingReads = () => externalRpcRequests.filter(request => request.method === 'daemon.providers.binding.status').length;
    await waitForHomeGovernance(() => expect(bindingReads()).toBeGreaterThan(0));
    await settleDirectSessionView();
    const initialBindingReads = bindingReads();
    expect(findAgentInput(screen).props.connectionStatus?.action?.label)
      .not.toBe('settingsProviders.errors.actions.reviewAndRestart');

    providerBindingStatusReply = { status: 'changed', nextBindingSecurityFingerprint: 'binding-security:v1:next' };
    // Only the Session producer pushes new facts. No settings/catalog publication invalidates the read.
    await act(async () => {
      storage.getState().applySessions([{ ...storage.getState().sessions.s1,
        latestTurnStatus: failedSession.latestTurnStatus, latestTurnStatusObservedAt: Date.now(),
        lastRuntimeIssue: failedSession.lastRuntimeIssue, viewer: failedSession.viewer,
        pendingCount: 1, pendingBlockedCount: 1,
      }]);
      storage.setState({ sessionPending: { ...storage.getState().sessionPending, s1: blockedPending } });
    });
    await settleDirectSessionView();
    const { getSessionStatus } = await import('@/utils/sessions/sessionUtils');
    expect(getSessionStatus(storage.getState().sessions.s1).state).toBe('failed');
    expect(findAgentInput(screen).props.connectionStatus?.action?.label)
      .toBe('settingsProviders.errors.actions.reviewAndRestart');
    expect(bindingReads() - initialBindingReads).toBe(1);
    await act(async () => { await findAgentInput(screen).props.connectionStatus.action.onPress(); });
    expect(actionExecuteSpy).toHaveBeenCalledWith('session.runtime.refresh', expect.objectContaining({
      sessionId: 's1', machineId: 'machine-1', mode: 'force_current_cli',
    }), expect.objectContaining({ surface: 'ui' }));
  });

  it.each([
    ['blocked input alongside a working turn', 'in_progress'],
    ['blocked input alongside a user action request', 'waiting'],
  ] as const)('keeps the armed native model and the waiting message on Send while the runtime has work for %s', async (_name, latestTurnStatus) => {
    requireModelRestartAtSocketBoundary();
    featureEnabledState.providers = true;
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      latestTurnStatus, pendingCount: 1, pendingBlockedCount: 1,
      metadata: { ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: { v: 1, updatedAt: 11, selection: {
          agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-6-luna',
        } },
        sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 10, currentModelId: 'gpt-6.1-luna',
          availableModels: [{ id: 'gpt-6-luna', name: 'GPT-6-Luna' }] },
      },
    };
    const real = await vi.importActual<typeof import('@/sync/ops/sessionRunnerRestart')>('@/sync/ops/sessionRunnerRestart');
    restartProviderBindingSessionRunnerSpy.mockImplementation(request => real.restartSessionRunnerForProviderBindingChange(
      request as Parameters<typeof real.restartSessionRunnerForProviderBindingChange>[0],
    ));
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: { ...buildSessionRunnerRuntimeStatus({ sessionId: 's1', machineId: 'machine-1', versionState: 'current' }),
        plannedRestart: { supported: true, eligible: true } },
      runnerProcessIdentity: { pid: 123, processStartTimeMs: 1_000 },
    });
    pendingRestartReceipt = createDeferred<unknown>();
    pendingRestartReceipt.resolve({ ok: true, status: 'restarted', sessionId: 's1' });
    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    await act(async () => { findAgentInput(screen).props.onChangeText('Recover on the available model'); });
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    const restarts = externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_SESSION_RUNNER_RESTART_V2);
    expect(restarts).toHaveLength(0);
    // Nobody has taken the message yet: it left the box and waits once in the conversation.
    expect(readComposerText(findAgentInput(screen))).toBe('');
    const { storage } = await import('@/sync/domains/state/storage');
    expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ source: 'local_outbound', text: 'Recover on the available model' }]);
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
  });

  it('does not clear the arm from another Agent model snapshot', async () => {
    requireModelRestartAtSocketBoundary();
    const requestedSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: null,
      modelId: 'default',
    } as const;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        sessionModelsV1: {
          v: 1,
          agentId: 'stale-agent',
          updatedAt: 10,
          currentModelId: 'default',
          availableModels: [
            { id: 'default', name: 'Stale Agent default' },
          ],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();
    const modelContentOverride = await mountSessionModelPicker(screen);

    await act(async () => {
      modelContentOverride.props.onSelect(requestedSelection);
      await Promise.resolve();
    });
    await settleDirectSessionView();

    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('restores the single armed continuation after remount from durable native intent versus active runtime facts', async () => {
    const runtimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1',
      machineId: 'machine-1',
      versionState: 'current',
    });
    const runnerProcessIdentity = {
      pid: runtimeState.runner.pid!,
      processStartTimeMs: 2_000,
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      activeAt: 1_000_000,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'native-next',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-old',
          activeSelectionV1: {
            v: 1,
            selection: {
              agentTargetKey: 'agent:happier.agent.codex/codex',
              providerConnectionId: null,
              modelId: 'native-old',
            },
            source: 'runtime_readback',
            runner: runnerProcessIdentity,
          },
          availableModels: [
            { id: 'native-old', name: 'Native old' },
            { id: 'native-next', name: 'Native next' },
          ],
        },
      },
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: runtimeState,
    });

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.armedRouteContinuation).toEqual({ modelLabel: 'Native next' });
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('names the armed model, not its unchanged source, once the vendor changed the running model itself', async () => {
    const native = (modelId: string) => ({
      agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId,
    });
    // The vendor's own change withdraws the applied proof; only the published model says what runs.
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      activeAt: 1_000_000,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: { v: 1, updatedAt: 11, selection: native('native-next') },
        sessionModelsV1: {
          v: 1, agentId: 'codex', updatedAt: 12, currentModelId: 'native-old',
          availableModels: [{ id: 'native-old', name: 'Native old' }, { id: 'native-next', name: 'Native next' }],
        },
      },
    };
    const screen = await renderSessionViewAndSettle();
    expect(findAgentInput(screen).props.armedRouteContinuation).toEqual({ modelLabel: 'Native next' });
  });

  it('projects a matching exact runner witness as running active model truth after remount', async () => {
    const runtimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1',
      machineId: 'machine-1',
      versionState: 'current',
      pid: 123,
    });
    const runnerProcessIdentity = {
      pid: 123,
      processStartTimeMs: 2_000,
    };
    const activeSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: null,
      modelId: 'native-next',
    } as const;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      activeAt: 1_000_000,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: activeSelection,
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-next',
          activeSelectionV1: {
            v: 1,
            selection: activeSelection,
            source: 'runtime_readback',
            runner: runnerProcessIdentity,
          },
          availableModels: [
            { id: 'native-next', name: 'Native next' },
          ],
        },
      },
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: runtimeState,
      runnerProcessIdentity,
    });

    const screen = await renderSessionViewAndSettle();
    const agentInput = findAgentInput(screen);

    expect(agentInput.props.currentRunnerProcessIdentity).toEqual(runnerProcessIdentity);
    expect((await mountSessionModelPicker(screen)).props.reportedModel).toEqual({
      ref: activeSelection,
      status: 'running',
    });
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('keeps V1 presentation but retracts a stale V2 runner witness when a remount refresh is unavailable', async () => {
    const runtimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1',
      machineId: 'machine-1',
      versionState: 'current',
      pid: 123,
    });
    const runnerProcessIdentity = {
      pid: 123,
      processStartTimeMs: 2_000,
    };
    const activeSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: null,
      modelId: 'native-next',
    } as const;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      activeAt: 1_000_000,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: activeSelection,
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-next',
          activeSelectionV1: {
            v: 1,
            selection: activeSelection,
            source: 'runtime_readback',
            runner: runnerProcessIdentity,
          },
          availableModels: [
            { id: 'native-next', name: 'Native next' },
          ],
        },
      },
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: runtimeState,
      runnerProcessIdentity,
    });

    const firstScreen = await renderSessionViewAndSettle();
    expect(findAgentInput(firstScreen).props.currentRunnerProcessIdentity).toEqual(runnerProcessIdentity);
    await firstScreen.unmount();
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue(null);

    const secondScreen = await renderSessionViewAndSettle();

    expect(findAgentInput(secondScreen).props.currentRunnerProcessIdentity).toBeNull();
    expect((await mountSessionModelPicker(secondScreen)).props.reportedModel).toEqual({
      ref: activeSelection,
      status: 'last_reported',
    });
    expect(findProviderBindingLine(secondScreen)).toBeFalsy();
  });

  it('does not arm an unchanged route after same-version PID reuse invalidates active proof', async () => {
    const replacementRuntimeState = buildSessionRunnerRuntimeStatus({
      sessionId: 's1',
      machineId: 'machine-1',
      versionState: 'current',
      pid: 123,
      runtimeId: 'version:cli-current',
    });
    const activeSelectionRunnerProcessIdentity = {
      pid: 123,
      processStartTimeMs: 1_000,
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      activeAt: 1_000_000,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'native-next',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-next',
          activeSelectionV1: {
            v: 1,
            selection: {
              agentTargetKey: 'agent:happier.agent.codex/codex',
              providerConnectionId: null,
              modelId: 'native-next',
            },
            source: 'runtime_apply',
            runner: activeSelectionRunnerProcessIdentity,
          },
          availableModels: [
            { id: 'native-next', name: 'Native next' },
          ],
        },
      },
    };
    getSessionRunnerRuntimeStatusSpy.mockResolvedValue({
      state: replacementRuntimeState,
      runnerProcessIdentity: {
        pid: 123,
        processStartTimeMs: 2_000,
      },
    });

    const screen = await renderSessionViewAndSettle();

    expect(findProviderBindingLine(screen)).toBeFalsy();
    expect((await mountSessionModelPicker(screen)).props.reportedModel).toEqual({
      ref: {
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: null,
        modelId: 'native-next',
      },
      status: 'last_reported',
    });
  });

  it('holds no arm when the published model already is the chosen one, before any applied proof', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'native-next',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-next',
          availableModels: [
            { id: 'native-next', name: 'Native next' },
          ],
        },
        sessionAppliedModelV1: {
          v: 1,
          provider: 'codex',
          updatedAt: 9,
          modelId: 'native-next',
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'native-next',
          },
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.armedRouteContinuation).toBeFalsy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('does not label a fallback current-model projection as running without exact active proof', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'native-next',
          availableModels: [
            { id: 'native-next', name: 'Native next' },
          ],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();
    const picker = await mountSessionModelPicker(screen);

    expect(picker.props.reportedModel).toEqual({
      ref: {
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: null,
        modelId: 'native-next',
      },
      status: 'last_reported',
    });
  });

  it('does not treat another Agent model snapshot as exact active truth or a confirmed transition after remount', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: null,
            modelId: 'native-next',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'stale-agent',
          updatedAt: 10,
          currentModelId: 'native-next',
          availableModels: [
            { id: 'native-next', name: 'Stale Agent model' },
          ],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('keeps the arm for supported older Provider bindings without an embedded model', async () => {
    featureEnabledState.providers = true;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        providerBindingV1: {
          v: 1,
          connectionId: 'pc_work',
          contributionKey: null,
          connectionRevision: 1,
          protocol: 'openai-responses',
          materialization: 'engineConfig',
          compatibilityFingerprint: 'compatibility:v1:a',
          bindingSecurityFingerprint: 'binding-security:v1:a',
          displaySnapshot: {
            providerName: 'Gateway',
            connectionName: 'Work',
            connectionRole: 'named',
            connectionDisplayNameMode: 'custom',
          },
        },
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 11,
          selection: {
            agentTargetKey: 'agent:happier.agent.codex/codex',
            providerConnectionId: 'pc_work',
            modelId: 'provider-next',
          },
        },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 10,
          currentModelId: 'provider-next',
          availableModels: [
            { id: 'provider-next', name: 'Provider next' },
          ],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('does not clear the local arm from fallback current-model metadata', async () => {
    requireModelRestartAtSocketBoundary();
    featureEnabledState.providers = true;
    const requestedSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_b'),
      modelId: 'model-b',
    };

    const screen = await renderSessionViewAndSettle();
    const modelPicker = await mountSessionModelPicker(screen);
    await act(async () => {
      modelPicker.props.onSelect(requestedSelection);
      await Promise.resolve();
    });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();

    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 20,
          currentModelId: 'default',
          availableModels: [
            { id: 'default', name: 'Default' },
          ],
        },
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 20,
          selection: requestedSelection,
        },
      },
    };
    await updateSessionViewAndSettle(screen, { jumpToSeq: 1 });

    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('suppresses the local Provider arm when the Providers feature turns off', async () => {
    requireModelRestartAtSocketBoundary();
    featureEnabledState.providers = true;
    const requestedSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_b'),
      modelId: 'model-b',
    };

    const screen = await renderSessionViewAndSettle();
    const modelPicker = await mountSessionModelPicker(screen);
    await act(async () => {
      modelPicker.props.onSelect(requestedSelection);
      await Promise.resolve();
    });
    await settleDirectSessionView();
    expect(findAgentInput(screen).props.armedRouteContinuation).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();

    featureEnabledState.providers = false;
    await updateSessionViewAndSettle(screen, { jumpToSeq: 1 });

    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('does not derive Provider switch presentation from retained projection data after Providers are disabled', async () => {
    featureEnabledState.providers = true;
    // The projection read waits on the Home's Provider catalog for its Account scope.
    installProviderConnectionsCatalogHttpBoundary({ home: homes, serverId: canonicalDraftScope.serverId,
      catalog: ProviderConnectionsCatalogV1Schema.parse(DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1),
    });
    const providerConnectionId = ProviderConnectionIdSchema.parse('pc_stale');
    const exactSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId,
      modelId: 'provider-only-model',
    };
    const retainedGroup = {
      connectionId: providerConnectionId,
      providerName: 'Retained Gateway',
      connectionName: 'Retained connection',
      connectionRole: 'named' as const,
      connectionDisplayNameMode: 'custom' as const,
      connectionRevision: 1,
      authorization: { authorized: true as const },
      manualModelPolicy: 'allowed' as const,
      supportsFreeformModelIds: true,
      suppressedConnectedServiceIds: [],
      modelLoadAction: 'descriptor_absent' as const,
      rows: [{
        ref: exactSelection,
        descriptor: { id: exactSelection.modelId, name: 'Retained model' },
        sources: { manual: false, static: true, probe: false },
        confidence: 'verified_static' as const,
        compatibility: {
          result: {
            status: 'verified' as const,
            selectedProtocol: 'openai-responses' as const,
            evidence: { sourceUrls: ['https://example.test'], verifiedAt: '2026-07-13' },
          },
          compatibilityFingerprint: 'compatibility:v1:retained',
          confirmed: true,
        },
        endpointHealth: 'available' as const,
        catalog: { stale: false },
        loadState: 'unknown' as const,
        visibility: 'visible' as const,
      }],
    } satisfies SessionModelProjectionGroup;
    // A direct Session shows its footer notice instead of the status line this case reads.
    const { directSessionV1: _direct, ...metadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 10,
          selection: exactSelection,
        },
      },
    };
    providerModelProjectionState.value = {
      data: {
        status: 'success',
        agentTargetKey: exactSelection.agentTargetKey,
        groups: [retainedGroup],
      },
      error: null,
      loading: false,
      status: 'success',
      refresh: vi.fn(async () => {}),
    };

    const screen = await renderSessionViewAndSettle({ routeServerId: 'server-route-1' });
    await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(true); });
    const detail = await renderScreen(findAgentInput(screen).props.modelContentOverride);
    await waitForHomeGovernance(async () => {
      await settleDirectSessionView();
      await detail.update(findAgentInput(screen).props.modelContentOverride);
      expect(detail.root.findByType(SessionModelPicker).props.providerGroups).toEqual([retainedGroup]);
    });
    // A new Session has published no launch binding, and a runner on another person's computer never does.
    // Neither says that the Session's choice changed.
    expect(findAgentInput(screen).props.connectionStatus?.text).toBeTruthy();
    expect(findProviderBindingLine(screen)).toBeNull();
    const requestsBeforeDisable = externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION).length;
    featureEnabledState.providers = false;
    await updateSessionViewAndSettle(screen, { jumpToSeq: 1 });
    expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toHaveLength(requestsBeforeDisable);
    await detail.update(findAgentInput(screen).props.modelContentOverride);
    const modelContentOverride = detail.root.findByType(SessionModelPicker);
    expect(modelContentOverride.props.providerGroups).toEqual([]);
    expect(modelContentOverride.props.selected).toEqual(exactSelection);
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('preserves the persisted launch binding label when Providers are feature-disabled', async () => {
    const providerConnectionId = ProviderConnectionIdSchema.parse('pc_launch');
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        providerBindingV1: {
          v: 1,
          connectionId: providerConnectionId,
          contributionKey: null,
          connectionRevision: 1,
          protocol: 'openai-responses',
          materialization: 'engineConfig',
          compatibilityFingerprint: 'compatibility:v1:launch',
          bindingSecurityFingerprint: 'binding-security:v1:launch',
          displaySnapshot: {
            providerName: 'Launch Gateway',
            connectionName: 'Launch connection',
            connectionRole: 'named',
            connectionDisplayNameMode: 'custom',
          },
        },
      },
    };
    const screen = await renderSessionViewAndSettle();

    expect(findAgentInput(screen).props.statusBadges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'provider-binding',
        label: (await import('@/text')).t('session.providerBinding.launchNamedLabel', {
          provider: 'Launch Gateway', connection: 'Launch connection',
        }),
      }),
    ]));
    expect(findProviderBindingLine(screen)).toBeNull();
  });

  it('requests Provider models only while the session engine picker is open', async () => {
    featureEnabledState.providers = true;
    const screen = await renderSessionViewAndSettle();
    const modelRequests = () => externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION);
    await flushHookEffects();
    expect(modelRequests()).toHaveLength(0);

    await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(true); });
    await waitForHomeGovernance(() => expect(modelRequests()).toHaveLength(1));
    await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(false); });
    await flushHookEffects();
    expect(modelRequests()).toHaveLength(1);
    await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(true); });
    await waitForHomeGovernance(() => expect(modelRequests()).toHaveLength(2));
  });

  it('keeps an exact Provider selection in the canonical picker when enabled projection fails before data', async () => {
    featureEnabledState.providers = true;
    const providerConnectionId = (await import('@happier-dev/protocol')).ProviderConnectionIdSchema.parse('pc_stale');
    const exactSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId,
      modelId: 'provider-only-model',
    };
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: {
          v: 1,
          updatedAt: 10,
          selection: exactSelection,
        },
      },
    };
    providerModelProjectionState.value = {
      data: null,
      error: {
        v: 1,
        code: 'provider_endpoint_unreachable',
        retryable: true,
        action: 'retry',
        connectionId: providerConnectionId,
      },
      loading: false,
      status: 'error',
      refresh: vi.fn(async () => {}),
    };
    const screen = await renderSessionViewAndSettle();

    await act(async () => { findAgentInput(screen).props.onAgentPickerVisibilityChange(true); });
    await waitForHomeGovernance(() => expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ currentSelection: exactSelection }) }),
    ]));
    const modelContentOverride = await mountSessionModelPicker(screen);
    expect(modelContentOverride).toBeTruthy();
    expect(modelContentOverride.props.agentTargetKey).toBe('agent:happier.agent.codex/codex');
    expect(modelContentOverride.props.providerGroups).toEqual([]);
    expect(modelContentOverride.props.selected).toEqual(exactSelection);
  });

  it('publishes ACP config-option overrides without creating a parallel local override owner', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      // Publishing ACP intent changes owner-private metadata, not shared records.
      access: createSessionAccessFixture('owner'),
      accessLevel: 'owner',
      canApprovePermissions: true,
      metadata: {
        ...storageState.sessions.s1.metadata,
        modelSelectionIntentV1: { v: 1, updatedAt: 2, selection: {
          agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-5.6-sol',
        } },
        sessionModelsV1: {
          v: 1,
          agentId: 'codex',
          updatedAt: 1,
          currentModelId: 'gpt-5.6-sol',
          availableModels: [
            {
              id: 'gpt-5.6-sol',
              name: '5.6 Sol',
              modelOptions: [
                {
                  id: 'thinking',
                  name: 'Thinking',
                  type: 'select',
                  currentValue: 'medium',
                  options: [
                    { value: 'low', name: 'Low' },
                    { value: 'medium', name: 'Medium' },
                    { value: 'high', name: 'High' },
                  ],
                },
              ],
            },
          ],
        },
      },
    };

    const screen = await renderSessionViewAndSettle();

    let agentInput = findAgentInput(screen);
    expect(agentInput.props.acpConfigOptionOverridesOverride).toBeUndefined();
    const picker = await mountSessionModelPicker(screen);
    expect(picker.props.selectedOptionControls).toEqual([expect.objectContaining({
      option: expect.objectContaining({ id: 'thinking' }), effectiveValue: 'medium',
    })]);
    const selectOptionControlValue = picker.props.onSelectOptionControlValue;
    if (!selectOptionControlValue) throw new Error('Offered model control is not selectable');

    await act(async () => {
      selectOptionControlValue('thinking', 'high');
    });
    await settleDirectSessionView();

    agentInput = findAgentInput(screen);
    expect(agentInput.props.acpConfigOptionOverridesOverride).toBeUndefined();
    expect(modalAlertSpy.mock.calls).toEqual([]);
    await waitForHomeGovernance(() => {
      const committedSession = storage.getState().sessions.s1;
      const committedMetadata = readSessionOwnerMetadataView(committedSession);
      expect(committedMetadata?.acpConfigOptionOverridesV1).toEqual(expect.objectContaining({
        overrides: { thinking: expect.objectContaining({ value: 'high' }) },
      }));
      expect(committedMetadata?.sessionModelsV1).toMatchObject({ agentId: 'codex' });
      expect(committedMetadata?.sessionModelsV1).not.toHaveProperty('provider');
      expect(committedSession.composerOptionsInput).toMatchObject({
        sessionModelsV1: { agentId: 'codex' },
        acpConfigOptionOverridesV1: { overrides: { thinking: { value: 'high' } } },
      });
    });
    expect((await mountSessionModelPicker(screen)).props.selectedOptionControls).toEqual([expect.objectContaining({
      option: expect.objectContaining({ id: 'thinking' }), effectiveValue: 'high',
    })]);
  });

  it('projects the reported runtime model separately from the selected model and its controls', async () => {
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      flavor: 'grok',
      directSessionV1: {
        ...session.metadata.directSessionV1,
        providerId: 'grok',
      },
      sessionModelsV1: {
        v: 1,
        agentId: 'grok',
        updatedAt: 1,
        currentModelId: 'grok-4.5',
        availableModels: [{
          id: 'grok-4.5',
          name: 'Grok 4.5',
          modelOptions: [{
            id: 'reasoning_effort',
            name: 'Reasoning effort',
            type: 'select',
            currentValue: 'high',
            options: [
              { value: 'high', name: 'High' },
              { value: 'medium', name: 'Medium' },
              { value: 'low', name: 'Low' },
            ],
          }],
        }],
      },
    };

    const screen = await renderSessionViewAndSettle();
    const picker = await mountSessionModelPicker(screen);
    expect(picker.props.selected).toBeNull();
    expect(picker.props.reportedModel).toEqual({
      ref: {
        agentTargetKey: 'agent:happier.agent.grok/grok',
        providerConnectionId: null,
        modelId: 'grok-4.5',
      },
      status: 'last_reported',
    });
    expect(picker.props.selectedOptionControls).toBeUndefined();
  });

  it('derives model-specific controls from the selected model instead of the reported runtime model', async () => {
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      modelSelectionIntentV1: {
        v: 1,
        updatedAt: 2,
        selection: {
          agentTargetKey: 'agent:happier.agent.codex/codex',
          providerConnectionId: null,
          modelId: 'gpt-5.6-sol',
        },
      },
      sessionModelsV1: {
        v: 1,
        agentId: 'codex',
        updatedAt: 1,
        currentModelId: 'gpt-5.6-terra',
        availableModels: [
          {
            id: 'gpt-5.6-terra',
            name: '5.6 Terra',
            modelOptions: [{
              id: 'runtime_control',
              name: 'Runtime control',
              type: 'select',
              currentValue: 'runtime',
              options: [{ value: 'runtime', name: 'Runtime' }],
            }],
          },
          {
            id: 'gpt-5.6-sol',
            name: '5.6 Sol',
            modelOptions: [{
              id: 'selected_control',
              name: 'Selected control',
              type: 'select',
              currentValue: 'selected',
              options: [{ value: 'selected', name: 'Selected' }],
            }],
          },
        ],
      },
    };

    const screen = await renderSessionViewAndSettle();
    const picker = await mountSessionModelPicker(screen);

    expect(picker.props.selected).toEqual({
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: null,
      modelId: 'gpt-5.6-sol',
    });
    expect(picker.props.reportedModel).toEqual({
      ref: {
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: null,
        modelId: 'gpt-5.6-terra',
      },
      status: 'last_reported',
    });
    expect(picker.props.selectedOptionControls).toEqual([
      expect.objectContaining({
        option: expect.objectContaining({ id: 'selected_control' }),
        effectiveValue: 'selected',
      }),
    ]);
  });

  it('resolves the published config-option override into the selected model controls', async () => {
    // A live session's Ultracode switch reads its state from these controls. When the memo
    // ignored the session's published overrides, the switch rendered the catalog default
    // (off) forever and every toggle snapped back on the next metadata tick.
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      sessionConfigOptionOverridesV1: {
        v: 1,
        updatedAt: 7,
        overrides: { ultracode: { updatedAt: 7, value: 'true' } },
      },
      modelSelectionIntentV1: {
        v: 1,
        updatedAt: 2,
        selection: {
          agentTargetKey: 'agent:happier.agent.codex/codex',
          providerConnectionId: null,
          modelId: 'gpt-5.6-sol',
        },
      },
      sessionModelsV1: {
        v: 1,
        agentId: 'codex',
        updatedAt: 1,
        currentModelId: 'gpt-5.6-sol',
        availableModels: [{
          id: 'gpt-5.6-sol',
          name: '5.6 Sol',
          modelOptions: [{
            id: 'ultracode',
            name: 'Ultracode',
            type: 'boolean',
            currentValue: 'false',
            options: [
              { value: 'false', name: 'Off' },
              { value: 'true', name: 'On' },
            ],
          }],
        }],
      },
    };

    const screen = await renderSessionViewAndSettle();
    const picker = await mountSessionModelPicker(screen);

    expect(picker.props.selectedOptionControls).toEqual([
      expect.objectContaining({
        option: expect.objectContaining({ id: 'ultracode' }),
        requestedValue: 'true',
        effectiveValue: 'true',
        isPending: true,
      }),
    ]);
  });

  it('does not inject an unpublished Claude config override into the next submitted message', async () => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    const session = storageState.sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      flavor: 'claude',
      directSessionV1: {
        ...session.metadata.directSessionV1,
        providerId: 'claude',
      },
      sessionModelsV1: {
        v: 1,
        agentId: 'claude',
        updatedAt: 1,
        currentModelId: 'claude-sonnet-4-6',
        availableModels: [
          {
            id: 'claude-sonnet-4-6',
            name: 'Sonnet 4.6',
            modelOptions: [
              {
                id: 'reasoning_effort',
                name: 'Thinking',
                type: 'select',
                currentValue: 'high',
                options: [
                  { value: 'low', name: 'Low' },
                  { value: 'medium', name: 'Medium' },
                  { value: 'high', name: 'High' },
                ],
              },
            ],
          },
        ],
      },
    };
    const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });

    const agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onAcpConfigOptionChange('reasoning_effort', 'low');
    });
    await settleDirectSessionView();

    await act(async () => {
      agentInput.props.onChangeText('use the lower effort');
    });

    await act(async () => {
      await findAgentInput(screen).props.onSend();
    });

    expect(syncSubmitMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sid: 's1',
        message: {
          t: 'plain',
          v: expect.objectContaining({
            content: { type: 'text', text: 'use the lower effort' },
            meta: expect.objectContaining({
              __happierComposerSourceRefV1: { kind: 'session', sessionId: 's1' },
            }),
          }),
        },
      }),
    );
    const payload = syncSubmitMessageSpy.mock.calls[0]?.[0] as { message: { v: { meta: Record<string, unknown> } } };
    expect(payload.message.v.meta).not.toHaveProperty('acpConfigOptionOverridesV1');
  });

  it('empties the box at a direct-session Send and leaves it empty on acceptance', async () => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    let resolveSubmit!: () => void;
    syncSubmitMessageSpy.mockImplementationOnce(
      async (...args: unknown[]) => {
        const payload = args[0] as { localId: string };
        return new Promise<unknown>((resolve) => {
          resolveSubmit = () => resolve({ ok: true, id: 'direct-message-1', seq: 2, localId: payload.localId });
        });
      },
    );
    const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });
    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('continue this session');
    });

    agentInput.props.onSend();
    await vi.waitFor(() => expect(syncSubmitMessageSpy).toHaveBeenCalledTimes(1));

    agentInput = findAgentInput(screen);
    expect(readComposerText(agentInput)).toBe('');

    await act(async () => {
      resolveSubmit();
    });
    await settleDirectSessionView();

    agentInput = findAgentInput(screen);
    expect(readComposerText(agentInput)).toBe('');
  });

  it('restores composer text when direct-session outbound handoff fails before acceptance', async () => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    syncSubmitMessageSpy.mockImplementationOnce(async (...args: unknown[]) => {
      return { ok: false, error: 'direct send rejected' };
    });
    const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });
    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('retry this direct send');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'session.pendingMessages.admissionRejected.targetUnavailable', expect.any(Array)));

    agentInput = findAgentInput(screen);
    expect(readComposerText(agentInput)).toBe('retry this direct send');
    expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'session.pendingMessages.admissionRejected.targetUnavailable', expect.any(Array));
  });

  it.each(['delivering', 'discarded'] as const)('keeps composer custody clear when canonical Pending commits as %s before an ambiguous direct-send error', async (status) => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    let canonicalPendingBeforeLoss: readonly unknown[] | undefined;
    let outboundLocalId: string | undefined;
    syncSubmitMessageSpy.mockImplementationOnce(async (...args: unknown[]) => {
      const payload = args[0] as { localId: string; message: unknown };
      outboundLocalId = payload.localId;
      homes.answer('server-route-1', '/v2/sessions/s1/pending?includeDiscarded=1', { body: {
        pending: [{
          localId: payload.localId,
          content: payload.message,
          messageRole: 'user',
          position: 0,
          createdAt: 1,
          updatedAt: 2,
          status,
          ...(status === 'discarded'
            ? { discardedAt: 2, discardedReason: 'manual' }
            : { deliveryStatus: { status: 'delivering' } }),
        }],
      } });
      await sync.fetchPendingMessages('s1');
      const pending = storage.getState().sessionPending.s1;
      canonicalPendingBeforeLoss = status === 'discarded' ? pending.discarded : pending.messages;
      throw new Error('direct send response lost');
    });
    const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });
    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('ambiguous but committed');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });
    // The Home has the message; only its confirmation was lost, so the composer clears without a dialog.
    await waitForHomeGovernance(() => expect(canonicalPendingBeforeLoss).toBeDefined());
    await settleDirectSessionView();

    agentInput = findAgentInput(screen);
    const pending = storage.getState().sessionPending.s1;
    // Check admission outside the transport callback, whose errors are correctly
    // converted into transport failures rather than surfaced by the test runner.
    expect(canonicalPendingBeforeLoss).toEqual(expect.arrayContaining([
      expect.objectContaining({ localId: outboundLocalId, source: 'server_pending', text: 'ambiguous but committed' }),
    ]));
    expect(status === 'discarded' ? pending.discarded : pending.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ localId: outboundLocalId, source: 'server_pending', text: 'ambiguous but committed' }),
    ]));
    expect(readComposerText(agentInput)).toBe('');
    expect(modalAlertSpy).not.toHaveBeenCalled();
  });

  it('restores composer custody when only recovered history shares the outbound local id', async () => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    // This case recovers a persisted server transcript. A machine-only linked
    // Session instead correctly rejects that competing server history copy.
    storageState.sessions.s1.currentStorageState = 'hosted';
    syncSubmitMessageSpy.mockImplementationOnce(async (...args: unknown[]) => {
      const payload = args[0] as { localId: string };
      homes.answer(canonicalDraftScope.serverId, '/v1/sessions/s1/messages?scope=main', {
        body: { messages: [SessionMessageV1Schema.parse({
          id: 'history',
          seq: 1,
          localId: payload.localId,
          content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'older recovered prompt' } } },
          createdAt: 1,
          transcriptObservationProvenance: { kind: 'non_dependent', source: 'history' },
        })], hasMore: false },
      });
      const authority = await captureServerRequestAuthorityForServerAccountScope({
        scope: canonicalDraftScope,
        activeRequest: async (path, init) => {
          const { serverFetch } = await import('@/sync/http/client');
          return serverFetch(path, init);
        },
      });
      try {
        await sync.refreshSessionMessages('s1', { authority });
      } finally {
        await authority.release();
      }
      return { ok: false, error: 'direct send rejected before server custody' };
    });

    const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });
    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('new prompt with reused local id');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'session.pendingMessages.admissionRejected.targetUnavailable', expect.any(Array)));

    agentInput = findAgentInput(screen);
    const outbound = syncSubmitMessageSpy.mock.calls[0]?.[0];
    if (!outbound || typeof outbound !== 'object' || !('localId' in outbound)) throw new Error('Expected outbound Socket message');
    const recovered = Object.values(storage.getState().sessionMessages.s1.messagesById)
      .find((message) => message.kind === 'user-text' && message.realID === 'history');
    expect(recovered).toMatchObject({
      realID: 'history',
      localId: outbound.localId,
      kind: 'user-text',
      text: 'older recovered prompt',
      transcriptObservationProvenance: { kind: 'non_dependent', source: 'history' },
    });
    expect(readComposerText(agentInput)).toBe('new prompt with reused local id');
    expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'session.pendingMessages.admissionRejected.targetUnavailable', expect.any(Array));
  });

  it('restores submitted text without overwriting newer semantic choices after direct-session handoff failure', async () => {
    await seatMachineSendRelay();
    installExecutionRunTranscript(['run-old', 'run-new']);
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    const oldRecipient = { kind: 'execution_run' as const, runId: 'run-old' };
    const newRecipient = { kind: 'execution_run' as const, runId: 'run-new' };
    const releaseSubmit = createDeferred<void>();
    // The Run destination travels as the Send's canonical `recipient`; the receiving
    // host decides the refusal, and the composer must keep the person's newer choices.
    const sentInputs: Array<ReturnType<typeof SessionSendUserTextInputFieldsSchema.parse>> = [];
    await answerReviewedHostAction('session.message.send', async input => {
      sentInputs.push(SessionSendUserTextInputFieldsSchema.parse(input));
      await releaseSubmit.promise;
      return rejectUnavailableSessionInputV1('session.message.send.daemon');
    });

    draftValues.resetSessionDraftValueCachesForTests();
    draftValues.clearSessionDraftValuesForSession(canonicalDraftScope, 's1', { reason: 'sessionDelete' });
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient', oldRecipient);
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction', { v: 1, kind: 'send_now' });

    try {
      const screen = await renderSessionView({ routeServerId: canonicalDraftScope.serverId });
      let agentInput = findAgentInput(screen);
      await act(async () => {
        agentInput.props.onChangeText('send to old target');
      });

      let sendPromise: Promise<void> | undefined;
      await act(async () => {
        sendPromise = agentInput.props.onSend();
      });
      await waitForHomeGovernance(() => expect(sentInputs).toHaveLength(1));
      expect(sentInputs[0]).toMatchObject({
        message: 'send to old target',
        recipient: oldRecipient,
        requestedAction: { v: 1, kind: 'send_now' },
      });

      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient')).toEqual(oldRecipient);
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction')).toEqual({ v: 1, kind: 'send_now' });
      expect(syncSubmitMessageSpy).not.toHaveBeenCalled();

      draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient', newRecipient);
      draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction', { v: 1, kind: 'enqueue' });

      await act(async () => {
        releaseSubmit.resolve();
        await sendPromise;
      });
      await settleDirectSessionView();

      agentInput = findAgentInput(screen);
      expect(readComposerText(agentInput)).toBe('send to old target');
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient')).toEqual(newRecipient);
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction')).toEqual({ v: 1, kind: 'enqueue' });
      await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'session.pendingMessages.admissionRejected.targetUnavailable', expect.any(Array)));
      expect(sentInputs).toHaveLength(1);
      expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    } finally {
      releaseSubmit.resolve();
      await clearCanonicalSessionDraft();
    }
  });

  it.each(['primary', 'embedded'] as const)('keeps next-prompt mode with the shared draft until Send in the %s composer', async (kind) => {
    await seatMachineSendRelay();
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    settingsState.current = { ...settingsState.current, sessionPermissionModeApplyTiming: 'next_prompt' };
    const { storage } = await import('@/sync/domains/state/storage');
    const drafts = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const committed = storageState.sessions.s1.permissionMode;
    const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId, presentation: kind === 'embedded'
      ? { kind: 'embedded', composer: 'auto', permissionModePicker: ['default', 'read-only'] }
      : { kind: 'primary' } });
    await act(async () => { findAgentInput(screen).props.onPermissionModeChange('read-only'); });
    await settleDirectSessionView();
    expect(storage.getState().sessions.s1.permissionMode).toBe(committed);
    expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.value).toBe('read-only');
    expect(findAgentInput(screen).props.permissionMode).toBe('read-only');
    await act(async () => { findAgentInput(screen).props.onChangeText('use the selected mode'); });
    const permittedSettings = storage.getState().settings;
    storage.setState({ settings: settingsParse({ ...permittedSettings, actionsSettingsV1: {
      v: 1, actions: { 'session.message.send': { disabledSurfaces: ['ui'] } },
    } }) });
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(readComposerText(findAgentInput(screen))).toBe('use the selected mode');
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'actionConfirmations.turnedOffUnnamedMessage', [expect.objectContaining({ text: 'approvals.technicalDetails' }), expect.objectContaining({ text: 'common.ok' })]));
    storage.setState({ settings: permittedSettings });
    syncSubmitMessageSpy.mockImplementationOnce(async () => { throw new Error('Injected Send refusal'); });
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    // An untyped failure says nothing about arrival, so the Home is asked before the text returns.
    await vi.waitFor(() => expect(readComposerText(findAgentInput(screen))).toBe('use the selected mode'));
    expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.value).toBe('read-only');
    syncSubmitMessageSpy.mockClear();
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    expect(syncSubmitMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ message: {
      t: 'plain', v: expect.objectContaining({ meta: expect.objectContaining({ permissionMode: 'read-only' }) }),
    } }));
    expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1).toBeUndefined();
    await clearCanonicalSessionDraft();
  });

  it.each([true, false])('posts an update from the source Session and clears only a persisted result (%s)', async persisted => {
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    postUpdateRpcResponse = { sessionId: 's1', localId: 'report-input', persisted };
    const originalDraftScope = canonicalDraftScope;
    const { Modal } = await import('@/modal');
    vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
    const observedAlerts: Array<Readonly<{ args: unknown[]; stack: string }>> = [];
    modalAlertSpy.mockImplementation((...args: unknown[]) => observedAlerts.push({ args, stack: new Error().stack ?? '' }));
    try {
      const { homeServerId, serverId } = await restorePresentUserComposerHome();
      const screen = await renderSessionViewAndSettle({ routeServerId: serverId });
      await act(async () => { findAgentInput(screen).props.onChangeText('The requested change is ready.'); });
      await act(async () => { writeExistingSessionDraft({ scope: canonicalDraftScope, sessionId: 's1',
        patch: { routing: { recipient: { mode: 'manual', recipient: { kind: 'execution_run', runId: 'run-source' } },
          executionRunRequestedAction: { v: 1, kind: 'enqueue' } } } }); });
      expect(readCanonicalDraftRecipient()).toEqual({ kind: 'execution_run', runId: 'run-source' });
      await settleDirectSessionView();
      expect(readCanonicalDraftDelivery()).toEqual({ v: 1, kind: 'enqueue' });
      await act(async () => { findAgentInput(screen).props.onSend({ sessionMessage: { kind: 'post_update' } }); });
      await waitForHomeGovernance(() => expect(externalRpcRequests.filter(request => request.method === 'session.update.post').length
        + modalAlertSpy.mock.calls.length + syncSubmitMessageSpy.mock.calls.length).toBeGreaterThan(0));
      expect(externalRpcRequests.filter(request => request.method === 'session.update.post'), JSON.stringify({
        alerts: observedAlerts, confirmation: vi.mocked(Modal.confirm).mock.calls,
        artifacts: homes.artifacts(homeServerId).list(),
      })).toHaveLength(1);
      await settleDirectSessionView();
      if (persisted) await waitForHomeGovernance(() => expect(readComposerText(findAgentInput(screen))).toBe(''));
      expect(externalRpcRequests.filter(request => request.method === 'session.update.post')).toEqual([
        expect.objectContaining({ targetId: 's1', payload: { summary: 'The requested change is ready.' } }),
      ]);
      expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
      expect(readComposerText(findAgentInput(screen))).toBe(persisted ? '' : 'The requested change is ready.');
      expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.SESSION_AGENT_TRANSITION)).toHaveLength(0);
      expect(readCanonicalDraftRecipient()).toEqual({ kind: 'execution_run', runId: 'run-source' });
      expect(readCanonicalDraftDelivery()).toEqual({ v: 1, kind: 'enqueue' });
      const { readSessionMessagingDraftMutationAttempt } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
      expect(readSessionMessagingDraftMutationAttempt({ scope: canonicalDraftScope, sessionId: 's1' })).toBeNull();
      await clearCanonicalSessionDraft();
    } finally { postUpdateRpcResponse = undefined; canonicalDraftScope = originalDraftScope;
      vi.mocked(Modal.confirm).mockReset().mockResolvedValue(false); }
  });

  it('uploads a legacy file through the exact Account Session attachment context and rejects another Account', async () => {
    useCanonicalDraftScope();
    const originalDraftScope = canonicalDraftScope;
    try {
      const { homeServerId } = await restorePresentUserComposerHome();
      const peer = createSessionFixture({ id: 'peer-session', serverId: canonicalDraftScope.serverId });
      homes.answer(homeServerId, '/v2/sessions/peer-session', { body: createPlainSessionByIdResponseFixture(peer) });
      const { createTransferRecipientKeyPair } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption');
      const { sessionAttachmentsUploadFile } = await import('@/sync/domains/transfers/ops/uploadSessionAttachment');
      legacyAttachmentUpload = { recipient: createTransferRecipientKeyPair(), uploads: [] };
      const target = { ...canonicalDraftScope, sessionId: peer.id };
      const transferContext = sync.getSessionAttachmentTransferContext(peer.id, { purpose: 'attachmentUpload', target });
      expect(transferContext).toBeDefined();
      const request = { sessionId: peer.id, sessionTarget: target, transferContext,
        file: { kind: 'memory' as const, name: 'note.txt', bytes: new TextEncoder().encode('hello') }, messageLocalId: 'legacy-upload-message',
        config: { uploadLocation: 'workspace' as const, workspaceRelativeDir: '.happier/uploads', vcsIgnoreStrategy: 'none' as const,
          vcsIgnoreWritesEnabled: false, maxFileBytes: 1024 } };
      expect(await sessionAttachmentsUploadFile(request)).toMatchObject({ success: true,
        attachmentHandle: { v: 1, sessionId: peer.id, id: 'legacy-target-issued-1' } });
      const effectCount = externalRpcRequests.length;
      const wrongTarget = { ...target, accountId: 'different-account' };
      const wrongContext = sync.getSessionAttachmentTransferContext(peer.id, { purpose: 'attachmentUpload', target: wrongTarget });
      expect(await sessionAttachmentsUploadFile({ ...request, sessionTarget: wrongTarget, transferContext: wrongContext }))
        .toMatchObject({ success: false });
      expect(externalRpcRequests).toHaveLength(effectCount);
    } finally { canonicalDraftScope = originalDraftScope; }
  });

  it.each(['session_attachment_upload_checkpoint_stale', 'action_failed', 'a failed start on a shared computer'] as const)(
    'keeps the mounted own Session attachment for another try after %s',
    async failureCode => {
      const sharedStopped = failureCode === 'a failed start on a shared computer';
      const access = { custodian: { accountId: 'bob', displayName: 'Bob' }, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' } as const;
      installRunnerActiveDirectSubmitStatus();
      const originalDraftScope = canonicalDraftScope;
      const { homeServerId, serverId } = await restorePresentUserComposerHome();
      try {
        const { transferFeatures, transferMachine } = await import('@/components/sessions/files/sessionFileTransferTestkit');
        const { createTransferRecipientKeyPair } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption');
        legacyAttachmentUpload = { sessionId: 's1', recipient: createTransferRecipientKeyPair(), uploads: [] };
        featureEnabledState['attachments.uploads'] = true;
        storageState.machines['machine-1'] = { ...transferMachine({ id: 'machine-1', storageMode: 'plain', activeAt: Date.now() }), ...(sharedStopped ? { access } : {}) };
        if (sharedStopped) storageState.sessions.s1 = createSessionFixture({ ...storageState.sessions.s1, active: false });
        const features = createRootLayoutFeaturesResponse({ features: { machines: transferFeatures().features.machines },
          capabilities: { serverIdentity: { serverIdentityId: 'srv_composer_ask_home' } } });
        homes.answer(homeServerId, '/v1/features', { body: features });
        homes.answer(homeServerId, '/v1/features/authenticated', { body: features });
        const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        await getServerFeaturesSnapshot({ serverId, force: true });
        homes.answer(homeServerId, '/v2/sessions/s1', { body: createPlainSessionByIdResponseFixture(storageState.sessions.s1) });

        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7));
        const serverIdentityId = getServerProfileById(serverId)?.serverIdentityId;
        expect(serverIdentityId).toBeTruthy();
        const machine = {
          ...createPlainMachineRowFixture({ id: 'machine-1', accountId: canonicalDraftScope.accountId }),
          installationId: 'composer-ask-installation', installationPublicKey: encodeBase64(installation.publicKey),
          operationProtocolCapabilities: { finiteTransferRpc: { protocolVersions: [1] } },
          operationProtocolCapabilitiesRevision: 1,
          daemonState: encodePlainMachineStoredContent(storageState.machines['machine-1'].daemonState),
          ...(sharedStopped ? { access } : {}),
        };
        homes.answer(homeServerId, '/v1/machines', { body: [machine] });
        for (const actionId of ['action.spec.get', 'session.message.send'] as const) {
          homes.answer(homeServerId, `/v1/actions/${actionId}/execution-authorization`, { select: body => {
            const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'composer-send-root', installationRecipient: installationRecipientAnswerFixture(installation, 'composer-ask-installation'), binding: { accountId: canonicalDraftScope.accountId,
              authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId, machineId: 'machine-1',
              installationId: 'composer-ask-installation', custodianAccountId: canonicalDraftScope.accountId,
              accountEncryptionMode: 'plain', actionId, requestId: authorized.envelope.requestId,
              target: authorized.envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(authorized.envelope) } } };
          } });
        }
        homes.answer(homeServerId, '/v1/actions/action.spec.get', { select: body => {
          const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
          return { body: { v: 1, actionId: 'action.spec.get', requestId: envelope.requestId, execution: { ok: true,
            result: { actionSpec: actionSpecToActionDefinitionV1(getActionSpec('session.message.send'), { surface: 'ui', includeOutputSchema: false }) } } } };
        } });
        const sentInputs: unknown[] = [];
        homes.answer(homeServerId, '/v1/actions/session.message.send', { select: body => {
          const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
          if (envelope.v !== 1) throw new Error('Expected the plain composer fixture envelope');
          const input = getActionSpec('session.message.send').inputSchema.parse(envelope.input);
          if (!('message' in input)) throw new Error('Expected the user message fixture variant');
          sentInputs.push(input);
          return { body: { v: 1, actionId: 'session.message.send', requestId: envelope.requestId,
            execution: sentInputs.length === 1 ? { ok: false, errorCode: failureCode, error: failureCode }
              : { ok: true, result: { status: 'accepted', localId: input.localId } } } };
        } });

        const drafts: readonly AttachmentDraft[] = [{
          id: 'legacy-file', source: { kind: 'memory', name: 'note.txt', bytes: new TextEncoder().encode('hello'), mimeType: 'text/plain' },
          status: 'pending',
        }];
        const { writeSessionAttachmentDrafts, resolveSessionAttachmentDraftScope } =
          await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
        writeSessionAttachmentDrafts(resolveSessionAttachmentDraftScope({ ...canonicalDraftScope, sessionId: 's1' }), drafts);
        const screen = await renderSessionViewAndSettle({ routeServerId: serverId, initialAttachmentDrafts: drafts });
        homes.answer(homeServerId, '/v1/machines/machine-1', { body: { machine } });
        const message = 'Read the attached note.';
        await act(async () => { findAgentInput(screen).props.onChangeText(message); });
        expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
        const { submitSessionDraft } = await import('@/components/sessions/composer/submitSessionDraft');
        const sessionTarget = { ...canonicalDraftScope, sessionId: 's1' };
        const { readSessionComposerPresentationTargetAtAddress } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
        expect(readSessionComposerPresentationTargetAtAddress(sessionTarget)?.readScope?.()).toEqual(canonicalDraftScope);
        const send = async (attempt: number) => {
          const requestStart = homes.requests.length;
          const rpcStart = externalRpcRequests.length;
          let result: Awaited<ReturnType<typeof submitSessionDraft>> | undefined;
          await act(async () => { result = await submitSessionDraft({ sessionTarget }); });
          expect(sentInputs, JSON.stringify({ result: result?.ok === false ? result.errorCode : result?.ok,
            requests: homes.requests.slice(requestStart).map(({ path }) => path),
            rpc: externalRpcRequests.slice(rpcStart).map(({ method }) => method) })).toHaveLength(attempt);
          return result;
        };
        const attemptedInput = (attachmentId: string) => ({
          sessionId: 's1', message,
          structuredInput: { v: 1, sessionAttachments: [{ v: 1, sessionId: 's1', id: attachmentId }] },
        });
        if (sharedStopped) {
          // The Session has to run before it can take the file. Its start fails, so the person keeps what they wrote and attached.
          const sending = send(0);
          await waitForHomeGovernance(() => expect(homes.requests.some(({ method, path }) => method === 'POST' && path === '/v2/sessions/s1/pending')).toBe(true));
          const { storage } = await import('@/sync/domains/state/storage');
          await act(async () => { storage.setState({ sessions: { ...storage.getState().sessions, s1: { ...storage.getState().sessions.s1!,
            pendingActivationAuthorization: { status: 'failed', requestId: 'this-start', requestedAt: 2, failureCode: 'runtime_start_failed' } } } }); });
          await expect(sending).resolves.toMatchObject({ ok: false });
          expect(readComposerText(findAgentInput(screen))).toBe(message);
          expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
          expect(legacyAttachmentUpload.uploads).toEqual([]);
          return;
        }
        await expect(send(1)).resolves.toMatchObject({ ok: false, errorCode: failureCode });
        expect(sentInputs[0]).toMatchObject(attemptedInput('legacy-target-issued-1'));
        expect(readComposerText(findAgentInput(screen))).toBe(message);
        expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
        expect(legacyAttachmentUpload.uploads).toHaveLength(1);

        await send(2);
        const retriesUpload = failureCode === 'session_attachment_upload_checkpoint_stale';
        expect(sentInputs).toHaveLength(2);
        expect(sentInputs[1]).toMatchObject(attemptedInput(retriesUpload ? 'legacy-target-issued-2' : 'legacy-target-issued-1'));
        expect(legacyAttachmentUpload.uploads).toHaveLength(retriesUpload ? 2 : 1);
        // The HTTP fixture records admission, while the live Session publishes
        // the accepted input that settles the on-screen draft.
      } finally {
        const { clearSessionAttachmentDrafts, resolveSessionAttachmentDraftScope } =
          await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
        clearSessionAttachmentDrafts(resolveSessionAttachmentDraftScope({ ...canonicalDraftScope, sessionId: 's1' }));
        await clearCanonicalSessionDraft();
        canonicalDraftScope = originalDraftScope;
      }
    },
  );

  it.each([false, true, 'media', 'media_partial', 'media_approval', 'media_cancel', 'review', 'legacy', 'legacy_only', 'legacy_retry', 'legacy_stale'] as const)('asks another Session through the shared Action without sending the source Agent a duplicate question (context: %s)', async content => {
    const withBrowserContext = content === true;
    const withMedia = content === 'media' || content === 'media_partial' || content === 'media_approval' || content === 'media_cancel';
    const withApproval = content === 'media_approval' || content === 'media_cancel';
    const withPartial = content === 'media_partial';
    const withReview = content === 'review';
    const withLegacyRetry = content === 'legacy_retry';
    const withLegacyStale = content === 'legacy_stale';
    const withLegacy = content === 'legacy' || content === 'legacy_only' || withLegacyRetry || withLegacyStale;
    const messageText = content === 'legacy_only' ? '' : 'What did you find?';
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    if (withReview) {
      featureEnabledState['files.reviewComments'] = true;
      reviewCommentDraftsState.current = [{ id: 'included-source-review', filePath: 'src/included.ts', source: 'file',
        anchor: { kind: 'fileLine', startLine: 12 }, snapshot: { selectedLines: ['const included = true;'], beforeContext: [], afterContext: [] },
        body: 'Preserve this original source evidence.', createdAt: 1 },
      { id: 'excluded-source-review', filePath: 'src/excluded.ts', source: 'file', anchor: { kind: 'fileLine', startLine: 20 },
        snapshot: { selectedLines: ['const excluded = true;'], beforeContext: [], afterContext: [] },
        body: 'Keep this excluded review draft.', includeInPrompt: false, createdAt: 2 }];
    }
    const originalDraftScope = canonicalDraftScope;
    try {
    const { homeServerId, serverId } = await restorePresentUserComposerHome();
    if (withLegacy) {
      const { transferFeatures, transferMachine } = await import('@/components/sessions/files/sessionFileTransferTestkit');
      const { createTransferRecipientKeyPair } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption');
      legacyAttachmentUpload = { recipient: createTransferRecipientKeyPair(), uploads: [] };
      featureEnabledState['attachments.uploads'] = true;
      storageState.machines['machine-1'] = transferMachine({ id: 'machine-1', storageMode: 'plain', activeAt: Date.now() });
      const features = createRootLayoutFeaturesResponse({ features: { machines: transferFeatures().features.machines },
        capabilities: { serverIdentity: { serverIdentityId: 'srv_composer_ask_home' } } });
      homes.answer(homeServerId, '/v1/features', { body: features });
      homes.answer(homeServerId, '/v1/features/authenticated', { body: features });
      const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
      await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
    }
    const mediaHandle = ComposerContentHandleV1Schema.parse({ v: 1, id: 'original-source-media',
      executionTarget: { serverId: canonicalDraftScope.serverId, machineId: 'machine-1' },
      owner: { pluginId: 'acme.issues', localId: 'issue' }, mediaKind: 'image', mimeType: 'image/png',
      name: 'picture.png', sizeBytes: 4, sha256: 'a'.repeat(64) });
    const mediaAttachment = ComposerAttachmentDraftV1Schema.parse({ v: 1, instanceId: 'media-instance',
      attachment: mediaHandle.owner, key: 'picture', value: { caption: 'The exact image' },
      presentation: { label: 'Picture', typeLabel: 'Issue' }, content: { kind: 'stagedMedia', handle: mediaHandle } });
    if (withMedia) {
      const projection = connectedAccountProjection?.projection ?? readyAgentInventory.projection;
      connectedAccountProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
        projection: { ...projection, familiesById: { ...projection?.familiesById,
          composerAttachments: { family: 'composerAttachments', entriesById: { 'acme.issues/issue': {
            id: 'acme.issues/issue', pluginId: 'acme.issues', identity: mediaHandle.owner, occurrenceId: 'issue-generation-a',
            definition: { id: 'issue', title: 'Issue', icon: 'warning', cardinality: 'many',
              valueSchema: { type: 'object' }, preparedValueSchema: { type: 'object' }, runtime: { prepareForSend: true } },
          } } },
        } },
      });
    }
    // Only a running Session takes files; a stopped one is started first.
    const peer = createSessionFixture({ id: 'peer-session', serverId: canonicalDraftScope.serverId,
      ...(withLegacy ? { active: true } : {}) });
    homes.answer(homeServerId, '/v2/sessions/peer-session', { body: createPlainSessionByIdResponseFixture(peer) });
    if (withPartial) {
      const second = createSessionFixture({ id: 'second-peer', serverId: canonicalDraftScope.serverId });
      homes.answer(homeServerId, '/v2/sessions/second-peer', { body: createPlainSessionByIdResponseFixture(second) });
      const features = createRootLayoutFeaturesResponse({ features: { sessions: { enabled: true,
        filteredListing: { enabled: true } } }, capabilities: { serverIdentity: { serverIdentityId: 'srv_composer_ask_home' } } });
      homes.answer(homeServerId, '/v1/features', { body: features });
      homes.answer(homeServerId, '/v1/features/authenticated', { body: features });
      const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
      await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
      homes.answer(homeServerId, 'POST /v2/sessions/query', { select: body => {
        const query = SessionListQueryV1Schema.parse(body);
        expect(query).toMatchObject({ underSessionId: 's1', scope: 'all_accessible', includeInactive: true });
        return { body: createSessionListSourceFixture({
          sessions: query.storage === 'archived' ? [] : [peer, second].map(session => ({
            ...SessionCurrentProjectionRecordV1Schema.parse({ ...createPlainSessionByIdResponseFixture(session).session,
              manager: { sessionId: 's1' } }), viewer: createSessionOwnerViewerFixture(session),
          })), nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false,
        }) };
      } });
    }
    const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7));
    const serverIdentityId = getServerProfileById(canonicalDraftScope.serverId)?.serverIdentityId;
    expect(serverIdentityId).toBeTruthy();
    const askMachine = {
      ...createPlainMachineRowFixture({ id: 'machine-1', accountId: canonicalDraftScope.accountId }),
      installationId: 'composer-ask-installation', installationPublicKey: encodeBase64(installation.publicKey),
      operationProtocolCapabilities: { sessionMessageReply: { protocolVersions: [1] } }, operationProtocolCapabilitiesRevision: 1,
      ...(withLegacy ? { operationProtocolCapabilities: { sessionMessageReply: { protocolVersions: [1] }, finiteTransferRpc: { protocolVersions: [1] } },
        daemonState: encodePlainMachineStoredContent(storageState.machines['machine-1'].daemonState) } : {}),
    };
    homes.answer(homeServerId, '/v1/machines', { body: [askMachine] });
    // A reply Ask reads the target Machine's declared capability through the exact-row batch, not the list.
    homes.answer(homeServerId, 'POST /v1/machines/read-batch', { select: async body => ({
      body: await createMachineReadBatchResponseFixture(body, id => id === askMachine.id ? askMachine : null).json(),
    }) });
    // The composer retains the Ask's result in the source Session transcript through the Home's message write.
    homes.answer(homeServerId, 'POST /v2/sessions/s1/messages', { select: body => {
      const localId = String((body as { localId?: unknown }).localId);
      return { body: { didWrite: true, message: { id: `source-ask-${localId}`, localId, seq: 1, createdAt: 10 } } };
    } });
    for (const actionId of ['action.spec.get', 'session.message.send'] as const) homes.answer(homeServerId, `/v1/actions/${actionId}/execution-authorization`, { select: body => {
      const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
      return { body: { v: 1, token: 'composer-ask-root', installationRecipient: installationRecipientAnswerFixture(installation, 'composer-ask-installation'), binding: { accountId: canonicalDraftScope.accountId,
        authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId, machineId: 'machine-1',
        installationId: 'composer-ask-installation', custodianAccountId: canonicalDraftScope.accountId,
        accountEncryptionMode: 'plain', actionId, requestId: authorized.envelope.requestId,
        target: authorized.envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(authorized.envelope) } } };
    } });
    homes.answer(homeServerId, '/v1/actions/action.spec.get', { select: body => {
      const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
      return { body: { v: 1, actionId: 'action.spec.get', requestId: authorized.envelope.requestId, execution: { ok: true,
        result: { actionSpec: actionSpecToActionDefinitionV1(getActionSpec('session.message.send'), { surface: 'ui', includeOutputSchema: false }) } } } };
    } });
    let boundaryFailure: unknown;
    const leafAttempts = new Map<string, number>();
    homes.answer(homeServerId, '/v1/actions/session.message.send', { select: body => {
      try {
      const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
      if (authorized.envelope.v !== 1) throw new Error('Expected the plain composer fixture envelope');
      expect(openExternalActionRequesterAccountContextV1({ authorization: authorized.executionAuthorization,
        purpose: { kind: 'external_action' }, machineId: 'machine-1', installationId: 'composer-ask-installation',
        serverIdentityId: serverIdentityId!, installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true }))
        .toMatchObject({ invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user',
          defaultSessionId: 's1' } });
      const leafSessionId = typeof authorized.envelope.input === 'object' && authorized.envelope.input !== null
        && 'sessionId' in authorized.envelope.input && typeof authorized.envelope.input.sessionId === 'string'
        ? authorized.envelope.input.sessionId : '';
      expect(withPartial ? ['peer-session', 'second-peer'] : ['peer-session']).toContain(leafSessionId);
      const leafAttempt = (leafAttempts.get(leafSessionId) ?? 0) + 1;
      leafAttempts.set(leafSessionId, leafAttempt);
      expect(authorized.envelope).toMatchObject({ input: { sessionId: leafSessionId, message: withReview
        ? expect.stringContaining('Preserve this original source evidence.') : messageText,
        reply: 'return', returnToSessionId: 's1', localId: expect.any(String) } });
      expect(authorized.envelope.input).not.toHaveProperty('recipient');
      if (withBrowserContext) expect(authorized.envelope.input).toMatchObject({ structuredInput: { browserContext: {
        contexts: [expect.objectContaining({ contextId: 'browser-page', kind: 'browserPageReference', url: 'https://example.test/page' })],
      } } });
      if (withMedia) expect(authorized.envelope.input).toMatchObject({ structuredInput: { composerAttachments: [
        { ...mediaAttachment, content: { kind: 'stagedMedia', handle: { ...mediaHandle,
          id: leafSessionId === 'peer-session' ? 'target-captured' : `target-${leafSessionId}` } } },
      ] } });
      if (withReview) expect(authorized.envelope.input).toMatchObject({ structuredInput: { reviewComments: {
        sessionId: 's1', comments: [expect.objectContaining({ id: 'included-source-review', filePath: 'src/included.ts',
          snapshot: { selectedLines: ['const included = true;'], beforeContext: [], afterContext: [] } })],
      } } });
      if (withLegacy) {
        expect(authorized.envelope.input).toMatchObject({ structuredInput: { sessionAttachments: [
          { v: 1, sessionId: 'peer-session', id: withLegacyStale ? `legacy-target-issued-${leafAttempt}` : 'legacy-target-issued-1' },
        ] } });
        expect(JSON.stringify(authorized.envelope.input)).not.toContain('/source/previous-upload.txt');
        expect(externalRpcRequests.some(request => request.method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE)).toBe(true);
        expect(authorized.envelope.input).toMatchObject({ localId: legacyAttachmentUpload?.uploads[0]?.messageLocalId });
      }
      const localId = typeof authorized.envelope.input === 'object' && authorized.envelope.input !== null
        && 'localId' in authorized.envelope.input ? authorized.envelope.input.localId : undefined;
      if (withLegacyStale && leafAttempt === 1) return { body: { v: 1, actionId: 'session.message.send',
        requestId: authorized.envelope.requestId, execution: { ok: false,
          errorCode: 'session_attachment_upload_checkpoint_stale', error: 'session_attachment_upload_checkpoint_stale' } } };
      const result = (withPartial && leafSessionId === 'second-peer' && leafAttempt === 1) || (withLegacyRetry && leafAttempt === 1)
        ? { status: 'outcomeUnknown', localId, code: 'session_input_admission_identity_mismatch' }
        : { status: !withLegacyStale && leafAttempt > 1 && leafSessionId === 'peer-session' ? 'alreadyAccepted' : 'accepted', localId };
      return { body: { v: 1, actionId: 'session.message.send', requestId: authorized.envelope.requestId, execution: { ok: true, result } } };
      } catch (error) { boundaryFailure = error; throw error; }
    } });
    const { createBrowserContextState, attachBrowserContextToComposer } = await import('@/sync/domains/browser/context');
    const { BrowserContextItemV1Schema } = await import('@happier-dev/protocol/browser/context/v1');
    const item = BrowserContextItemV1Schema.parse({ v: 1, kind: 'browserPageReference', contextId: 'browser-page',
      sourceViewId: 'browser-view', sourceAdapterKind: 'localPreview', fidelity: 'previewProxy', capturedAtMs: 1,
      navigationGeneration: 1, lifecycleState: 'available', redactionLevel: 'metadataOnly', url: 'https://example.test/page' });
    const browser = attachBrowserContextToComposer({ ...createBrowserContextState(), itemsById: { [item.contextId]: item },
      itemOrder: [item.contextId] }, { attachmentId: 'browser-attachment', contextId: item.contextId });
    if (browser.status !== 'attached') throw new Error('Expected attached browser page fixture');
    const unrelatedLegacyCheckpoint = { id: 'legacy-file', uploadedPath: '/other-target/note.txt', uploadedSizeBytes: 5,
      target: { ...canonicalDraftScope, sessionId: 'other-peer' },
      executionTarget: { serverId: canonicalDraftScope.serverId, machineId: 'other-machine' },
      messageLocalId: 'other-attempt', attachmentHandle: { v: 1 as const, sessionId: 'other-peer', id: 'other-issued' } };
    const legacyDrafts: readonly AttachmentDraft[] = [{ id: 'legacy-file', source: {
        kind: 'memory', name: 'note.txt', bytes: new TextEncoder().encode('hello'), mimeType: 'text/plain',
      }, status: 'uploaded', uploadedPath: '/source/previous-upload.txt', uploadedSizeBytes: 99,
        sha256: 'source-checkpoint', attachmentHandle: { v: 1, sessionId: 's1', id: 'source-issued' },
        ...(withLegacyStale ? { targetUploadedCheckpoints: [unrelatedLegacyCheckpoint] } : {}) }];
    if (withLegacy) {
      const { writeSessionAttachmentDrafts } = await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
      const { composerRefV1Key } = await import('@happier-dev/protocol/plugins/ui/composerRef');
      writeSessionAttachmentDrafts({ ...canonicalDraftScope, sessionId: 's1',
        occurrenceId: composerRefV1Key({ kind: 'session', sessionId: 's1' }) }, legacyDrafts);
    }
    const screen = await renderSessionViewAndSettle({ routeServerId: serverId,
      ...(withLegacy ? { initialAttachmentDrafts: legacyDrafts } : {}),
      ...(withBrowserContext ? { browserContextStateForComposer: browser.state } : {}) });
    if (withLegacy) expect(findAgentInput(screen).props.hasSendableAttachments,
      JSON.stringify({ attachmentsEnabled: featureEnabledState['attachments.uploads'],
        machines: storage.getState().machineListByServerId,
        attachmentProps: findAgentInput(screen).props.attachments })).toBe(true);
    await act(async () => { findAgentInput(screen).props.onChangeText(messageText); });
    if (withMedia) {
      await act(async () => { draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments', [mediaAttachment]); });
      await settleDirectSessionView();
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments')).toEqual([mediaAttachment]);
    }
    const sourceArm = withBrowserContext ? null : sourceContinuationFixture();
    await act(async () => { writeExistingSessionDraft({ scope: canonicalDraftScope, sessionId: 's1',
      patch: { routing: sourceArm ? { agentContinuation: StrictJsonValueSchema.parse(sourceArm) }
        : { recipient: { mode: 'manual', recipient: { kind: 'execution_run', runId: 'run-source' } },
          executionRunRequestedAction: { v: 1, kind: 'enqueue' } } } }); });
    expect(readCanonicalDraftRecipient()).toEqual(withBrowserContext ? { kind: 'execution_run', runId: 'run-source' } : undefined);
    await settleDirectSessionView();
    const beforeSubmit = readCurrentSessionDraftDocument();
    expect(beforeSubmit?.target.kind === 'session' ? beforeSubmit.target.routing.agentContinuation.value : undefined).toEqual(sourceArm);
    const target = withPartial ? { selector: 'workers' as const, of: 's1' } : 'peer-session';
    if (withApproval) await homes.requireUiApproval(homeServerId, 'session.message.send');
    // The person's own Ask confirms in place through the native review; it creates no Inbox Artifact.
    const confirmation = withApproval ? (await import('@/dev/testkit/harness/nativeConfirmation')).holdNativeConfirmation() : null;
    await act(async () => { findAgentInput(screen).props.onSend({ sessionMessage: { kind: 'ask', target } }); });
    if (confirmation) {
      await waitForHomeGovernance(() => expect(confirmation.presented).toHaveLength(1));
      await settleDirectSessionView();
      expect(homes.artifacts(homeServerId).list()).toHaveLength(0);
      expect(composerMediaCaptureIds.has('source-captured')).toBe(true);
      expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(0);
      if (content === 'media_cancel') await act(async () => { screen.unmount(); });
      await act(async () => { confirmation.settle(true); });
      if (content === 'media_cancel') {
        await settleDirectSessionView();
        expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(0);
        expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments')).toEqual([mediaAttachment]);
        expect(composerMediaCaptureIds.has('source-captured')).toBe(false);
        await clearCanonicalSessionDraft();
        return;
      }
    }
    await waitForHomeGovernance(() => expect(syncSubmitMessageSpy.mock.calls.length
      + homes.requestsFor('/v1/actions/session.message.send').length + modalAlertSpy.mock.calls.length).toBeGreaterThan(0));
    expect(boundaryFailure).toBeUndefined();
    if (withPartial) {
      await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/session.message.send').length === 2
        || modalAlertSpy.mock.calls.length > 0).toBe(true));
      expect(homes.requestsFor('/v1/actions/session.message.send'), JSON.stringify({
        alerts: modalAlertSpy.mock.calls, query: homes.requestsFor('/v2/sessions/query').map(({ serverId, path, input }) => ({ serverId, path, input })),
        rpc: externalRpcRequests.map(request => ({ method: request.method, payload: request.payload })),
      })).toHaveLength(2);
      await settleDirectSessionView();
      expect(boundaryFailure).toBeUndefined();
      expect(readComposerText(findAgentInput(screen))).toBe('What did you find?');
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments')).toEqual([mediaAttachment]);
      const { readSessionMessagingDraftMutationAttempt } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
      const retry = readSessionMessagingDraftMutationAttempt({ scope: canonicalDraftScope, sessionId: 's1' });
      expect(retry?.localId).toEqual(expect.any(String));
      expect(composerMediaCaptureIds.has('target-captured')).toBe(true);
      const releases = externalRpcRequests.filter(request => request.method === RPC_METHODS.DAEMON_TRANSFER_COMPOSER_MEDIA_RELEASE);
      expect(releases.map(request => typeof request.payload === 'object' && request.payload !== null
        && 'handle' in request.payload ? ComposerContentHandleV1Schema.parse(request.payload.handle).id : null))
        .not.toContain(mediaHandle.id);
      // The first attempt settles as a partial delivery before the person retries.
      await waitForHomeGovernance(() => expect(modalAlertSpy.mock.calls.map(call => call[0])).toContain('session.participants.talk.partialTitle'));
      const previousAlerts = modalAlertSpy.mock.calls.length;
      await act(async () => { findAgentInput(screen).props.onSend({ sessionMessage: { kind: 'ask', target } }); });
      // The retry skips the leaf the target already accepted and re-sends only the one it never acknowledged.
      await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/session.message.send').length === 3
        || modalAlertSpy.mock.calls.length > previousAlerts).toBe(true));
      expect(homes.requestsFor('/v1/actions/session.message.send'), JSON.stringify({ alerts: modalAlertSpy.mock.calls,
        rpc: externalRpcRequests.map(request => ({ method: request.method, payload: request.payload })),
      })).toHaveLength(3);
      const localIds = homes.requestsFor('/v1/actions/session.message.send').map(request => {
        const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(request.input);
        return authorized.envelope.v === 1 && typeof authorized.envelope.input === 'object' && authorized.envelope.input !== null
          && 'localId' in authorized.envelope.input ? authorized.envelope.input.localId : null;
      });
      expect(localIds).toEqual([retry!.localId, retry!.localId, retry!.localId]);
    }
    if (withLegacyRetry || withLegacyStale) {
      await waitForHomeGovernance(() => expect(findAgentInput(screen).props.isSending).toBe(false));
      expect(boundaryFailure).toBeUndefined();
      expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(1);
      expect(readComposerText(findAgentInput(screen))).toBe(messageText);
      expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
      const { readSessionAttachmentDrafts } = await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
      const { composerRefV1Key } = await import('@happier-dev/protocol/plugins/ui/composerRef');
      const draftScope = { ...canonicalDraftScope, sessionId: 's1',
        occurrenceId: composerRefV1Key({ kind: 'session', sessionId: 's1' }) };
      const { readSessionMessagingDraftMutationAttempt } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
      const retry = readSessionMessagingDraftMutationAttempt({ scope: canonicalDraftScope, sessionId: 's1' });
      expect(retry?.localId).toEqual(expect.any(String));
      expect(readSessionAttachmentDrafts(draftScope)).toMatchObject([{
        id: 'legacy-file', uploadedPath: '/source/previous-upload.txt', uploadedSizeBytes: 99,
        sha256: 'source-checkpoint', attachmentHandle: { v: 1, sessionId: 's1', id: 'source-issued' },
        targetUploadedCheckpoints: withLegacyStale ? [] : [{ target: { ...canonicalDraftScope, sessionId: 'peer-session' },
          executionTarget: { serverId: canonicalDraftScope.serverId, machineId: 'machine-1' },
          messageLocalId: retry!.localId, uploadedPath: '/target/note-1.txt',
          attachmentHandle: { v: 1, sessionId: 'peer-session', id: 'legacy-target-issued-1' } }],
      }]);
      expect(legacyAttachmentUpload?.uploads).toHaveLength(1);
      const previousAlerts = modalAlertSpy.mock.calls.length;
      await act(async () => { findAgentInput(screen).props.onSend({ sessionMessage: { kind: 'ask', target } }); });
      await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/session.message.send').length === 2
        || modalAlertSpy.mock.calls.length > previousAlerts).toBe(true));
      expect(boundaryFailure).toBeUndefined();
      const inputs = homes.requestsFor('/v1/actions/session.message.send').map(request => {
        const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.parse(request.input);
        if (authorized.envelope.v !== 1) throw new Error('Expected the plain composer fixture envelope');
        return authorized.envelope.input;
      });
      expect(inputs).toHaveLength(2);
      expect(inputs[0]).toMatchObject({ localId: retry!.localId });
      expect(inputs[1]).toEqual(withLegacyStale ? { ...inputs[0] as object,
        structuredInput: { v: 1, sessionAttachments: [{ v: 1, sessionId: 'peer-session', id: 'legacy-target-issued-2' }] } } : inputs[0]);
      expect(legacyAttachmentUpload?.uploads).toHaveLength(withLegacyStale ? 2 : 1);
      expect(legacyAttachmentUpload?.uploads[0]).toMatchObject({ path: '/target/note-1.txt',
        attachmentId: 'legacy-target-issued-1', messageLocalId: retry!.localId,
        bytes: [...new TextEncoder().encode('hello')] });
      if (withLegacyStale) expect(legacyAttachmentUpload?.uploads[1]).toMatchObject({ path: '/target/note-2.txt',
        attachmentId: 'legacy-target-issued-2', messageLocalId: retry!.localId, bytes: [...new TextEncoder().encode('hello')] });
    }
    expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(withPartial ? 3 : withLegacyRetry || withLegacyStale ? 2 : 1);
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(externalRpcRequests.filter(request => request.method === RPC_METHODS.SESSION_AGENT_TRANSITION)).toHaveLength(0);
    await waitForHomeGovernance(() => {
      expect(boundaryFailure).toBeUndefined();
      if (withLegacy) expect(findAgentInput(screen).props.isSending).toBe(false);
      expect(readComposerText(findAgentInput(screen))).toBe('');
    });
    if (withLegacy) expect(findAgentInput(screen).props.hasSendableAttachments).toBe(false);
    if (withLegacyRetry || withLegacyStale) {
      const { readSessionMessagingDraftMutationAttempt } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
      expect(readSessionMessagingDraftMutationAttempt({ scope: canonicalDraftScope, sessionId: 's1' })).toBeNull();
    }
    await settleDirectSessionView();
    const retained = readCurrentSessionDraftDocument();
    expect(retained?.target.kind === 'session' ? retained.target.routing.agentContinuation.value : undefined).toEqual(sourceArm);
    expect(readCanonicalDraftRecipient()).toEqual(withBrowserContext ? { kind: 'execution_run', runId: 'run-source' } : undefined);
    if (withBrowserContext) expect(readCanonicalDraftDelivery()).toEqual({ v: 1, kind: 'enqueue' });
    if (withReview) expect(Object.values(storage.getState().reviewCommentsDraftsByWorkspaceCacheKey).flat()
      .map(draft => draft.id)).toEqual(['excluded-source-review']);
    if (withMedia) {
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments')).toEqual([]);
      await settleDirectSessionView();
      expect(externalRpcRequests).toEqual(expect.arrayContaining([
        expect.objectContaining({ method: RPC_METHODS.DAEMON_TRANSFER_COMPOSER_MEDIA_RELEASE,
          payload: { handle: mediaHandle, claimant: {
            composer: { kind: 'session', sessionId: 's1' }, attachmentInstanceId: mediaAttachment.instanceId,
          } } }),
      ]));
    }
    if (withPartial) {
      const { readSessionMessagingDraftMutationAttempt } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
      expect(readSessionMessagingDraftMutationAttempt({ scope: canonicalDraftScope, sessionId: 's1' })).toBeNull();
      expect(composerMediaCaptureIds).toEqual(new Set(['target-captured', 'target-second-peer']));
      expect(draftValues.readSessionDraftValue(canonicalDraftScope, 's1', 'structuredInput.composerAttachments')).toEqual([]);
      // One lookup per leaf of the first attempt; the retry resumes the unresolved leaf instead of resolving both again.
      expect(homes.requestsFor('/v2/sessions/query').length).toBeGreaterThanOrEqual(2);
    }
    await clearCanonicalSessionDraft();
    } finally { canonicalDraftScope = originalDraftScope; }
  });

  it('holds a Send for the person\u2019s confirmation and returns its text to the box when it is declined', async () => {
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    renderRealAgentInputPermissionSurfaceState.current = true;
    const screen = await renderSessionViewAndSettle();
    await homes.requireUiApproval(canonicalDraftScope.serverId, 'session.message.send');
    // The person's own Send confirms in place through the native review; it creates no Inbox Artifact.
    const confirmation = (await import('@/dev/testkit/harness/nativeConfirmation')).holdNativeConfirmation();
    await act(async () => { findAgentInput(screen).props.onChangeText('wait for my approval'); });
    await act(async () => { findAgentInput(screen).props.onSend(); });
    await waitForHomeGovernance(() => expect(confirmation.presented).toHaveLength(1));
    expect(homes.artifacts(canonicalDraftScope.serverId).list()).toHaveLength(0);
    expect(readComposerText(findAgentInput(screen))).toBe('');
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    // Declining returns the draft and sends nothing, without presenting an error.
    confirmation.settle(false);
    await settleDirectSessionView();
    expect(readComposerText(findAgentInput(screen))).toBe('wait for my approval');
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(modalAlertSpy.mock.calls.some(([title]) => title === 'common.error')).toBe(false);
    await clearCanonicalSessionDraft();
  });

  it.each([
    { caller: 'a guest who may not approve', approves: false },
    { caller: 'a guest who may approve', approves: true },
  ])('keeps a permission mode chosen by $caller for their next message', async ({ approves }) => {
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    storageState.sessions.s1 = { ...storageState.sessions.s1,
      access: createSessionAccessFixture('edit', { approveRuntimePermissions: approves }) };
    const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId });
    const offered = findAgentInput(screen).props.allowedPermissionModes;
    if (approves) expect(offered).toBeNull();
    else {
      expect(offered).toEqual(expect.arrayContaining(['default', 'read-only', 'safe-yolo']));
      expect(offered).not.toContain('yolo');
      expect(offered).not.toContain('bypassPermissions');
    }
    await act(async () => { findAgentInput(screen).props.onPermissionModeChange('read-only'); });
    await settleDirectSessionView();
    expect(readCurrentSessionDraftDocument()?.extensions.happier?.nextPromptPermissionModeV1?.value)
      .toBe('read-only');
    expect(modalAlertSpy).not.toHaveBeenCalled();
    await clearCanonicalSessionDraft();
  });

  it('shows permission-mode policy refusal without changing the current mode', async () => {
    installRunnerActiveDirectSubmitStatus();
    const screen = await renderSessionViewAndSettle();
    const committed = storage.getState().sessions.s1.permissionMode;
    const permittedSettings = storage.getState().settings;
    storage.setState({ settings: settingsParse({ ...permittedSettings, actionsSettingsV1: {
      v: 1, actions: { 'session.permission_mode.set': { disabledSurfaces: ['ui'] } },
    } }) });
    await act(async () => { findAgentInput(screen).props.onPermissionModeChange('read-only'); });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'actionConfirmations.turnedOffUnnamedMessage', [expect.objectContaining({ text: 'approvals.technicalDetails' }), expect.objectContaining({ text: 'common.ok' })]));
    expect(storage.getState().sessions.s1.permissionMode).toBe(committed);
  });

  it.each(['session.mode.set', SESSION_CONFIG_OPTION_SET_ACTION_ID_V1] as const)('shows %s policy refusal through the same typed composer feedback', async (actionId) => {
    installRunnerActiveDirectSubmitStatus();
    storageState.sessions.s1.metadata = {
      ...storageState.sessions.s1.metadata,
      sessionModesV1: { v: 1, agentId: 'codex', updatedAt: 1, currentModeId: 'default',
        availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] },
    };
    const screen = await renderSessionViewAndSettle();
    const permittedSettings = storage.getState().settings;
    storage.setState({ settings: settingsParse({ ...permittedSettings, actionsSettingsV1: {
      v: 1, actions: { [actionId]: { disabledSurfaces: ['ui'] } },
    } }) });
    await act(async () => {
      const input = findAgentInput(screen);
      if (actionId === 'session.mode.set') input.props.onAcpSessionModeChange('plan');
      else input.props.onAcpConfigOptionChange('thinking', 'high');
    });
    await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalled());
    expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'actionConfirmations.turnedOffUnnamedMessage', [expect.objectContaining({ text: 'approvals.technicalDetails' }), expect.objectContaining({ text: 'common.ok' })]);
  });

  it('holds an Agent-mode change for the person\u2019s confirmation and does not apply it when declined', async () => {
    const { readAcpSessionModeIntentFromMetadata } = await import('@happier-dev/agents');
    installRunnerActiveDirectSubmitStatus();
    storageState.sessions.s1.metadata = {
      ...storageState.sessions.s1.metadata,
      sessionModesV1: { v: 1, agentId: 'codex', updatedAt: 1, currentModeId: 'default',
        availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] },
    };
    const screen = await renderSessionViewAndSettle();
    const priorIntent = readAcpSessionModeIntentFromMetadata(readSessionOwnerMetadataView(storage.getState().sessions.s1) ?? {});
    await homes.requireUiApproval(canonicalDraftScope.serverId, 'session.mode.set');
    // The person's own change confirms in place through the native review; it creates no Inbox Artifact.
    const confirmation = (await import('@/dev/testkit/harness/nativeConfirmation')).holdNativeConfirmation();
    await act(async () => { findAgentInput(screen).props.onAcpSessionModeChange('plan'); });
    await waitForHomeGovernance(() => expect(confirmation.presented).toHaveLength(1));
    expect(homes.artifacts(canonicalDraftScope.serverId).list()).toHaveLength(0);
    expect(readAcpSessionModeIntentFromMetadata(readSessionOwnerMetadataView(storage.getState().sessions.s1) ?? {})).toEqual(priorIntent);
    confirmation.settle(false);
    await settleDirectSessionView();
    expect(modalAlertSpy.mock.calls.some(([title]) => title === 'common.error')).toBe(false);
    expect(readAcpSessionModeIntentFromMetadata(readSessionOwnerMetadataView(storage.getState().sessions.s1) ?? {})).toEqual(priorIntent);
  });

  it('holds a stop-turn for the person\u2019s confirmation and does not cancel when declined', async () => {
    installRunnerActiveDirectSubmitStatus();
    const screen = await renderSessionViewAndSettle();
    await homes.requireUiApproval(canonicalDraftScope.serverId, 'session.turn.cancel');
    // The person's own Stop confirms in place through the native review; it creates no Inbox Artifact.
    const confirmation = (await import('@/dev/testkit/harness/nativeConfirmation')).holdNativeConfirmation();
    let aborting!: Promise<unknown>;
    await act(async () => { aborting = Promise.resolve(findAgentInput(screen).props.onAbort()); });
    await waitForHomeGovernance(() => expect(confirmation.presented).toHaveLength(1));
    expect(homes.artifacts(canonicalDraftScope.serverId).list()).toHaveLength(0);
    expect(externalRpcRequests.filter((request) => request.method === 'abort')).toHaveLength(0);
    confirmation.settle(false);
    await act(async () => { await aborting; });
    expect(externalRpcRequests.filter((request) => request.method === 'abort')).toHaveLength(0);
    expect(modalAlertSpy.mock.calls.some(([title]) => title === 'common.error')).toBe(false);
  });

  it('shows definitive API-token Send refusal in the standalone embedded composer and retains the draft', async () => {
    installRunnerActiveDirectSubmitStatus();
    useCanonicalDraftScope();
    // Standalone HTTP embeds address persisted Sessions, not a Machine-only
    // direct Session requiring a separate takeover before Send admission.
    const { directSessionV1: _direct, ...persistedMetadata } = storageState.sessions.s1.metadata;
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata: persistedMetadata };
    applyDirectSessionFixtures();
    const { getCurrentAuth, setCurrentAuth } = await import('@/auth/context/currentAuth');
    const previousAuth = getCurrentAuth();
    if (!accountConnection) throw new Error('Missing connected Home fixture');
    const refuseCredentialMutation = async (): Promise<never> => { throw new Error('Unexpected credential mutation'); };
    homes.answer(canonicalDraftScope.serverId, '/v1/actions/session.message.send', { status: 403, body: { error: 'credential_scope_denied' } });
    try {
      // Frame HTTP authority stays real. The native host harness renders its
      // Session through the saved-Home projection after endpoint hydration.
      storage.setState({ sessions: {} });
      await sync.create(accountConnection.credentials, null, undefined, { scope: { kind: 'embedSession', sessionId: 's1' },
        accountId: canonicalDraftScope.accountId, endpointUrl: 'https://server-route-1', accountMode: 'plain', approvalGranted: false, isCurrent: () => true });
      const screen = await renderSessionViewAndSettle({ presentation: { kind: 'embedded', composer: 'auto' } });
      setCurrentAuth({ isAuthenticated: true, credentials: accountConnection.credentials, credentialAuthorityKind: 'api_token',
        login: refuseCredentialMutation, loginWithCredentials: refuseCredentialMutation, logout: refuseCredentialMutation,
        refreshFromActiveServer: async () => {} });
      expect(sync.getEmbedSessionRequestContext()?.isCurrent()).toBe(true);
      expect(getCurrentAuth()?.credentialAuthorityKind).toBe('api_token');
      await act(async () => { findAgentInput(screen).props.onChangeText('keep this refused message'); });
      await settleDirectSessionView();
      expect(readComposerText(findAgentInput(screen))).toBe('keep this refused message');
      await act(async () => { findAgentInput(screen).props.onSend(); });
      await settleDirectSessionView();
      await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(1));
      // The Home's closed credential-scope refusal is presented from the composer's own vocabulary; the exact
      // code stays behind Technical details.
      await waitForHomeGovernance(() => expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'errors.permissionDenied',
        [expect.objectContaining({ text: 'approvals.technicalDetails' }), expect.objectContaining({ text: 'common.ok' })]));
      const refusalButtons = modalAlertSpy.mock.calls.at(-1)?.[2] as { text: string; onPress?: () => void }[];
      await act(async () => { refusalButtons.find(button => button.text === 'approvals.technicalDetails')?.onPress?.(); });
      expect(readActionFailureDetails(modalAlertSpy.mock.calls.at(-1)?.[1])).toMatchObject({ code: 'credential_scope_denied' });
      await settleDirectSessionView();
      expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(1);
      expect(readComposerText(findAgentInput(screen))).toBe('keep this refused message');
      expect(readCurrentSessionDraftDocument()?.composer.text.value)
        .toBe('keep this refused message');
      expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    } finally {
      sync.disposeEmbedSession();
      setCurrentAuth(previousAuth);
      await clearCanonicalSessionDraft();
    }
  });

  it('asks for consent to the existing Home Session’s account after its input is refused', async () => {
    const { SHARED_SAVED_SECRET_ACTION_PATHS_V1, SharedHostedCredentialListInputV1Schema } =
      await import('@happier-dev/protocol/account/settings/savedSecretResourceActionsV1');
    const listConsent = SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.hostedCredentials.list'];
    const service = { pluginId: 'happier.agent.cursor', localId: 'cursor-account' };
    homes.answer(canonicalDraftScope.serverId, listConsent, { body: { resources: [] } });
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      runtimePlacement: { kind: 'home' }, encryptionMode: 'plain', active: true,
      access: createSessionAccessFixture('owner'), accessLevel: 'owner',
      metadata: {
        path: '', host: '', flavor: 'cursor',
        runtimeDescriptorV1: { v: 1, agentId: 'cursor', agent: { source: 'cloud', providerSessionId: 'cursor-session' } },
        connectedServices: { v: 2, bindingsByServiceId: {
          'happier.agent.cursor/cursor-account': { source: 'connected', selection: 'profile', profileId: 'retained-cursor' },
          'happier.agent.devin/devin-cloud-account': { source: 'connected', selection: 'profile', profileId: 'another-service' },
        } },
      },
    };
    const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId,
      pendingRowsBySessionId: { s1: [{
        localId: 'refused-input', messageRole: 'user',
        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'My existing queued input' } } },
        status: 'queued', deliveryStatus: { status: 'blocked', reason: 'provider_rejected_before_acceptance',
          runtimeIssueV1: { v: 1, occurredAt: 2, code: 'cloud_credential_missing', status: 'failed',
            scope: 'primary_session', source: 'agent_session_error' } },
        position: 0, createdAt: 1, updatedAt: 2,
      }] } });
    await act(async () => { await sync.fetchPendingMessages('s1'); });
    await waitForHomeGovernance(() => expect(homes.requestsFor(listConsent)).toHaveLength(1));
    expect(SharedHostedCredentialListInputV1Schema.parse(homes.requestsFor(listConsent)[0]?.input))
      .toEqual({ purpose: 'cloud_session', ref: { service, accountId: 'retained-cursor' } });
    expect(screen.findByTestId('home-cloud-consent')).toBeTruthy();
    expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(0);
  });

  it('prefers the shared live authoring snapshot overrides for permission and model composer props', async () => {
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.permissionMode = 'acceptEdits';
    session.permissionModeUpdatedAt = 5;
    session.modelMode = 'gpt-4.1';
    session.modelModeUpdatedAt = 5;
    session.metadata = {
      ...session.metadata,
      permissionMode: 'default',
      permissionModeUpdatedAt: 10,
      modelOverrideV1: {
        v: 1,
        updatedAt: 10,
        modelId: 'claude-sonnet-4-5',
      },
      profileId: 'profile-metadata',
    };

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    expect(agentInput.props.permissionMode).toBe('default');
    expect(agentInput.props.modelMode).toBe('claude-sonnet-4-5');
    expect(agentInput.props.profileId).toBe('profile-metadata');
  });

  let participantTranscriptVersion = 0;
  function installExecutionRunTranscript(runIds: readonly string[] = ['run-1']) {
    sessionMessagesState.current = runIds.map(runId => createToolCallMessageFixture({
      id: `message-${runId}`,
      tool: { id: `tool-${runId}`, name: 'SubAgentRun', state: 'running',
        input: { runId, label: runId },
        result: { sidechainId: `sidechain-${runId}` },
        createdAt: 1, startedAt: 1, completedAt: null, description: null,
      },
    }));
    storageState.sessionMessages.s1 = { messagesVersion: ++participantTranscriptVersion };
  }

  it('passes recipient controls through canonical extra action chips', async () => {
    installExecutionRunTranscript();
    installRunnerActiveDirectSubmitStatus();
    // A real Claude transcript supplies the Team roster; the run roster and
    // recipient projection remain owned by the canonical activity hooks.
    storageState.sessions.s1.metadata = {
      ...storageState.sessions.s1.metadata,
      flavor: 'claude',
      directSessionV1: { v: 1, agentId: 'claude', machineId: 'machine-1',
        remoteSessionId: 'vendor-session-1', source: { kind: 'claudeConfig', configDir: '/tmp/.claude' } },
    };
    sessionMessagesState.current.push(
      createToolCallMessageFixture({ id: 'message-team-create', tool: {
        name: 'AgentTeamCreate', state: 'completed', input: { team_name: 'team-1' },
        createdAt: 1, startedAt: 1, completedAt: 1, description: null,
      } }),
      createToolCallMessageFixture({ id: 'message-team-member', tool: {
        id: 'tool-member-1', name: 'Task', state: 'completed', input: { team_name: 'team-1', name: 'Worker' },
        result: { tool_use_result: { status: 'teammate_spawned', agent_id: 'member-1', team_name: 'team-1', name: 'Worker' } },
        createdAt: 1, startedAt: 1, completedAt: 1, description: null,
      } }),
    );
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient', { kind: 'execution_run', runId: 'run-1' });
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction', { v: 1, kind: 'send_now' });

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    // The To chip opens the session talk picker; the inside-Session roster (Team, Runs) is its
    // "In this session" group, bound to the same canonical recipient state.
    const recipientChip = (agentInput.props.extraActionChips ?? []).find((chip: { key: string }) => chip.key === 'participants-recipient');
    expect(recipientChip).toEqual(expect.objectContaining({ key: 'participants-recipient', controlId: 'recipient' }));
    const picker = recipientChip?.collapsedContentPopover?.renderContent({ requestClose: () => {}, maxHeight: 400 });
    if (!React.isValidElement<{ sessionId: string; participants: { targets: ReadonlyArray<{ key: string }>; recipient: unknown } | null }>(picker)) {
      throw new Error('Expected the session talk picker');
    }
    expect(picker.props.sessionId).toBe('s1');
    expect(picker.props.participants?.targets.map((target) => target.key)).toEqual([
      'agent_team_broadcast:team-1',
      'agent_team_member:team-1:member-1',
      'execution_run:run-1',
    ]);
    expect(picker.props.participants?.recipient).toEqual({ kind: 'execution_run', runId: 'run-1' });
    expect((agentInput.props.extraActionChips ?? []).map((chip: { key: string }) => chip.key)).toContain('execution-run-requested-action');
  });

  it('promotes review comment drafts into canonical extra control metadata', async () => {
    featureEnabledState['files.reviewComments'] = true;
    reviewCommentDraftsState.current = [
      {
        id: 'draft-1',
        filePath: 'src/demo.ts',
        source: 'file',
        anchor: { kind: 'fileLine', startLine: 12 },
        snapshot: { selectedLines: ['const x = 1;'], beforeContext: [], afterContext: [] },
        body: 'Consider extracting this.',
        createdAt: 1,
      },
    ];

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    const reviewCommentsChip = (agentInput.props.extraActionChips ?? []).find((chip: { key: string }) => chip.key === 'review-comments');

    expect(reviewCommentsChip).toEqual(expect.objectContaining({
      key: 'review-comments',
      controlId: 'reviewComments',
    }));
    expect(typeof reviewCommentsChip?.collapsedAction).toBe('function');
  });

  it.each([
    { label: false, phoneAsk: false, refuseAck: false },
    { label: true, phoneAsk: true, refuseAck: false },
    { label: 'refused acknowledgement', phoneAsk: true, refuseAck: true },
  ])('removes only sent workspace review drafts when the phone Ask host freezes after Send: $label', async ({ phoneAsk, refuseAck }) => {
    installRunnerActiveDirectSubmitStatus();
    featureEnabledState['files.reviewComments'] = true;
    const receipt = createDeferred<void>();
    const { PENDING_INPUT_PROTOCOL_VERSION_V5 } = await import('@happier-dev/protocol/clientCompatibility/primitives');
    const features = createRootLayoutFeaturesResponse();
    features.capabilities.session.pendingInput = { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V5 };
    homes.answer(canonicalDraftScope.serverId, '/v1/features', { body: features });
    homes.answer(canonicalDraftScope.serverId, '/v1/features/authenticated', { body: features });
    const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    await getServerFeaturesSnapshot({ serverId: canonicalDraftScope.serverId, force: true });
    const { createSessionPendingHttpBoundary } = await import('@/dev/testkit/harness/sessionPendingHttpBoundary');
    const pending = createSessionPendingHttpBoundary('s1');
    homes.answer(canonicalDraftScope.serverId, 'POST /v2/sessions/s1/pending', {
      select: async (_input, request) => {
        const response = pending.handle(request.url, request.init);
        if (!response) throw new Error('Expected the Session Pending enqueue request');
        return refuseAck
          ? { status: 503, body: { error: 'Injected Pending acknowledgement refusal' }, respondAfter: receipt.promise }
          : { body: await response.json(), respondAfter: receipt.promise };
      },
    });
    reviewCommentDraftsState.current = [
      {
        id: 'included-draft',
        filePath: 'src/included.ts',
        source: 'file',
        anchor: { kind: 'fileLine', startLine: 12 },
        snapshot: { selectedLines: ['const included = true;'], beforeContext: [], afterContext: [] },
        body: 'Send this comment.',
        createdAt: 1,
      },
      {
        id: 'detached-draft',
        filePath: 'src/detached.ts',
        source: 'file',
        anchor: { kind: 'fileLine', startLine: 24 },
        snapshot: { selectedLines: ['const detached = true;'], beforeContext: [], afterContext: [] },
        body: 'Keep this comment for later.',
        includeInPrompt: false,
        createdAt: 2,
      },
    ];
    storageState.sessionListRowsByServerId['server-1'] = {
      s1: {
        id: 's1',
        metadata: {
          machineId: 'machine-1',
          path: '/tmp',
        },
      },
    };
    storageState.ordinarySessionListMembershipByServerId['server-1'] = ['s1'];
    storageState.machines['machine-1'] = {
      id: 'machine-1',
      active: true,
      metadata: { host: 'happy-host' },
    };
    const { Freeze } = await import('react-freeze');
    const { PhoneAskSheet } = await import('@/components/sessions/composer/phoneAsk/PhoneAskSheet');
    const { PhoneAskSheetProvider, usePhoneAskSheetState } = await import('@/components/sessions/composer/phoneAsk/phoneAskSheetState');
    function PhoneHost({ children }: React.PropsWithChildren) {
      const sheet = usePhoneAskSheetState(true)!;
      React.useEffect(() => { sheet.open(); }, [sheet.open]);
      return <PhoneAskSheetProvider value={sheet}><Freeze freeze={sheet.phase === 'working'}>{children}</Freeze></PhoneAskSheetProvider>;
    }
    const screen = await renderSessionViewAndSettle(phoneAsk ? {
      wrapper: PhoneHost, renderComposer: composer => <PhoneAskSheet composer={composer} />,
    } : {});

    const agentInput = findAgentInput(screen);
    let sending: Promise<void> | undefined;
    await act(async () => { sending = agentInput.props.onSend(); });
    await vi.waitFor(() => expect(pending.enqueued.size).toBe(1));
    await flushHookEffects({ cycles: 3 });
    await act(async () => { receipt.resolve(); await sending; });

    expect(homes.requests.filter(request => request.method === 'POST' && request.path === '/v2/sessions/s1/pending')).toHaveLength(1);
    const sent = [...pending.enqueued.values()][0];
    expect(sent.content).toEqual({ t: 'plain', v: expect.objectContaining({
          content: { type: 'text', text: expect.stringContaining('Send this comment.') },
          meta: expect.objectContaining({
            happier: expect.objectContaining({
              kind: 'review_comments.v1',
              payload: expect.objectContaining({ comments: [expect.objectContaining({ id: 'included-draft' })] }),
            }),
          }),
        }) });
    expect(JSON.stringify(sent.content)).not.toContain('Keep this comment for later.');
    const submission = actionExecutions.find(request => request.actionId === 'session.message.send');
    expect(submission).toBeDefined();
    // A Home that never confirms: this device kept the message, comment included, and sends it again by itself.
    await expect(submission!.result).resolves.toMatchObject({ ok: true });
    const remaining = Object.values(storage.getState().reviewCommentsDraftsByWorkspaceCacheKey).flat();
    expect(remaining.map((draft) => draft.id)).toEqual(['detached-draft']);
  });

	  it('promotes project file link into canonical extra control metadata', async () => {
	    const screen = await renderSessionViewAndSettle();

	    const agentInput = findAgentInput(screen);
	    const linkFileChip = (agentInput.props.extraActionChips ?? []).find((chip: { key: string }) => chip.key === 'project-file-link');

	    expect(linkFileChip).toEqual(expect.objectContaining({
	      key: 'project-file-link',
	      controlId: 'linkedFiles',
	    }));
	    expect(linkFileChip?.collapsedContentPopover).toBeTruthy();
	  });

  it('retains exact Run delivery controls when the local participant roster is absent', async () => {
    storageState.sessionMessages.s1 = { messagesVersion: ++participantTranscriptVersion };
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient', { kind: 'execution_run', runId: 'run-1' });
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction', { v: 1, kind: 'send_now' });

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    expect((agentInput.props.extraActionChips ?? []).map((chip: { key: string }) => chip.key)).toContain('participants-recipient');
    const delivery = agentInput.props.extraActionChips
      .find((chip: AgentInputExtraActionChip) => chip.key === 'execution-run-requested-action');
    expect(delivery?.collapsedOptionsPopover?.selectedOptionId).toBe('send_now');
    expect(readCanonicalDraftRecipient()).toEqual({ kind: 'execution_run', runId: 'run-1' });
  });

  it('surfaces delivery controls when live participant routing data resolves to an execution run', async () => {
    installExecutionRunTranscript();
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.recipient', { kind: 'execution_run', runId: 'run-1' });
    draftValues.writeSessionDraftValue(canonicalDraftScope, 's1', 'routing.executionRunRequestedAction', { v: 1, kind: 'send_now' });

    const screen = await renderSessionViewAndSettle();

    const agentInput = findAgentInput(screen);
    // R5/Lane F-redo migrated the delivery chip from flat `options` to
    // `presentation: 'list' + rootStep` with sections — walk the rootStep here.
    const deliveryChip = (agentInput.props.extraActionChips ?? []).find((chip: {
      key: string;
      controlId?: string;
      collapsedOptionsPopover?: {
        label?: string | null;
        presentation?: 'picker' | 'list';
        rootStep?: { sections: ReadonlyArray<{ kind: 'static' | 'dynamic'; options?: ReadonlyArray<{ id: string }> }> };
        selectedOptionId?: string | null;
        onSelect?: (id: string) => void;
      };
    }) => chip.key === 'execution-run-requested-action');

    expect(deliveryChip).toEqual(expect.objectContaining({
      key: 'execution-run-requested-action',
      controlId: 'delivery',
    }));
    const { t } = await import('@/text');
    const { resolveExecutionRunRequestedActionLabel } = await import('@/components/sessions/agentInput/routing/executionRunRequestedActionOptions');
    expect(deliveryChip?.collapsedOptionsPopover?.label).toBe(t('runs.delivery.cardDelivery', {
      label: resolveExecutionRunRequestedActionLabel('send_now'),
    }));
    expect(deliveryChip?.collapsedOptionsPopover?.presentation).toBe('list');
    const deliveryFirstSection = deliveryChip?.collapsedOptionsPopover?.rootStep?.sections?.[0];
    const deliveryOptions = (deliveryFirstSection && deliveryFirstSection.kind === 'static'
      ? deliveryFirstSection.options ?? []
      : []);
    expect(deliveryOptions.map((option: { id: string }) => option.id)).toEqual([
      'enqueue',
      'steer_if_active',
      'steer_now',
      'send_now',
    ]);
    expect(deliveryChip?.collapsedOptionsPopover?.selectedOptionId).toBe('send_now');
    expect(typeof deliveryChip?.collapsedOptionsPopover?.onSelect).toBe('function');
  });

  it('passes storage and provider badges to the session header for direct sessions', async () => {
    await renderSessionViewAndSettle();
    const { t } = await import('@/text');

    expect(chatHeaderPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
      badges: [t('sessionsList.storageExternalFilter'), t('agentInput.agent.codex')],
    }));
  });

  it('consumes pushed external-Agent status without recurring status or transcript refreshes', async () => {
    storageState.sessions.s1 = {
      ...storageState.sessions.s1,
      presence: 'offline',
      metadata: {
        ...storageState.sessions.s1.metadata,
        externalSessionV1: {
          v: 1,
          agentId: 'codex',
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          source: { kind: 'codexHome', home: 'user' },
        },
      },
    };
    (storageState.sessions.s1 as any).metadata.externalAgentObservationV1 = {
      v: 1,
      qualifiedLinkIdentity: {
        v: 1,
        agent: {
          pluginId: 'happier.codex',
          localId: 'codex',
        },
        source: {
          kind: 'codex.home',
          contractVersion: 1,
        },
      },
      linkGeneration: 'link-generation-1',
      status: 'working',
      observedAtMs: Date.now(),
      expiresAtMs: Date.now() + 60_000,
    };

    await renderSessionViewAndSettle();

    expect(chatHeaderPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
      isConnected: false,
    }));
    const latestHeaderProps = chatHeaderPropsSpy.mock.calls.at(-1)?.[0];
    // The header composes its action View inside a Fragment with shell controls.
    // Render the supplied content rather than assuming one level of children.
    const header = await renderScreen(<InjectedAuthProvider credentials={accountConnection!.credentials}>
      <AppPaneProvider>{latestHeaderProps?.rightElement}</AppPaneProvider>
    </InjectedAuthProvider>);
    expect(header.findByTestId('session-header-external-agent-status-working')?.props.accessibilityLabel)
      .toBe('status.workingExternally');
    // Focus loads writer eligibility once; pushed observation owns the displayed status thereafter.
    expect(machineDirectSessionStatusGetSpy).toHaveBeenCalledTimes(1);
    expect(homes.requests.filter(({ path }) => path.startsWith('/v1/sessions/s1/messages'))).toEqual([]);
    expect(externalRpcRequests.filter(({ method }) => method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER)).toEqual([]);

    await act(async () => {
      await sleep(75);
    });
    await flushHookEffects({ cycles: 1, turns: 2 });

    expect(machineDirectSessionStatusGetSpy).toHaveBeenCalledTimes(1);
    expect(homes.requests.filter(({ path }) => path.startsWith('/v1/sessions/s1/messages'))).toEqual([]);
    expect(externalRpcRequests.filter(({ method }) => method === RPC_METHODS.DAEMON_EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER)).toEqual([]);
  });

  it('sends the initiating message once after the confirmed takeover completes', async () => {
    await seatMachineSendRelay();
    showDirectSessionTakeoverDialogSpy.mockResolvedValueOnce({ action: 'direct', targetDirectory: '/tmp' });
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata: { ...storageState.sessions.s1.metadata } };
    (storageState.sessions.s1 as any).metadata.directSessionV1 = {
      ...(storageState.sessions.s1 as any).metadata.directSessionV1,
      linkedAtMs: 1_000,
    };
    (storageState.sessions.s1 as any).metadata.externalSessionV1 = {
      v: 1,
      agentId: 'codex',
      machineId: 'machine-1',
      remoteSessionId: 'vendor-session-1',
      source: { kind: 'codexHome', home: 'user' },
      linkedAtMs: 1_000,
      qualifiedIdentity: {
        v: 1,
        agent: { pluginId: 'happier.codex', localId: 'codex' },
        source: { kind: 'codexHome', contractVersion: 1 },
      },
    };
    const screen = await renderSessionView();

    const agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('continue this session');
    });

    let send: Promise<unknown> | undefined;
    await act(async () => { send = agentInput.props.onSend(); });
    await vi.waitFor(() => expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_OPERATION_RESUME,
    })));
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();

    await act(async () => {
      const current = storage.getState().sessions.s1!;
      if (!current.metadata) throw new Error('Expected session metadata');
      storage.getState().applySessions([{ ...current, metadata: { ...current.metadata, startedBy: 'terminal',
        externalSessionOperationPresentationV1: { v: 1, operationId: 'takeover-operation-1', revision: 3,
          kind: 'takeover_external_linked', status: 'completed', phase: 'finalizing' },
      } }]);
    });
    await send;

    expect(showDirectSessionTakeoverDialogSpy).toHaveBeenCalledWith(expect.objectContaining({
      canTakeOverDirect: true,
      canTakeOverPersist: true,
      target: {
        machineId: 'machine-1',
        machineHomeDir: '/tmp',
        initialDirectory: '/tmp',
        serverId: 'srv_session_home',
      },
    }));
    expect(modalAlertSpy.mock.calls).toEqual([]);
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 'machine-1', method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_TAKEOVER_START,
    }));
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 'machine-1', method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_OPERATION_RESUME,
      payload: { sessionId: 's1', operationId: 'takeover-operation-1', revision: 1 },
    }));
    expect(machineDirectSessionTakeoverSpy).toHaveBeenCalledWith({
      request: {
        v: 1,
        idempotencyKey: expect.any(String),
        sessionId: 's1',
        source: {
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          qualifiedIdentity: {
            v: 1,
            agent: { pluginId: 'happier.codex', localId: 'codex' },
            source: { kind: 'codexHome', contractVersion: 1 },
          },
          linkGeneration: '1000',
        },
        plan: 'takeover',
        targetStorageMode: 'external-linked',
        targetDirectory: '/tmp',
        targetRuntimeMode: 'terminal',
      },
    });
    expect(syncSubmitMessageSpy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sid: 's1', localId: expect.any(String),
      message: expect.objectContaining({ v: expect.objectContaining({ content: { type: 'text', text: 'continue this session' } }) }),
    }));
  });

  it.each([
    { name: 'only opened here: asks to take over', startedBy: undefined, takeover: true },
    { name: 'run by Happier itself: sends', startedBy: 'daemon', takeover: false },
  ])('$name, with the link in the owner part', async ({ startedBy, takeover }) => {
    await seatMachineSendRelay();
    showDirectSessionTakeoverDialogSpy.mockResolvedValue({ action: null });
    const s1 = storageState.sessions.s1;
    storageState.sessions.s1 = {
      ...s1, accessLevel: 'owner', access: createSessionAccessFixture('owner'),
      metadata: { ...s1.metadata, ...(startedBy ? { startedBy } : {}) },
    };
    const screen = await renderSessionViewAndSettle({ routeServerId: canonicalDraftScope.serverId });
    await act(async () => {
      await sync.migrateSessionMetadataOwnerLayout('s1', { serverId: canonicalDraftScope.serverId });
    });
    await settleDirectSessionView();
    // The shared part says nothing about the link; only the owner part does.
    const stored = storage.getState().sessions.s1!;
    expect(stored.metadataLayoutVersion).toBe(1);
    expect(JSON.stringify(stored.metadata)).not.toContain('vendor-session-1');
    expect(JSON.stringify(readSessionOwnerMetadataView(stored))).toContain('vendor-session-1');

    await act(async () => { findAgentInput(screen).props.onChangeText('go on here'); });
    await act(async () => { await findAgentInput(screen).props.onSend(); });
    await settleDirectSessionView();

    expect(showDirectSessionTakeoverDialogSpy).toHaveBeenCalledTimes(takeover ? 1 : 0);
    expect(modalAlertSpy.mock.calls).toEqual([]);
    await vi.waitFor(() => expect(syncSubmitMessageSpy).toHaveBeenCalledTimes(takeover ? 0 : 1));
  });

  it('keeps the composer text when direct takeover is cancelled from the send prompt', async () => {
    showDirectSessionTakeoverDialogSpy.mockResolvedValueOnce({ action: null });
    const screen = await renderSessionView();

    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('draft stays here');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });

    expect(machineDirectSessionTakeoverSpy).not.toHaveBeenCalled();
    expect(machineDirectSessionTakeoverPersistSpy).not.toHaveBeenCalled();
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();

    agentInput = findAgentInput(screen);
    expect(readComposerText(agentInput)).toBe('draft stays here');

  });

  it('empties the box while a direct takeover send prompt is still pending', async () => {
    showDirectSessionTakeoverDialogSpy.mockImplementationOnce(
      () => new Promise<{
        action: 'direct' | 'persisted' | null;
        targetDirectory?: string;
      }>(() => {}),
    );
    const screen = await renderSessionView();

    let agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('clear me immediately');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });

    agentInput = findAgentInput(screen);
    expect(readComposerText(agentInput)).toBe('');
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();

  });

  it('keeps the initiating text when persisted takeover fails', async () => {
    showDirectSessionTakeoverDialogSpy.mockResolvedValueOnce({ action: 'persisted', targetDirectory: '/tmp' });
    storageState.sessions.s1 = { ...storageState.sessions.s1, metadata: { ...storageState.sessions.s1.metadata } };
    machineDirectSessionStatusGetSpy.mockResolvedValue({
      ok: true,
      machineOnline: true,
      runnerActive: false,
      activity: 'running',
      canTakeOverDirect: true,
      canTakeOverPersist: true,
      canForceStop: true,
      trustedPid: 123,
    });
    (storageState.sessions.s1 as any).metadata.directSessionV1 = {
      ...(storageState.sessions.s1 as any).metadata.directSessionV1,
      linkedAtMs: 1_000,
    };
    (storageState.sessions.s1 as any).metadata.externalSessionV1 = {
      v: 1,
      agentId: 'codex',
      machineId: 'machine-1',
      remoteSessionId: 'vendor-session-1',
      source: { kind: 'codexHome', home: 'user' },
      linkedAtMs: 1_000,
      qualifiedIdentity: {
        v: 1,
        agent: { pluginId: 'happier.codex', localId: 'codex' },
        source: { kind: 'codexHome', contractVersion: 1 },
      },
    };
    const screen = await renderSessionView();

    const agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('persist this');
    });

    let send: Promise<unknown> | undefined;
    await act(async () => { send = agentInput.props.onSend(); });
    await vi.waitFor(() => expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_OPERATION_RESUME,
    })));
    await act(async () => {
      const current = storage.getState().sessions.s1!;
      if (!current.metadata) throw new Error('Expected session metadata');
      storage.getState().applySessions([{ ...current, metadata: { ...current.metadata,
        externalSessionOperationPresentationV1: { v: 1, operationId: 'takeover-operation-1', revision: 3,
          kind: 'takeover_persisted', status: 'failed', phase: 'finalizing' },
      } }]);
    });
    await send;

    expect(modalAlertSpy.mock.calls).toEqual([]);
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 'machine-1', method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_TAKEOVER_START,
    }));
    expect(externalRpcRequests).toContainEqual(expect.objectContaining({
      targetId: 'machine-1', method: RPC_METHODS.DAEMON_EXTERNAL_SESSION_OPERATION_RESUME,
      payload: { sessionId: 's1', operationId: 'takeover-operation-1', revision: 1 },
    }));
    expect(machineDirectSessionTakeoverPersistSpy).toHaveBeenCalledWith({
      request: {
        v: 1,
        idempotencyKey: expect.any(String),
        sessionId: 's1',
        source: {
          machineId: 'machine-1',
          remoteSessionId: 'vendor-session-1',
          qualifiedIdentity: {
            v: 1,
            agent: { pluginId: 'happier.codex', localId: 'codex' },
            source: { kind: 'codexHome', contractVersion: 1 },
          },
          linkGeneration: '1000',
        },
        plan: 'takeover',
        targetStorageMode: 'persisted',
        targetDirectory: '/tmp',
        targetRuntimeMode: 'terminal',
      },
    });
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(readComposerText(findAgentInput(screen))).toBe('persist this');

  });

  it('routes hidden voice conversation sends through the voice session binding helper and retains pending text', async () => {
    installRunnerActiveDirectSubmitStatus();
    sendVoiceSessionComposerTextSpy.mockResolvedValueOnce({
      ok: true,
      localId: 'voice-local-1',
      disposition: 'pending',
    });
    resolveVoiceSessionComposerRoutingSpy.mockReturnValue({
      kind: 'adapter_text',
      binding: {
        adapterId: 'happier.voice.elevenlabs/realtime-elevenlabs',
        controlSessionId: 'voice-global',
        conversationSessionId: 's1',
        transcriptMode: 'synthetic',
        targetSessionId: null,
        updatedAt: 1,
      },
    });
    const screen = await renderSessionView();

    const agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('continue the voice conversation');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });

    expect(sendVoiceSessionComposerTextSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationSessionId: 's1',
        text: 'continue the voice conversation',
      }),
    );
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(readComposerText(findAgentInput(screen))).toBe('continue the voice conversation');

  });

  it('shows a typed definite-rejection error and preserves the hidden voice composer draft', async () => {
    installRunnerActiveDirectSubmitStatus();
    sendVoiceSessionComposerTextSpy.mockResolvedValueOnce({
      ok: false,
      reason: 'terminal_rejected',
      localId: 'voice-local-2',
      message: 'RPC method not available',
    });
    resolveVoiceSessionComposerRoutingSpy.mockReturnValue({
      kind: 'adapter_text',
      binding: {
        adapterId: 'local_conversation',
        controlSessionId: 'voice-global',
        conversationSessionId: 's1',
        transcriptMode: 'native_session',
        targetSessionId: 'target-s1',
        updatedAt: 1,
      },
    });
    const screen = await renderSessionView();

    const agentInput = findAgentInput(screen);
    await act(async () => {
      agentInput.props.onChangeText('continue the voice conversation');
    });

    await act(async () => {
      await agentInput.props.onSend();
    });

    expect(modalAlertSpy).toHaveBeenCalledWith('common.error', 'errors.voiceServiceUnavailable');
    expect(syncSubmitMessageSpy).not.toHaveBeenCalled();
    expect(readComposerText(findAgentInput(screen))).toBe('continue the voice conversation');

    await act(async () => {
      await screen.unmount();
    });
  });

  it('suppresses local and remote control footers for hidden voice conversation sessions', async () => {
    featureEnabledState.voice = true;
    settingsState.current = {
      voice: {
        providerId: 'local_conversation',
      },
    };
    settingByKeyState.current = {
      voice: {
        providerId: 'local_conversation',
      },
    };
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      ...buildSystemSessionMetadataV1({ key: 'voice_conversation', hidden: true }),
    };
    session.agentState = {
      ...session.agentState,
      controlledByUser: true,
    };

    const screen = await renderSessionView();

    expect(chatListPropsSpy).toHaveBeenCalled();
    const lastFooterProps = sessionChatFooterPropsSpy.mock.calls.at(-1)?.[0];
    expect(lastFooterProps?.externalControl ?? null).toBeNull();
    expect(lastFooterProps?.onRequestSwitchToRemote).toBeUndefined();
    expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();

    await act(async () => {
      await screen.unmount();
    });
  });

  it('preserves exact-session Codex composer routing without creating an inline Voice vessel', async () => {
    featureEnabledState.voice = true;
    settingByKeyState.current = {
      voice: {
        providerId: 'happier.agent.codex/realtime-codex',
        providers: {
          'happier.agent.codex/realtime-codex': {
            schemaVersion: 2,
            config: { globalConnectedServices: null },
          },
        },
      },
    };

    const screen = await renderSessionView();

    expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();
    expect(findAgentInput(screen).props.sessionAddress).toEqual({
      serverId: 'server-route-1', sessionId: 's1',
    });

    await act(async () => {
      await screen.unmount();
    });
  });

  it('suppresses the voice surface for retired hidden voice conversation sessions', async () => {
    featureEnabledState.voice = true;
    settingsState.current = {
      voice: {
        providerId: 'local_conversation',
      },
    };
    settingByKeyState.current = {
      voice: {
        providerId: 'local_conversation',
      },
    };
    const session = (await import('@/sync/domains/state/storage')).storage.getState().sessions.s1 as any;
    session.metadata = {
      ...session.metadata,
      ...buildSystemSessionMetadataV1({ key: 'voice_conversation_retired', hidden: true }),
    };

    const screen = await renderSessionView();

    expect(voiceSurfacePropsSpy).not.toHaveBeenCalled();

    await act(async () => {
      await screen.unmount();
    });
  });
});
