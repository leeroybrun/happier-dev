import { ExecutionRunRetentionPolicySchema } from '@happier-dev/protocol';
import { openFiniteConversationFixture } from '../../../../../../../packages/plugin-sdk/src/testing/finiteConversationFixture.js';
import { createFixtureConversationOpener } from '@/testkit/backends/createFixtureConversationOpener';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import type { ExecutionRunPublicState } from '@happier-dev/protocol';
import { PLUGIN_MANIFEST as deepSecManifest } from '@happier-dev/plugins-review-deepsec/manifest';
import tweetnacl from 'tweetnacl';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { AgentMessage } from '@/agent/core/AgentMessage';
import type { ACPMessageData } from '@/api/session/sessionMessageTypes';
import type { Credentials, StoredCredentials } from '@/persistence';
import {
  AgentStateRequestStore,
  type AgentStateResponseTargetDispatch,
} from '@/agent/permissions/agentStateRequestStore';
import type { AgentState, Metadata } from '@/api/types';
import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { createVoiceSessionRuntimeThroughNativeFactory } from './testkit/nativeSessionContext';
import { type AgentExecutionRunConversationRuntimeV1, type AgentRuntime, type AgentSessionRuntime, type AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { buildRunScopedExecutionPermissionRequestId } from '@/agent/executionRuns/policy/runScopedExecutionPermissionHandler';
import type { ExecutionRunHostRuntime } from '@/agent/runtime/bridges/executionRun/executionRunHostRuntime';
import type { ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import type { ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import type { ExecutionRunHostRunScopeBinding } from '@/agent/runtime/registry/engineRegistryTypes';
import { resolveCliEngineRegistry, type ResolvedCliEngineRegistry } from '@/agent/runtime/registry/engineRegistry';
import type { ExecutionRunAppliedParentSelection } from './runtime/openInputs';
import {
  createTestExecutionRunHostRuntime,
  type TestExecutionRunHostRuntime,
  type TestExecutionRunHostRuntimeOptions,
} from '@/agent/runtime/bridges/executionRun/testkit';
import { buildExecutionRunProfileCatalog } from '@/agent/executionRuns/profiles/intentRegistry';
import { runGit } from '@/scm/rpc/__tests__/testRpcHarness';
import {
  accountSettingsParse,
  buildSystemSessionMetadataV1,
  ExecutionRunResumeHandleSchema,
  FeaturesResponseSchema,
  sealSavedSecretResourceStoredContentV1,
} from '@happier-dev/protocol';
import { VoiceAgentTurnV1Schema } from '@happier-dev/protocol/messages/structured/voiceAgentTurnV1';
import { VOICE_CONVERSATION_SYSTEM_SESSION_KEY } from '@happier-dev/protocol/voice/sessionBinding';
import { resolveCliVoicePromptPreparation } from '@/agent/prompts/library/resolveCliVoicePromptStackBlocks';
import { SavedSecretOperationAdmissionError } from "@/settings/secrets/savedSecretCatalogRead";
import { registerExecutionRunRpcHandlers } from '@/rpc/handlers/executionRuns/registerExecutionRunRpcHandlers';
import { createExecutionRunRpcActionDeps, createExecutionRunRpcActionExecutor } from '@/rpc/handlers/executionRuns/dispatchExecutionRunRpcAction';
import { resolveExecutionRunPolicy } from '@/agent/executionRuns/policy/executionRunPolicy';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import * as daemonControlHttp from '@/daemon/controlHttp';
import { gcExecutionRunMarkers, readRetainedExecutionRunRecord, reconcileRetainedExecutionRunRecord, retainExecutionRunState } from '@/daemon/executionRunRegistry';
import { configuration } from '@/configuration';
import { resolveCurrentCliHomeTarget } from '@/server/homeTarget';
import { normalizeServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createAccountEncryptionCurrentnessFixture, createMutableApiSessionClientFixture, createSessionRecordFixture, type MutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { seedTestServerProfile } from '@/testkit/serverProfiles';
import { recordSavedHttpHomeAnswer } from '@/api/client/savedHttpHomeAnswer';
import { projectAccountRowsReadHttpResponse } from '@/workspaces/projectAccountRows.testkit';
import { artifactReadResponse } from '@/testkit/http/artifactHome';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { buildBackendTargetKeyV2, readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import {
  clearActiveAccountSettingsSnapshot,
  setActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshotLifetimeToken,
  commitActivePromptLibraryCatalog,
  commitActiveProfileCatalog,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { AgentRuntimeJsonValueV1Schema } from '@happier-dev/protocol/runtime/agentSessionV1';
import { ReviewCommentCreateRequestV1Schema, ReviewCommentV1Schema } from '@happier-dev/protocol';
import { REVIEW_COMMENT_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ReviewCommentPrincipalHeaderV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import {
  deriveReviewCommentStructuralMutationV1,
  ReviewCommentCommitMutationRequestV1Schema,
  ReviewCommentPrepareMutationRequestV1Schema,
  type ReviewCommentPreparedRecordV1,
} from '@happier-dev/protocol/reviews/comments/mutation';
import { ReviewCommentMutationBatchRequestV1Schema } from '@happier-dev/protocol/reviews/comments/transport';
import { createReviewRecordPortV1, type ReviewArtifactTransportV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { createInMemoryReviewRecordPortV1 } from '../../../../../../../packages/protocol/src/reviews/reviewArtifactV1.testkit';
import { runWithScmAccountScope } from '@/scm/accountScope';
import { createReviewRunCommentService } from '@/agent/executionRuns/profiles/review/reviewComments';
import { resolveExecutionRunRoleV1 } from '@/agent/executionRuns/profiles/review/reviewRole';
import { SessionInputRequestV1Schema, SessionMessageProvenanceV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { renderSessionInputContextBlockV1, renderSessionInputContextPromptV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import { TaskProfile } from '@/agent/executionRuns/profiles/task/TaskProfile';
import { buildExecutionRunSessionPromptContext } from './ExecutionRunHostBridge';
import { RetainedExecutionRunRecordSchema } from './retainedState';
import { createCliReviewCommentActionExecutorFromCredentials } from '@/agent/reviews/comments/executor';
import { registerSessionTranscriptSecret, TRANSCRIPT_SECRET_REDACTED } from '@/api/session/client/transport/transcriptSecretRedaction';

const permissionCheckpoint = vi.hoisted(() => ({ path: '', opens: 0 }));
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, open: (...args: Parameters<typeof fs.open>) => {
    if (permissionCheckpoint.path && args[0] === permissionCheckpoint.path) permissionCheckpoint.opens++;
    return fs.open(...args);
  } };
});

type TestRuntimeFactoryInput = Parameters<typeof import('./runtime/create').createExecutionRunRuntime>[0];
type NativePromptRuntimeFactory = (opts: TestRuntimeFactoryInput) => ExecutionRunHostRuntime;
type TestRuntimeFactory = (opts: TestRuntimeFactoryInput) => ExecutionRunHostRuntime | NativePromptRuntimeFactory;

const TEST_PRIMARY_BACKEND_ID = `${'primary'}.${'backend'}` as never;
const TEST_SECONDARY_BACKEND_ID = `${'secondary'}.${'backend'}` as never;
const CONNECTED_SERVICES_REGISTRATION = {
  v: 1 as const,
  activationId: '11111111-1111-4111-8111-111111111111',
  runKey: 'replaced-at-runtime',
  agentId: TEST_PRIMARY_BACKEND_ID,
  materializationKey: 'replaced-at-runtime',
  connectedServicesBindings: {
    v: 2 as const,
    bindingsByServiceId: {},
  },
  connectedServiceSelectionsEnv: {},
  sessionDirectory: '/tmp/project',
  materializedRoot: null,
};
let defaultExecutionRunManagerTestCwd = '';
let defaultExecutionRunManagerPluginHomeDir = '';
let defaultExecutionRunManagerEngineRegistry: ResolvedCliEngineRegistry;
let shutdownDefaultExecutionRunManagerPluginRuntime:
  | (() => Promise<void>)
  | null = null;
const managerFixtureAccountId = 'execution-run-manager-account';
const defaultVoiceAccountCredentials: StoredCredentials = {
  token: `header.${Buffer.from(JSON.stringify({ sub: managerFixtureAccountId })).toString('base64url')}.signature`,
  encryption: null,
};
let restoreDefaultVoiceAccountHttp: (() => void) | null = null;
let restoreReviewCommentHttp: (() => void) | null = null;
const managerParentSessions: MutableApiSessionClientFixture[] = [];

const {
  createExecutionRunRuntimeMock,
  dispatchBridgeLifecycleHookEvent,
  readCredentials,
  readStoredCredentials,
  runtimeFactoryRef,
} = vi.hoisted(() => {
  const runtimeFactoryRef: { current: TestRuntimeFactory | null } = { current: null };
  return {
    createExecutionRunRuntimeMock: vi.fn((opts: TestRuntimeFactoryInput): ExecutionRunHostRuntime => {
      const factory = runtimeFactoryRef.current;
      if (!factory) {
        throw new Error('Test execution-run runtime factory was not configured');
      }
      const runtime = factory(opts);
      return typeof runtime === 'function' ? runtime(opts) : runtime;
    }),
    dispatchBridgeLifecycleHookEvent: vi.fn().mockResolvedValue(undefined),
    readCredentials: vi.fn<() => Promise<Credentials | null>>(),
    readStoredCredentials: vi.fn<() => Promise<StoredCredentials | null>>(async () => null),
    runtimeFactoryRef,
  };
});

const materializeRequesterHome = vi.hoisted(() => vi.fn<typeof import('@/daemon/controlClient')['requestExecutionRunConnectedServicesMaterialization']>());
// The runner-to-daemon transport is the boundary.
vi.mock('@/daemon/controlClient', async importOriginal => ({
  ...await importOriginal<typeof import('@/daemon/controlClient')>(),
  requestExecutionRunConnectedServicesMaterialization: materializeRequesterHome,
  releaseExecutionRunConnectedServices: async () => ({ ok: true as const, released: true as const }),
}));
vi.mock('./createExecutionRunBridgeRuntime', () => ({
  createExecutionRunBridgeRuntime: createExecutionRunRuntimeMock,
}));

vi.mock('../../../plugins/runtime/hooks/execution/dispatchBridgeLifecycleHookEvent', () => ({
  dispatchBridgeLifecycleHookEvent,
}));

vi.mock('@/persistence', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/persistence')>(),
  readCredentials,
  readStoredCredentials,
}));

import { ExecutionRunHostBridge as ExecutionRunManager } from '@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge';

beforeAll(async () => {
  defaultExecutionRunManagerTestCwd = mkdtempSync(join(tmpdir(), 'happier-execution-run-manager-workspace-'));
  runGit(defaultExecutionRunManagerTestCwd, ['init', '--initial-branch=main']);
  defaultExecutionRunManagerPluginHomeDir = mkdtempSync(
    join(tmpdir(), 'happier-execution-run-manager-plugin-home-'),
  );
  const [
    { pluginReloadController },
    { resolveExecutablePluginRuntimeRegistry },
  ] = await Promise.all([
    import('@/plugins/runtime/reload/singleton'),
    import('@/plugins/runtime/resolveExecutablePluginRuntimeRegistry'),
  ]);
  const registry = await resolveExecutablePluginRuntimeRegistry({
    happyHomeDir: defaultExecutionRunManagerPluginHomeDir,
    generation: 1,
    // Review preparation uses the registered Git backend. Agent process
    // interactions still use the injected native runtime boundary.
    pluginIds: ['happier.scm.backend.git'],
  });
  const adoption = await pluginReloadController.adoptPreparedRuntimeRegistry({
    registry,
    changedPluginIds: [],
    durableRevision: 1,
    runningSessionDisposition: 'retainRunningSessions',
  });
  if (!adoption.ok) {
    throw new Error('Failed to publish the execution-run manager test plugin runtime');
  }
  defaultExecutionRunManagerEngineRegistry = await resolveCliEngineRegistry({ runtimeRegistry: registry });
  shutdownDefaultExecutionRunManagerPluginRuntime = async () => {
    await pluginReloadController.shutdown({ timeoutMs: 5_000 });
  };
});

afterAll(async () => {
  await shutdownDefaultExecutionRunManagerPluginRuntime?.();
  shutdownDefaultExecutionRunManagerPluginRuntime = null;
  if (defaultExecutionRunManagerTestCwd) {
    rmSync(defaultExecutionRunManagerTestCwd, { recursive: true, force: true });
    defaultExecutionRunManagerTestCwd = '';
  }
  if (defaultExecutionRunManagerPluginHomeDir) {
    rmSync(defaultExecutionRunManagerPluginHomeDir, {
      recursive: true,
      force: true,
    });
    defaultExecutionRunManagerPluginHomeDir = '';
  }
});

beforeEach(async () => {
  runtimeFactoryRef.current = null;
  createExecutionRunRuntimeMock.mockClear();
  dispatchBridgeLifecycleHookEvent.mockClear();
  await seedTestServerProfile({ id: configuration.activeServerId, homeId: 'srv_manager_fixture',
    serverUrl: configuration.apiServerUrl });
  // This plain http Home has identified itself on the current connection.
  recordSavedHttpHomeAnswer(configuration.apiServerUrl, 'srv_manager_fixture');
  admitDefaultVoiceAccountFixture();
  // Review completion persists findings through the real service and signed
  // transport. Only Home's HTTP response and the installation key are fixtures.
  const preparedComments = new Map<string, ReviewCommentPreparedRecordV1['structural']>();
  let nextId = 0;
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
    const path = new URL(String(url)).pathname;
    if (path.startsWith('/v1/account/project-rows/')) return projectAccountRowsReadHttpResponse([], String(url), body);
    if (path === '/v1/reviews/comments/mutations/prepareBatch') {
      const batch = ReviewCommentMutationBatchRequestV1Schema.parse(body);
      const items = batch.items.map(item => {
        if (!item.principalHeader) throw new Error('Review finding creation requires the admitted principal');
        const { actor } = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(item.principalHeader, 'base64url').toString('utf8')));
        const request = ReviewCommentPrepareMutationRequestV1Schema.parse(item.input);
        if (request.mutation.actionId !== REVIEW_COMMENT_CREATE_ACTION_ID_V1) throw new Error('Expected a Review finding create batch');
        const derived = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, actor,
          accountId: 'execution-run-manager-account', current: [], runtime: { now: () => 1, createId: prefix => `${prefix}-${++nextId}` } });
        const receipt = `review-prepare-${++nextId}`;
        preparedComments.set(receipt, derived.records[0]!.structural);
        return { ok: true, value: { v: 1, receipt, request, ...derived, replayed: false } };
      });
      return { status: 200, data: { items } };
    }
    if (path === '/v1/reviews/comments/mutations/commitBatch') {
      const batch = ReviewCommentMutationBatchRequestV1Schema.parse(body);
      const items = batch.items.map(item => {
        const request = ReviewCommentCommitMutationRequestV1Schema.parse(item.input);
        const structural = preparedComments.get(request.receipt);
        const [record] = request.records;
        if (!structural || request.records.length !== 1 || record?.commentId !== structural.id) {
          throw new Error('Review finding commit does not match its prepared receipt');
        }
        preparedComments.delete(request.receipt);
        return { ok: true, value: { v: 1, comments: [{ structural,
          source: { v: 1, layout: 'canonical_v1', envelope: record.sensitiveEnvelope } }], replayed: false, failed: [] } };
      });
      return { status: 200, data: { items } };
    }
    if (path !== '/v1/reviews/comments') throw new Error(`Unexpected manager Account write: ${path}`);
    const { authorIntent, clientMutationId, eventEnvelope, ...input } = ReviewCommentCreateRequestV1Schema.parse(body);
    const comment = ReviewCommentV1Schema.parse({ ...input,
      v: 1, id: `comment-${input.runId}-${input.findingId}`, threadId: `comment-${input.runId}-${input.findingId}`,
      accountId: 'execution-run-manager-account', bodyVersion: 1,
      author: { kind: 'agent', agentId: input.engineId, sessionId: input.sessionId },
      state: authorIntent === 'open' ? 'open' : 'proposed', flags: {}, dispositions: {}, edits: [], transitions: [],
      createdAt: 1, updatedAt: 1, serverRevision: 1,
    });
    return { status: 200, data: { comment } };
  });
  restoreReviewCommentHttp = () => post.mockRestore();
});

function admitDefaultVoiceAccountFixture() {
  if (restoreDefaultVoiceAccountHttp) return;
  const scopeKey = resolveAccountSettingsScopeKey(defaultVoiceAccountCredentials);
  setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}), rawSettings: {},
    settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey });
  const bound = { scopeKey, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken() };
  commitActivePromptLibraryCatalog({ ...bound, catalog: { status: 'ready', rows: [{ revision: 1,
    record: { key: 'voice', value: { v: 1, scope: { kind: 'voice' }, entries: [] } } },
    { revision: 1, record: { key: 'role-overrides', value: { v: 1, overrides: {} } } }],
    tombstones: [], diagnostics: [] } });
  commitActiveProfileCatalog({ ...bound, catalog: { status: 'ready', authority: 'active', control: null,
    controlRevision: 'absent', referenceGuardRevision: 'absent', diagnostics: [], records: [] } });
  // Generic bridge fixtures still prepare through the real qualified reader.
  // This HTTP boundary represents their ordinary, plain Account Sessions.
  const http = vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
    if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 0 } };
    if (!path.startsWith('/v2/sessions/')) throw new Error(`Unexpected manager Account read: ${path}`);
    const id = path.slice('/v2/sessions/'.length);
    return { status: 200, data: { session: createSessionRecordFixture({ id, encryptionMode: 'plain',
      metadata: JSON.stringify(createTestMetadata({ machineId: 'manager-fixture-machine', path: defaultExecutionRunManagerTestCwd })) }) } };
  });
  restoreDefaultVoiceAccountHttp = () => http.mockRestore();
}

afterEach(async () => {
  await Promise.all(managerParentSessions.splice(0).map(session => session.close()));
  restoreReviewCommentHttp?.();
  restoreReviewCommentHttp = null;
  if (!restoreDefaultVoiceAccountHttp) return;
  restoreDefaultVoiceAccountHttp?.();
  restoreDefaultVoiceAccountHttp = null;
  clearActiveAccountSettingsSnapshot();
});

const sharedLaunchSecret = {
  resourceId: 'shared-key',
  ownerAccountId: 'owner-account',
  displayName: 'Shared key',
  kind: 'apiKey',
  encryptionMode: 'plain',
  revision: 7,
} as const;

it.each([
  {
    name: 'missing',
    requestedRevision: 1,
    resources: [],
    expectedCode: 'provider_secret_missing',
    expectedReason: 'reference_forbidden',
  },
  {
    name: 'withdrawn',
    requestedRevision: 6,
    resources: [{ ...sharedLaunchSecret, materialStatus: 'access_removed' as const, storedContent: null }],
    expectedCode: 'provider_secret_missing',
    expectedReason: 'reference_forbidden',
  },
  {
    name: 'stale',
    requestedRevision: 6,
    resources: [{
      ...sharedLaunchSecret,
      materialStatus: 'ready' as const,
      storedContent: sealSavedSecretResourceStoredContentV1({
        resourceId: sharedLaunchSecret.resourceId,
        mode: 'plain',
        content: { v: 1, name: sharedLaunchSecret.displayName, kind: 'apiKey', value: 'fixture-value' },
      }),
    }],
    expectedCode: 'provider_binding_changed',
    expectedReason: 'reference_stale',
  },
  // A Preset names its secret without a revision. One that is gone ends with the reason a Session start gives.
  {
    name: 'Preset\'s deleted',
    requestedRevision: undefined,
    resources: [],
    expectedCode: 'provider_secret_missing',
    expectedReason: 'reference_forbidden',
  },
  {
    name: 'Preset\'s withdrawn',
    requestedRevision: undefined,
    resources: [{ ...sharedLaunchSecret, materialStatus: 'access_removed' as const, storedContent: null }],
    expectedCode: 'provider_secret_missing',
    expectedReason: 'reference_forbidden',
  },
])('rejects a $name launch secret reference before creating any Run effect', async ({
  requestedRevision,
  resources,
  expectedCode,
  expectedReason,
}) => {
  const createRuntime = vi.fn(() => createTestExecutionRunHostRuntime());
  const sendAcp = vi.fn(async () => {});
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID,
    cwd: process.cwd(),
    createRuntime,
    sendAcp,
    getNowMs: () => 1_700_000_000_000,
    resolveAccountSettingsSnapshot: async () => ({
      source: 'network',
      settings: accountSettingsParse({}),
      settingsVersion: 1,
      loadedAtMs: 1_700_000_000_000,
      settingsSecretsReadKeys: [],
      savedSecretResources: resources,
      savedSecretCatalogState: 'ready',
    }),
  });

  await expect(manager.start({
    sessionId: 'parent_session_1',
    intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
    instructions: 'do not create a run',
    permissionMode: 'read_only',
    retentionPolicy: 'ephemeral',
    runClass: 'bounded',
    ioMode: 'request_response',
    ...(requestedRevision === undefined
      ? { presetSecretReferences: { API_KEY: 'happier:shared-secret:v1:shared-key' } }
      : { secretReferenceOverlay: { v: 1, bindings: { API_KEY: { ref: 'happier:shared-secret:v1:shared-key', revision: requestedRevision } } } }),
  })).rejects.toMatchObject({
    code: expectedCode,
    details: {
      executionRunStart: { v: 1, runCreation: 'noRunCreated' },
      providerError: { code: expectedCode, savedSecretReason: expectedReason },
    },
  });

  expect(createRuntime).not.toHaveBeenCalled();
  expect(sendAcp).not.toHaveBeenCalled();
  expect(dispatchBridgeLifecycleHookEvent).not.toHaveBeenCalled();
  expect((manager as unknown as { runs: Map<string, ExecutionRunState> }).runs.size)
    .toBe(0);
  expect((manager as unknown as { controllers: Map<string, ExecutionRunController> }).controllers.size)
    .toBe(0);
});

it.each([
  { name: 'missing on the own Machine', requester: 'account-a', value: undefined, starts: false },
  { name: 'empty on the own Machine', requester: 'account-a', value: '', starts: false },
  { name: 'present on another person\'s Machine', requester: 'account-b', value: 'machine-owner-value', starts: false },
  { name: 'present on the own Machine', requester: 'account-a', value: 'own-value', starts: true },
])('starts a Run only when its Preset\'s required secret is supplied: $name', async ({ requester, value, starts }) => {
  vi.stubEnv('PRESET_REQUIRED_KEY', value);
  const createRuntime = vi.fn(() => createTestExecutionRunHostRuntime({
    onSendPrompt: async () => {}, onWaitForTurnCompletion: async () => {},
  }));
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), createRuntime, sendAcp: async () => {}, runtimeAccountId: 'account-a',
  });
  const start = manager.start({
    sessionId: 'parent_session_1', intent: 'delegate', instructions: 'deploy',
    backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
    permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
    admittedAccountId: requester, requiredMachineSecretNames: ['PRESET_REQUIRED_KEY'],
  });
  try {
    if (starts) await manager.stop((await start).runId);
    else {
      await expect(start).rejects.toMatchObject({ code: 'provider_secret_missing', details: {
        executionRunStart: { v: 1, runCreation: 'noRunCreated' }, providerError: { savedSecretReason: 'reference_missing' },
      } });
      expect(createRuntime).not.toHaveBeenCalled();
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it('denies a Run before effects when operation refresh observes a missed shared revocation', async () => {
  const createRuntime = vi.fn(() => createTestExecutionRunHostRuntime());
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID,
    cwd: process.cwd(),
    createRuntime,
    sendAcp: vi.fn(async () => {}),
    resolveAccountSettingsSnapshot: async () => {
      throw new SavedSecretOperationAdmissionError({
        reason: 'reference_stale',
        reference: 'happier:shared-secret:v1:shared-key',
      });
    },
  });

  await expect(manager.start({
    sessionId: 'parent_session_1',
    intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
    instructions: 'do not use revoked material',
    permissionMode: 'read_only',
    retentionPolicy: 'ephemeral',
    runClass: 'bounded',
    ioMode: 'request_response',
    secretReferenceOverlay: {
      v: 1,
      bindings: {
        API_KEY: {
          ref: 'happier:shared-secret:v1:shared-key',
          revision: 7,
        },
      },
    },
  })).rejects.toMatchObject({
    code: 'provider_binding_changed',
    details: { executionRunStart: { v: 1, runCreation: 'noRunCreated' },
      providerError: { code: 'provider_binding_changed', savedSecretReason: 'reference_stale' } },
  });
  expect(createRuntime).not.toHaveBeenCalled();
  expect((manager as unknown as { runs: Map<string, ExecutionRunState> }).runs.size).toBe(0);
});

it.each([
  { source: 'picked', request: { secretReferenceOverlay: { v: 1 as const, bindings: { API_KEY: { ref: 'happier:shared-secret:v1:shared-key', revision: 7 } } } },
    launch: { ref: 'happier:shared-secret:v1:shared-key', revision: 7 } },
  { source: 'named by the Preset', request: { presetSecretReferences: { API_KEY: 'happier:shared-secret:v1:shared-key' } },
    launch: { ref: 'happier:shared-secret:v1:shared-key' } },
])('starts with a current reference $source while passing only materialized process-local values to the runtime', async ({ request, launch }) => {
  const createRuntime = vi.fn(() => createTestExecutionRunHostRuntime({
    onSendPrompt: async () => {},
    onWaitForTurnCompletion: async () => {},
  }));
  const resolveAccountSettingsSnapshot = vi.fn(async () => ({
    source: 'network' as const,
    settings: accountSettingsParse({}),
    settingsVersion: 1,
    loadedAtMs: 1_700_000_000_000,
    settingsSecretsReadKeys: [],
    savedSecretCatalogState: 'ready' as const,
    savedSecretResources: [{
      resourceId: 'shared-key',
      ownerAccountId: 'owner-account',
      displayName: 'Shared key',
      kind: 'apiKey' as const,
      encryptionMode: 'plain' as const,
      revision: 7,
      materialStatus: 'ready' as const,
      storedContent: sealSavedSecretResourceStoredContentV1({
        resourceId: 'shared-key',
        mode: 'plain',
        content: { v: 1, name: 'Shared key', kind: 'apiKey', value: 'current-value' },
      }),
    }],
  }));
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID,
    cwd: process.cwd(),
    createRuntime,
    sendAcp: async () => {},
    getNowMs: () => 1_700_000_000_000,
    resolveAccountSettingsSnapshot,
  });

  const started = await manager.start({
    sessionId: 'parent_session_1',
    intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
    instructions: 'use current secret',
    permissionMode: 'read_only',
    retentionPolicy: 'ephemeral',
    runClass: 'bounded',
    ioMode: 'request_response',
    ...request,
  });

  expect(createExecutionRunRuntimeMock).toHaveBeenCalledWith(expect.objectContaining({
    secretReferenceEnvironment: { API_KEY: 'current-value' },
  }));
  expect(resolveAccountSettingsSnapshot).toHaveBeenCalledExactlyOnceWith({
    secretReferenceOverlay: { v: 1, bindings: { API_KEY: launch } },
  });
  // A resumed Run opens it again, so its record must stay readable.
  expect(RetainedExecutionRunRecordSchema.shape.state.shape.launch.parse(
    (manager as unknown as { runs: Map<string, ExecutionRunState> }).runs.get(started.runId)?.launch)).toMatchObject({
    secretReferenceOverlay: { bindings: { API_KEY: launch } } });
  expect(JSON.stringify(manager.get(started.runId))).not.toContain('current-value');
  await manager.stop(started.runId);
});

function createManagerParentHost(sessionId = 'parent_session_1', applied: ExecutionRunAppliedParentSelection = {
  status: 'applied', backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
  modelId: null, connectedServices: null,
}) {
  const session = createMutableApiSessionClientFixture({ sessionId });
  managerParentSessions.push(session);
  return {
    session,
    machineId: 'manager-fixture-machine',
    permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[Manager fixture]' }),
    // The parent Agent's applied configuration is a runtime boundary observation.
    // Child resolution, role admission and retained Run policy remain real.
    readAppliedChildSelection: async () => applied,
  };
}

function createReviewManagerAccountFixture() {
  const snapshot = getActiveAccountSettingsSnapshot();
  if (!snapshot) throw new Error('Review manager fixture must admit its Account settings before opening a Run');
  let operation: ReturnType<typeof createInvocationSavedSecretOperationContextV1> | undefined;
  return {
    runtimeAccountId: managerFixtureAccountId,
    resolveAccountSettingsSnapshot: Object.assign(async () => snapshot, {
      readOperationContext: () => operation ??= createInvocationSavedSecretOperationContextV1({
        credentials: defaultVoiceAccountCredentials,
        snapshot,
        serverHttpBaseUrl: configuration.apiServerUrl,
        isCurrent: async () => true,
      }),
    }),
  };
}

function createExecutionRunManager(
  opts: ConstructorParameters<typeof ExecutionRunManager>[0] & Readonly<{ createRuntime: TestRuntimeFactory }>,
): ExecutionRunManager {
  const { createRuntime, ...bridgeOptions } = opts;
  runtimeFactoryRef.current = createRuntime;
  return new ExecutionRunManager({
    ...bridgeOptions,
    // Account preference transport is the external boundary; this fixture chooses Important.
    resolveRunReportPolicy: bridgeOptions.resolveRunReportPolicy ?? (async () => ({ preset: 'important' })),
    reviewComments: bridgeOptions.reviewComments ?? createReviewRunCommentService({
      cwd: defaultExecutionRunManagerTestCwd,
      scope: { workspace: { machineId: 'manager-fixture-machine', path: defaultExecutionRunManagerTestCwd } },
      execute: createCliReviewCommentActionExecutorFromCredentials({
        credentials: defaultVoiceAccountCredentials,
        resolveAccountStorage: async () => ({ mode: 'plain', material: null, admittedWritePolicy: admitAccountWritePolicy({ mode: 'plain' }) }),
        resolvePrincipalSigningContext: async () => ({
          machineId: 'manager-fixture-machine', installationId: 'manager-fixture-installation',
          privateKeyBase64Url: Buffer.from(tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7)).secretKey).toString('base64url'),
        }),
      }),
    }),
    resolveExecutionRunProfileCatalog: bridgeOptions.resolveExecutionRunProfileCatalog ?? (() => ({
      profileCatalog: bridgeOptions.executionRunProfileCatalog ?? buildExecutionRunProfileCatalog(),
      engineRegistry: defaultExecutionRunManagerEngineRegistry,
      // The fixture Agent's external model catalog explicitly supports JSON.
      // Keep admission real rather than bypassing structured-output policy.
      readNativeOfferedModel: async ({ modelId }) => ({
        id: modelId, name: modelId, capabilities: { structuredOutput: 'supported' },
      }),
    })),
    sessionInteractionHost: bridgeOptions.sessionInteractionHost ?? createManagerParentHost(),
    cwd: bridgeOptions.cwd === process.cwd() ? defaultExecutionRunManagerTestCwd : bridgeOptions.cwd,
    // The production RPC factory supplies these authenticated inputs. A bare
    // bridge has no Account authority and correctly refuses bound preparation.
    resolveVoicePromptPreparation: bridgeOptions.resolveVoicePromptPreparation ?? (async args => {
      admitDefaultVoiceAccountFixture();
      return await resolveCliVoicePromptPreparation({ ...args, credentials: defaultVoiceAccountCredentials,
        serverId: configuration.activeServerId, directory: args.workingDirectory ?? undefined });
    }),
  });
}

it('stamps generated retained initial input with host admission that has a deterministic prompt envelope', async () => {
  const host = createManagerParentHost();
  let generatedAdmission: unknown;
  let generatedText: string | undefined;
  let preparedBudget: number | undefined;
  const limit = 2_000;
  const skillPrefix = 'skill 😀\n\n';
  const profileCatalog = buildExecutionRunProfileCatalog();
  const preparedTask = { ...TaskProfile, finalizeStartParams: async (input: Parameters<NonNullable<typeof TaskProfile.finalizeStartParams>>[0]) => {
    preparedBudget = await input.resolveMaxInputUnicodeCharacters?.() ?? input.maxInputUnicodeCharacters;
    return { instructions: input.request.instructions, intentInput: input.request.intentInput };
  } };
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), sendAcp: async () => {},
    createRuntime: () => ({ ...createTestExecutionRunHostRuntime(),
      prepareInputBudget: async () => limit - Array.from(skillPrefix).length,
      interaction: { kind: 'retained_agent_session.v1', capabilities: { open: ['create'], delivery: ['newTurn'], cancel: true } } }),
    resolveExecutionRunProfileCatalog: () => ({
      profileCatalog: { ...profileCatalog, builtInProfilesByIntent: new Map(profileCatalog.builtInProfilesByIntent).set('task', preparedTask) },
      engineRegistry: defaultExecutionRunManagerEngineRegistry,
    }),
    sessionInteractionHost: { ...host, session: Object.assign(host.session, {
      enqueueSessionUserMessageWithDisposition: async (input: Parameters<NonNullable<typeof host.session.enqueueSessionUserMessageWithDisposition>>[0]) => {
        generatedAdmission = input.inputAdmission;
        generatedText = input.text;
        return { status: 'accepted' as const, localId: input.localId };
      },
    }) },
  });
  try {
    const started = await manager.start({ sessionId: host.session.sessionId, intent: 'task',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }, instructions: 'Generated input.',
      permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response' });
    expect(generatedText).toBe('Generated input.');
    expect(generatedAdmission).toMatchObject({ request: { producer: 'sessionAction', caller: { kind: 'host' } },
      provenance: { kind: 'host', producer: 'sessionAction' } });
    const admission = generatedAdmission as { request: unknown; provenance: unknown };
    expect(SessionInputRequestV1Schema.parse(admission.request).producer).toBe('sessionAction');
    const provenance = SessionMessageProvenanceV1Schema.parse(admission.provenance);
    expect(renderSessionInputContextBlockV1({ provenance })).toContain('source_kind="sessionAction"');
    const envelope = renderSessionInputContextPromptV1({
      provenanceBlock: renderSessionInputContextBlockV1({ provenance }),
      sessionRunContext: buildExecutionRunSessionPromptContext({ sessionId: host.session.sessionId, supportedReadActions: [] }),
      transformedUserText: 'a',
    });
    expect(preparedBudget).toBe(limit - Array.from(skillPrefix).length - (Array.from(envelope).length - 1));
    await manager.stop(started.runId);
  } finally { await manager.dispose(); }
});

it('enqueues a terminal worker report only for the admitted parent Run', async () => {
  // Reports of other Runs stay saved under their own parent Session.
  const host = createManagerParentHost('worker_report_session');
  const reportAdmissions: Array<{ recipient: unknown; localId: string; text: string }> = [];
  const reportAdmitted = Promise.withResolvers<void>();
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), sendAcp: async () => {},
    createRuntime: () => ({ ...createTestExecutionRunHostRuntime(),
      interaction: { kind: 'retained_agent_session.v1', capabilities: { open: ['create'], delivery: ['newTurn'], cancel: true } } }),
    resolveRunReportPolicy: async () => ({ preset: 'everything' }),
    sessionInteractionHost: { ...host, session: Object.assign(host.session, {
      enqueueSessionUserMessageWithDisposition: async (input: Parameters<NonNullable<typeof host.session.enqueueSessionUserMessageWithDisposition>>[0]) => {
        if (input.text.startsWith('<worker_update>')) {
          reportAdmissions.push({ recipient: input.recipient, localId: input.localId, text: input.text });
          reportAdmitted.resolve();
        }
        return { status: 'accepted' as const, localId: input.localId };
      },
    }) },
  });
  try {
    const base = { sessionId: host.session.sessionId, intent: 'task',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only', retentionPolicy: 'resumable', ioMode: 'request_response' } as const;
    const parent = await manager.start({ ...base, runClass: 'long_lived', instructions: 'Parent task.' });
    const child = await manager.start({ ...base, runClass: 'bounded', instructions: 'Child task.',
      notifyParentOnCompletion: true, workerUpdateParentRunId: parent.runId });
    await manager.waitForTerminal(child.runId);
    expect(manager.get(child.runId)?.status).toBe('succeeded');
    await reportAdmitted.promise;
    expect(reportAdmissions).toEqual([{ recipient: { kind: 'execution_run', runId: parent.runId },
      localId: expect.stringMatching(/^execution-run-worker-update:/u), text: expect.stringContaining(child.runId) }]);
    expect(await manager.takeWorkerUpdate(host.session.sessionId, new AbortController().signal)).toBeNull();
    expect(reportAdmissions).toHaveLength(1);
  } finally {
    await manager.dispose();
  }
});

it.each([
  { intent: 'agent' },
  { intent: 'scm_diff_summary', modelId: 'chosen-model' },
] as const)('refuses attached $intent before Run effects when the applied parent is unavailable', async choice => {
  const createRuntime = vi.fn(() => createTestExecutionRunHostRuntime());
  const resolveAccountSettings = vi.fn(async () => accountSettingsParse({}));
  const manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), createRuntime, sendAcp: async () => {},
    sessionInteractionHost: createManagerParentHost('parent_session_1', { status: 'unavailable' }),
    resolveAccountSettings,
  });
  try {
    await expect(manager.start({
      sessionId: 'parent_session_1', ...choice,
      ...(choice.intent === 'scm_diff_summary' ? {
        intentInput: { cwd: defaultExecutionRunManagerTestCwd, source: { kind: 'workingTree' }, outputs: ['summary'] },
      } : {}),
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
    })).rejects.toMatchObject({
      code: 'execution_run_parent_selection_unavailable',
      details: { executionRunStart: { v: 1, runCreation: 'noRunCreated' } },
    });
    expect(createRuntime).not.toHaveBeenCalled();
    expect(resolveAccountSettings).not.toHaveBeenCalled();
  } finally {
    await manager.dispose();
  }
});

it('keeps a terminal waiter registered from the first running publication until canonical terminal state', async () => {
  const runtime = createTestExecutionRunHostRuntime({
    onWaitForTurnCompletion: () => new Promise<void>(() => {}),
    onCancel: async () => {},
  });
  let manager!: ExecutionRunManager;
  let waiter: Promise<void> | null = null;
  let waiterSettled = false;
  manager = createExecutionRunManager({
    parentProvider: TEST_PRIMARY_BACKEND_ID,
    cwd: process.cwd(),
    createRuntime: () => runtime,
    sendAcp: async () => {},
    onPublicStateUpdated: (run) => {
      if (run.status !== 'running' || waiter) return;
      waiter = manager.waitForTerminal(run.runId);
      void waiter.then(() => {
        waiterSettled = true;
      });
    },
    getNowMs: () => 1_700_000_000_000,
  });

  const started = await manager.start({
    sessionId: 'parent_session_1',
    intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
    instructions: 'wait for cancellation',
    permissionMode: 'read_only',
    retentionPolicy: 'ephemeral',
    runClass: 'bounded',
    ioMode: 'request_response',
  });

  await Promise.resolve();
  expect(waiter).not.toBeNull();
  expect(waiterSettled).toBe(false);

  await manager.stop(started.runId);
  await expect(waiter).resolves.toBeUndefined();
  expect(waiterSettled).toBe(true);
});

async function readExecutionRunTurnStreamUntilDone(args: Readonly<{
  manager: ExecutionRunManager;
  runId: string;
  streamId: string;
  maxEvents?: number;
  maxReads?: number;
}>): Promise<Array<unknown>> {
  let lastEvents: Array<unknown> = [];

  for (let i = 0; i < (args.maxReads ?? 8); i += 1) {
    const read = await args.manager.readTurnStream(args.runId, {
      streamId: args.streamId,
      cursor: 0,
      ...(typeof args.maxEvents === 'number' ? { maxEvents: args.maxEvents } : {}),
    });
    expect(read.ok).toBe(true);
    lastEvents = (read as { events: Array<unknown> }).events;
    if ((read as { done?: boolean }).done === true) {
      return lastEvents;
    }
    await Promise.resolve();
  }

  return lastEvents;
}

type PromptRuntimeHandler = (
  runtime: TestExecutionRunHostRuntime,
  sessionId: string,
  prompt: string,
) => void | Promise<void>;

function createPromptRuntime(
  onSendPrompt: PromptRuntimeHandler,
  opts: Pick<TestExecutionRunHostRuntimeOptions,
    'resumeSupported' | 'providerSessionId' | 'onProvisionRuntime' | 'onCancel' | 'onWaitForTurnCompletion' | 'onDispose'> = {},
): NativePromptRuntimeFactory {
  return factoryInput => {
  let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
  let sessionId = '';
  let turnId: string | null = null;
  let sequence = 0;
  let fullText = '';
  let disposed = false;
  const base = () => ({ sessionId, sequence: sequence++, emittedAtMs: Date.now() });
  const externalSession: AgentSessionRuntime = {
      watch(value) {
        listener = value;
        if (opts.providerSessionId) listener({ ...base(), kind: 'provider-session-id', providerSessionId: opts.providerSessionId });
        return { dispose() { listener = undefined; } };
      },
      async send(request) {
        const inputTurnId = request.delivery.turnId;
        turnId = inputTurnId;
        fullText = '';
        listener?.({ ...base(), kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
        listener?.({ ...base(), kind: 'turn-start', turnId: inputTurnId, startedBy: 'host' });
        await onSendPrompt(runtime, sessionId, request.input.text);
        // Native completion is an event, independent from send admission. The
        // real host owns joining it, cancellation and terminal publication.
        void (async () => {
          try {
            await opts.onWaitForTurnCompletion?.();
            if (!disposed && turnId === inputTurnId) {
              listener?.({ ...base(), kind: 'turn-complete', turnId: inputTurnId });
              turnId = null;
            }
          } catch (error) {
            if (!disposed && turnId === inputTurnId) {
              listener?.({ ...base(), kind: 'turn-failed', turnId: inputTurnId,
                diagnostic: { code: 'fixture_provider_failed', severity: 'error', message: error instanceof Error ? error.message : String(error) } });
              turnId = null;
            }
          }
        })();
        return { status: 'admitted' };
      },
      async cancel(request) {
        await opts.onCancel?.(sessionId);
        if (turnId === request.turnId) {
          listener?.({ ...base(), kind: 'turn-cancelled', turnId: request.turnId, cause: request.reason });
          turnId = null;
        }
        return { status: 'requested', turnId: request.turnId };
      },
      async dispose() {
        disposed = true;
        await opts.onDispose?.();
      },
  };
  const createConversation = (): AgentExecutionRunConversationRuntimeV1 => ({
    send: request => externalSession.send(request),
    cancel: request => externalSession.cancel!(request),
    dispose: () => externalSession.dispose(),
    watch(listener) {
      return externalSession.watch(event => {
        const { sequence: _sequence, sessionId: _sessionId, ...fact } = event;
        listener(fact);
      });
    },
  });
  const agent: AgentRuntime = { sessions: {
    open: createFixtureConversationOpener(async request => {
      if (request.kind === 'fork') throw new Error('Fixture fork is not supported');
      await opts.onProvisionRuntime?.(request.kind === 'resume' ? { resumeRuntimeId: request.checkpointId } : {});
      return createConversation();
    }, async request => {
      sessionId = request.sessionId;
      await opts.onProvisionRuntime?.(request.kind === 'resume' ? { resumeRuntimeId: request.providerSessionId } : {});
      return { ...externalSession, functionToolsDelivered: Boolean(request.functionTools?.length) };
    }),
  } };
  const native = createVoiceSessionRuntimeThroughNativeFactory({ runtime: agent, modelId: 'manager-fixture',
    runtimeOptions: { ...factoryInput,
      accountSettings: factoryInput.accountSettings ? accountSettingsParse(factoryInput.accountSettings) : null },
    capabilities: { open: opts.resumeSupported ? ['create', 'resume'] : ['create'], delivery: ['newTurn'], cancel: true,
      // The external fixture has no filesystem effect channel and enforces
      // read-only roles; its opener above handles the declared Run context.
      workspaceWrites: 'deny', executionRunContext: { versions: [1] } } });
  // Inherit the lazy runtime's live accessors; spreading it would snapshot the
  // not-yet-opened completion and input-custody ports as undefined.
  const runtime: TestExecutionRunHostRuntime = Object.freeze(Object.assign(Object.create(native) as ExecutionRunHostRuntime, { emitMessage(message: AgentMessage) {
    if (message.type === 'event' && message.name === 'provider_session_id') {
      const payload = message.payload;
      if (payload && typeof payload === 'object' && 'sessionId' in payload && typeof payload.sessionId === 'string') {
        listener?.({ ...base(), kind: 'provider-session-id', providerSessionId: payload.sessionId });
        return;
      }
    }
    if (!turnId) throw new Error(`Fixture output ${message.type} has no native turn`);
    if (message.type === 'model-output') {
      const text = message.textDelta ?? (message.fullText?.startsWith(fullText) ? message.fullText.slice(fullText.length) : message.fullText) ?? '';
      fullText = message.fullText ?? fullText + text;
      listener?.({ ...base(), kind: 'message-delta', turnId, channel: 'assistant', text,
        ...(message.messageId ? { messageId: message.messageId } : {}) });
      return;
    }
    if (message.type === 'tool-call') {
      listener?.({ ...base(), kind: 'tool-call', turnId, toolCallId: message.callId, toolName: message.toolName,
        input: AgentRuntimeJsonValueV1Schema.parse(message.args) });
      return;
    }
    if (message.type === 'tool-result') {
      listener?.({ ...base(), kind: 'tool-result', turnId, toolCallId: message.callId,
        output: AgentRuntimeJsonValueV1Schema.parse(message.result), ...(message.isError === undefined ? {} : { isError: message.isError }) });
      return;
    }
    throw new Error(`Unsupported external Agent fixture output: ${message.type}`);
  } }));
  return runtime;
  };
}

function createStaticJsonRuntime(responseText: string): NativePromptRuntimeFactory {
  return createPromptRuntime((runtime) => {
    runtime.emitMessage({ type: 'model-output', fullText: responseText });
  });
}

function createDelayedJsonRuntime(responseText: string, delayMs: number): NativePromptRuntimeFactory {
  let done: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolveDone: (() => void) | null = null;
  const finish = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    resolveDone?.();
  };
  return createPromptRuntime(
    (runtime) => {
      done = new Promise((resolve) => {
        resolveDone = resolve;
        timer = setTimeout(() => {
          timer = null;
          runtime.emitMessage({ type: 'model-output', fullText: responseText });
          resolve();
        }, delayMs);
      });
    },
    {
      onCancel: finish,
      onDispose: finish,
      onWaitForTurnCompletion: async () => {
        await (done ?? Promise.resolve());
      },
    },
  );
}

function createReviewResumeRuntime(): Readonly<{
  createRuntime: () => NativePromptRuntimeFactory;
  prompts: string[];
  loadSessionCalls: string[];
  providerSessionId: string;
}> {
  const prompts: string[] = [];
  const loadSessionCalls: string[] = [];
  const providerSessionId = 'vendor_review_1';

  const createRuntime = () => createPromptRuntime(
    (promptRuntime, _sessionId, prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        promptRuntime.emitMessage({ type: 'event', name: 'provider_session_id', payload: { sessionId: providerSessionId } } as AgentMessage);
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText: JSON.stringify({
            summary: 'Initial summary.',
            overviewMarkdown: '## Overview\n\nInitial overview.',
            findings: [
              {
                id: 'f1',
                title: 'Example',
                severity: 'low',
                category: 'style',
                summary: 'One paragraph.',
              },
            ],
            questions: [],
            assumptions: [],
          }),
        });
        return;
      }

      promptRuntime.emitMessage({
        type: 'model-output',
        fullText: JSON.stringify({
          answerMarkdown: 'Clarified answer.',
          updatedFindings: [
            {
              id: 'f1',
              title: 'Example',
              severity: 'medium',
              category: 'correctness',
              summary: 'Updated summary.',
              whyItMatters: 'Now clearly broken.',
              evidence: 'Confirmed locally.',
              confidence: 0.9,
            },
          ],
          questions: [],
          assumptions: [],
        }),
      });
    },
    {
      resumeSupported: true,
      onProvisionRuntime: async (opts) => {
        if (opts?.resumeRuntimeId) {
          loadSessionCalls.push(opts.resumeRuntimeId);
        }
      },
    },
  );

  return { createRuntime, prompts, loadSessionCalls, providerSessionId };
}

describe('ExecutionRunManager (review intent)', () => {
  it('carries a Team verifier from the detached Run launch into native MCP', async () => {
    vi.stubEnv('HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT', '1');
    onTestFinished(() => { vi.unstubAllEnvs(); });
    const [
      { createExecutionRunRuntime }, { createAuthoredAdmittedPluginRuntimeFixture }, { createProjectSessionRuntimeFixture },
      { createWorkflowRunMachineTransport }, { definePlugin },
      { callSessionMcpTool }, { SESSION_MCP_BEARER_ENV, SESSION_MCP_CONTEXT_FILE_ENV, SessionMcpLocalContextSchema },
      { createCliActionExecutorFromCredentials }, reviewComments, commentPrincipal, commentMutation, artifact, { SESSION_RPC_METHODS },
      { updateMachineRegistration }, { registerExecutionRunActionRpcHandlers }, { createCliActionDeps }, { buildWorkflowActionContext },
    ] = await Promise.all([
      import('./runtime/create'), import('@/plugins/testkit/admittedRuntime'), import('@/daemon/testkit/projectSessionRuntimeFixture'),
      import('@/daemon/workflows/workflowMachineTransport'), import('@happier-dev/plugin-sdk'),
      import('@/cli/commands/toolsSessionMcp'), import('@/mcp/runtime/sessionMcpLocalContext'),
      import('@/session/actions/createCliActionExecutorFromCredentials'), import('@happier-dev/protocol/reviews/comments/content'),
      import('@happier-dev/protocol/reviews/comments/actions'), import('@happier-dev/protocol/reviews/comments/mutation'),
      import('@happier-dev/protocol/reviews/reviewArtifactV1'), import('@happier-dev/protocol/rpc'),
      import('@/daemon/machineIdentity/machineRegistrationStore'), import('@/rpc/handlers/executionRuns/actionRpcRegistration'),
      import('@/session/actions/createCliActionDeps'), import('@/daemon/workflows/workflowActionContext'),
    ]);
    const accountId = 'team-reviewer';
    const custodianAccountId = 'installed-account';
    const serverId = 'verifier-home';
    const serverIdentityId = 'srv_verifier_home';
    const serverHttpBaseUrl = 'https://verifier-home.test';
    const machineId = 'machine';
    const reviewId = '00000000-0000-4000-8000-000000000a10';
    const workflowRunId = '00000000-0000-4000-8000-000000000a11';
    const token = (id: string) => `fixture.${Buffer.from(JSON.stringify({ sub: id })).toString('base64url')}.signature`;
    const installedCredentials = { token: token(custodianAccountId), encryption: null };
    const settings = accountSettingsParse({ actionsSettingsV1: { v: 1 } });
    const record = ReviewCommentV1Schema.parse({ v: 1, id: 'finding', accountId, reviewId,
      findingIdentity: 'a'.repeat(64), body: 'A finding requiring a decision', bodyVersion: 1, edits: [],
      anchor: { kind: 'file', filePath: 'review.ts' }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: workflowRunId }, state: 'open', flags: {}, dispositions: {},
      threadId: 'finding', transitions: [], createdAt: 1, updatedAt: 1, serverRevision: 1 });
    const { structural, sensitive } = reviewComments.splitReviewCommentV1(record);
    let finding = { v: 1 as const, structural,
      sensitiveEnvelope: reviewComments.sealReviewCommentSensitiveEnvelopeV1({ structural, sensitive, mode: 'plain' }) };
    let requesterToken: string | undefined;
    const home = await createProjectSessionRuntimeFixture({ accountId, serverId, serverUrl: serverHttpBaseUrl, homeServerIdentityId: serverIdentityId,
      accountSettings: settings, machineAccess: { custodianAccountId, role: 'manage' }, additionalAccountCredentials: [installedCredentials],
      async readAdditionalHttpResponse(url, request) {
        const path = new URL(url).pathname;
        if (path === '/v1/reviews/comments') {
          expect(request?.headers?.Authorization === `Bearer ${requesterToken}`).toBe(true);
          return { status: 200, data: { items: [finding], cursor: null } };
        }
        if (path === `/v1/artifacts/${reviewId}`) return { status: 200, data: {
          id: reviewId, ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
          dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, headerVersion: 1, bodyVersion: 1,
          header: encodePlainArtifactStoredContent({ kind: artifact.REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId, title: 'Verifier fixture' }),
          body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'running',
            startedAt: 1, reviewerIds: ['verify'], runs: [{ kind: 'workflow', runId: workflowRunId }] }] }) }),
          seq: 1, createdAt: 1, updatedAt: 1,
        } };
        return undefined;
      },
    });
    requesterToken = home.bootstrap.credentials.token;
    await updateMachineRegistration(() => ({ machineId }));
    const installationId = home.installation.installationId;
    const previousPost = vi.mocked(axios.post).getMockImplementation();
    let proposed: typeof structural | undefined;
    let openedRunId: string | undefined;
    const mutations = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(url).pathname;
      if (!path.startsWith('/v1/reviews/comments/mutations/')) {
        if (!previousPost) throw new Error(`Unexpected Home POST ${path}`);
        return previousPost(url, body, config);
      }
      expect(config?.headers?.Authorization === `Bearer ${requesterToken}`).toBe(true);
      const principal = commentPrincipal.ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(
        String(config?.headers?.[commentPrincipal.REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal).toMatchObject({ actor: { kind: 'workflow', runId: workflowRunId, executionRunId: openedRunId },
        proof: { machineId, installationId, method: 'POST', path } });
      if (path.endsWith('/prepare')) {
        const request = commentMutation.ReviewCommentPrepareMutationRequestV1Schema.parse(body);
        const { records, failed } = commentMutation.deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId,
          actor: principal.actor, current: [finding.structural], runtime: { now: () => 2, createId: prefix => `${prefix}-1` } });
        proposed = records[0]?.structural;
        return { status: 200, data: { v: 1, request, receipt: 'verify-transition', failed, replayed: false,
          records: records.map(item => ({ ...item, previous: { structural: finding.structural,
            source: { v: 1, layout: 'canonical_v1', envelope: finding.sensitiveEnvelope } } })) } };
      }
      const commit = commentMutation.ReviewCommentCommitMutationRequestV1Schema.parse(body);
      expect(commit.receipt).toBe('verify-transition');
      if (!proposed || commit.records[0]?.commentId !== proposed.id) throw new Error('Review transition was not prepared');
      finding = { v: 1, structural: proposed, sensitiveEnvelope: commit.records[0].sensitiveEnvelope };
      return { status: 200, data: { v: 1, comments: [finding], failed: [], replayed: false } };
    });
    runGit(home.directory, ['init', '--initial-branch=main']);
    const workspaceFile = join(home.directory, 'review.ts');
    writeFileSync(workspaceFile, 'const reviewed = true;');
    // This Machine starts the Agent as an isolated OS user, so the daemon answers with no home of its own.
    materializeRequesterHome.mockImplementation(async request => ({ ok: true, result: { activationId: 'isolated-home', env: {},
      connectedServicesBindings: { v: 2, bindingsByServiceId: {} }, registration: { v: 1, activationId: 'isolated-home',
        runKey: request.runId, agentId: request.agentId, materializationKey: request.runId, sessionDirectory: request.cwd,
        connectedServicesBindings: { v: 2, bindingsByServiceId: {} }, connectedServiceSelectionsEnv: {}, materializedRoot: null } } }));
    onTestFinished(() => { materializeRequesterHome.mockReset(); });
    const observations: unknown[] = [];
    let nativeFailure: unknown;
    const open: NonNullable<AgentRuntime['executionRuns']>['open'] = async (request, context) => {
      if (request.kind === 'fork') throw new Error('Unexpected native fork');
      openedRunId = request.runId;
      const relay = request.mcpServers?.happier;
      if (!relay) throw new Error('Native Run did not publish the Happier MCP relay');
      const sessionContext = SessionMcpLocalContextSchema.parse({
        ...JSON.parse(readFileSync(relay.env?.[SESSION_MCP_CONTEXT_FILE_ENV] ?? '', 'utf8')),
        bearerToken: relay.env?.[SESSION_MCP_BEARER_ENV],
      });
      return openFiniteConversationFixture({ request, open() {
        let publish: Parameters<AgentExecutionRunConversationRuntimeV1['watch']>[0] | undefined;
        return {
          watch(listener) { publish = listener; return { dispose() { publish = undefined; } }; },
          async send(input) {
            publish?.({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
            publish?.({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
            try {
              const suggestion = { reviewId, commentId: 'finding', expectedServerRevision: 1,
                disposition: 'suggest_ignore', reason: 'Existing guard handles this path.', clientMutationId: 'verify-finding' };
              const execute = (args: unknown) => callSessionMcpTool({ source: 'happier', toolName: 'action_execute', args, sessionContext });
              const write = await context.executionRun.services.permissions?.requestDecision({ toolCallId: 'write-review',
                toolName: 'Write', source: 'happier.host_acp_fs_write.v1', input: { file_path: workspaceFile } });
              if (write?.decision === 'approved') writeFileSync(workspaceFile, 'Unexpected workspace change');
              expect(write).toMatchObject({ decision: 'denied' });
              await expect(execute({ actionId: 'reviews.comments.setDisposition', input: { ...suggestion, reviewId: 'foreign-review' } }))
                .resolves.toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
              await expect(execute({ actionId: 'reviews.comments.transition', input: {
                reviewId, commentId: 'finding', expectedServerRevision: 1, expectedState: 'open', toState: 'dismissed',
                reason: suggestion.reason, clientMutationId: 'refused-transition',
              } })).resolves.toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
              observations.push(await execute({ actionId: 'reviews.comments.setDisposition', input: suggestion }));
            } catch (error) { nativeFailure = error; }
            publish?.({ kind: 'message-delta', turnId: input.delivery.turnId, channel: 'assistant', text: '{"summary":"Verified","findings":[]}' });
            publish?.({ kind: 'turn-complete', turnId: input.delivery.turnId });
            return { status: 'admitted' };
          }, async dispose() {},
        };
      } });
    };
    const plugin = definePlugin({ id: 'acme.review-verifier', version: '1.0.0', displayName: 'Fixture verifier',
      entrypoints: { daemon: './daemon.mjs' }, agents: { verifier: { declaration: { title: 'Fixture verifier', runtime: { kind: 'custom' },
        primary: 'executionRuns', capabilities: { executionRuns: { open: ['create'], checkpoint: false, stop: true, workspaceWrites: 'deny' }, tools: { delivery: 'native_mcp' } } },
        factory: () => ({ executionRuns: { open } }) } } });
    const pluginRuntime = await createAuthoredAdmittedPluginRuntimeFixture({ happyHomeDir: home.directory, runtimeOptions: {
      scopedActionRuntime: { credentials: installedCredentials, actionsSettingsProvider: { getActionsSettings: () => settings.actionsSettingsV1! } },
      resolveCurrentMachineId: () => machineId, externalActionHomeBinding: { serverId, serverIdentityId },
      agentIsolation: { requesterIdentity: { kind: 'isolated', separationRequired: false, accountAutomation: true, requester: home.bootstrap.attribution },
        read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
    }, plugins: [{ manifest: plugin.manifest, files: {
      'daemon.mjs': `let open; export function configure(callback) { open = callback; return { activate }; }
        export function activate(api) { api.agents.register('verifier', () => ({ executionRuns: { open } })); }`,
    }, instantiateCommittedModule(module) {
      if (typeof module.configure !== 'function') throw new Error('Native Agent boundary is unavailable');
      return module.configure(open) as import('@/plugins/runtime/types').PluginDaemonModuleNamespace;
    } }] });
    const identity = { pluginId: plugin.manifest.id, localId: 'verifier' };
    const engineRegistry = await resolveCliEngineRegistry({ runtimeRegistry: pluginRuntime.registry });
    const profileCatalog = await engineRegistry.resolveExecutionRunProfileCatalog({ resolveAgentIdentity: () => identity });
    const manager = createExecutionRunManager({ parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: home.directory, happyHomeDir: home.directory,
      createRuntime: createExecutionRunRuntime, sendAcp: async () => {}, machineId, runtimeAccountId: custodianAccountId,
      resolveExecutionRunProfileCatalog: () => ({ engineRegistry, profileCatalog }) });
    const admission = { actorAccountId: accountId, custodianAccountId, machineId, installationId, role: 'manage' as const, encryptionMode: 'plain' as const };
    const createTransport = (machineAdmission: typeof admission) => createWorkflowRunMachineTransport({ runId: workflowRunId,
      credentials: home.bootstrap.credentials, requesterWorkAttributionV1: home.bootstrap.attribution, machineAdmission,
      boundary: { serverId, serverHttpBaseUrl, happyHomeDir: home.directory, getObservedServerIdentityId: () => serverIdentityId },
      isCurrent: async () => home.isHomeCurrent(), transport: { machineId, async invoke(method, request, options) {
        const bootstrap = options?.rpcContext?.requesterSessionBootstrap;
        if (!bootstrap) throw new Error('Detached requester bootstrap was not admitted');
        const ingress: RpcHandlerContext = { ...options.rpcContext, signal: home.signal, localActionContext: options.localActionContext };
        const handlers = new Map<string, RpcHandler>();
        registerExecutionRunActionRpcHandlers({ registerHandler: (name, handler) => { handlers.set(name, handler); } }, {
          defaultSessionId: null, machineId, serverId, runtimeAccountId: custodianAccountId,
          executor: createExecutionRunRpcActionExecutor({
            manager,
            context: { sessionId: null, cwd: home.directory, machineId, serverId, serverUrl: serverHttpBaseUrl,
              runtimeAccountId: custodianAccountId,
              projectLaunchContext: { ingress, requester: { bootstrap, isCurrent: bootstrap.isCurrent },
                isCurrent: bootstrap.isCurrent, resolveRuntime: async () => null },
            },
            policy: resolveExecutionRunPolicy({ defaults: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null } }),
            isExecutionRunsEnabled: () => true,
          }),
        });
        const handler = handlers.get(method);
        if (!handler) throw new Error('Run start RPC was not registered');
        return await handler(request, ingress);
      } } });
    const allowed = createTransport(admission);
    const foreign = createTransport({ ...admission, actorAccountId: custodianAccountId });
    const unassigned = createTransport({ ...admission, installationId: '00000000-0000-4000-8000-000000000a12' });
    const reviewVerification = { reviewId, verify: true } as const;
    const workflow = buildWorkflowActionContext({
      runId: workflowRunId,
      authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'read-only' },
    }, home.bootstrap.attribution);
    const start = (transport: typeof allowed, admitted: boolean) => {
      const deps = createCliActionDeps({ credentials: home.bootstrap.credentials, token: home.bootstrap.credentials.token,
        sessionId: 'cli-global', mode: 'plain', ctx: null, serverId, serverIdentityId, serverHttpBaseUrl, machineActionDirectTargetTransport: transport.transport });
      const publicRequest = { intent: 'review', backendTarget: { kind: 'agent', identity },
        intentInput: { scope: 'repository', reviewRound: { reviewId, roundOrdinal: 1 }, reviewReviewerId: 'verify' },
        instructions: 'Verify the selected finding.', cwd: home.directory,
        permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming',
        ...(!admitted ? { reviewVerification } : {}),
      } as const;
      return deps.executionRunStart(null, publicRequest, {
        exactMachineId: machineId, workflowRunId, requesterWorkAttributionV1: home.bootstrap.attribution,
        actionCaller: workflow.actionCaller, authority: 'account_automation', workDepth: 1, workspaceWrites: 'deny',
        ...(admitted ? { reviewVerification } : {}),
      });
    };
    const waitForRun = async (result: unknown) => {
      expect(result, JSON.stringify(result)).toMatchObject({ runId: expect.any(String) });
      if (!result || typeof result !== 'object' || !('runId' in result) || typeof result.runId !== 'string') {
        throw new Error('Detached verify Run was not admitted');
      }
      await manager.waitForTerminal(result.runId);
      if (nativeFailure) throw nativeFailure;
      return result.runId;
    };
    try {
      for (const refused of [foreign, unassigned]) {
        const refusal = await start(refused, true);
        expect(refusal, JSON.stringify(refusal)).toMatchObject({ ok: false, errorCode: 'project_requester_credentials_unavailable' });
      }
      expect(observations).toHaveLength(0);
      await waitForRun(await start(allowed, false));
      expect(observations).toEqual([expect.objectContaining({ ok: false, errorCode: 'permission_exceeds_ceiling' })]);
      const executionRunId = await waitForRun(await start(allowed, true));
      expect(observations).toHaveLength(2);
      expect(observations[1], JSON.stringify(observations[1])).toMatchObject({
        ok: true, result: { comment: { id: 'finding', state: 'open', serverRevision: 2 } },
      });
      const reread = createCliActionExecutorFromCredentials({ credentials: home.bootstrap.credentials, serverId, serverIdentityId,
        serverApiUrl: serverHttpBaseUrl, machineId, actionsSettingsProvider: { getActionsSettings: () => settings.actionsSettingsV1! } });
      await expect(reread.execute('reviews.comments.list', { reviewId, includeHistory: true }, { surface: 'cli', authority: 'present_user' }))
        .resolves.toMatchObject({ ok: true, result: { items: [{
          id: 'finding', state: 'open', serverRevision: 2,
          dispositions: { [`workflow:${workflowRunId}:executionRun:${executionRunId}`]: 'suggest_ignore' },
          dispositionNotes: { [`workflow:${workflowRunId}:executionRun:${executionRunId}`]: {
            reason: 'Existing guard handles this path.', by: { kind: 'workflow', runId: workflowRunId, executionRunId },
          } },
        }] } });
      expect(readFileSync(workspaceFile, 'utf8')).toBe('const reviewed = true;');
    } finally {
      await manager.dispose();
      await Promise.all([allowed.dispose(), foreign.dispose(), unassigned.dispose()]);
      await pluginRuntime.dispose();
      mutations.mockRestore();
    }
  });

  it('cancels only the exact current retained Run turn without terminalizing the Run', async () => {
    const cancel = vi.fn(async () => {});
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime(),
      sendAcp: async () => {},
    });
    const internals = manager as unknown as {
      runs: Map<string, ExecutionRunState>;
      controllers: Map<string, ExecutionRunController>;
    };
    const lifetime = new AbortController();
    const controller = {
      kind: 'backend',
      backend: {
        ...createTestExecutionRunHostRuntime({ onCancel: cancel }),
        interaction: {
          kind: 'retained_agent_session.v1',
          capabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true },
        },
      },
      runtimeId: 'run-a',
      cancelled: false,
      turnInFlight: true,
      turnEpoch: 7,
      turnCancelReason: null,
      turnCancelEpoch: null,
      currentInputTurn: { turnId: 'turn-a', inputIds: ['input-a'], state: 'active' },
      executionRunOccurrence: {
        runId: 'run-a',
        sidechainId: 'sidechain-a',
        occurrenceId: 'occurrence-a',
        runtimeLifetimeSignal: lifetime.signal,
        isCurrent: () => internals.controllers.get('run-a') === controller,
        readActiveTurnAdmissionWitness: () => null,
      },
    } as unknown as ExecutionRunController;
    internals.runs.set('run-a', {
      runId: 'run-a', sessionId: 'parent-session', sidechainId: 'sidechain-a', status: 'running',
    } as unknown as ExecutionRunState);
    internals.controllers.set('run-a', controller);

    await expect(manager.cancelCurrentTurn('run-a', {
      occurrenceId: 'occurrence-a', turnId: 'turn-a',
    })).resolves.toEqual({
      ok: true, status: 'requested', runId: 'run-a', occurrenceId: 'occurrence-a', turnId: 'turn-a',
    });
    expect(cancel).toHaveBeenCalledWith('run-a');
    expect(internals.runs.get('run-a')?.status).toBe('running');
    expect(internals.controllers.get('run-a')).toBe(controller);

    await expect(manager.cancelCurrentTurn('run-a', {
      occurrenceId: 'occurrence-a', turnId: 'turn-a',
    })).resolves.toMatchObject({ ok: true, status: 'already_requested' });
    expect(cancel).toHaveBeenCalledTimes(1);

    await expect(manager.cancelCurrentTurn('run-a', {
      occurrenceId: 'stale-occurrence', turnId: 'turn-a',
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_not_current' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('projects live input turns from the canonical controller occurrence instead of stale persisted state', () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime(),
      sendAcp: async () => {},
    });
    const internals = manager as unknown as {
      runs: Map<string, ExecutionRunState>;
      controllers: Map<string, ExecutionRunController>;
    };
    const lifetime = new AbortController();
    const controller = {
      kind: 'backend',
      backend: createTestExecutionRunHostRuntime(),
      cancelled: false,
      currentInputTurn: { turnId: 'current-turn', inputIds: ['current-input'], state: 'active' },
      lastInputTurn: { turnId: 'previous-turn', inputIds: ['previous-input'], state: 'completed' },
      executionRunOccurrence: {
        runId: 'run-a', sidechainId: 'sidechain-a', occurrenceId: 'current-occurrence',
        runtimeLifetimeSignal: lifetime.signal,
        isCurrent: () => internals.controllers.get('run-a') === controller,
        readActiveTurnAdmissionWitness: () => null,
      },
    } as unknown as ExecutionRunController;
    internals.runs.set('run-a', {
      runId: 'run-a', callId: 'call-a', sessionId: 'parent-session', sidechainId: 'sidechain-a',
      depth: 0,
      intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      backendId: TEST_PRIMARY_BACKEND_ID, instructions: '', permissionMode: 'read_only',
      retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming', status: 'running', startedAtMs: 1,
      inputTurns: {
        occurrenceId: 'retired-occurrence',
        last: { turnId: 'retired-turn', inputIds: ['retired-input'], state: 'completed' },
      },
    } as ExecutionRunState);
    internals.controllers.set('run-a', controller);

    expect(manager.getPublic('run-a')?.inputTurns).toEqual({
      occurrenceId: 'current-occurrence',
      current: { turnId: 'current-turn', inputIds: ['current-input'], state: 'active' },
      last: { turnId: 'previous-turn', inputIds: ['previous-input'], state: 'completed' },
    });
  });

  it('awaits one exact input settlement from controller events without polling run state', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime(),
      sendAcp: async () => {},
    });
    const internals = manager as unknown as {
      runs: Map<string, ExecutionRunState>;
      controllers: Map<string, ExecutionRunController>;
      emitPublicStateUpdated(runId: string): void;
    };
    const controller = {
      kind: 'backend', backend: createTestExecutionRunHostRuntime(), cancelled: false,
      inputTurnOccurrenceId: 'current-occurrence',
      currentInputTurn: { turnId: 'turn-a', inputIds: ['input-a'], state: 'active' },
    } as unknown as ExecutionRunController;
    internals.runs.set('run-a', {
      runId: 'run-a', callId: 'call-a', sessionId: null, sidechainId: 'sidechain-a',
      depth: 0,
      intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      backendId: TEST_PRIMARY_BACKEND_ID, instructions: '', permissionMode: 'read_only',
      retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming', status: 'running', startedAtMs: 1,
    } as ExecutionRunState);
    internals.controllers.set('run-a', controller);

    let settled = false;
    const waiting = manager.waitForInputTurn('run-a', 'input-a').then((observation) => {
      settled = true;
      return observation;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    Object.assign(controller, {
      currentInputTurn: undefined,
      lastInputTurn: { turnId: 'turn-a', inputIds: ['input-a'], state: 'completed' },
    });
    internals.emitPublicStateUpdated('run-a');

    await expect(waiting).resolves.toEqual({
      occurrenceId: 'current-occurrence',
      turn: { turnId: 'turn-a', inputIds: ['input-a'], state: 'completed' },
    });
    expect(settled).toBe(true);
  });

  it('stops exact-input observation when the process-local controller is unavailable', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime(),
      sendAcp: async () => {},
    });
    const internals = manager as unknown as {
      runs: Map<string, ExecutionRunState>;
    };
    internals.runs.set('run-a', {
      runId: 'run-a', callId: 'call-a', sessionId: null, sidechainId: 'sidechain-a',
      depth: 0,
      intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      backendId: TEST_PRIMARY_BACKEND_ID, instructions: '', permissionMode: 'read_only',
      retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response', status: 'running', startedAtMs: 1,
    } as ExecutionRunState);

    await expect(manager.waitForInputTurn('run-a', 'input-a')).resolves.toBeNull();
  });

  it('stamps Run terminal transcript records with only the matching retained input-turn witness', async () => {
    const enqueueUserTextMessageCommitted = vi.fn(async () => ({ persisted: true as const, delivered: true as const }));
    const enqueueAgentMessageCommitted = vi.fn(async (
      _provider: string,
      _body: ACPMessageData,
      _opts: Readonly<{ meta?: Record<string, unknown> }>,
    ) => ({ persisted: true as const, delivered: false as const }));
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createStaticJsonRuntime('{"summary":"ok"}'),
      sendAcp: async () => {},
      sessionInteractionHost: {
        session: {
          sessionId: 'parent-session',
          getMetadataSnapshot: () => null,
          updateMetadata: vi.fn(),
          updateAgentState: vi.fn(),
          enqueueAgentMessageCommitted,
          enqueueUserTextMessageCommitted,
        },
        machineId: 'machine-a',
        permissionHandler: { handleToolCall: vi.fn() },
      } as never,
    });
    const internals = manager as unknown as {
      runs: Map<string, ExecutionRunState>;
      controllers: Map<string, ExecutionRunController>;
      createSessionOwnedRunScope: (runId: string) => ExecutionRunHostRunScopeBinding | null;
    };
    internals.runs.set('run-a', {
      sessionId: 'parent-session', sidechainId: 'sidechain-a', intent: 'review',
    } as unknown as ExecutionRunState);
    internals.controllers.set('run-a', {
      kind: 'backend', backend: createTestExecutionRunHostRuntime(),
      cancelled: false, pendingInputAcceptance: Promise.resolve('accepted'),
      currentInputTurn: {
        turnId: 'turn-a', inputIds: ['input-a', 'input-b'], state: 'active',
      },
    } as unknown as ExecutionRunController);

    const target = internals.createSessionOwnedRunScope('run-a')!.projectRunTranscriptSession();
    const opts = {
      localId: 'turn-a:task_complete',
      meta: { runtimeTurnId: 'turn-a' },
      provenance: { kind: 'non_dependent', source: 'external' } as const,
      // This transcript-only fixture owns its publication lifetime without provisioning the fixture backend.
      admission: { signal: new AbortController().signal },
    };
    await target.enqueueUserTextMessageCommitted?.('Native child input', { ...opts, localId: 'child-user' });
    expect(enqueueUserTextMessageCommitted).toHaveBeenCalledWith('Native child input', expect.objectContaining({
      sidechainId: 'sidechain-a', localId: 'child-user',
    }));
    await target.enqueueAgentMessageCommitted('claude', { type: 'task_complete', id: 'turn-a' }, opts);
    await target.enqueueAgentMessageCommitted('claude', { type: 'task_complete', id: 'turn-z' }, {
      ...opts, localId: 'turn-z:task_complete', meta: { runtimeTurnId: 'turn-z' },
    });

    expect(enqueueAgentMessageCommitted.mock.calls[0]?.[1]).toMatchObject({ sidechainId: 'sidechain-a' });
    expect(enqueueAgentMessageCommitted.mock.calls[0]?.[2]?.meta).toMatchObject({
      happierExecutionRunInputTurnV1: {
        turnId: 'turn-a', inputIds: ['input-a', 'input-b'], state: 'active',
      },
    });
    expect(enqueueAgentMessageCommitted.mock.calls[1]?.[2]?.meta)
      .not.toHaveProperty('happierExecutionRunInputTurnV1');
    const controller = internals.controllers.get('run-a')!;
    if (controller.kind !== 'backend') throw new Error('Expected backend controller');
    let acceptInput!: (value: 'accepted') => void;
    controller.pendingInputAcceptance = new Promise(resolve => { acceptInput = resolve; });
    const retiredWrite = target.enqueueUserTextMessageCommitted!('Late child input', { ...opts, localId: 'late-user' });
    internals.controllers.delete('run-a');
    acceptInput('accepted');
    await expect(retiredWrite).rejects.toMatchObject({ code: 'execution_run_transcript_custody_unavailable' });
    expect(enqueueUserTextMessageCommitted).toHaveBeenCalledOnce();
  });

  it('emits SubAgentRun tool-call, sidechain message, and tool-result with review_findings.v2 meta', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    let lastPrompt = '';
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (_opts: { backendId: string; permissionMode: string }) =>
        createPromptRuntime(async (runtime, _sessionId, prompt) => {
          lastPrompt = prompt;
          // Defer to keep the completion async (closer to real backends).
          await new Promise((r) => setTimeout(r, 5));
          runtime.emitMessage({
            type: 'tool-call',
            toolName: 'read_file',
            callId: 't1',
            args: { path: 'README.md' },
          } as AgentMessage);
          runtime.emitMessage({
            type: 'tool-result',
            toolName: 'read_file',
            callId: 't1',
            result: 'OK',
          } as AgentMessage);
          runtime.emitMessage({
            type: 'model-output',
            fullText: JSON.stringify({
              findings: [
                {
                  id: 'f1',
                  title: 'Example',
                  severity: 'low',
                  category: 'style',
                  summary: 'One paragraph.',
                },
              ],
              summary: 'Summary.',
            }),
          });
        }),
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      modelId: 'claude-opus-5',
      sessionConfigOptionOverrides: {
        v: 1,
        updatedAt: 1,
        overrides: {
          reasoning_effort: { updatedAt: 1, value: 'high' },
          api_token: { updatedAt: 1, value: 'must-not-survive' },
        },
      },
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    expect(started.runId).toMatch(/^run_/);
    expect(started.callId).toMatch(/^subagent_run_/);
    expect(started.requestedConfiguration).toEqual({
      modelId: 'claude-opus-5',
      reasoningEffort: 'high',
    });

    // Wait for completion since the fake backend is async.
    await manager.waitForTerminal(started.runId);
    const final = manager.get(started.runId);
    expect(final?.status, JSON.stringify(final?.error)).toBe('succeeded');
    expect(manager.getPublic(started.runId)).toMatchObject({
      requestedConfiguration: {
        modelId: 'claude-opus-5',
        reasoningEffort: 'high',
      },
    });
    // Prompt contract: review runs must include a strict JSON output schema.
    expect(lastPrompt).toContain('"findings"');

    const toolCall = sent.find((m) => (m.body as any)?.type === 'tool-call');
    expect(toolCall).toBeTruthy();
    expect((toolCall?.body as any).name).toBe('SubAgentRun');
    expect((toolCall?.body as any)?.input?.runId).toBe(started.runId);
    expect((toolCall?.body as any)?.input?.requestedConfiguration).toEqual({
      modelId: 'claude-opus-5',
      reasoningEffort: 'high',
    });
    expect(JSON.stringify(started)).not.toContain('must-not-survive');
    expect(JSON.stringify(manager.getPublic(started.runId))).not.toContain('must-not-survive');
    expect(JSON.stringify((toolCall?.body as any)?.input)).not.toContain('must-not-survive');

    const sidechainToolCall = sent.find((m) => (m.body as any)?.type === 'tool-call' && (m.body as any)?.name === 'read_file');
    expect(sidechainToolCall).toBeTruthy();
    expect((sidechainToolCall?.body as any)?.sidechainId).toBe(started.callId);
    expect((sidechainToolCall?.body as any)?.callId).toBe(`sc:${started.callId}:t1`);

    const sidechainToolResult = sent.find((m) => (m.body as any)?.type === 'tool-result' && (m.body as any)?.callId === `sc:${started.callId}:t1`);
    expect(sidechainToolResult).toBeTruthy();
    expect((sidechainToolResult?.body as any)?.sidechainId).toBe(started.callId);

    const sidechain = sent.find((m) => (m.body as any)?.type === 'message');
    expect((sidechain?.body as any)?.message).toContain('Summary.');
    // Sidechain message must not leak the strict JSON payload.
    expect(String((sidechain?.body as any)?.message ?? '')).not.toContain('"findings"');

    const toolResult = [...sent].reverse().find((m) => (m.body as any)?.type === 'tool-result');
    expect(toolResult).toBeTruthy();
    const meta = toolResult?.meta as any;
    expect(meta?.happier?.kind).toBe('review_findings.v2');
  });

  it('prefers a per-run bounded timeout over the manager default for bounded review runs', async () => {
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createDelayedJsonRuntime(JSON.stringify({ findings: [], summary: 'late' }), 30),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
      boundedTimeoutMs: 10,
    });

    const startParams = {
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
      boundedTimeoutMs: 100,
    } as const;

    const started = await manager.start(startParams);
    await manager.waitForTerminal(started.runId);

    expect(manager.get(started.runId)?.status).toBe('succeeded');
  });

  it('returns start() before backend session provisioning completes (UI can dismiss draft immediately)', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];

    let startSessionCalled = false;
    let startSessionResolved = false;
    let resolveStartSession!: () => void;
    const startSessionPromise = new Promise<void>((resolve) => {
      resolveStartSession = () => {
        startSessionResolved = true;
        resolve();
      };
    });

    const runtime = createPromptRuntime(
      (promptRuntime) => {
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText: JSON.stringify({ summary: 'Ok', findings: [] }),
        });
      },
      {
        onProvisionRuntime: async () => {
          startSessionCalled = true;
          await startSessionPromise;
        },
      },
    );

    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const startPromise = manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    // Prevent deadlocks if start() ever regresses to awaiting backend.startSession().
    // The assertion below (startSessionResolved === false) proves start() returned before provisioning completed.
    const autoResolveStartSession = setTimeout(() => {
      resolveStartSession();
    }, 2_000);

    const started = await startPromise;
    await vi.waitFor(() => expect(startSessionCalled).toBe(true));
    clearTimeout(autoResolveStartSession);

    expect(startSessionCalled).toBe(true);
    expect(startSessionResolved).toBe(false);

    // Now allow the run to proceed and complete so the test doesn't leak background work.
    if (!startSessionResolved) {
      resolveStartSession();
    }
    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status, JSON.stringify(manager.get(started.runId)?.error)).toBe('succeeded');
  });

  it('publishes transcript facts during a held turn without repeating Run state', async () => {
    let finishTurn!: () => void;
    const turn = new Promise<void>(resolve => { finishTurn = resolve; });
    let beginTurn!: () => void;
    const began = new Promise<void>(resolve => { beginTurn = resolve; });
    const publication = vi.fn();
    const facts: ACPMessageData[] = [];
    const runtime = createTestExecutionRunHostRuntime({
      onSendPrompt: async () => { beginTurn(); },
      onWaitForTurnCompletion: () => turn,
    });
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (_provider, body) => { facts.push(body); },
      onPublicStateUpdated: publication,
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Hold the turn', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
        runClass: 'bounded', ioMode: 'request_response',
      });
      await began;
      expect(manager.getPublic(started.runId)?.turnInFlight).toBe(true);
      const initialPublications = publication.mock.calls.length;
      for (const data of ['first output', 'second output']) {
        const settled = manager.waitForRunStateChange(started.runId, AbortSignal.timeout(1000));
        runtime.emitMessage({ type: 'terminal-output', data } as AgentMessage);
        await vi.waitFor(() => expect(facts).toContainEqual(expect.objectContaining({ type: 'terminal-output', data })));
        await settled;
      }
      expect(facts.filter(fact => (fact as { type: string }).type === 'terminal-output')).toHaveLength(2);
      expect(publication.mock.calls.slice(initialPublications).map(([run]) => run.turnInFlight)).toEqual([true]);
      runtime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ summary: 'Ok', findings: [] }) });
      finishTurn();
      await manager.waitForTerminal(started.runId);
      expect(publication.mock.lastCall?.[0].status).toBe('succeeded');
    } finally {
      finishTurn();
      await manager.dispose();
    }
  });

  it('forwards terminal output + file edits into the run sidechain transcript', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];

    // This legacy AgentMessage projection case is independent of native Session
    // lifecycle; the public Session event union has no raw terminal-output fact.
    const runtime = createTestExecutionRunHostRuntime({
      onWaitForTurnCompletion: async () => {},
      onSendPrompt: async () => {
        runtime.emitMessage({ type: 'terminal-output', data: 'hello from terminal' } as AgentMessage);
        runtime.emitMessage({
          type: 'fs-edit',
          description: 'Edited README',
          path: 'README.md',
          diff: 'diff --git a/README.md b/README.md',
        } as AgentMessage);
        runtime.emitMessage({
          type: 'model-output',
          fullText: JSON.stringify({ summary: 'Ok', findings: [] }),
        });
      },
    });

    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await manager.waitForTerminal(started.runId);

    const terminal = sent.find((m) => (m.body as any)?.type === 'terminal-output')?.body as any;
    expect(terminal).toBeTruthy();
    expect(terminal.sidechainId).toBe(started.callId);
    expect(String(terminal.callId ?? '')).toBe(`sc:${started.callId}:happier:terminal-output`);
    expect(terminal.data).toBe('hello from terminal');

    const terminalToolCall = sent.find(
      (m) => (m.body as any)?.type === 'tool-call' && (m.body as any)?.callId === terminal.callId,
    )?.body as any;
    expect(terminalToolCall).toBeTruthy();
    expect(terminalToolCall.name).toBe('terminal-output');
    expect(terminalToolCall.sidechainId).toBe(started.callId);

    const fileEdit = sent.find((m) => (m.body as any)?.type === 'file-edit')?.body as any;
    expect(fileEdit).toBeTruthy();
    expect(fileEdit.sidechainId).toBe(started.callId);
    expect(fileEdit.filePath).toBe('README.md');
    expect(fileEdit.description).toBe('Edited README');
  });

  it('repairs non-json review output by requesting a strict JSON reformat once', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const prompts: string[] = [];

    const runtime = createPromptRuntime((promptRuntime, _sessionId, prompt) => {
        prompts.push(prompt);
        // First attempt: model violates contract (no JSON).
        if (prompts.length === 1) {
          promptRuntime.emitMessage({ type: 'model-output', fullText: 'Not JSON, sorry.' });
          return;
        }
        // Second attempt: obey strict JSON.
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText: JSON.stringify({ summary: 'Ok', findings: [] }),
        });
      });

    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status, JSON.stringify(manager.get(started.runId)?.error)).toBe('succeeded');
    expect(prompts.length).toBe(2);
    // Repair prompts must still require a bare JSON object as the final response.
    expect(prompts[1]).toContain('valid JSON');
    expect(prompts[1]).toContain('JSON.parse');
    expect(prompts[1]).toContain('Do not wrap it in markdown code fences');
  });

  it('starts a resumable review follow-up child run that reuses the original vendor session', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const { createRuntime, prompts, loadSessionCalls, providerSessionId } = createReviewResumeRuntime();
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'bounded',
      ioMode: 'streaming',
    });
    await manager.waitForTerminal(started.runId);

    expect((manager.get(started.runId)?.resumeHandle as any)?.providerSessionId).toBe(providerSessionId);

    const followUp = await manager.applyAction(started.runId, {
      actionId: 'review.follow_up',
      input: {
        findingIds: ['f1'],
        messageMarkdown: 'Please clarify why this matters.',
      },
    }, { effectiveCallerPermissionMode: 'yolo', causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' } });

    expect(followUp.ok, JSON.stringify(followUp)).toBe(true);
    const followUpRunId = String((followUp as any).result?.runId ?? '');
    expect(followUpRunId).not.toBe('');
    // Whoever goes on with a read-only review, however much they may do, it stays read-only.
    expect(manager.get(followUpRunId)?.permissionMode).toBe('read_only');
    await manager.waitForTerminal(followUpRunId);
    expect(manager.get(followUpRunId)?.status, JSON.stringify(manager.get(followUpRunId)?.error)).toBe('succeeded');

    expect(loadSessionCalls).toEqual([providerSessionId]);
    expect(prompts.at(-1)).toContain('Please clarify why this matters.');
    expect(manager.getStructuredMeta(followUpRunId)?.kind).toBe('review_follow_up.v1');
    expect((manager.getStructuredMeta(followUpRunId) as any)?.payload?.requestMarkdown).toBe('Please clarify why this matters.');
  });

  it('starts the reviewer fresh in a new round when its session does not come back', async () => {
    const provisioned: Array<string | null> = [];
    const createRuntime = () => createPromptRuntime((promptRuntime) => {
      promptRuntime.emitMessage({ type: 'event', name: 'provider_session_id', payload: { sessionId: 'vendor_review_lost' } } as AgentMessage);
      promptRuntime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ summary: 'Read.', overviewMarkdown: 'Overview.',
        findings: [], questions: [], assumptions: [] }) });
    }, { resumeSupported: true, onProvisionRuntime: async (opts) => {
      provisioned.push(opts?.resumeRuntimeId ?? null);
      if (opts?.resumeRuntimeId) throw new Error('No conversation found with that session id');
    } });
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    let revision = 0;
    const save = (input: Omit<NonNullable<typeof row>, 'revision'>) => {
      revision++;
      row = { ...input, revision: { headerVersion: revision, bodyVersion: revision } };
      return row;
    };
    // The Review store is the network boundary.
    const reviewRecords = createReviewRecordPortV1({ read: async () => row, create: async input => save(input),
      update: async input => ({ ok: true, revision: save(input).revision }) });
    const { reviewRound } = await reviewRecords.start({ reviewId: 'lost-session-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['first'], startedAt: 1 });
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), createRuntime, sendAcp: async () => {},
      reviewComments: createReviewRunCommentService({ cwd: defaultExecutionRunManagerTestCwd,
        scope: { workspace: { machineId: 'manager-fixture-machine', path: defaultExecutionRunManagerTestCwd } },
        execute: async () => { throw new Error('No findings to save'); }, reviewRecords }),
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Review.', permissionMode: 'read_only',
        intentInput: { instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: TEST_PRIMARY_BACKEND_ID }],
          reviewRound, reviewReviewerId: 'first', reviewRoundSettlement: 'execution' },
        retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming',
      });
      await manager.waitForTerminal(started.runId);
      const next = await runWithScmAccountScope(managerFixtureAccountId, () =>
        manager.applyAction(started.runId, { actionId: 'review.new_round', input: {} }));
      expect(next, JSON.stringify(next)).toMatchObject({ ok: true, result: { reviewRound: { roundOrdinal: 2 } } });
      const nextRunId = String((next as { result?: { runId?: string } }).result?.runId ?? '');
      await manager.waitForTerminal(nextRunId);
      expect(manager.get(nextRunId)?.status, JSON.stringify(manager.get(nextRunId)?.error)).toBe('succeeded');
      expect(provisioned).toEqual([null, 'vendor_review_lost', null]);
    } finally {
      await manager.dispose();
    }
  });

  it.each([{ stores: 'its own host', reviewRoundSettlement: 'execution', kept: true },
    // The App signs each start, so the owner's own Review writes through ports as well.
    { stores: 'its own host after a signed start', reviewRoundSettlement: 'execution', signedBy: managerFixtureAccountId, kept: true },
    { stores: 'another person', reviewRoundSettlement: 'execution', signedBy: 'another-account', kept: false },
    { stores: 'a guest with the key of the Discussion', reviewRoundSettlement: 'execution', signedBy: managerFixtureAccountId, holdsReviewKey: true, kept: false },
    { stores: 'a Workflow', reviewRoundSettlement: 'workflow', kept: false }] as const)(
    'keeps a finished Review on this computer while its findings are being saved: $kept when $stores ends the round', async ({ reviewRoundSettlement, kept, ...start }) => {
    const finding = { id: 'finding-1', title: 'Validate input', severity: 'high', category: 'correctness', summary: 'Reject invalid input.' };
    const createRuntime = () => createPromptRuntime((promptRuntime) => {
      promptRuntime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ reviewOutcome: 'complete', summary: 'One thing to change.',
        overviewMarkdown: 'Overview.', findings: [finding], questions: [], assumptions: [] }) });
    });
    const saving = Promise.withResolvers<void>();
    const homeAnswers = Promise.withResolvers<void>();
    const reviewRecords = createInMemoryReviewRecordPortV1();
    const { reviewRound } = await reviewRecords.start({ reviewId: 'held-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['first'], startedAt: 1 });
    // Home takes the findings and doesn't answer yet.
    const execute = Object.assign(async () => { throw new Error('Only the batch is used'); }, { createBatch: async () => {
      saving.resolve();
      await homeAnswers.promise;
      return [{ ok: false as const, errorCode: 'review_comment_request_failed' }];
    } });
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), createRuntime, sendAcp: async () => {},
      reviewComments: createReviewRunCommentService({ cwd: defaultExecutionRunManagerTestCwd,
        scope: { workspace: { machineId: 'manager-fixture-machine', path: defaultExecutionRunManagerTestCwd } }, reviewRecords, execute }),
    });
    try {
      const { runId } = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Review.', permissionMode: 'read_only',
        intentInput: { instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: TEST_PRIMARY_BACKEND_ID }],
          reviewRound, reviewReviewerId: 'first', reviewRoundSettlement },
        admittedAccountId: 'signedBy' in start ? start.signedBy : managerFixtureAccountId,
        resolvedRole: resolveExecutionRunRoleV1({ roleId: 'reviewer', accountRoleOverrides: { status: 'ready', overrides: {} } }) ?? undefined,
        ...('signedBy' in start ? { requesterReviewPorts: { execute, reviewRecords, ...('holdsReviewKey' in start ? { holdsReviewKey: true as const } : {}) },
          requesterWorkAttributionV1: { serverId: 'home', accountId: start.signedBy, machineId: 'machine', installationId: 'installation' } } : {}),
        retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming',
      });
      await saving.promise;
      // The process is this test's own; only its supervision is told that the host is gone.
      const found = () => reconcileRetainedExecutionRunRecord(runId, { nowMs: Date.now(), isPidAlive: () => false });
      if (kept) {
        await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(runId))?.state.finishedAtMs).toEqual(expect.any(Number)));
        expect(await found()).toMatchObject({ state: { status: 'succeeded', summary: 'One thing to change.', launch: { cwd: defaultExecutionRunManagerTestCwd },
          structuredMeta: { kind: 'review_findings.v2', payload: { findings: [{ title: 'Validate input' }] } } } });
      } else expect(await found()).toMatchObject({ state: { status: 'failed', error: { code: 'execution_run_host_lost' } } });
    } finally {
      homeAnswers.resolve();
      await manager.dispose();
    }
  });

  it('gives a new round to another Agent and model without what the first reviewer ran on', async () => {
    const provisioned: Array<Readonly<{ backendId: string; modelId?: string; resume: string | null }>> = [];
    const createRuntime = (created: Readonly<{ backendId: string; modelId?: string }>) => createPromptRuntime((promptRuntime) => {
      promptRuntime.emitMessage({ type: 'event', name: 'provider_session_id', payload: { sessionId: 'vendor_review_first' } } as AgentMessage);
      promptRuntime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ summary: 'Read.', overviewMarkdown: 'Overview.',
        findings: [], questions: [], assumptions: [] }) });
    }, { resumeSupported: true, onProvisionRuntime: async (opts) => {
      provisioned.push({ backendId: created.backendId, modelId: created.modelId, resume: opts?.resumeRuntimeId ?? null });
    } });
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    let revision = 0;
    const save = (input: Omit<NonNullable<typeof row>, 'revision'>) => {
      revision++;
      row = { ...input, revision: { headerVersion: revision, bodyVersion: revision } };
      return row;
    };
    // The Review store is the network boundary.
    const reviewRecords = createReviewRecordPortV1({ read: async () => row, create: async input => save(input),
      update: async input => ({ ok: true, revision: save(input).revision }) });
    const { reviewRound } = await reviewRecords.start({ reviewId: 'changed-reviewer-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['first'], startedAt: 1 });
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(), createRuntime, sendAcp: async () => {},
      reviewComments: createReviewRunCommentService({ cwd: defaultExecutionRunManagerTestCwd,
        scope: { workspace: { machineId: 'manager-fixture-machine', path: defaultExecutionRunManagerTestCwd } },
        execute: async () => { throw new Error('No findings to save'); }, reviewRecords }),
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Review.', permissionMode: 'read_only', modelId: 'first-model',
        intentInput: { instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: TEST_PRIMARY_BACKEND_ID }],
          reviewRound, reviewReviewerId: 'first', reviewRoundSettlement: 'execution' },
        retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming',
      });
      await manager.waitForTerminal(started.runId);
      const next = await runWithScmAccountScope(managerFixtureAccountId, () =>
        manager.applyAction(started.runId, { actionId: 'review.new_round',
          input: { reviewer: { kind: 'engine', engineId: TEST_SECONDARY_BACKEND_ID, modelId: 'second-model' } } }));
      expect(next, JSON.stringify(next)).toMatchObject({ ok: true, result: { reviewRound: { roundOrdinal: 2 } } });
      const nextRunId = String((next as { result?: { runId?: string } }).result?.runId ?? '');
      await manager.waitForTerminal(nextRunId);
      expect(manager.get(nextRunId)?.status, JSON.stringify(manager.get(nextRunId)?.error)).toBe('succeeded');
      expect(provisioned).toEqual([
        { backendId: TEST_PRIMARY_BACKEND_ID, modelId: 'first-model', resume: null },
        { backendId: TEST_SECONDARY_BACKEND_ID, modelId: 'second-model', resume: null },
      ]);
      expect(manager.get(nextRunId)).toMatchObject({ backendId: TEST_SECONDARY_BACKEND_ID, intentInput: {
        instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: TEST_SECONDARY_BACKEND_ID, modelId: 'second-model' }] } });
    } finally {
      await manager.dispose();
    }
  });

  it('keeps a reviewer launch secret masked in its Run scope for every follow-up round that borrows its runtime', async () => {
    // Each launch (start and resume) materializes this value, as the exec owner registers Project secrets.
    const secret = 'review-launch-secret-value';
    const prompts: string[] = [];
    const runtime = createPromptRuntime((promptRuntime, _sessionId, prompt) => {
      prompts.push(prompt);
      promptRuntime.emitMessage(prompts.length === 1
        ? { type: 'event', name: 'provider_session_id', payload: { sessionId: 'vendor_review_secret' } } as AgentMessage
        : { type: 'model-output', fullText: JSON.stringify({ answerMarkdown: `Round ${prompts.length} used ${secret}.`,
          updatedFindings: [], questions: [], assumptions: [] }) });
      if (prompts.length === 1) promptRuntime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ summary: 'Initial.',
        overviewMarkdown: 'Overview.', findings: [{ id: 'f1', title: 'Example', severity: 'low', category: 'style', summary: 'One.' }],
        questions: [], assumptions: [] }) });
    }, { resumeSupported: true, onProvisionRuntime: async () => { registerSessionTranscriptSecret(secret); } });
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(),
      createRuntime: () => runtime, sendAcp: async () => {}, getNowMs: () => 1_700_000_000_000 });
    // No hosted Session scope exists in this process, as in the daemon: the Run's own store is the only scope.
    // (A detached Review also persists findings through Review records, which this fixture serves only for a Session.)
    const started = await manager.start({ sessionId: 'parent_session_1', intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }, instructions: 'Review this repo.',
      permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming' });
    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status, JSON.stringify(manager.get(started.runId)?.error)).toBe('succeeded');
    for (const round of [1, 2]) {
      const followUp = await manager.applyAction(started.runId, { actionId: 'review.follow_up',
        input: { findingIds: ['f1'], messageMarkdown: `Round ${round}?` } });
      expect(followUp.ok, JSON.stringify(followUp)).toBe(true);
      const childId = String((followUp as { result?: { runId?: string } }).result?.runId ?? '');
      await manager.waitForTerminal(childId);
      const stored = JSON.stringify([manager.get(childId), manager.getStructuredMeta(childId)]);
      expect(stored, `round ${round}`).not.toContain(secret);
      expect(stored, `round ${round}`).toContain(TRANSCRIPT_SECRET_REDACTED);
    }
  });

  it('refuses review follow-up while running and after cancellation', async () => {
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createDelayedJsonRuntime(JSON.stringify({ summary: 'Late', findings: [] }), 50_000),
      sendAcp: async () => {},
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Review.', permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming',
      });
      const request = { actionId: 'review.follow_up', input: { findingIds: ['f1'], messageMarkdown: 'Why?' } };
      expect(await manager.applyAction(started.runId, request)).toMatchObject({
        ok: false, errorCode: 'execution_run_busy',
      });
      await manager.stop(started.runId);
      await manager.waitForTerminal(started.runId);
      expect(await manager.applyAction(started.runId, request)).toMatchObject({
        ok: false, errorCode: 'review_follow_up_ended',
      });
    } finally {
      await manager.dispose();
    }
  });

  it('refuses a retained review handle for a different Agent target', async () => {
    const { createRuntime, loadSessionCalls } = createReviewResumeRuntime();
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(),
      createRuntime, sendAcp: async () => {},
    });
    let recoveredManager: ExecutionRunManager | undefined;
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1', intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'Review.', permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming',
      });
      await manager.waitForTerminal(started.runId);
      const run = manager.get(started.runId);
      expect(run?.resumeHandle?.kind).toBe('provider_session.v1');
      if (!run?.resumeHandle) throw new Error('Expected retained provider handle');
      // Replace the completed host before testing recovery so its queued
      // checkpoints cannot overwrite the persisted mismatch under test.
      await manager.dispose();
      const wrongTarget = readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID });
      await retainExecutionRunState({ ...run, resumeHandle: ExecutionRunResumeHandleSchema.parse({
        ...run.resumeHandle, backendTarget: wrongTarget,
      }) });
      expect((await readRetainedExecutionRunRecord(started.runId))?.state.resumeHandle?.backendTarget).toEqual(wrongTarget);
      recoveredManager = createExecutionRunManager({
        ...createReviewManagerAccountFixture(),
        parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(),
        createRuntime, sendAcp: async () => {},
      });
      const result = await recoveredManager.applyAction(started.runId, {
        actionId: 'review.follow_up', input: { findingIds: ['f1'], messageMarkdown: 'Why?' },
      });
      const current = recoveredManager.get(started.runId);
      const persisted = await readRetainedExecutionRunRecord(started.runId);
      expect(result, JSON.stringify({
        currentTarget: current?.backendTarget,
        currentResumeTarget: current?.resumeHandle?.backendTarget,
        persistedTarget: persisted?.state.backendTarget,
        persistedResumeTarget: persisted?.state.resumeHandle?.backendTarget,
        nativeLoadCount: loadSessionCalls.length,
      })).toMatchObject({ ok: false, errorCode: 'review_follow_up_resume_unavailable' });
      expect(loadSessionCalls).toEqual([]);
    } finally {
      await recoveredManager?.dispose();
      await manager.dispose();
    }
  });

  it('refuses a fresh-child fallback for a non-resumable review', async () => {
    const prompts: string[] = [];
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () =>
        createPromptRuntime(
          (runtime, _sessionId, prompt) => {
            prompts.push(prompt);
            if (prompts.length === 1) {
              runtime.emitMessage({
                type: 'model-output',
                fullText: JSON.stringify({
                  summary: 'Initial summary.',
                  overviewMarkdown: '## Overview\n\nInitial overview.',
                  findings: [
                    {
                      id: 'f1',
                      title: 'Example',
                      severity: 'low',
                      category: 'style',
                      summary: 'One paragraph.',
                    },
                  ],
                  questions: [],
                  assumptions: [],
                }),
              });
              return;
            }

            runtime.emitMessage({
              type: 'model-output',
              fullText: JSON.stringify({
                answerMarkdown: 'Fallback answer.',
                questions: [],
                assumptions: [],
              }),
            });
          },
        ),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'streaming',
    });
    await manager.waitForTerminal(started.runId);

    const followUp = await manager.applyAction(started.runId, {
      actionId: 'review.follow_up',
      input: {
        findingIds: ['f1'],
        messageMarkdown: 'Please clarify the impact.',
      },
    });
    expect(followUp).toMatchObject({ ok: false, errorCode: 'review_follow_up_not_resumable' });
    expect(prompts).toHaveLength(1);
  });

  it('refuses a fresh-child fallback when a reviewer has no resume support', async () => {
    const prompts: string[] = [];
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () =>
        createPromptRuntime(
          (runtime, _sessionId, prompt) => {
            prompts.push(prompt);
            if (prompts.length === 1) {
              runtime.emitMessage({
                type: 'model-output',
                fullText: JSON.stringify({
                  summary: 'Initial summary.',
                  overviewMarkdown: '## Overview\n\nInitial overview.',
                  findings: [
                    {
                      id: 'f1',
                      title: 'Example',
                      severity: 'low',
                      category: 'style',
                      summary: 'One paragraph.',
                    },
                  ],
                  questions: [],
                  assumptions: [],
                }),
              });
              return;
            }

            runtime.emitMessage({
              type: 'model-output',
              fullText: JSON.stringify({
                answerMarkdown: 'Fallback answer.',
                questions: [],
                assumptions: [],
              }),
            });
          },
        ),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: ['code', 'rabbit'].join('') },
      modelSelection: null,
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'bounded',
      ioMode: 'streaming',
    });
    await manager.waitForTerminal(started.runId);

    expect(manager.get(started.runId)?.resumeHandle ?? null).toBeNull();

    const followUp = await manager.applyAction(started.runId, {
      actionId: 'review.follow_up',
      input: {
        findingIds: ['f1'],
        messageMarkdown: 'Please clarify the impact.',
      },
    });
    expect(followUp).toMatchObject({ ok: false, errorCode: 'review_follow_up_resume_unavailable' });
    expect(prompts).toHaveLength(1);
  });

  it('can stop a running execution run and emit a terminal tool-result', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (_opts: { backendId: string; permissionMode: string }) =>
        createDelayedJsonRuntime(JSON.stringify({ summary: 'late', findings: [] }), 50_000),
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    const stopped = await manager.stop(started.runId);
    expect(stopped.ok).toBe(true);
    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status).toBe('cancelled');

    const toolResult = [...sent].reverse().find((m) => (m.body as any)?.type === 'tool-result');
    expect((toolResult?.body as any)?.output?.status).toBe('cancelled');
  });

  it('settles the terminal waiter and disposes once when stopped-run transcript custody fails', async () => {
    const dispose = vi.fn(async () => {});
    const runtime = createTestExecutionRunHostRuntime({ onDispose: dispose });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (_provider: string, body: ACPMessageData) => {
        if (body.type === 'tool-result') {
          throw new Error('transcript unavailable');
        }
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });
    const terminalWaiter = manager.waitForTerminal(started.runId);

    await expect(manager.stop(started.runId)).rejects.toMatchObject({
      code: 'execution_run_transcript_custody_unavailable',
    });
    await expect(terminalWaiter).resolves.toBeUndefined();
    expect(manager.get(started.runId)).toMatchObject({
      // Stopped stays stopped; the row that could not be stored is reported beside it.
      status: 'cancelled',
      error: { code: 'execution_run_transcript_custody_unavailable' },
    });
    expect(dispose).toHaveBeenCalledTimes(1);

    await manager.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('does not synthesize a resumable resumeHandle from provider_session_id events when the backend cannot resume', async () => {
    const providerSessionId = '1433467f-ff14-4292-b5b2-2aac77a808f0';
    const runtime = createPromptRuntime((promptRuntime) => {
      promptRuntime.emitMessage({ type: 'event', name: 'provider_session_id', payload: { sessionId: providerSessionId } } as AgentMessage);
      promptRuntime.emitMessage({ type: 'model-output', fullText: JSON.stringify({ findings: [], summary: 'ok' }) });
    });

    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review.',
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await manager.waitForTerminal(started.runId);

    const finished = manager.get(started.runId);
    expect(finished?.status).toBe('succeeded');
    expect(finished?.resumeHandle ?? null).toBeNull();
  });
});

describe('ExecutionRunManager (memory_hints intent)', () => {
  it('does not materialize tool-call/tool-result or sidechain messages in the carrier transcript', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createStaticJsonRuntime('{"ok":true}'),
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'memory_hints',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Return JSON only.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await manager.waitForTerminal(started.runId);
    const final = manager.get(started.runId);
    expect(final?.status).toBe('succeeded');
    expect(sent).toEqual([]);
  });
});

describe('ExecutionRunManager (streaming sidechain)', () => {
  it('emits streaming sidechain chunks for model-output when ioMode=streaming', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const commits: Array<{
      provider: string;
      body: unknown;
      localId: string;
      meta?: Record<string, unknown>;
    }> = [];

    const runtime = createPromptRuntime((promptRuntime) => {
        promptRuntime.emitMessage({ type: 'model-output', fullText: 'Plan in progress.\n' });
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText:
            'Plan in progress.\n' +
            JSON.stringify({
              summary: 'Ok',
              sections: [{ title: 'One', items: ['A'] }],
              risks: [],
              milestones: [],
            }),
        });
      });

    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      streamedTranscriptSession: {
        enqueueAgentMessageCommitted: async (provider, body, opts) => {
          commits.push({ provider, body, localId: opts.localId, meta: opts.meta });
          return { persisted: true, delivered: false };
        },
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'plan',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Make a plan.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'streaming',
    });

    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status).toBe('succeeded');

    const sidechainCommits = commits.filter(
      (row) => (row.body as any)?.type === 'message' && (row.body as any)?.sidechainId === started.sidechainId,
    );
    expect(sidechainCommits.length).toBeGreaterThanOrEqual(1);
    const concatenatedStreamingText = sidechainCommits.map((row) => String((row.body as any)?.message ?? '')).join('');
    expect(concatenatedStreamingText).toContain('Plan in progress');
    expect((sidechainCommits[0]?.meta as any)?.happierStreamSegmentV1?.segmentState).toBe('streaming');
    const finalCommit = sidechainCommits[sidechainCommits.length - 1]!;
    expect((finalCommit.meta as any)?.happierStreamSegmentV1?.segmentState).toBe('complete');

    // When streaming output is emitted, the bounded completion should not inject a duplicate
    // "final" sidechain message in addition to the streaming segment.
    const nonStreamingSidechainMessages = sent.filter((m) => (m.body as any)?.type === 'message' && (m.body as any)?.sidechainId === started.sidechainId);
    expect(nonStreamingSidechainMessages).toHaveLength(0);
  });

  it('streams review progress without leaking the trailing strict JSON payload', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const commits: Array<{
      provider: string;
      body: unknown;
      localId: string;
      meta?: Record<string, unknown>;
    }> = [];

    const runtime = createPromptRuntime((promptRuntime) => {
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText: 'Working...\n\n{ "summary": "Ok", ',
        });
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText:
            'Working...\n\n' +
            JSON.stringify({
              summary: 'Ok',
              findings: [],
            }),
        });
      });

    const manager = createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      streamedTranscriptSession: {
        enqueueAgentMessageCommitted: async (provider, body, opts) => {
          commits.push({ provider, body, localId: opts.localId, meta: opts.meta });
          return { persisted: true, delivered: false };
        },
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'review',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Review this repo.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'streaming',
    });

    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status).toBe('succeeded');

    const sidechainCommits = commits.filter(
      (row) => (row.body as any)?.type === 'message' && (row.body as any)?.sidechainId === started.sidechainId,
    );
    expect(sidechainCommits.length).toBeGreaterThanOrEqual(1);

    const concatenatedStreamingText = sidechainCommits.map((row) => String((row.body as any)?.message ?? '')).join('');
    expect(concatenatedStreamingText).toContain('Working');
    expect(concatenatedStreamingText).not.toContain('"findings"');

    // A final prose message is allowed so users get a clear terminal note.
    const finalNonStreaming = sent.find(
      (m) => (m.body as any)?.type === 'message' && (m.body as any)?.sidechainId === started.sidechainId,
    );
    expect(String((finalNonStreaming?.body as any)?.message ?? '')).toContain('Working');
    expect(String((finalNonStreaming?.body as any)?.message ?? '')).not.toContain('"findings"');
  });
});

describe('ExecutionRunManager (long-lived runs)', () => {
  function createPromptEchoRuntime(): NativePromptRuntimeFactory {
    return createPromptRuntime((runtime, _sessionId, prompt) => {
      runtime.emitMessage({ type: 'model-output', fullText: `reply:${prompt}` });
    });
  }

  it('returns a detached handle before provisioning and orders an immediate send after initial instructions', async () => {
    let releaseProvision!: () => void;
    let markProvisionStarted!: () => void;
    const provisionGate = new Promise<void>((resolve) => {
      releaseProvision = resolve;
    });
    const provisionStarted = new Promise<void>((resolve) => {
      markProvisionStarted = resolve;
    });
    const prompts: string[] = [];
    const runtime = createPromptRuntime(
      (_runtime, _sessionId, prompt) => {
        prompts.push(prompt);
      },
      {
        onProvisionRuntime: async () => {
          markProvisionStarted();
          await provisionGate;
        },
      },
    );
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async () => {},
    });
    const startPromise = manager.start({
      sessionId: null,
      intent: 'agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'Initial work.',
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });

    await provisionStarted;
    const startOutcome = await Promise.race([
      startPromise.then((started) => ({ kind: 'started' as const, started })),
      new Promise<{ kind: 'still_waiting' }>((resolve) => {
        setTimeout(() => resolve({ kind: 'still_waiting' }), 30);
      }),
    ]);
    const send = startOutcome.kind === 'started'
      ? manager.send(startOutcome.started.runId, { message: 'Follow-up work.' })
      : Promise.resolve({ ok: false });
    expect(prompts).toEqual([]);

    releaseProvision();
    const started = await startPromise;
    await expect(send).resolves.toEqual({ ok: true });

    expect(startOutcome).toMatchObject({ kind: 'started', started: { runId: started.runId } });
    await vi.waitFor(() => expect(prompts).toHaveLength(2));
    expect(prompts[0]).toContain('Initial work.');
    expect(prompts[1]).toBe('Follow-up work.');
    await manager.stop(started.runId);
  });

  it('publishes and disposes once when stop races detached completion', async () => {
    let releaseCompletion!: () => void;
    const completion = new Promise<void>((resolve) => {
      releaseCompletion = resolve;
    });
    let releasePublication!: () => void;
    const publication = new Promise<void>((resolve) => {
      releasePublication = resolve;
    });
    let releaseCancel!: () => void;
    const cancel = new Promise<void>((resolve) => {
      releaseCancel = resolve;
    });
    let markCancelStarted!: () => void;
    const cancelStarted = new Promise<void>((resolve) => { markCancelStarted = resolve; });
    const dispose = vi.fn(async () => {});
    let terminalFactsAdmitted = 0;
    let resolveFirstTerminalFact!: () => void;
    const firstTerminalFact = new Promise<void>((resolve) => {
      resolveFirstTerminalFact = resolve;
    });
    const runtime = createPromptRuntime(() => {}, {
      onWaitForTurnCompletion: async () => {
        await completion;
        throw new Error('provider completion failed');
      },
      onCancel: async () => {
        markCancelStarted();
        await cancel;
      },
      onDispose: dispose,
    });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (_provider: string, body: ACPMessageData) => {
        if (body.type !== 'tool-result') return;
        terminalFactsAdmitted += 1;
        resolveFirstTerminalFact();
        await publication;
      },
      getNowMs: () => 1_700_000_000_000,
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });

    await expect(manager.send(started.runId, { message: 'hello' })).resolves.toEqual({ ok: true });
    const stop = manager.stop(started.runId);
    await cancelStarted;
    releaseCompletion();
    await firstTerminalFact;
    releaseCancel();
    await Promise.resolve();
    releasePublication();

    const stopped = await stop;
    expect(stopped, JSON.stringify(stopped)).toMatchObject({ ok: true });
    await expect(manager.waitForTerminal(started.runId)).resolves.toBeUndefined();
    expect(terminalFactsAdmitted).toBe(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(manager.get(started.runId)?.status).not.toBe('running');
  });

  it('publishes host-owned cancelled truth when the backend cancel never settles', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const dispose = vi.fn(async () => {});
    let cancelAttempts = 0;
    const runtime = createTestExecutionRunHostRuntime({
      // The turn never completes and the leaf cancel never settles: the plugin
      // backend is wedged, yet host-owned terminal truth must still publish.
      onWaitForTurnCompletion: () => new Promise<void>(() => {}),
      onCancel: () => {
        cancelAttempts += 1;
        return new Promise<void>(() => {});
      },
      onDispose: dispose,
    });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      getNowMs: () => 1_700_000_000_000,
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });

    await expect(manager.send(started.runId, { message: 'hello' })).resolves.toEqual({ ok: true });
    const terminalWaiter = manager.waitForTerminal(started.runId);

    await expect(manager.stop(started.runId)).resolves.toMatchObject({ ok: true });
    await expect(terminalWaiter).resolves.toBeUndefined();
    expect(manager.get(started.runId)?.status).toBe('cancelled');
    expect(cancelAttempts).toBe(1);
    const terminalToolResult = [...sent].reverse().find((m) => (m.body as any)?.type === 'tool-result');
    expect((terminalToolResult?.body as any)?.output?.status).toBe('cancelled');

    await expect(manager.dispose()).resolves.toBeUndefined();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('settles an arbitrary detached finish failure without orphaning the running run', async () => {
    const baseCatalog = buildExecutionRunProfileCatalog();
    class FailingProfileMap<K, V> extends Map<K, V> {
      failReads = false;

      override get(key: K): V | undefined {
        if (this.failReads) throw new Error('profile stale');
        return super.get(key);
      }
    }
    const profiles = new FailingProfileMap(baseCatalog.builtInProfilesByIntent.entries());
    const catalog = Object.freeze({
      ...baseCatalog,
      builtInProfilesByIntent: profiles,
    });
    let releaseCompletion!: () => void;
    const completion = new Promise<void>((resolve) => {
      releaseCompletion = resolve;
    });
    const dispose = vi.fn(async () => {});
    const runtime = createTestExecutionRunHostRuntime({
      onWaitForTurnCompletion: async () => {
        await completion;
        throw new Error('provider completion failed');
      },
      onDispose: dispose,
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown) => {
      unhandled.push(error);
    };
    process.on('unhandledRejection', onUnhandled);
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      executionRunProfileCatalog: catalog,
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: '',
        permissionMode: 'read_only',
        retentionPolicy: 'ephemeral',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });

      await expect(manager.send(started.runId, { message: 'hello' })).resolves.toEqual({ ok: true });
      profiles.failReads = true;
      releaseCompletion();
      await expect(manager.waitForTerminal(started.runId)).resolves.toBeUndefined();
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(unhandled).toEqual([]);
      expect(manager.get(started.runId)).toMatchObject({
        status: 'failed',
        error: { code: 'execution_run_failed', message: 'provider completion failed' },
      });
      expect(dispose).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      await manager.dispose();
    }
  });

  it('retains ambiguous send custody until stop and preserves terminal transcript failure', async () => {
    const dispose = vi.fn(async () => {});
    const runtime = createTestExecutionRunHostRuntime({
      onSendPrompt: async () => {
        throw new Error('provider send failed');
      },
      onDispose: dispose,
    });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (_provider: string, body: ACPMessageData) => {
        if (body.type === 'tool-result') throw new Error('transcript unavailable');
      },
      getNowMs: () => 1_700_000_000_000,
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });
    const terminalWaiter = manager.waitForTerminal(started.runId);
    let terminalSettled = false;
    void terminalWaiter.then(() => { terminalSettled = true; });

    await expect(manager.send(started.runId, { message: 'hello' })).resolves.toMatchObject({
      ok: false, errorCode: 'execution_run_send_outcome_unknown',
    });
    expect(manager.get(started.runId)?.status).toBe('running');
    expect(terminalSettled).toBe(false);
    expect(dispose).not.toHaveBeenCalled();
    await expect(manager.send(started.runId, { message: 'do not duplicate ambiguous input' })).resolves.toMatchObject({
      ok: false, errorCode: 'execution_run_busy',
    });
    await expect(manager.stop(started.runId)).rejects.toMatchObject({
      code: 'execution_run_transcript_custody_unavailable',
    });
    await expect(terminalWaiter).resolves.toBeUndefined();
    expect(manager.get(started.runId)).toMatchObject({
      // Stopped stays stopped; the row that could not be stored is reported beside it.
      status: 'cancelled',
      error: { code: 'execution_run_transcript_custody_unavailable' },
    });
    expect(dispose).toHaveBeenCalledTimes(1);
    await manager.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('settles detached completion recovery with the failure of the Agent when its last row cannot be stored', async () => {
    const dispose = vi.fn(async () => {});
    const runtime = createTestExecutionRunHostRuntime({
      onWaitForTurnCompletion: async () => {
        throw new Error('provider completion failed');
      },
      onDispose: dispose,
    });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (_provider: string, body: ACPMessageData) => {
        if (body.type === 'tool-result') throw new Error('transcript unavailable');
      },
      getNowMs: () => 1_700_000_000_000,
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });
    const terminalWaiter = manager.waitForTerminal(started.runId);

    await expect(manager.send(started.runId, { message: 'hello' })).resolves.toEqual({ ok: true });
    await expect(terminalWaiter).resolves.toBeUndefined();
    expect(manager.get(started.runId)).toMatchObject({
      status: 'failed',
      error: { code: 'execution_run_failed' },
    });
    expect(dispose).toHaveBeenCalledTimes(1);
    await manager.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('reports an undelivered execution-run response target back to the AgentState store', async () => {
    let responseTargetHandler: ((dispatch: AgentStateResponseTargetDispatch) => unknown) | null = null;
    const unregisterPermissionHandler = vi.fn();
    const permissionStore = {
      registerResponseTargetHandler: vi.fn((_kind: string, handler: (dispatch: AgentStateResponseTargetDispatch) => unknown) => {
        responseTargetHandler = handler;
        return unregisterPermissionHandler;
      }),
    };
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp: async () => {},
      getPermissionRequestStore: () => permissionStore as never,
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      await manager.start({
        sessionId: 'parent_session_1',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'first',
        permissionMode: 'read_only',
        retentionPolicy: 'ephemeral',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const respond = vi.spyOn(manager, 'respondToPermissionRequest').mockResolvedValue({
        ok: false,
        errorCode: 'execution_run_permission_not_delivered',
        error: 'Permission response was not delivered',
      });
      expect(responseTargetHandler).not.toBeNull();

      const responseTarget = {
        kind: 'execution_run_host_bridge',
        sessionId: 'parent_session_1',
        runId: 'run-1',
        callId: 'call-1',
        sidechainId: 'sidechain-1',
        backendId: 'backend-1',
        runtimeKind: 'acp',
        providerRequestId: 'provider-request-1',
        controllerOccurrenceId: 'occurrence-1',
      } as const;
      const requestId = buildRunScopedExecutionPermissionRequestId({
        runId: responseTarget.runId,
        controllerOccurrenceId: responseTarget.controllerOccurrenceId,
        providerRequestId: responseTarget.providerRequestId,
      });

      const mismatchedDelivery = await responseTargetHandler!({
        requestId: `${requestId}-mismatch`,
        responseTarget,
        completedRequest: { status: 'approved', decision: 'approved' },
      });
      expect(mismatchedDelivery).toBe(false);
      expect(respond).not.toHaveBeenCalled();

      const delivery = await responseTargetHandler!({
        requestId,
        responseTarget,
        completedRequest: { status: 'approved', decision: 'approved' },
      });

      expect(respond).toHaveBeenCalledWith('run-1', expect.objectContaining({
        requestId: 'provider-request-1',
        approved: true,
      }));
      expect(delivery).toBe(false);
    } finally {
      await manager.dispose();
    }
  });

  it('acknowledges provider-delivered permission custody exactly once and terminalizes transcript failure', async () => {
    let agentState: AgentState = {
      requests: Object.create(null),
      completedRequests: Object.create(null),
    };
    const permissionStore = new AgentStateRequestStore({
      target: {
        scopeId: 'execution-run-permission-custody',
        readState: () => agentState,
        updateState: (updater) => {
          agentState = updater(agentState);
        },
      },
      logPrefix: '[ExecutionRunPermissionCustodyTest]',
    });
    const providerDelivery = vi.fn(async () => ({ delivered: true as const }));
    const sendAcp = vi.fn(async (_provider: string, body: ACPMessageData) => {
      if (body.type === 'permission-response') throw new Error('transcript unavailable');
    });
    const dispose = vi.fn(async () => {});
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime({
        onRespondToPermission: providerDelivery,
        onDispose: dispose,
      }),
      sendAcp,
      getPermissionRequestStore: () => permissionStore,
      getNowMs: () => 1_700_000_000_000,
    });
    const directResults: Awaited<ReturnType<typeof manager.respondToPermissionRequest>>[] = [];
    const respondToPermissionRequest = manager.respondToPermissionRequest.bind(manager);
    vi.spyOn(manager, 'respondToPermissionRequest').mockImplementation(async (...args) => {
      const result = await respondToPermissionRequest(...args);
      directResults.push(result);
      return result;
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: '',
        permissionMode: 'default',
        retentionPolicy: 'ephemeral',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const run = manager.get(started.runId)!;
      const controller = (manager as unknown as {
        controllers: Map<string, ExecutionRunController>;
      }).controllers.get(started.runId);
      if (!controller || controller.kind !== 'backend') throw new Error('expected backend controller');
      const providerRequestId = 'provider-permission-1';
      const requestId = buildRunScopedExecutionPermissionRequestId({
        runId: run.runId,
        controllerOccurrenceId: controller.controllerOccurrenceId,
        providerRequestId,
      });
      permissionStore.publishRequest({
        requestId,
        toolName: 'Bash',
        toolInput: { command: 'git status' },
        createdAt: 1,
        responseTarget: {
          kind: 'execution_run_host_bridge',
          sessionId: run.sessionId,
          runId: run.runId,
          callId: run.callId,
          sidechainId: run.sidechainId,
          backendId: run.backendId,
          runtimeKind: 'acp',
          providerRequestId,
          controllerOccurrenceId: controller.controllerOccurrenceId,
        },
      });

      await expect(permissionStore.completeRequest({
        requestId,
        status: 'approved',
        decision: 'approved',
      })).resolves.toBe(true);

      await vi.waitFor(() => {
        expect(manager.get(run.runId)).toMatchObject({
          status: 'failed',
          error: { code: 'execution_run_transcript_custody_unavailable' },
        });
        expect(agentState.completedRequests?.[requestId]?.responseTarget).toBeUndefined();
      });
      expect(directResults).toEqual([{
        ok: false,
        errorCode: 'execution_run_transcript_custody_unavailable',
        error: 'Permission response was delivered but its transcript fact was not admitted to durable custody',
        delivery: { delivered: true },
      }]);
      expect(permissionStore.readCompletedResponseTarget(requestId)).toBeNull();
      expect(providerDelivery).toHaveBeenCalledOnce();
      expect(providerDelivery).toHaveBeenCalledWith(providerRequestId, true);
      expect(dispose).toHaveBeenCalledOnce();
    } finally {
      await manager.dispose();
    }
  });

  it('keeps a provider-undelivered permission request pending until a retry is delivered', async () => {
    let agentState: AgentState = {
      requests: Object.create(null),
      completedRequests: Object.create(null),
    };
    const permissionStore = new AgentStateRequestStore({
      target: {
        scopeId: 'execution-run-permission-undelivered',
        readState: () => agentState,
        updateState: (updater) => {
          agentState = updater(agentState);
        },
      },
      logPrefix: '[ExecutionRunPermissionUndeliveredTest]',
    });
    const providerDelivery = vi.fn()
      .mockResolvedValueOnce({ delivered: false, reason: 'unknown_request' })
      .mockResolvedValueOnce({ delivered: true });
    const sendAcp = vi.fn(async (_provider: unknown, _body: ACPMessageData) => {});
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createTestExecutionRunHostRuntime({
        onRespondToPermission: providerDelivery,
      }),
      sendAcp,
      getPermissionRequestStore: () => permissionStore,
      getNowMs: () => 1_700_000_000_000,
    });

    const directory = join(configuration.happyHomeDir, 'tmp', 'daemon-execution-runs');
    const before = new Set(existsSync(directory) ? readdirSync(directory) : []);
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: '',
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const run = manager.get(started.runId)!;
      const controller = (manager as unknown as {
        controllers: Map<string, ExecutionRunController>;
      }).controllers.get(started.runId);
      if (!controller || controller.kind !== 'backend') throw new Error('expected backend controller');
      const providerRequestId = 'provider-permission-undelivered';
      const requestId = buildRunScopedExecutionPermissionRequestId({
        runId: run.runId,
        controllerOccurrenceId: controller.controllerOccurrenceId,
        providerRequestId,
      });
      const responseTarget = {
        kind: 'execution_run_host_bridge',
        sessionId: run.sessionId,
        runId: run.runId,
        callId: run.callId,
        sidechainId: run.sidechainId,
        backendId: run.backendId,
        runtimeKind: 'acp',
        providerRequestId,
        controllerOccurrenceId: controller.controllerOccurrenceId,
      } as const;
      permissionStore.publishRequest({
        requestId,
        toolName: 'Bash',
        toolInput: { command: 'git status' },
        createdAt: 1,
        responseTarget,
      });

      const answer = { requestId, status: 'approved', decision: 'approved' } as const;
      await expect(permissionStore.completeRequest(answer)).resolves.toBe(false);
      expect(providerDelivery).toHaveBeenCalledExactlyOnceWith(providerRequestId, true);
      expect(permissionStore.readOutstandingRequest(requestId)).toMatchObject({ responseTarget });
      expect(agentState.completedRequests?.[requestId]).toBeUndefined();
      expect(manager.get(run.runId)?.status).toBe('running');
      expect(sendAcp.mock.calls.some(([, body]) => body.type === 'permission-response')).toBe(false);

      const writes = (manager as unknown as { markerWriteChains: ReadonlyMap<string, Promise<void>> }).markerWriteChains;
      await writes.get(run.runId);
      const latest = readdirSync(directory).filter(name => name.startsWith('state-') && name.endsWith('.sealed') && !before.has(name));
      expect(latest).toHaveLength(1);
      permissionCheckpoint.path = join(directory, latest[0]!);
      permissionCheckpoint.opens = 0;
      await expect(permissionStore.completeRequest(answer)).resolves.toBe(true);
      await writes.get(run.runId);
      // The process that wrote this state knows it; only another process has to read it.
      expect(permissionCheckpoint.opens).toBe(0);
      expect(permissionStore.readOutstandingRequest(requestId)).toBeNull();
      expect(agentState.completedRequests?.[requestId]).toMatchObject({ status: 'approved' });
      expect(permissionStore.readCompletedResponseTarget(requestId)).toBeNull();
      expect(providerDelivery).toHaveBeenCalledTimes(2);
    } finally {
      permissionCheckpoint.path = '';
      await manager.dispose();
    }
  });

  it('rejects a delayed permission response from a retired controller occurrence', async () => {
    const sendAcp = vi.fn(async (_provider: unknown, _body: ACPMessageData) => {});
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp,
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: '',
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const run = manager.get(started.runId)!;
      const internals = manager as unknown as {
        controllers: Map<string, ExecutionRunController>;
      };
      const retired = internals.controllers.get(started.runId);
      if (!retired || retired.kind !== 'backend') throw new Error('expected backend controller');
      await retired.provisioningPromise;
      expect(manager.get(started.runId)?.status).toBe('running');
      const respondToPermission = vi.fn()
        .mockResolvedValueOnce({ delivered: false as const, reason: 'unknown_request' as const })
        .mockResolvedValue({ delivered: true as const });
      internals.controllers.set(started.runId, {
        ...retired,
        backend: createTestExecutionRunHostRuntime({ onRespondToPermission: respondToPermission }),
        controllerOccurrenceId: 'occurrence-current',
      });
      sendAcp.mockClear();

      await expect(manager.respondToPermissionRequest(started.runId, {
        requestId: 'provider-request-reused',
        approved: true,
        responseTarget: {
          kind: 'execution_run_host_bridge',
          sessionId: run.sessionId,
          runId: run.runId,
          callId: run.callId,
          sidechainId: run.sidechainId,
          backendId: run.backendId,
          runtimeKind: 'acp',
          providerRequestId: 'provider-request-reused',
          controllerOccurrenceId: retired.controllerOccurrenceId,
        } as never,
      })).resolves.toMatchObject({
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
      });
      expect(respondToPermission).not.toHaveBeenCalled();

      const currentResponseTarget = {
        kind: 'execution_run_host_bridge',
        sessionId: run.sessionId,
        runId: run.runId,
        callId: run.callId,
        sidechainId: run.sidechainId,
        backendId: run.backendId,
        runtimeKind: 'acp',
        providerRequestId: 'provider-request-reused',
        controllerOccurrenceId: 'occurrence-current',
      } as const;
      await expect(manager.respondToPermissionRequest(started.runId, {
        requestId: 'provider-request-reused',
        approved: true,
        responseTarget: currentResponseTarget,
      })).resolves.toMatchObject({
        ok: false,
        errorCode: 'execution_run_permission_not_delivered',
        delivery: { delivered: false, reason: 'unknown_request' },
      });
      expect(sendAcp).not.toHaveBeenCalled();

      await expect(manager.respondToPermissionRequest(started.runId, {
        requestId: 'provider-request-reused',
        approved: true,
      })).resolves.toMatchObject({
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
      });
      expect(respondToPermission).toHaveBeenCalledOnce();

      await expect(manager.respondToPermissionRequest(started.runId, {
        requestId: 'provider-request-reused',
        approved: true,
        responseTarget: {
          kind: 'execution_run_host_bridge',
          sessionId: run.sessionId,
          runId: run.runId,
          callId: run.callId,
          sidechainId: run.sidechainId,
          backendId: run.backendId,
          runtimeKind: 'acp',
          providerRequestId: 'provider-request-reused',
        } as never,
      })).resolves.toMatchObject({
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
      });
      expect(respondToPermission).toHaveBeenCalledOnce();

      await expect(manager.respondToPermissionRequest(started.runId, {
        requestId: 'provider-request-reused',
        approved: true,
        responseTarget: currentResponseTarget,
      })).resolves.toEqual({ ok: true, delivery: { delivered: true } });
      expect(respondToPermission).toHaveBeenCalledTimes(2);
      expect(respondToPermission).toHaveBeenCalledWith('provider-request-reused', true);
    } finally {
      await manager.dispose();
    }
  });

  it('resolves broker authority only from the exact live controller occurrence', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_authority',
        intent: 'delegate',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        instructions: 'first',
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const current = manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'delegate',
        expectedOccurrenceId: null,
      });
      expect(current).toMatchObject({
        status: 'current',
        executionRunId: started.runId,
        parentSessionId: 'parent_session_authority',
      });
      if (current.status !== 'current') throw new Error('expected current occurrence');
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'delegate',
        expectedOccurrenceId: 'retired-occurrence',
      })).toEqual({ status: 'not_current', reason: 'occurrence_mismatch' });

      const internals = manager as unknown as { controllers: Map<string, ExecutionRunController> };
      const controller = internals.controllers.get(started.runId);
      if (!controller) throw new Error('expected controller');
      controller.cancelled = true;
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'delegate',
        expectedOccurrenceId: current.occurrenceId,
      })).toEqual({ status: 'not_current', reason: 'runtime_unavailable' });
    } finally {
      await manager.dispose();
    }
  });

  it('publishes stable idle authority before backend readiness and later reads the admitted turn', async () => {
    let releaseReadiness!: () => void;
    const readiness = new Promise<void>((resolve) => { releaseReadiness = resolve; });
    let active = false;
    const base = createTestExecutionRunHostRuntime({ runtimeId: 'provider-backed-child' });
    const runtime: ExecutionRunHostRuntime = {
      ...base,
      async readResumeSupport() {
        await readiness;
        return true;
      },
      readActiveTurnAdmissionWitness: () => active
        ? ({ turnId: 'provider-turn-1' } as ReturnType<NonNullable<ExecutionRunHostRuntime['readActiveTurnAdmissionWitness']>>)
        : null,
    };
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const starting = manager.start({
        sessionId: 'parent_provider_authority',
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const internals = manager as unknown as { controllers: Map<string, ExecutionRunController> };
      await vi.waitFor(() => expect(internals.controllers.size).toBe(1));
      const runId = [...internals.controllers.keys()][0]!;
      const idle = manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: runId,
        expectedOccurrenceId: null,
      });
      expect(idle).toMatchObject({ status: 'current', runtimeState: 'idle' });
      expect(idle).toMatchObject({ activeTurnId: null });
      if (idle.status !== 'current') throw new Error('expected accepted controller occurrence');
      active = true;
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: runId,
        expectedOccurrenceId: idle.occurrenceId,
      })).toMatchObject({
        status: 'current',
        occurrenceId: idle.occurrenceId,
        runtimeState: 'active_turn',
        activeTurnId: 'provider-turn-1',
      });
      releaseReadiness();
      await starting;
    } finally {
      releaseReadiness();
      await manager.dispose();
    }
  });

  it('attests a detached Run from the same stable live controller occurrence', async () => {
    let active = false;
    const base = createTestExecutionRunHostRuntime({ runtimeId: 'detached-runtime-child' });
    const runtime: ExecutionRunHostRuntime = {
      ...base,
      readActiveTurnAdmissionWitness: () => active
        ? ({ turnId: 'detached-turn-1' } as ReturnType<NonNullable<ExecutionRunHostRuntime['readActiveTurnAdmissionWitness']>>)
        : null,
    };
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const started = await manager.start({
        sessionId: null,
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const idle = manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'agent',
        expectedOccurrenceId: null,
      });
      expect(idle).toMatchObject({
        status: 'current',
        parentSessionId: null,
        runtimeState: 'idle',
      });
      if (idle.status !== 'current') throw new Error('expected detached controller occurrence');
      active = true;
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'agent',
        expectedOccurrenceId: idle.occurrenceId,
      })).toMatchObject({
        status: 'current',
        parentSessionId: null,
        occurrenceId: idle.occurrenceId,
        runtimeState: 'active_turn',
      });
      await manager.stop(started.runId);
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'agent',
        expectedOccurrenceId: idle.occurrenceId,
      })).toMatchObject({ status: 'not_current' });
    } finally {
      await manager.dispose();
    }
  });

  it.each([
    ['attached', 'parent_direct_material'],
    ['detached', null],
  ] as const)('binds %s Run direct material authority to its exact Provider resource', async (_kind, sessionId) => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const started = await manager.start({
        sessionId,
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        teamCredentialModel: {
          kind: 'team_credential_provider_model',
          resourceId: 'resource-current',
          teamId: 'team-1',
          expectedResourceRevision: 7,
          deliveryMode: 'direct',
          agentTargetKey: buildBackendTargetKeyV2(readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID })),
          modelId: 'model-current' as never,
        },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      const request = {
        v: 1 as const,
        executionRunId: started.runId,
        expectedOccurrenceId: null,
        expectedDirectMaterialUse: {
          resourceId: 'resource-current',
          slot: { kind: 'provider_model' as const },
          sourceMemberKey: 'provider-member',
        },
      };
      expect(manager.resolveLiveBrokerAuthority(request)).toMatchObject({
        status: 'current', parentSessionId: sessionId,
      });
      expect(manager.resolveLiveBrokerAuthority({
        ...request,
        expectedDirectMaterialUse: { ...request.expectedDirectMaterialUse, resourceId: 'resource-substitute' },
      })).toEqual({ status: 'not_current', reason: 'identity_mismatch' });

      const brokered = await manager.start({
        sessionId,
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        teamCredentialModel: {
          kind: 'team_credential_provider_model',
          resourceId: 'resource-current',
          teamId: 'team-1',
          expectedResourceRevision: 7,
          deliveryMode: 'brokered',
          agentTargetKey: buildBackendTargetKeyV2(readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID })),
          modelId: 'model-current' as never,
        },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });
      expect(manager.resolveLiveBrokerAuthority({
        ...request,
        executionRunId: brokered.runId,
      })).toEqual({ status: 'not_current', reason: 'identity_mismatch' });
    } finally {
      await manager.dispose();
    }
  });

  it('attests each Run\'s own accepted provider-model selection, or null when it inherits its parent', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const launch = {
        sessionId: 'parent_run_selection',
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      } as const;
      const selected = await manager.start({
        ...launch,
        teamCredentialModel: {
          kind: 'team_credential_provider_model',
          resourceId: 'resource-run-b',
          teamId: 'team-b',
          expectedResourceRevision: 3,
          deliveryMode: 'brokered',
          agentTargetKey: buildBackendTargetKeyV2(readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID })),
          modelId: 'model-b' as never,
        },
      });
      const inheriting = await manager.start(launch);
      expect(manager.resolveLiveBrokerAuthority({
        v: 1, executionRunId: selected.runId, expectedOccurrenceId: null,
      })).toMatchObject({
        status: 'current',
        parentSessionId: 'parent_run_selection',
        teamCredentialProviderModel: { resourceId: 'resource-run-b', deliveryMode: 'brokered' },
      });
      expect(manager.resolveLiveBrokerAuthority({
        v: 1, executionRunId: inheriting.runId, expectedOccurrenceId: null,
      })).toMatchObject({ status: 'current', teamCredentialProviderModel: null });
    } finally {
      await manager.dispose();
    }
  });

  it('runs a Crew row without its own choice on the Session model, and names the Run after the row', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}), sendAcp: async () => {},
      sessionInteractionHost: createManagerParentHost('parent_session_1', {
        status: 'applied', backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        modelId: 'session-model', connectedServices: null,
      }),
    });
    const launch = {
      sessionId: 'parent_session_1', intent: 'delegate', instructions: 'Read README.md',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      startedCrewRow: { rowId: 'reader', title: 'Reader', job: 'Read one file' },
      permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response',
    } as const;
    try {
      const inheriting = await manager.start(launch);
      expect(manager.get(inheriting.runId)).toMatchObject({
        launch: { selectionSource: 'inherited', modelId: 'session-model' }, display: { title: 'Reader' },
      });
      const choosing = await manager.start({ ...launch, modelId: 'row-model' });
      expect(manager.get(choosing.runId)).toMatchObject({ launch: { selectionSource: 'independent', modelId: 'row-model' } });
    } finally {
      await manager.dispose();
    }
  });

  it('projects idle Voice Follow currentness without accepting an intent substitution', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(() => {}),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_voice_authority',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'default',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
        chatModelId: 'chat-model',
        commitModelId: 'commit-model',
        initialContext: 'Voice context',
        bootstrapMode: 'none',
      });
      const current = manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'voice_agent',
        expectedOccurrenceId: null,
      });
      expect(current).toMatchObject({
        status: 'current',
        parentSessionId: 'parent_voice_authority',
        intent: 'voice_agent',
        runtimeState: 'idle',
      });
      if (current.status !== 'current') throw new Error('expected current Voice occurrence');
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'voice_agent',
        expectedOccurrenceId: current.occurrenceId,
      })).toMatchObject({
        status: 'current',
        occurrenceId: current.occurrenceId,
      });
      expect(manager.resolveLiveBrokerAuthority({
        v: 1,
        executionRunId: started.runId,
        expectedIntent: 'agent',
        expectedOccurrenceId: null,
      })).toEqual({ status: 'not_current', reason: 'identity_mismatch' });
    } finally {
      await manager.dispose();
    }
  });

  it('disposes running backend resources and unregisters permission response handling idempotently', async () => {
    const unregisterPermissionHandler = vi.fn();
    const permissionStore = {
      registerResponseTargetHandler: vi.fn(() => unregisterPermissionHandler),
    };
    const disposeCalls: string[] = [];
    const provisioned: string[] = [];
    let runtimeIndex = 0;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => {
        runtimeIndex += 1;
        const index = runtimeIndex;
        return createPromptRuntime(
          () => {},
          {
            onProvisionRuntime: async () => { provisioned.push(`runtime_${index}`); },
            onDispose: async () => {
              disposeCalls.push(`runtime_${index}`);
            },
          },
        );
      },
      sendAcp: async () => {},
      getPermissionRequestStore: () => permissionStore as never,
      getNowMs: () => 1_700_000_000_000,
    });

    await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: '',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });
    await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
      instructions: '',
      modelSelection: null,
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'request_response',
    });

    expect(manager.getRunningCount()).toBe(2);
    await vi.waitFor(() => expect(provisioned).toEqual(['runtime_1', 'runtime_2']));

    await manager.dispose();
    await manager.dispose();

    expect(manager.getRunningCount()).toBe(0);
    // The owner settles independent Runs concurrently; each resource must be
    // disposed exactly once, without imposing a cross-Run completion order.
    expect([...disposeCalls].sort()).toEqual(['runtime_1', 'runtime_2']);
    expect(permissionStore.registerResponseTargetHandler).toHaveBeenCalledTimes(1);
    expect(unregisterPermissionHandler).toHaveBeenCalledTimes(1);
  });

  function createPromptEchoResumeRuntime(): NativePromptRuntimeFactory {
    return createPromptRuntime(
      (runtime, _sessionId, prompt) => {
        runtime.emitMessage({ type: 'model-output', fullText: `reply:${prompt}` });
      },
      { resumeSupported: true, providerSessionId: 'vendor_echo_session' },
    );
  }

  it('publishes the retained text result that a detached Agent produces on each input', async () => {
    const replies = ['Previous reply', 'New reply'];
    const observed: Promise<unknown>[] = [];
    let runId: string | undefined;
    const post = vi.spyOn(daemonControlHttp, 'daemonPost').mockImplementation(async (path, body) => {
      if (path === '/session-activity-changed' && runId && (body as { executionRunId?: string })?.executionRunId === runId) {
        observed.push(readRetainedExecutionRunRecord(runId).then(record => ({
          body, result: record?.state.latestToolResult,
        })));
      }
      return { ok: true };
    });
    let replyIndex = 0;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptRuntime(runtime => {
        runtime.emitMessage({ type: 'model-output', fullText: replies[replyIndex++]! });
      }, { resumeSupported: true, providerSessionId: 'native-reply-session' }),
      sendAcp: async () => {},
    });

    try {
      const started = await manager.start({
        sessionId: null,
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
        instructions: '',
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
        bootstrapMode: 'none',
      });
      runId = started.runId;
      for (const [index, result] of replies.entries()) {
        const inputId = `input-${index}`;
        await expect(manager.send(runId, { message: `Question ${index}`, localInputId: inputId })).resolves.toMatchObject({ ok: true });
        await vi.waitFor(async () => {
          expect((await readRetainedExecutionRunRecord(started.runId))?.state).toMatchObject({
            status: 'running', latestToolResult: result,
            inputTurns: { last: { state: 'completed', inputIds: [inputId] } },
          });
        });
        expect(await Promise.all(observed)).toEqual(replies.slice(0, index + 1).map(reply => ({
          body: { sessionId: null, executionRunId: started.runId }, result: reply,
        })));
      }
    } finally {
      post.mockRestore();
      await manager.dispose();
    }
  });

  it('keeps detached retained Runs run-rooted even when the manager owns a parent Session host', async () => {
    const seen: TestRuntimeFactoryInput[] = [];
    const sessionInteractionHost = {
      session: {
        sessionId: 'parent_session_1',
        getMetadataSnapshot: () => null,
        updateMetadata: vi.fn(),
        updateAgentState: vi.fn(),
        enqueueAgentMessageCommitted: vi.fn(),
      },
      machineId: 'machine-a',
      permissionHandler: { handleToolCall: vi.fn() },
    } as never;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      sessionInteractionHost,
      createRuntime: (opts) => {
        seen.push(opts);
        return createPromptEchoResumeRuntime();
      },
      sendAcp: async () => {},
    });

    try {
      await manager.start({
        sessionId: null,
        intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
        instructions: 'Keep this detached conversation resumable.',
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'request_response',
      });

      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ scope: 'detached' });
      expect(seen[0]).not.toHaveProperty('happierSessionId');
      expect(seen[0]).not.toHaveProperty('sessionInteractionHost');
      expect(seen[0]).not.toHaveProperty('sessionOwnedRunScope');
    } finally {
      await manager.dispose();
    }
  });

  it('reopens prepared ephemeral audit work after Stop and rehydration', async () => {
    const auditDefaults = deepSecManifest.contributes.executionRunProfiles?.find(profile => profile.id === 'repository-security-audit')?.defaults;
    if (!auditDefaults || typeof auditDefaults !== 'object' || !('retention' in auditDefaults)) throw new Error('DeepSec repository audit profile is missing');
    const observedStarts: TestRuntimeFactoryInput[] = [];
    const createManager = () => createExecutionRunManager({
      ...createReviewManagerAccountFixture(),
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: opts => {
        observedStarts.push(opts);
        let finish!: () => void;
        const completion = new Promise<void>(resolve => { finish = resolve; });
        return createTestExecutionRunHostRuntime({ onWaitForTurnCompletion: () => completion, onCancel: finish });
      },
      sendAcp: async () => {},
    });
    const request = {
      sessionId: null, intent: 'review',
      cwd: defaultExecutionRunManagerTestCwd,
      backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
      instructions: 'Audit the repository.', permissionMode: 'read_only',
      retentionPolicy: ExecutionRunRetentionPolicySchema.parse(auditDefaults.retention), runClass: 'bounded', ioMode: 'streaming',
      requesterWorkAttributionV1: {
        serverId: 'home', accountId: managerFixtureAccountId, machineId: 'machine', installationId: 'installation',
      },
    } as const;
    const repositoryScope = { scope: 'repository', reviewReviewerId: 'reviewer-1' };
    const manager = createManager();
    let priorRunId: string;
    try {
      const started = await manager.start({ ...request, intentInput: {
        ...repositoryScope, reviewRound: { reviewId: 'finite-review', roundOrdinal: 1 },
      } });
      priorRunId = started.runId;
      expect(manager.getPublic(priorRunId)?.retentionPolicy).toBe('ephemeral');
      const start = observedStarts.at(-1)?.start;
      if (!start?.openReviewWork) throw new Error('The host did not offer audit checkpoint storage');
      const work = await start.openReviewWork();
      expect(work.phase).toBe('prepare');
      writeFileSync(join(work.directory, 'progress.json'), 'saved progress');
      await work.markPrepared();
      await manager.stop(priorRunId);
      await manager.waitForTerminal(priorRunId);
      expect((await readRetainedExecutionRunRecord(priorRunId))?.state.status).toBe('cancelled');
    } finally { await manager.dispose(); }

    await gcExecutionRunMarkers({ nowMs: Date.now() + 100, terminalTtlMs: 1,
      expiredEphemeralRunsOnly: true, isPidAlive: () => false, isPidSafeHappyProcess: () => false });
    const restarted = createManager();
    try {
      await restarted.recoverRetainedRuns();
      expect(restarted.getPublic(priorRunId)).toMatchObject({ status: 'cancelled', lifecycle: { state: 'unavailable' } });
      const retry = await restarted.start({ ...request, intentInput: {
        ...repositoryScope, reviewRound: { reviewId: 'finite-review', roundOrdinal: 2 }, reviewRetryFromRunId: priorRunId,
      } });
      const start = observedStarts.find(opts => opts.runId === retry.runId)?.start;
      if (!start?.openReviewWork) throw new Error('The host did not offer audit checkpoint storage on Retry');
      const work = await start.openReviewWork();
      expect(work.phase).toBe('continue');
      expect(readFileSync(join(work.directory, 'progress.json'), 'utf8')).toBe('saved progress');
      await restarted.stop(retry.runId);
    } finally { await restarted.dispose(); }
  });

  it('publishes one ready Voice Run with both the transcript and the resume handle', async () => {
    const publicStates: ExecutionRunPublicState[] = [];
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
      onPublicStateUpdated: run => publicStates.push(run),
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      chatModelId: 'chat',
      commitModelId: 'commit',
      transcript: { persistenceMode: 'persistent', epoch: 3 },
    });

    const publications = publicStates.filter(run => run.runId === started.runId);
    expect(publications).toContainEqual(expect.objectContaining({ status: 'running', turnInFlight: true }));
    const ready = publications.filter(run => run.lifecycle?.state === 'current' && run.turnInFlight === false);
    expect(ready).toEqual([expect.objectContaining({
      transcript: { persistenceMode: 'persistent', epoch: 3 },
      resumeHandle: expect.objectContaining({ kind: 'provider_session.v1', providerSessionId: expect.any(String) }),
    })]);
    expect(ready[0]).toEqual(manager.getPublic(started.runId));
    expect(started.voiceReady).toEqual({ resumeHandle: ready[0]?.resumeHandle });
  });

  it('consults Home report policy only for Runs that may report to the parent', async () => {
    const unavailable = Object.assign(new Error('Home report policy is unavailable'), { code: 'execution_run_not_allowed' });
    const resolveRunReportPolicy = vi.fn(async () => { throw unavailable; });
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
      resolveRunReportPolicy,
      getNowMs: () => 1_700_000_000_000,
    });
    const request = {
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      chatModelId: 'chat',
      commitModelId: 'commit',
    } as const;
    try {
      await expect(manager.start(request)).resolves.toMatchObject({ runId: expect.any(String) });
      expect(resolveRunReportPolicy).not.toHaveBeenCalled();
      await expect(manager.start({ ...request, notifyParentOnCompletion: true })).rejects.toMatchObject({
        code: 'execution_run_not_allowed',
      });
      expect(resolveRunReportPolicy).toHaveBeenCalledTimes(1);
    } finally {
      await manager.dispose();
    }
  });

  it('returns Voice readiness only to the exact admitted present-user Start', async () => {
    const sessionId = 'parent_session_1';
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
    });
    const { executionRunStart } = createExecutionRunRpcActionDeps({
      manager,
      context: { sessionId, cwd: process.cwd(), getServerFeaturesSnapshot: () => ({ status: 'ready',
        features: FeaturesResponseSchema.parse({ features: { voice: { enabled: true } } }),
      }) },
      policy: resolveExecutionRunPolicy({ defaults: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null } }),
      isExecutionRunsEnabled: () => true,
    });
    const invocation = { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' } as const;
    const request = {
      intent: 'voice_agent',
      backendTarget: readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }),
      instructions: '', permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
      chatModelId: 'chat', commitModelId: 'commit', transcript: { persistenceMode: 'persistent', epoch: 3 },
      actionInvocation: invocation,
    } as const;
    const context = { surface: 'voice', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    try {
      // Exercise the already-verified private RPC boundary with and without the exact signed Action scope.
      for (const actionId of ['execution.run.start', 'execution.run.ensure', undefined] as const) {
        const authorization = actionId ? ExternalActionExecutionAuthorizationV1Schema.parse({
          v: 1, token: 'verified-private-rpc-fixture', binding: { serverIdentityId: 'home', accountId: 'alice', custodianAccountId: 'alice',
            authentication: { kind: 'account', tokenEpoch: 0 }, installationId: 'installation', machineId: 'machine', actionId,
            requestId: `voice-${actionId}`, requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: 'machine' } },
        }) : undefined;
        const started = await executionRunStart!(sessionId, request, { ...context, externalActionExecutionAuthorization: authorization });
        expect(started, JSON.stringify(started)).toMatchObject({ runId: expect.any(String) });
        if (!started || typeof started !== 'object' || !('runId' in started) || typeof started.runId !== 'string') {
          throw new Error('Missing started Run');
        }
        const live = manager.getPublic(started.runId);
        expect(live?.resumeHandle).toMatchObject({ kind: 'provider_session.v1' });
        if (actionId === 'execution.run.start') expect(started).toMatchObject({ voiceReady: { resumeHandle: live?.resumeHandle } });
        else expect(started).not.toHaveProperty('voiceReady');
        await manager.stop(started.runId);
      }
    } finally {
      await manager.dispose();
    }
  });

  it('publishes the ready ephemeral Voice Run from its existing retained checkpoint', async () => {
    let readinessCheckpoint: ReturnType<typeof readRetainedExecutionRunRecord> | undefined;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
      onPublicStateUpdated: run => {
        if (run.lifecycle?.state === 'current' && run.turnInFlight === false) {
          readinessCheckpoint ??= readRetainedExecutionRunRecord(run.runId);
        }
      },
      getNowMs: () => 1_700_000_000_000,
    });
    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'read_only',
        retentionPolicy: 'ephemeral',
        runClass: 'long_lived',
        ioMode: 'streaming',
        chatModelId: 'chat',
        commitModelId: 'commit',
        transcript: { persistenceMode: 'ephemeral', epoch: 4 },
      });
      expect((await readinessCheckpoint)?.state).toMatchObject({
        runId: started.runId,
        voiceAgentConfig: { transcript: { persistenceMode: 'ephemeral', epoch: 4 } },
      });
    } finally {
      await manager.dispose();
    }
  });

  it('uses the asking Account history for Voice start and reopen', async () => {
    const sessionId = 'parent_session_1';
    const requesterToken = 'voice-requester-token';
    const ownerToken = 'voice-machine-account-token';
    const serverUrl = 'http://voice-requester-home.test';
    vi.mocked(readStoredCredentials).mockResolvedValue({ token: ownerToken, encryption: null });
    const deliveredHistory: string[] = [];
    const requesterHistory = 'requester-history';
    const ownerHistory = 'owner-history';
    const get = axios.get;
    const originalGet = vi.isMockFunction(get) ? get.getMockImplementation()! : get;
    const http = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      const address = new URL(url);
      const match = address.pathname.match(/^\/v[12]\/sessions\/(requester-history|owner-history)(.*)$/);
      if (!match) return originalGet(url, config);
      expect(address.origin).toBe(serverUrl);
      const token = match[1] === requesterHistory ? requesterToken : ownerToken;
      if (config?.headers?.Authorization !== `Bearer ${token}`) {
        return { status: 404, data: { error: 'Session not found' }, headers: {} };
      }
      if (!match[2]) return { status: 200, data: { session: createSessionRecordFixture({
        id: match[1], seq: 1, encryptionMode: 'plain',
        metadata: JSON.stringify({ flavor: 'voice', path: defaultExecutionRunManagerTestCwd }),
      }) } };
      if (match[2] === '/messages') {
        deliveredHistory.push(match[1]!);
        return { status: 200, headers: {}, data: {
          messages: [{ id: 'voice-message', seq: 1, createdAt: 1, content: { t: 'plain', v: {
            role: 'user', content: { type: 'text', text: 'Earlier Voice turn.' },
            meta: { happier: { kind: 'voice_agent_turn.v1', payload: VoiceAgentTurnV1Schema.parse({
              v: 1, epoch: 4, role: 'user', voiceAgentId: 'earlier-voice', ts: 1,
            }) } },
          } } }],
          hasMore: false, nextBeforeSeq: null, nextAfterSeq: null,
        } };
      }
      return { status: 200, data: { record: null } };
    });
    const manager = createExecutionRunManager({
      runtimeAccountId: 'machine-owner',
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
    });
    const { executionRunStart, executionRunEnsureOrStart } = createExecutionRunRpcActionDeps({
      manager,
      context: { sessionId, cwd: process.cwd(), serverUrl, serverId: 'voice-requester-home',
        readPromptCredentials: async () => ({ token: requesterToken, encryption: null }),
        getServerFeaturesSnapshot: () => ({ status: 'ready',
          features: FeaturesResponseSchema.parse({ features: { voice: { enabled: true } } }),
        }) },
      policy: resolveExecutionRunPolicy({ defaults: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null } }),
      isExecutionRunsEnabled: () => true,
    });
    const request = {
      intent: 'voice_agent',
      backendTarget: readBackendTargetRefV2({ kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }),
      instructions: 'Listen.', permissionMode: 'read_only', retentionPolicy: 'resumable',
      runClass: 'long_lived', ioMode: 'streaming',
      chatModelId: 'chat', commitModelId: 'commit',
      replay: { kind: 'voice_session.v1', previousSessionId: requesterHistory, transcriptEpoch: 4 },
    } as const;
    const context = { surface: 'voice', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    const stopStartedRun = async (result: unknown) => {
      expect(result).toMatchObject({ runId: expect.any(String) });
      await manager.stop((result as { runId: string }).runId);
    };
    try {
      await stopStartedRun(await executionRunStart!(sessionId, request, context));
      expect(deliveredHistory).toEqual([requesterHistory]);

      deliveredHistory.length = 0;
      await stopStartedRun(await executionRunEnsureOrStart!(sessionId, { start: request }, context));
      expect(deliveredHistory).toEqual([requesterHistory]);

      const other = { ...request, replay: { ...request.replay, previousSessionId: ownerHistory } };
      await stopStartedRun(await executionRunStart!(sessionId, other, context));
      await stopStartedRun(await executionRunEnsureOrStart!(sessionId, { start: other }, context));
      expect(deliveredHistory).toEqual([requesterHistory]);
    } finally {
      await manager.dispose();
      http.mockImplementation(originalGet);
    }
  });

  it('emits a fresh public-state update when a resumable voice_agent run is ensured after stop', async () => {
    const publicStates: Array<Record<string, unknown>> = [];
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
      onPublicStateUpdated: (run) => {
        publicStates.push(run as Record<string, unknown>);
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      transcript: { persistenceMode: 'persistent', epoch: 11 },
    });

    await manager.stop(started.runId);
    const beforeEnsureUpdates = publicStates.length;

    const ensured = await manager.ensure(started.runId, { resume: true });

    expect(ensured.ok).toBe(true);
    expect(publicStates.length).toBeGreaterThan(beforeEnsureUpdates);
    expect(publicStates.at(-1)).toMatchObject({
      runId: started.runId,
      intent: 'voice_agent',
      status: 'running',
      transcript: { persistenceMode: 'persistent', epoch: 11 },
    });
  });

  it('waits for exact Voice retirement before provisioning a same-id resume occurrence', async () => {
    let disposalStarted!: () => void;
    let releaseDisposal!: () => void;
    let resumeProvisionStarted!: () => void;
    let releaseResumeProvision!: () => void;
    const disposalStartedPromise = new Promise<void>((resolve) => {
      disposalStarted = resolve;
    });
    const disposalGate = new Promise<void>((resolve) => {
      releaseDisposal = resolve;
    });
    const resumeProvisionStartedPromise = new Promise<void>((resolve) => {
      resumeProvisionStarted = resolve;
    });
    const resumeProvisionGate = new Promise<void>((resolve) => {
      releaseResumeProvision = resolve;
    });
    let runtimeCount = 0;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => {
        runtimeCount += 1;
        const occurrence = runtimeCount;
        return createPromptRuntime(() => {}, {
          resumeSupported: true,
          providerSessionId: 'vendor_voice_retirement',
          async onProvisionRuntime(opts) {
            if (occurrence === 2 && opts?.resumeRuntimeId) {
              resumeProvisionStarted();
              await resumeProvisionGate;
            }
          },
          async onDispose() {
            if (occurrence === 1) {
              disposalStarted();
              await disposalGate;
            }
          },
        });
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
      });

      await expect(manager.stop(started.runId)).resolves.toEqual({ ok: true, status: 'cancelled' });
      await disposalStartedPromise;
      const resume = manager.ensure(started.runId, { resume: true });

      const beforeRetirement = await Promise.race([
        resumeProvisionStartedPromise.then(() => 'provisioning' as const),
        new Promise<'retiring'>((resolve) => setImmediate(() => resolve('retiring'))),
      ]);
      expect(beforeRetirement).toBe('retiring');
      expect(runtimeCount).toBe(1);

      releaseDisposal();
      await resumeProvisionStartedPromise;
      releaseResumeProvision();
      await expect(resume).resolves.toEqual({ ok: true });
      expect(runtimeCount).toBe(2);
    } finally {
      releaseDisposal();
      releaseResumeProvision();
      await manager.dispose();
    }
  });

  it('reuses the current voice_agent resume occurrence without provisioning twice', async () => {
    let releaseResumeProvision!: () => void;
    let resumeProvisionStarted!: () => void;
    const resumeProvisionGate = new Promise<void>((resolve) => {
      releaseResumeProvision = resolve;
    });
    const resumeProvisionStartedPromise = new Promise<void>((resolve) => {
      resumeProvisionStarted = resolve;
    });
    let runtimeCount = 0;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => {
        runtimeCount += 1;
        return createPromptRuntime(() => {}, {
          resumeSupported: true,
          providerSessionId: 'vendor_voice_concurrent_resume',
          onProvisionRuntime: async (opts) => {
            if (!opts?.resumeRuntimeId) return;
            resumeProvisionStarted();
            await resumeProvisionGate;
          },
        });
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
      });
      await manager.stop(started.runId);

      const first = manager.ensure(started.runId, { resume: true });
      await resumeProvisionStartedPromise;
      const second = manager.ensure(started.runId, { resume: true });
      // Provisioning already owns the canonical running controller. A second
      // ensure acknowledges that occurrence rather than claiming a new resume.
      await expect(second).resolves.toEqual({ ok: true });
      expect(runtimeCount).toBe(2);
      releaseResumeProvision();
      await expect(first).resolves.toEqual({ ok: true });
      expect(runtimeCount).toBe(2);
      expect(manager.get(started.runId)?.status).toBe('running');
    } finally {
      releaseResumeProvision();
      await manager.dispose();
    }
  });

  it('does not revive a running voice_agent occurrence stopped while resume provisioning is pending', async () => {
    let releaseResumeProvision!: () => void;
    let resumeProvisionStarted!: () => void;
    const resumeProvisionGate = new Promise<void>((resolve) => {
      releaseResumeProvision = resolve;
    });
    const resumeProvisionStartedPromise = new Promise<void>((resolve) => {
      resumeProvisionStarted = resolve;
    });
    let runtimeCount = 0;
    let resumedRuntimeDisposals = 0;
    const publicStates: Array<Record<string, unknown>> = [];
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => {
        runtimeCount += 1;
        const isResumedRuntime = runtimeCount === 2;
        return createPromptRuntime(() => {}, {
          resumeSupported: true,
          providerSessionId: 'vendor_voice_pending_resume',
          onProvisionRuntime: async (opts) => {
            if (!isResumedRuntime || !opts?.resumeRuntimeId) return;
            resumeProvisionStarted();
            await resumeProvisionGate;
          },
          onDispose: async () => {
            if (isResumedRuntime) resumedRuntimeDisposals += 1;
          },
        });
      },
      sendAcp: async () => {},
      onPublicStateUpdated: (run) => publicStates.push(run as Record<string, unknown>),
      getNowMs: () => 1_700_000_000_000,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
      });
      await manager.stop(started.runId);

      // A daemon-rehydrated running Run has no in-memory controller until ensure resumes it.
      const internalRuns = (manager as unknown as { runs: Map<string, ExecutionRunState> }).runs;
      const stopped = internalRuns.get(started.runId);
      if (!stopped) throw new Error('missing stopped run');
      internalRuns.set(started.runId, {
        ...stopped,
        status: 'running',
        finishedAtMs: undefined,
      });

      const resume = manager.ensure(started.runId, { resume: true });
      await resumeProvisionStartedPromise;
      await expect(manager.stop(started.runId)).resolves.toEqual({ ok: true, status: 'cancelled' });
      const updatesAfterStop = publicStates.length;
      releaseResumeProvision();

      await expect(resume).resolves.toMatchObject({
        ok: false,
        errorCode: 'execution_run_not_allowed',
      });
      expect(manager.get(started.runId)?.status).toBe('cancelled');
      expect(publicStates).toHaveLength(updatesAfterStop);
      expect(resumedRuntimeDisposals).toBe(1);
    } finally {
      await manager.dispose();
    }
  });

  it('terminalizes and resumes a public voice_agent run after its nested runtime idles out', async () => {
    let nowMs = 0;
    vi.useFakeTimers();
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createPromptEchoResumeRuntime(),
      sendAcp: async () => {},
      getNowMs: () => nowMs,
    });

    try {
      const started = await manager.start({
        sessionId: 'parent_session_1',
        intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
        permissionMode: 'read_only',
        retentionPolicy: 'resumable',
        runClass: 'long_lived',
        ioMode: 'streaming',
        chatModelId: 'chat',
        commitModelId: 'commit',
        idleTtlSeconds: 60,
      });

      expect(manager.get(started.runId)?.status, JSON.stringify(manager.get(started.runId)?.error)).toBe('running');

      nowMs = 59_999;
      await vi.advanceTimersByTimeAsync(59_999);
      expect(manager.get(started.runId)?.status).toBe('running');

      nowMs = 60_001;
      await vi.advanceTimersByTimeAsync(2);

      expect(manager.get(started.runId)?.status).toBe('cancelled');
      expect(manager.getPublic(started.runId)).toMatchObject({
        runId: started.runId,
        status: 'cancelled',
      });

      await expect(manager.ensure(started.runId, { resume: true })).resolves.toEqual({ ok: true });
      expect(manager.get(started.runId)?.status).toBe('running');
    } finally {
      await manager.dispose();
      vi.useRealTimers();
    }
  });

  it('prepares the captured target through production RPC construction and admitted Account catalogs', async () => {
    const prompts: string[] = [];
    let markdown = 'RPC_TARGET_PERSONA_OLD';
    const home = await resolveCurrentCliHomeTarget();
    const serverUrl = home.applicationUrl;
    const accountId = 'rpc-voice-account';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}), rawSettings: {},
      settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey });
    const bound = { scopeKey, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken() };
    const entry = (id: string) => ({ id, ref: { kind: 'doc' as const, artifactId: id }, enabled: true,
      required: true, placement: 'system_append' as const });
    commitActivePromptLibraryCatalog({ ...bound, catalog: { status: 'ready', rows: [{ revision: 1,
      record: { key: 'voice', value: { v: 1, scope: { kind: 'voice' }, entries: [entry('rpc-account-doc')] } } }],
      tombstones: [], diagnostics: [] } });
    commitActiveProfileCatalog({ ...bound, catalog: { status: 'ready', authority: 'active', control: null,
      controlRevision: 'absent', referenceGuardRevision: 'absent', diagnostics: [], records: [{ revision: 1,
        record: { v: 1, id: 'rpc-target-profile', enabled: true, secretBindings: {}, skillSeeds: [],
          definition: { kind: 'artifact', artifactId: 'profile-definition' }, promptStack: [entry('rpc-profile-doc')] } }] } });
    const hidden = buildSystemSessionMetadataV1({ key: VOICE_CONVERSATION_SYSTEM_SESSION_KEY, hidden: true });
    // Local daemon control and Account HTTP are genuine external transports;
    // the RPC factory, bridge, Voice manager, catalogs and D2 preparation run.
    const admission = vi.spyOn(daemonControlHttp, 'daemonPost').mockImplementation(async path => {
      if (path !== '/execution-run/admission') throw new Error(`Unexpected daemon effect: ${path}`);
      return { admitted: true };
    });
    const artifactHeader = (id: string) => ({
      id, ownerAccountId: accountId, access: 'owner' as const, encryptionMode: 'plain' as const, publicAudience: 'none' as const,
      header: encodePlainArtifactStoredContent({ v: 1, kind: 'prompt_doc.v2', title: 'Instructions' }),
      dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, headerVersion: 1, bodyVersion: 1,
      seq: 1, createdAt: 1, updatedAt: 1,
    });
    const artifact = (id: string) => {
      const content = id === 'rpc-session-doc' ? markdown : id === 'rpc-account-doc' ? 'RPC_ACCOUNT_PERSONA'
        : id === 'rpc-profile-doc' ? 'RPC_PROFILE_PERSONA' : null;
      if (content === null) return null;
      return { ...artifactHeader(id), body: encodePlainArtifactStoredContent({
        body: JSON.stringify({ v: 1, markdown: content, createdAtMs: 1, updatedAtMs: 1 }),
      }) };
    };
    const readHomePath = (url: string) => {
      const address = new URL(url);
      expect(new URL(normalizeServerHttpBaseUrl(url)).origin).toBe(new URL(normalizeServerHttpBaseUrl(serverUrl)).origin);
      return address.pathname;
    };
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      const path = readHomePath(String(url));
      if (path.startsWith('/v1/account/project-rows/')) return projectAccountRowsReadHttpResponse([], String(url), body);
      if (path !== '/v1/artifacts/read') throw new Error(`Unexpected Account write: ${path}`);
      return artifactReadResponse(body, artifact);
    });
    const http = vi.spyOn(axios, 'get').mockImplementation(async url => {
      const path = readHomePath(String(url));
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 0 } };
      if (path === '/v1/artifacts') return { status: 200, data: ['rpc-account-doc', 'rpc-profile-doc', 'rpc-session-doc'].map(id => artifactHeader(id)) };
      if (path.startsWith('/v2/sessions/')) {
        const id = path.slice('/v2/sessions/'.length);
        const metadata = id === 'rpc-history' ? { ...hidden, profileId: 'misleading-history-profile',
          voiceConversationBindingV1: { v: 1, adapterId: 'local', controlSessionId: 'voice-global',
            transcriptMode: 'synthetic', targetSessionId: 'rpc-target', updatedAt: 1 } }
          : id === 'rpc-target' ? { profileId: 'rpc-target-profile', work: { promptStack: [entry('rpc-session-doc')] } }
            : (() => { throw new Error(`Unexpected target: ${id}`); })();
        return { status: 200, data: { session: createSessionRecordFixture({ id, encryptionMode: 'plain',
          metadata: JSON.stringify(createTestMetadata({ machineId: 'manager-fixture-machine',
            path: defaultExecutionRunManagerTestCwd, ...metadata })) }) } };
      }
      if (path.startsWith('/v1/artifacts/')) {
        const id = path.slice('/v1/artifacts/'.length);
        const data = artifact(id);
        if (!data) throw new Error(`Unexpected Artifact: ${id}`);
        return { status: 200, data };
      }
      throw new Error(`Unexpected Account read: ${path}`);
    });
    const captured: { manager: ExecutionRunManager | null } = { manager: null };
    runtimeFactoryRef.current = () => createPromptRuntime((runtime, _id, prompt) => {
      prompts.push(prompt);
      runtime.emitMessage({ type: 'model-output', fullText: prompt.includes('reply with exactly READY') ? 'READY' : 'hello' });
    });
    try {
      registerExecutionRunRpcHandlers({ registerHandler: () => {} }, {
        resolveRunReportPolicy: async () => ({ preset: 'important' }),
        sessionId: 'rpc-history', cwd: defaultExecutionRunManagerTestCwd, serverId: configuration.activeServerId,
        serverUrl, parentProvider: TEST_PRIMARY_BACKEND_ID,
        sessionInteractionHost: createManagerParentHost('rpc-history'),
        readPromptCredentials: async () => credentials, resolveAccountSettings: () => ({}), sendAcp: async () => {},
        executionRunProfileCatalog: buildExecutionRunProfileCatalog(),
        onManagerCreated: manager => { captured.manager = manager; },
      });
      if (!captured.manager) throw new Error('Production RPC factory did not publish its manager');
      const manager = captured.manager;
      const startResult = await manager.start({ sessionId: 'rpc-history', intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }, permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
        chatModelId: 'chat', commitModelId: 'commit', idleTtlSeconds: 60 })
        .then(started => ({ ok: true as const, started }), error => ({ ok: false as const, error: String(error) }));
      expect(startResult.ok, JSON.stringify({ startResult, reads: http.mock.calls.map(([url]) => String(url)) })).toBe(true);
      if (!startResult.ok) throw new Error(startResult.error);
      const started = startResult.started;
      expect(manager.get(started.runId)).toMatchObject({ status: 'running' });
      markdown = 'RPC_TARGET_PERSONA_CURRENT';
      const welcomed = await manager.applyAction(started.runId, { actionId: 'voice_agent.welcome', input: {} });
      expect(welcomed.ok).toBe(true);
      const prompt = prompts.at(-1);
      expect(prompt).toContain('RPC_ACCOUNT_PERSONA');
      // Lasting guidance of a Session comes from its Role; the Preset it started from adds none.
      expect(prompt).not.toContain('RPC_PROFILE_PERSONA');
      expect(prompt).toContain('RPC_TARGET_PERSONA_CURRENT');
      expect(prompt).not.toContain('RPC_TARGET_PERSONA_OLD');
      expect(prompt).not.toContain('misleading-history-profile');
    } finally {
      await captured.manager?.dispose();
      clearActiveAccountSettingsSnapshot();
      http.mockRestore();
      post.mockRestore();
      admission.mockRestore();
    }
  });

  it('prepares the actual hidden history binding target again before Voice bridge dispatch', async () => {
    const prompts: string[] = [];
    let markdown = 'BRIDGE_STARTUP_PERSONA';
    const hidden = buildSystemSessionMetadataV1({ key: VOICE_CONVERSATION_SYSTEM_SESSION_KEY, hidden: true });
    const http = vi.spyOn(axios, 'get').mockImplementation(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 0 } };
      const id = path.slice('/v2/sessions/'.length);
      const metadata: Partial<Metadata> & Readonly<{ voiceConversationBindingV1?: unknown }> = id === 'history-session' ? { ...hidden, profileId: 'wrong-history-profile', voiceConversationBindingV1: {
        v: 1, adapterId: 'local', controlSessionId: 'voice-global', transcriptMode: 'synthetic', targetSessionId: 'attached-target', updatedAt: 1,
      } } : id === 'attached-target' ? { work: { promptStack: [{ id: 'target-doc', enabled: true,
        ref: { kind: 'doc', artifactId: 'target-doc' }, placement: 'system_append', required: true }] } }
        : (() => { throw new Error(`Unexpected qualified Voice Session: ${path}`); })();
      return { status: 200, data: { session: createSessionRecordFixture({ id, encryptionMode: 'plain',
        metadata: JSON.stringify(createTestMetadata({ machineId: 'manager-fixture-machine',
          path: defaultExecutionRunManagerTestCwd, ...metadata })) }) } };
    });
    const manager = createExecutionRunManager({ parentProvider: TEST_PRIMARY_BACKEND_ID, cwd: process.cwd(),
      sendAcp: async () => {}, createRuntime: () => createPromptRuntime((runtime, _id, prompt) => {
        prompts.push(prompt);
        runtime.emitMessage({ type: 'model-output', fullText: prompt.includes('reply with exactly READY') ? 'READY' : 'hello' });
      }), resolveVoicePromptPreparation: async args => await resolveCliVoicePromptPreparation({ ...args,
        credentials: { token: 'bridge-target-reader', encryption: null }, accountEntries: [], profileEntries: [],
        readArtifactHeader: async () => ({ header: { v: 1, kind: 'prompt_doc.v2', title: 'Instructions' } }),
        readArtifact: async ref => ({ id: ref.artifactId, header: { v: 1, kind: 'prompt_doc.v2', title: 'Instructions' },
          revision: { headerVersion: 1, bodyVersion: 1 }, body: JSON.stringify({ v: 1, markdown, createdAtMs: 1, updatedAtMs: 1 }) }),
      }),
    });
    try {
      const started = await manager.start({ sessionId: 'history-session', intent: 'voice_agent',
        backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID }, permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
        chatModelId: 'chat', commitModelId: 'commit', idleTtlSeconds: 60 });
      markdown = 'BRIDGE_CURRENT_TARGET_PERSONA';
      const welcomed = await manager.applyAction(started.runId, { actionId: 'voice_agent.welcome', input: {} });
      expect(welcomed.ok).toBe(true);
      expect(prompts.at(-1)).toContain('BRIDGE_CURRENT_TARGET_PERSONA');
      expect(prompts.at(-1)).not.toContain('BRIDGE_STARTUP_PERSONA');
    } finally { await manager.dispose(); http.mockRestore(); }
  });

  it('builds voice-agent prompts from resolved account settings instead of local CLI settings', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const seenCalls: Array<{ settings?: unknown; profileId?: string | null; sessionId?: string | null; workingDirectory?: string | null }> = [];

    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      executionRunProfileCatalog: buildExecutionRunProfileCatalog(
        [{
          id: 'work',
          intent: 'voice_agent',
          title: 'Work voice agent',
          promptAsset: {
            pluginId: 'happier.test.voice',
            localId: 'work-voice-prompt',
          },
          compatibleAgents: [TEST_PRIMARY_BACKEND_ID],
          defaults: {
            retention: 'resumable',
            runClass: 'longLived',
            io: 'streaming',
          },
        }],
      ),
      createRuntime: () => createPromptEchoRuntime(),
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      resolveAccountSettings: async () => ({ promptStacksSource: 'account-settings' }),
      resolveVoicePromptPreparation: async ({ settings, profileId, sessionId, workingDirectory }) => {
        seenCalls.push({ settings, profileId, sessionId, workingDirectory });
        return { systemAppendBlocks: ['Voice stack block'], memoryRecallGuidanceEnabled: false, disabledActionIds: [] };
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'initial context',
      permissionMode: 'read_only',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      profileId: 'work',
    });

    const streamStart = await manager.startTurnStream(started.runId, { message: 'hello' });
    expect(streamStart.ok).toBe(true);
    const events = await readExecutionRunTurnStreamUntilDone({
      manager,
      runId: started.runId,
      streamId: (streamStart as { streamId: string }).streamId,
      maxEvents: 128,
    });
    expect(JSON.stringify(events)).toContain('Voice stack block');
    expect(seenCalls).toEqual(Array(2).fill({
      settings: { promptStacksSource: 'account-settings' },
      profileId: 'work',
      sessionId: 'parent_session_1',
      workingDirectory: defaultExecutionRunManagerTestCwd,
    }));

    const stopped = await manager.stop(started.runId);
    expect(stopped.ok).toBe(true);
    await manager.waitForTerminal(started.runId);
  });

  it('surfaces turnInFlight in public state for running bounded runs', async () => {
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => createDelayedJsonRuntime('{"ok":true}', 50_000),
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
      instructions: 'hello',
      modelSelection: null,
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await vi.waitFor(() => expect(manager.getPublic(started.runId)?.turnInFlight).toBe(true));

    const stopped = await manager.stop(started.runId);
    expect(stopped.ok).toBe(true);
    await manager.waitForTerminal(started.runId);
  });

  it('passes the voice_agent start intent through to the backend factory', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const request = new AbortController();
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (opts: { backendId: string; modelId?: string; permissionMode: string; start?: unknown }) => {
        seen.push(opts as Record<string, unknown>);
        return createPromptEchoRuntime();
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      signal: request.signal,
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
      permissionMode: 'read_only',
      modelSelection: null,
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      chatModelId: 'chat',
      commitModelId: 'commit',
      transcript: { persistenceMode: 'ephemeral', epoch: 1 },
    });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      backendId: TEST_SECONDARY_BACKEND_ID,
      modelId: 'chat',
      permissionMode: 'read-only',
      start: { intent: 'voice_agent' },
    });
    expect(seen[0]?.start).not.toHaveProperty('signal');
    expect(manager.get(started.runId)).not.toHaveProperty('signal');
    expect(manager.get(started.runId)?.launch).not.toHaveProperty('signal');
    request.abort();
    expect(manager.get(started.runId)?.status).toBe('running');
  });

  it('settles a registered Voice start and retires its native bootstrap when the carrier closes RPC custody', async () => {
    vi.stubEnv('HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED', '1');
    vi.stubEnv('HAPPIER_FEATURE_VOICE__ENABLED', '1');
    vi.stubEnv('HAPPIER_FEATURE_VOICE_AGENT__ENABLED', '1');
    const sessionId = 'voice-start-cancellation';
    const rpc = new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain' });
    let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
    let entered = false;
    let disposed = false;
    let sequence = 0;
    const externalRuntime: AgentRuntime = { sessions: { async open(request) { return {
      functionToolsDelivered: Boolean(request.functionTools?.length),
      watch(value) { listener = value; return { dispose() { listener = undefined; } }; },
      async send(request) {
        listener?.({ kind: 'input-accepted', sessionId: 'session-parent', sequence: sequence++, emittedAtMs: 1,
          inputIds: request.inputIds, delivery: request.delivery });
        listener?.({ kind: 'turn-start', sessionId: 'session-parent', sequence: sequence++, emittedAtMs: 1,
          turnId: request.delivery.turnId, startedBy: 'host' });
        entered = true;
        return { status: 'admitted' };
      },
      dispose() { disposed = true; },
    }; } } };
    let native: ExecutionRunHostRuntime | undefined;
    runtimeFactoryRef.current = runtimeOptions => {
      native = createVoiceSessionRuntimeThroughNativeFactory({ runtime: externalRuntime, modelId: 'chat',
        runtimeOptions: { ...runtimeOptions,
          accountSettings: runtimeOptions.accountSettings ? accountSettingsParse(runtimeOptions.accountSettings) : null },
        capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false } });
      return native;
    };
    const admission = vi.spyOn(daemonControlHttp, 'daemonPost').mockResolvedValue({ admitted: true });
    const captured: { manager?: ExecutionRunManager } = {};
    try {
      registerExecutionRunRpcHandlers(rpc, {
        resolveRunReportPolicy: async () => ({ preset: 'important' }),
        sessionId, cwd: defaultExecutionRunManagerTestCwd, parentProvider: 'codex',
        serverId: configuration.activeServerId, serverUrl: configuration.apiServerUrl,
        getServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({ features: {
          execution: { enabled: true, runs: { enabled: true } }, voice: { enabled: true, agent: { enabled: true } },
        } }) }),
        sessionInteractionHost: createManagerParentHost(sessionId),
        readPromptCredentials: async () => defaultVoiceAccountCredentials,
        resolveAccountSettings: async () => accountSettingsParse({}), sendAcp: async () => {},
        executionRunProfileCatalog: buildExecutionRunProfileCatalog(),
        resolveExecutionRunProfileCatalog: async () => ({ profileCatalog: buildExecutionRunProfileCatalog(),
          engineRegistry: defaultExecutionRunManagerEngineRegistry }),
        onManagerCreated: manager => { captured.manager = manager; },
      });
      let result: unknown;
      const pending = rpc.handleRequest({ method: `${sessionId}:execution.run.ensureOrStart`, timeoutMs: null,
        callerAuthority: 'present_user', params: { runId: null, start: {
          intent: 'voice_agent', backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
          permissionMode: 'read_only', modelSelection: null, chatModelId: 'chat', commitModelId: 'chat',
          retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming', bootstrapMode: 'ready_handshake',
        } } }).then(value => { result = value; });
      await vi.waitFor(() => expect(entered, JSON.stringify(result)).toBe(true));
      rpc.cancelTransportRequests();
      // Start acknowledges the created Run; the closed carrier settles it as failed.
      await vi.waitFor(() => expect(result).toMatchObject({ ok: true, runId: expect.any(String) }));
      await pending;
      expect(captured.manager?.get((result as { runId: string }).runId))
        .toMatchObject({ status: 'failed', error: { code: 'VOICE_AGENT_START_FAILED' } });
      expect(disposed).toBe(true);
      expect(rpc.getInFlightRequestCount()).toBe(0);
      expect(captured.manager?.listPublicForRequest({}, sessionId)?.some(run => run.status === 'running')).toBe(false);
    } finally {
      await native?.dispose();
      await captured.manager?.dispose();
      admission.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('inherits both Voice roles through the registered parent reader after replacement settles', async () => {
    vi.stubEnv('HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED', '1');
    vi.stubEnv('HAPPIER_FEATURE_VOICE__ENABLED', '1');
    vi.stubEnv('HAPPIER_FEATURE_VOICE_AGENT__ENABLED', '1');
    const sessionId = 'voice-applied-parent';
    const backendTarget = { kind: 'builtInAgent', agentId: 'codex' } as const;
    const agentTargetKey = buildBackendTargetKeyV2(readBackendTargetRefV2(backendTarget));
    const applied: ExecutionRunAppliedParentSelection = {
      status: 'applied', backendTarget, modelId: 'applied-parent-model', connectedServices: null,
      modelSelection: { agentTargetKey, modelId: 'applied-parent-model', providerConnectionId: null },
    };
    let parent: ExecutionRunAppliedParentSelection = { status: 'unavailable' };
    const sessionInteractionHost = {
      ...createManagerParentHost(sessionId, applied),
      // Native runtime replacement is the external execution boundary. The RPC
      // registration, host admission and both Voice role decisions remain real.
      readAppliedChildSelection: async () => parent,
    };
    const observed: TestRuntimeFactoryInput[] = [];
    runtimeFactoryRef.current = options => {
      observed.push(options);
      return createPromptEchoRuntime();
    };
    const admission = vi.spyOn(daemonControlHttp, 'daemonPost').mockResolvedValue({ admitted: true });
    const rpc = new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain' });
    const captured: { manager?: ExecutionRunManager } = {};
    const settings = accountSettingsParse({ providerDefaultModelSelectionsByAgentTargetKeyV1: {
      [agentTargetKey]: { v: 1, updatedAt: 1, ref: { agentTargetKey, modelId: 'different-account-default', providerConnectionId: null } },
    } });
    try {
      registerExecutionRunRpcHandlers(rpc, {
        resolveRunReportPolicy: async () => ({ preset: 'important' }),
        sessionId, cwd: defaultExecutionRunManagerTestCwd, parentProvider: 'codex',
        serverId: configuration.activeServerId, serverUrl: configuration.apiServerUrl,
        getServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({ features: {
          execution: { enabled: true, runs: { enabled: true } }, voice: { enabled: true, agent: { enabled: true } },
        } }) }),
        sessionInteractionHost, readPromptCredentials: async () => defaultVoiceAccountCredentials,
        resolveAccountSettings: async () => settings, sendAcp: async () => {},
        executionRunProfileCatalog: buildExecutionRunProfileCatalog(),
        onManagerCreated: manager => { captured.manager = manager; },
      });
      if (!captured.manager) throw new Error('Voice RPC registration unavailable');
      const request = { intent: 'voice_agent', backendTarget, permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming' };
      const start = () => rpc.handleRequest({ method: `${sessionId}:execution.run.start`,
        callerAuthority: 'present_user', params: request });
      await expect(start()).resolves.toMatchObject({ ok: false,
        errorCode: 'execution_run_parent_selection_unavailable',
        details: { executionRunStart: { runCreation: 'noRunCreated' } } });
      expect(observed).toEqual([]);

      parent = applied;
      const result: unknown = await start();
      expect(result).toMatchObject({ runId: expect.any(String) });
      if (!result || typeof result !== 'object' || !('runId' in result) || typeof result.runId !== 'string') {
        throw new Error('Voice did not create a Run');
      }
      expect(captured.manager.getPublic(result.runId)).toMatchObject({ resolvedSelection: {
        source: 'inherited', modelId: 'applied-parent-model', modelSelection: applied.modelSelection,
      } });
      expect(captured.manager.get(result.runId)?.voiceAgentConfig).toMatchObject({
        chatModelId: 'applied-parent-model', commitModelId: 'applied-parent-model',
        chatModelSelection: applied.modelSelection, commitModelSelection: applied.modelSelection,
      });
      expect(observed[0]).toMatchObject({ modelId: 'applied-parent-model' });
    } finally {
      await captured.manager?.dispose();
      admission.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it.each(['side_question', 'agent'] as const)('passes the parent model refusal cause unchanged to a person\'s refused %s start', async intent => {
    vi.stubEnv('HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED', '1');
    const sessionId = `refused-parent-${intent}`;
    const failureCause = { phase: 'agent_runtime.daemon_result', errorClass: 'Error',
      errorCode: 'provider_model_not_found', httpStatus: null } as const;
    // Person Agent Start reaches daemon admission before inherited model selection.
    const admission = vi.spyOn(daemonControlHttp, 'daemonPost').mockImplementation(async path => {
      if (path !== '/execution-run/admission') throw new Error(`Unexpected daemon effect: ${path}`);
      return { admitted: true };
    });
    const rpc = new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain' });
    const captured: { manager?: ExecutionRunManager } = {};
    try {
      // The parent's model coordinator refused confirmation; RPC admission, the
      // start dispatch and child selection stay real.
      registerExecutionRunRpcHandlers(rpc, {
        resolveRunReportPolicy: async () => ({ preset: 'important' }),
        sessionId, cwd: defaultExecutionRunManagerTestCwd, parentProvider: 'codex',
        serverId: configuration.activeServerId, serverUrl: configuration.apiServerUrl,
        getServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({ features: {
          execution: { enabled: true, runs: { enabled: true } },
        } }) }),
        sessionInteractionHost: createManagerParentHost(sessionId, { status: 'unavailable', failureCause }),
        readPromptCredentials: async () => defaultVoiceAccountCredentials,
        resolveAccountSettings: async () => accountSettingsParse({}), sendAcp: async () => {},
        executionRunProfileCatalog: buildExecutionRunProfileCatalog(),
        onManagerCreated: manager => { captured.manager = manager; },
      });
      const result = await rpc.handleRequest({ method: `${sessionId}:execution.run.start`, callerAuthority: 'present_user',
        params: { intent, instructions: 'Why?',
          ...(intent === 'agent' ? { backendTarget: { kind: 'builtInAgent', agentId: 'codex' } } : {}),
          permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } });
      expect(result).toMatchObject({ ok: false, errorCode: 'execution_run_parent_selection_unavailable',
        details: { executionRunStart: { runCreation: 'noRunCreated' } } });
      expect(result).toHaveProperty('failureCause', failureCause);
    } finally {
      await captured.manager?.dispose();
      admission.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('keeps an external configured Agent target across voice runtime creation and resume', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const externalTarget = { kind: 'configuredAcpBackend', backendId: 'external-voice-agent' } as const;
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (opts: TestRuntimeFactoryInput) => {
        seen.push(opts as Record<string, unknown>);
        return createPromptEchoResumeRuntime();
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: externalTarget,
      permissionMode: 'read_only',
      modelSelection: null,
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
      chatModelId: 'chat',
      commitModelId: 'commit',
    });

    expect(seen[0]).toMatchObject({
      backendId: 'external-voice-agent',
      backendTarget: externalTarget,
      start: { intent: 'voice_agent' },
    });
    expect(manager.get(started.runId)?.resumeHandle?.backendTarget).toMatchObject({
      kind: 'backend',
      backendId: 'external-voice-agent',
      configuredBackendId: 'external-voice-agent',
      sourceKind: 'configured',
    });

    await manager.stop(started.runId);
    await expect(manager.ensure(started.runId, { resume: true })).resolves.toEqual({ ok: true });
    expect(seen.at(-1)).toMatchObject({
      backendId: 'external-voice-agent',
      backendTarget: externalTarget,
      start: { intent: 'voice_agent' },
    });
    await manager.dispose();
  });

  it('does not force literal default model ids for voice_agent runs when start params omit them', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (opts: { backendId: string; modelId?: string; permissionMode: string; start?: unknown }) => {
        seen.push(opts as Record<string, unknown>);
        return createPromptEchoRuntime();
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    await manager.start({
      sessionId: 'parent_session_1',
      intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_SECONDARY_BACKEND_ID },
      permissionMode: 'read_only',
      modelSelection: null,
      commitModelId: 'default',
      retentionPolicy: 'resumable',
      runClass: 'long_lived',
      ioMode: 'streaming',
    });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      backendId: TEST_SECONDARY_BACKEND_ID,
      modelId: '',
      permissionMode: 'read-only',
      start: { intent: 'voice_agent' },
    });
  });

  it('streams sidechain output for long-lived runs when ioMode=streaming and avoids emitting a duplicate non-streaming message', async () => {
    const sent: Array<{ provider: string; body: unknown; meta?: Record<string, unknown> }> = [];
    const commits: Array<{
      provider: string;
      body: unknown;
      localId: string;
      meta?: Record<string, unknown>;
    }> = [];

    const runtime = createPromptRuntime((promptRuntime, _sessionId, prompt) => {
      promptRuntime.emitMessage({ type: 'model-output', fullText: `Working: ${prompt}\n` });
      promptRuntime.emitMessage({ type: 'model-output', fullText: `Working: ${prompt}\nDone.\n` });
    });

    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async (provider: string, body: ACPMessageData, opts?: { meta?: Record<string, unknown> }) => {
        sent.push({ provider, body, meta: opts?.meta });
      },
      streamedTranscriptSession: {
        enqueueAgentMessageCommitted: async (provider, body, opts) => {
          commits.push({ provider, body, localId: opts.localId, meta: opts.meta });
          return { persisted: true, delivered: false };
        },
      },
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'long_lived',
      ioMode: 'streaming',
    });

    const sendResult = await manager.send(started.runId, { message: 'hi' });
    expect(sendResult.ok).toBe(true);

    await expect
      .poll(
        () => commits.filter(
          (row) => (row.body as any)?.type === 'message' && (row.body as any)?.sidechainId === started.sidechainId,
        ).length,
        { timeout: 1_000 },
      )
      .toBeGreaterThanOrEqual(1);

    const nonStreaming = sent.filter((m) => (m.body as any)?.type === 'message' && (m.body as any)?.sidechainId === started.sidechainId);
    expect(nonStreaming).toHaveLength(0);

    const sidechainCommits = commits.filter(
      (row) => (row.body as any)?.type === 'message' && (row.body as any)?.sidechainId === started.sidechainId,
    );
    expect(sidechainCommits.length).toBeGreaterThanOrEqual(1);
  });
});

describe('ExecutionRunManager (bounded external send)', () => {
  it('rebuilds bounded interrupt prompts using the intent profile (preserves strict JSON guidance)', async () => {
    const prompts: string[] = [];
    let waitResolve: (() => void) | null = null;
    let currentWait: Promise<void> = new Promise(() => {});

    const runtime = createPromptRuntime(
      (promptRuntime, _sessionId, prompt) => {
        prompts.push(prompt);
        currentWait = new Promise<void>((resolve) => {
          waitResolve = resolve;
        });

        // First prompt intentionally never completes; we will interrupt it.
        if (prompts.length === 1) return;

        // Second prompt completes immediately with strict JSON.
        promptRuntime.emitMessage({
          type: 'model-output',
          fullText: JSON.stringify({ summary: 'ok', deliverables: [{ id: 'd1', title: 'done' }] }),
        });
        waitResolve?.();
      },
      {
        onWaitForTurnCompletion: async () => {
          await currentWait;
        },
      },
    );

    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: () => runtime,
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
    });

    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: { kind: 'builtInAgent', agentId: TEST_PRIMARY_BACKEND_ID },
      instructions: 'original instructions',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });

    await expect.poll(() => prompts.length, { timeout: 1_000 }).toBe(1);

    const sendResult = await manager.send(started.runId, {
      message: 'User update: finish immediately.',
      delivery: 'interrupt',
    });
    expect(sendResult.ok).toBe(true);

    await expect.poll(() => prompts.length, { timeout: 1_000 }).toBe(2);
    expect(prompts[1]).toContain('deliverables');
    expect(prompts[1]).toContain('User update: finish immediately.');

    await manager.waitForTerminal(started.runId);
    expect(manager.get(started.runId)?.status).toBe('succeeded');
  });

});

describe('ExecutionRunManager connected-services exact currentness', () => {
  async function createRunningHarness(params: Readonly<{
    checkConnectedServicesGenerationCurrent?: NonNullable<
      ConstructorParameters<
        typeof ExecutionRunManager
      >[0]['checkConnectedServicesGenerationCurrent']
    >;
  }> = {}) {
    let completeTurn!: () => void;
    let turnCompletion = Promise.resolve();
    const registrationCallbackRef: {
      current:
        | ((registration: typeof CONNECTED_SERVICES_REGISTRATION) => void | Promise<void>)
        | null;
    } = { current: null };
    const runtime = createPromptRuntime(
      () => {
        turnCompletion = new Promise<void>((resolve) => {
          completeTurn = resolve;
        });
      },
      {
        onCancel: () => completeTurn?.(),
        onDispose: () => completeTurn?.(),
        onWaitForTurnCompletion: async () => await turnCompletion,
      },
    );
    const manager = createExecutionRunManager({
      parentProvider: TEST_PRIMARY_BACKEND_ID,
      cwd: process.cwd(),
      createRuntime: (opts) => {
        registrationCallbackRef.current =
          opts.onConnectedServicesRegistration ?? null;
        return runtime;
      },
      sendAcp: async () => {},
      getNowMs: () => 1_700_000_000_000,
      ...(params.checkConnectedServicesGenerationCurrent
        ? {
            checkConnectedServicesGenerationCurrent:
              params.checkConnectedServicesGenerationCurrent,
          }
        : {}),
    });
    const started = await manager.start({
      sessionId: 'parent_session_1',
      intent: 'delegate',
      backendTarget: {
        kind: 'builtInAgent',
        agentId: TEST_PRIMARY_BACKEND_ID,
      },
      instructions: 'Keep running.',
      permissionMode: 'read_only',
      retentionPolicy: 'ephemeral',
      runClass: 'bounded',
      ioMode: 'request_response',
    });
    const onConnectedServicesRegistration =
      registrationCallbackRef.current;
    if (!onConnectedServicesRegistration) {
      throw new Error('expected connected-services registration callback');
    }
    return {
      manager,
      runId: started.runId,
      onConnectedServicesRegistration,
    };
  }

  it('persists the resolved connected-services binding as the immutable resume selection', async () => {
    const harness = await createRunningHarness();
    const registration = {
      ...CONNECTED_SERVICES_REGISTRATION,
      runKey: harness.runId,
      materializationKey: harness.runId,
    };

    await harness.onConnectedServicesRegistration(registration);

    expect(harness.manager.get(harness.runId)?.launch).toMatchObject({
      connectedServicesSelection: registration.connectedServicesBindings,
      connectedServicesRegistration: registration,
    });
    await harness.manager.dispose();
  });

  it.each([
    ['cannot be asked', async () => { throw new Error('daemon unreachable'); }, { ok: true }],
    ['are current', async () => ({ current: true }), { ok: true }],
    ['are known to have changed', async () => ({ current: false }),
      { ok: false, errorCode: 'execution_run_connected_service_generation_refresh_required' }],
  ] as const)('answers a new message for credentials that %s', async (_case, checkConnectedServicesGenerationCurrent, expected) => {
    const harness = await createRunningHarness({ checkConnectedServicesGenerationCurrent });
    await harness.onConnectedServicesRegistration({ ...CONNECTED_SERVICES_REGISTRATION,
      runKey: harness.runId, materializationKey: harness.runId });
    const authorization = await (harness.manager as unknown as {
      authorizeRunProviderEffect(runId: string): Promise<{ ok: boolean; errorCode?: string }>;
    }).authorizeRunProviderEffect(harness.runId);
    expect(authorization).toMatchObject(expected);
    await harness.manager.dispose();
  });

  it.each(['replacement', 'exit', 'finalization'] as const)(
    'fails connected-services authorization when the exact run has a deferred %s',
    async (transition) => {
      let checkerEntered!: () => void;
      const entered = new Promise<void>((resolve) => {
        checkerEntered = resolve;
      });
      let releaseChecker!: () => void;
      const checkerGate = new Promise<void>((resolve) => {
        releaseChecker = resolve;
      });
      const harness = await createRunningHarness({
        checkConnectedServicesGenerationCurrent: async () => {
          checkerEntered();
          await checkerGate;
          return { current: true };
        },
      });
      const registration = {
        ...CONNECTED_SERVICES_REGISTRATION,
        runKey: harness.runId,
        materializationKey: harness.runId,
      };
      const internals = harness.manager as unknown as {
        runs: Map<string, NonNullable<ReturnType<ExecutionRunManager['get']>>>;
        controllers: Map<string, ExecutionRunController>;
        authorizeRunProviderEffect(
          runId: string,
        ): Promise<{ ok: boolean; errorCode?: string }>;
      };
      const run = internals.runs.get(harness.runId);
      if (!run) throw new Error('expected running execution run');
      const runWithRegistration = {
        ...run,
        launch: {
          ...(run.launch ?? {}),
          connectedServicesRegistration: registration,
        },
      };
      internals.runs.set(harness.runId, runWithRegistration);

      const controller = internals.controllers.get(harness.runId);
      if (!controller) throw new Error('expected active execution run controller');
      const finalization = Promise.withResolvers<void>();
      const authorization = internals.authorizeRunProviderEffect(harness.runId);
      await entered;
      if (transition === 'replacement') {
        internals.runs.set(harness.runId, { ...runWithRegistration });
      } else if (transition === 'exit') {
        internals.runs.delete(harness.runId);
      } else {
        controller.terminalMarkerWritePromise = finalization.promise;
      }
      releaseChecker();

      try {
        await expect(authorization).resolves.toMatchObject({
          ok: false,
          errorCode: transition === 'finalization'
            ? 'execution_run_not_allowed'
            : 'execution_run_connected_service_generation_refresh_required',
        });
      } finally {
        finalization.resolve();
        await harness.manager.dispose();
      }
    },
  );

  it.each(['replacement', 'exit'] as const)(
    'rejects a connected-services registration whose required marker await observes a deferred %s',
    async (transition) => {
      const harness = await createRunningHarness();
      let markerEntered!: () => void;
      const entered = new Promise<void>((resolve) => {
        markerEntered = resolve;
      });
      let releaseMarker!: () => void;
      const markerGate = new Promise<void>((resolve) => {
        releaseMarker = resolve;
      });
      const internals = harness.manager as unknown as {
        runs: Map<string, NonNullable<ReturnType<ExecutionRunManager['get']>>>;
        writeActivityMarker(
          runId: string,
          nowMs: number,
          opts?: Readonly<{ force?: boolean; required?: boolean }>,
        ): Promise<void>;
      };
      internals.writeActivityMarker = vi.fn(async () => {
        markerEntered();
        await markerGate;
      });
      const registration = {
        ...CONNECTED_SERVICES_REGISTRATION,
        runKey: harness.runId,
        materializationKey: harness.runId,
      };

      const registrationWrite =
        harness.onConnectedServicesRegistration(registration);
      await entered;
      const registeredRun = internals.runs.get(harness.runId);
      if (!registeredRun) throw new Error('expected registered execution run');
      if (transition === 'replacement') {
        internals.runs.set(harness.runId, { ...registeredRun });
      } else {
        internals.runs.delete(harness.runId);
      }
      releaseMarker();

      await expect(registrationWrite).rejects.toThrow(
        'registration is no longer current',
      );
      if (transition === 'replacement') {
        expect(internals.runs.get(harness.runId)).not.toBe(registeredRun);
      } else {
        expect(internals.runs.has(harness.runId)).toBe(false);
      }
      await harness.manager.dispose();
    },
  );
});
