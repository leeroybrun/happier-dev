import { installationRecipientFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { createProcessOwnershipReadFixture } from '@/daemon/processes/ownership/processOwnershipFixture.testkit';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { reconnectCliActionAutomationsV1 } from '@/api/actionAutomations';
import { ActionAutomationIndexV1Schema, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, AUTOMATION_SESSION_SEND_SELECTION_HTTP_PATH_V1 } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { createProviderAccountUsageStore } from '@/daemon/connectedServices/accountUsage/store';
import { access, mkdtemp, rm, readFile, chmod, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import axios from 'axios';
import { acquireRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { dirname, join } from 'node:path';
import { resolveAgentCliManagedCommandPathForRuntime } from '@happier-dev/cli-common/agents';
import { AcpCatalogRecordV1Schema, type AcpCatalogRecordV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { createAgentInstallJobOwner } from '@/capabilities/installJobs/agentInstallJobOwner';
import { registerMachineAgentInstallJobRpcHandlers } from '@/api/machine/rpcHandlers.agentInstallJobs';
import { DaemonAgentInstallStartResponseSchema } from '@happier-dev/protocol/daemon/agent-install-jobs';
import { CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { getAcpNpmRuntimeSpec } from '@/agent/acp/catalog/configured/resolveAcpLaunch';
import { resolveAccountConfiguredAcpLaunch } from '@/agent/runtime/registry/engineRegistry/accountConfiguredAcp';
import fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { enableExternalActionHttpBody } from '../../../../server/sources/app/api/utils/externalActionHttpBody';
import tweetnacl from 'tweetnacl';
import { beforeEach, afterAll, afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import type { SocketRpcMachineAdmissionContextV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { SessionCreationCorrespondenceV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { SessionMetadataInactiveModelIntentOwnerPatchV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { SessionForkRpcParamsSchema } from '@happier-dev/protocol/sessions/fork';
import { SessionContinueWithReplayRpcParamsSchema } from '@happier-dev/protocol/sessions/continueWithReplay';
import { createContinueWithReplayLifecycleActionHandler } from '@/session/actions/lifecycle/createContinueWithReplayLifecycleActionHandler';
import { createMachineSessionStopLifecycleActionExecutor } from '@/session/actions/lifecycle/createStopSessionLifecycleActionExecutor';
import { loadSessionHandoffRemoteMetadata, registerMachineSessionHandoffRpcHandlers } from '@/api/machine/sessionHandoff/handlers';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { createEncryptedRpcTestClient } from '@/rpc/handlers/encryptedRpc.testkit';
import { registerExecutionRunRpcHandlers } from '@/rpc/handlers/executionRuns/registerExecutionRunRpcHandlers';
import { buildExecutionRunProfileCatalog } from '@/agent/executionRuns/profiles/intentRegistry';
import { createTestExecutionRunHostRuntime } from '@/agent/runtime/bridges/executionRun/testkit';
import * as daemonControlHttp from '@/daemon/controlHttp';
import { EXECUTION_RUN_ADMISSION_PATH } from '@/daemon/lifecycle/admissionDrain';
import { resolveReviewScmScope } from '@/agent/reviews/scope/resolve';
import { createScmBackendRegistry } from '@/scm/registry';
import { prepareActiveAccountRoleOverrides } from '@/settings/prompts/hydratePromptLibraryCatalog';
import { readAdmittedRoleOverrides } from '@/daemon/agentRuntime/readAdmittedRoleOverrides';
import { getAgentStaticModels } from '@happier-dev/agents';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryCatalogKeyV1Schema, sealPromptLibraryContentV1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent } from '@/api/machine/machineRpcAuthorization';
import { PRIVATE_SPAWN_SESSION_RPC_METHODS } from '@/rpc/handlers/spawnSessionOptionsContract';
import type { RpcHandler } from '@/api/rpc/types';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { createDeferred } from '@/testkit/async/deferred';
import { captureRequesterCurrentnessRefusal } from './requesterCurrentness';
import { readOrCreateInstallationXWingSeed } from '@/daemon/identity/store';
import { createRetainedArmedWorkflowFixture } from '@/daemon/workflows/retainedArmedWorkflow.testkit';
import { installAxiosFastifyAdapter } from '@/testkit/http/axiosAdapter';
import { artifactKindListResponse } from '@/testkit/http/artifactHome';
import { createAccountEncryptionCurrentnessRequestFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createSavedSecretMaterializerFromSnapshotV1 } from '@/settings/secrets/savedSecretCatalog';
import { acquireSavedSecretMaterializerForOperation } from '@/settings/secrets/savedSecretCatalogRead';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { loadInstalledPlugins } from '@/plugins/discovery/load/installed';
import { formatSavedSecretCatalogReferenceV1 } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { configuration, reloadConfiguration } from '@/configuration';
import { normalizeServerHttpBaseUrl, publishServerHttpRuntimeOrigin, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { probeAlreadyRunningExistingSessionServiceability } from '@/daemon/startup/pendingQueueNudge';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import { createSnapshotActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { createActionExecutor, computeExternalActionRequestEnvelopeDigestV1, SessionPendingEnqueueByMachineRequestV1Schema, type ExternalActionExecutionAuthorizationV1,
  deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol';
import { sealExternalActionRequestV2, openExternalActionResponseV2 } from '@happier-dev/protocol/actions';
import { encryptSessionPayload, decryptSessionPayload } from '@/session/transport/encryption/sessionEncryptionContext';
import { executeExternalAction } from '../externalActions/executeExternalAction';
import { createDaemonExternalActionTargetResolver } from '../externalActions/daemonExternalActionTargetResolver';
import { prepareRequesterAccountActionContext } from './requesterAccountActionProjection';
import { createRequesterSessionRuntimeContext } from './createRequesterSessionRuntimeContext';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { createRequesterSessionControlRuntimeFixture } from '../testkit/requesterSessionControlRuntimeFixture';
import type { TrackedSession } from '../types';
import { createSessionLifecycleRpcActionExecutor } from '@/rpc/handlers/sessionLifecycleActionExecutor';
import * as sessionLifecycleRpc from '@/rpc/handlers/sessionLifecycle';
import { sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1, sealExternalActionRequesterAccountContextV1, sealSessionRequesterBootstrapRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createForkSessionLifecycleActionHandler } from '@/session/actions/lifecycle/createForkSessionLifecycleActionHandler';
import { getSessionHostBridge } from '@/agent/runtime/bridges/session/SessionHostBridge';
import { createAdmittedPluginRuntimeFixture, createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { createMachineSessionSpawnRpcHandler } from '@/session/actions/sessionLifecycleActions';
import { prepareDaemonConnectedServices } from '@/daemon/spawn/prepareDaemonConnectedServices';
import { prepareDaemonSpawnChildEnvironment } from '@/daemon/spawn/prepareDaemonSpawnChildEnvironment';
import { resolveSpawnBackendIdentity } from '@/daemon/spawn/resolveSpawnBackendIdentity';
import { createProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { ApiClient } from '@/api/api';
import { execFile, spawn } from 'node:child_process';
import { createOnChildExited } from '../sessions/onChildExited';
import { subscribeManagedSessionDirectoryRemoval } from '../sessions/subscribeManagedSessionDirectoryRemoval';
import { gitTurnIdentityFile, writeGitTurnIdentity } from '@/scm/gitTurnIdentity';
import { createManagedSessionDirectories } from '@/session/creation/managedSessionDirectories';
import { promisify } from 'node:util';
import { buildScopedProcessEnv } from '@/utils/processEnv/buildScopedProcessEnv';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { SPAWN_SESSION_ERROR_CODES } from '@/session/shared/spawnSessionContract';
import { bindRequesterSessionCredentialScope, decodeStoredCredentials, encodeRequesterCredentials, encodeStoredCredentials, sameStoredCredentials, type AccountEncryptionCredentials, type Credentials } from '@/persistence';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { installOwnAccountSignIn } from '@/testkit/auth/ownAccountSignIn';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { createTrackedSessionHandoffCoordinator } from '@/daemon/actionOperations/createTrackedSessionHandoffCoordinator';
import { createWorkspaceSyncHandoffAdapter } from '@/workspaces/sync/workspaceSyncHandoffAdapter';
import { WorkspaceSyncController } from '@/workspaces/sync/workspaceSyncController';
import { createWorkspaceSyncMutagenAdapter } from '@/workspaces/sync/workspaceSyncMutagenAdapter';
import { createWorkspaceRootOwnershipManager } from '@/workspaces/sync/workspaceSyncRootOwnership';
import { readPrivateOwnerFile, replacePrivateBearerFile, writePrivateOwnerFile } from '../privateBearerFile';
import { deriveSettingsSecretsKeyForCredentials, deriveSettingsSecretsReadKeysForCredentials } from '@/settings/secrets/settingsSecretsKey';
import { encryptSecretStringV1, decryptSecretStringWithKeysV1 } from '@happier-dev/protocol/crypto/settingsSecretStringsV1';
import { applyAccountSettingsSavedSecretMutation } from '@happier-dev/protocol/account/settings/savedSecretMutationOwner';
import { sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { createSpawnNewSessionLifecycleActionHandler } from '@/session/actions/lifecycle/createSpawnNewSessionLifecycleActionHandler';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { listHappierProcessRoots } from '../processes/roots/listHappierProcessRoots';
import { resolveProcessOwnership } from '../processes/ownership/resolveProcessOwnership';
import { resolveProcessOwnerRequester } from '../processes/ownership/resolveProcessOwnerRequester';
import { projectMachineProcesses } from '../processes/view/projectMachineProcesses';
import * as requesterCredentialOwner from './requesterSessionCredentials';
import { releaseUnretainedRequesterSessionRuntimeContext } from './requesterSessionRuntimeContextLifetime';
import { createSessionHandoffSourceExportStore } from '@/session/handoff/state/sessionHandoffSourceExportStore';
import { projectRunnerDaemonPluginServicesFailure } from '../agentRuntime/runnerDaemonPluginServicesHost';
import { AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { registerExternalActionRpcHandler } from '@/rpc/handlers/externalAction';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, ExternalActionExecutionAuthorizationV1Schema,
  EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
  EXTERNAL_ACTION_EFFECT_ACTION_HEADER, EXTERNAL_ACTION_RESOLVED_TARGET_HEADER,
  ExternalActionDaemonDispatchRequestSchema, parseExternalActionDaemonDispatchResult } from '@happier-dev/protocol/actions/externalActionApi';
import { ACTION_API_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { prepareInstalledRequesterAccountActionContext } from './requesterAccountActionProjection';
import * as installationStore from '@/daemon/identity/store';
import { decodeExternalActionResolvedTargetV1, encodeExternalActionResolvedTargetV1, verifyExternalActionMachineRequestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { resolveSessionRunnerFailureExitCode } from '@/cli/resolveSessionRunnerFailureExitCode';
import { admitRequesterSessionBootstrap, prepareRequesterSessionBootstrap, createRequesterSessionCredentialCustody, resolveRequesterSessionBootstrap, verifyRequesterSessionCredentialBinding, verifyRequesterSessionMachineAdmissionCurrent, resolveRequesterSessionCredentials, readRequesterSessionCredentialsForChild, listRequesterSessionCredentialBindings, requesterSessionCredentialPath, REQUESTER_SESSION_ID_ENV, type RequesterSessionMachineAdmissionBoundary } from "./requesterSessionCredentials";

import { prepareWorkflowSessionRequester } from '@/daemon/workflows/workflowSessionStartup';
import { createWorkflowRunMachineTransport } from '@/daemon/workflows/workflowMachineTransport';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { registerActionOperationRpcHandlers } from '@/daemon/actionOperations/actionOperationRpcHandlers';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { logger } from '@/ui/logger';
import { withWebLatencyTrace } from '../externalActions/webLatencyTrace';
import { observeConnectedServiceMaterializationPhase } from '../connectedServices/materialize/materializationPhase';
import { legacyPidSessionTrackingKey, type SessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { CustodySchema } from './requesterSessionCustody';
import type { AdmittedRequesterSessionBootstrap } from './requesterSessionCredentials';
import { ProtectedSessionRunSettingsSchema, projectProtectedSessionRunSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { ACTIONS_SETTINGS_DEFAULTS_MIGRATION_V1, ActionsSettingsV1Schema, isActionEnabledByActionsSettings } from '@happier-dev/protocol/actions/actionSettings';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { ManagedWorkspaceRefV2WriteSchema } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { resolveConnectedServicesMaterializationBaseDir } from '../connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { normalizeMaterializationKeyForPath } from '../connectedServices/materialize/normalizeMaterializationKeyForPath';
import { createOtherComputerSignInToken } from '@/testkit/http/otherComputerSignIn';
import { resolveRequesterSessionRuntimeDirectories } from './requesterSessionRuntimeDirectories';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

const socketBoundary = vi.hoisted(() => ({ connect: undefined as
  ((auth: unknown) => ReturnType<typeof createApiSessionSocketStub>) | undefined }));
// Tests substitute only the Home socket boundary. Most do not start a Session publisher.
vi.mock('socket.io-client', () => ({ io: (_url: string, options: { auth?: unknown }) => {
  if (!socketBoundary.connect) throw new Error('Runner socket unavailable');
  return socketBoundary.connect(options.auth);
} }));
// Substitute native execution only. No configured provider is contacted.
const reviewerInputs = vi.hoisted(() => [] as string[]);
vi.mock('@/agent/runtime/bridges/executionRun/createExecutionRunBridgeRuntime', () => ({
  createExecutionRunBridgeRuntime: () => createTestExecutionRunHostRuntime({
    onProvisionRuntime: opts => { reviewerInputs.push(JSON.stringify(opts)); },
    onSendPrompt: (_runtimeId, prompt) => { reviewerInputs.push(prompt); },
  }),
}));

const attribution = { serverId: 'bob-home', accountId: 'bob', machineId: 'machine', installationId: 'installation' };
// Home HTTP is the authentication boundary; real requester owners inspect the subject.
const credentials = { token: createOtherComputerSignInToken('bob', attribution.machineId), encryption: null } as const;
const origin = 'http://requester-home.test';
let app: FastifyInstance | undefined;
let restore: (() => void) | undefined;
let directory: string | undefined;
let runtimeFixture: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
let sessionControlFixture: Awaited<ReturnType<typeof createRequesterSessionControlRuntimeFixture>> | undefined;

it.each(['alice', 'bob'])('keeps Workflow startup operation reads and recovery cancellation in requester custody (custodian=%s)', async custodianAccountId => {
  const host = await home({ custodianAccountId });
  const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution,
    boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_workflow_home' },
    verifyMachineAdmissionCurrent: async () => true });
  expect(prepared).not.toBeNull();
  if (!prepared) throw new Error('Requester fixture was not admitted');
  const operations = createHostActionOperationRuntime({ machineId: attribution.machineId,
    custodyBinding: { serverId: attribution.serverId, installationId: attribution.installationId },
    resolveAccountId: async () => custodianAccountId, supportsCoreCancellation: () => true,
    generateOperationId: () => 'workflow-startup-operation' });
  const receiver = new RpcHandlerManager({ scopePrefix: attribution.machineId, encryptionMode: 'plain', logger: () => {} });
  registerActionOperationRpcHandlers(receiver, operations.handlers);
  const runId = 'admitted-workflow-run';
  const bindTransport = (withRequester = true) => createWorkflowRunMachineTransport({ runId, credentials,
    ...(withRequester ? { requesterWorkAttributionV1: attribution } : {}),
    boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_workflow_home' },
    isCurrent: async () => true,
    transport: { machineId: attribution.machineId, invoke: (method, input, options) => receiver.invokeLocal(method, input, options) } });
  let transport = bindTransport();
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  let finish!: () => void;
  const nativeCompletion = new Promise<void>(resolve => { finish = resolve; });
  const execution = operations.observeExecution({ actionId: 'session.spawn_new', actionRequestId: 'workflow:birth',
    input: { creationKey: 'workflow:birth', directory: { kind: 'path', path: '/workspace' }, observeSessionCommit: true,
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      executionTarget: { serverId: attribution.serverId, machineId: attribution.machineId } },
    rpcContext: { requesterSessionBootstrap: prepared.admitted },
    // Native Session process completion is the external boundary; the operation owner/store remain real.
    execute: async operation => { started(); operation.signal.addEventListener('abort', finish, { once: true });
      await nativeCompletion;
      return operation.signal.aborted ? { ok: false, errorCode: 'cancelled', error: 'cancelled' }
        : { ok: true, result: { type: 'success', sessionId: 'workflow-child' } }; } });
  try {
    await ready;
    const request = { operationId: 'workflow-startup-operation' };
    const expected = { kind: 'found', operation: { operationId: request.operationId, state: 'running',
      scope: { accountId: attribution.accountId, machineId: attribution.machineId } } };
    // Production's startup observer and retained-operation recovery supply no local Action context.
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request)).toMatchObject(expected);
    if (custodianAccountId === attribution.accountId) {
      const ordinaryOwner = bindTransport(false);
      try { expect(await ordinaryOwner.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request)).toMatchObject(expected); }
      finally { await ordinaryOwner.dispose(); }
    }
    for (const localActionContext of [
      { executionRunWorkflowRunId: 'another-run', requesterWorkAttributionV1: attribution },
      { requesterWorkAttributionV1: attribution },
      { executionRunWorkflowRunId: runId, requesterWorkAttributionV1: { ...attribution, accountId: 'unrelated-account' } },
    ]) expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request, { localActionContext }))
      .toMatchObject({ ok: false, errorCode: 'project_requester_credentials_unavailable' });
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request,
      { executionRunWorkflowRunId: 'another-run' }))
      .toMatchObject({ ok: false, errorCode: 'project_requester_credentials_unavailable' });
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request,
      { executionRunWorkflowRunId: 'another-run', localActionContext: {
        executionRunWorkflowRunId: runId, requesterWorkAttributionV1: attribution,
      } }))
      .toMatchObject({ ok: false, errorCode: 'project_requester_credentials_unavailable' });
    await transport.dispose();
    transport = bindTransport();
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request)).toMatchObject(expected);
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V1.cancel, request)).toMatchObject({ kind: 'requested' });
    await execution;
    expect(await transport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request))
      .toMatchObject({ kind: 'found', operation: { state: 'cancelled', scope: { accountId: attribution.accountId } } });
    if (custodianAccountId !== attribution.accountId) expect(await operations.handlers.getV2(request)).toEqual({ kind: 'not_found' });
  } finally {
    finish(); await execution; await transport.dispose(); await prepared.cleanupOnFailure();
  }
});

it('retains and retires sealed Workflow trigger custody for Machine Use without spawning a Session', async () => {
  const host = await home();
  const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
    serverHttpBaseUrl: origin, boundary: host.boundary });
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
      resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation',
      verifyMachineAdmission: current }) });
  const launched: unknown[] = [];
  sessionLifecycleRpc.registerSessionSpawnNewRpcHandlers({ rpcHandlerManager: rpc,
    requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_workflow_home',
      readInstallation: async () => ({ machineId: 'machine', identity: { installationId: 'installation',
        version: 1, createdAt: 1, publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url'),
        privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') } }),
      spawnLifecycleHandler: async input => { launched.push(input); return { type: 'success', sessionId: 'unexpected' }; } },
  });
  const { acquireWorkflowRequesterCredentials } = await import('../workflows/requesterCustody');
  const request = (operation: 'retain' | 'retire') => ({ kind: 'requester_session_bootstrap_v1' as const, scope: 'workflow_trigger' as const,
    input: { executionTarget: { serverId: attribution.serverId, machineId: 'machine' }, scopeId: 'schedule', operation },
    requesterBootstrap: { v: 1 as const, disposition: 'ordinary_requester' as const, credentials: { token: credentials.token } } });
  const seal = (operation: 'retain' | 'retire') => sealSessionRequesterBootstrapRpcRequestV1({ request: request(operation),
    installationId: 'installation', installationPublicKey: host.keyPair.publicKey, randomBytes: tweetnacl.randomBytes });
  const options = { rpcContext: { callerAuthority: 'present_user' as const,
    machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
    installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const }, verifyMachineAdmissionCurrent: async () => true } };
  const method = RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY;
  expect(await rpc.invokeLocal(method, request('retain'), options)).toMatchObject({ ok: false });
  expect(await rpc.invokeLocal(method, seal('retain'), { rpcContext: { ...options.rpcContext, callerAuthority: 'account_automation' } }))
    .toMatchObject({ ok: false });
  expect(await rpc.invokeLocal(method, seal('retain'), options)).toEqual({ ok: true });
  expect(launched).toEqual([]);
  const binding = { scopeId: 'schedule', happyHomeDir: directory!, serverId: attribution.serverId,
    machineId: 'machine', installationId: 'installation', serverHttpBaseUrl: origin };
  const retained = await acquireWorkflowRequesterCredentials(binding);
  expect(retained?.attribution.accountId).toBe('bob');
  await retained?.release();
  expect(await rpc.invokeLocal(method, seal('retire'), options)).toEqual({ ok: true });
  expect(await acquireWorkflowRequesterCredentials(binding)).toBeNull();
  // An encrypted guest's schedule brings its Workflow in the same sealed request.
  const nightly = request('retain');
  const installation = { installationId: 'installation', publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url') };
  await writeFile(configuration.installationIdentityFile, JSON.stringify({ ...installation, version: 1, createdAt: 1,
    privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') }), { mode: 0o600 });
  const { armedWorkflow } = await createRetainedArmedWorkflowFixture({ homeId: 'srv_workflow_home', accountId: 'bob',
    automationId: 'automation', triggerId: 'nightly', machineId: 'machine', installationId: 'installation' },
  await readOrCreateInstallationXWingSeed(installation));
  const sealed = sealSessionRequesterBootstrapRpcRequestV1({ request: { ...nightly, armedWorkflow,
    input: { ...nightly.input, scopeId: 'nightly', automationId: 'automation' } },
  installationId: 'installation', installationPublicKey: host.keyPair.publicKey, randomBytes: tweetnacl.randomBytes });
  expect(await rpc.invokeLocal(method, sealed, options)).toEqual({ ok: true });
  const withWorkflow = await acquireWorkflowRequesterCredentials({ ...binding, scopeId: 'nightly' });
  expect(withWorkflow).toMatchObject({ armedWorkflow: { triggerId: 'nightly', sealedStart: armedWorkflow } });
  await withWorkflow?.release();
  // Their next save decides alone: an Account that is plain by now sends no Workflow, and the old copy goes.
  const savedAgain = sealSessionRequesterBootstrapRpcRequestV1({ request: { ...nightly,
    input: { ...nightly.input, scopeId: 'nightly', automationId: 'automation' } },
  installationId: 'installation', installationPublicKey: host.keyPair.publicKey, randomBytes: tweetnacl.randomBytes });
  expect(await rpc.invokeLocal(method, savedAgain, options)).toEqual({ ok: true });
  const withoutWorkflow = await acquireWorkflowRequesterCredentials({ ...binding, scopeId: 'nightly' });
  expect(withoutWorkflow?.attribution.accountId).toBe('bob');
  expect(withoutWorkflow).not.toHaveProperty('armedWorkflow');
  await withoutWorkflow?.release();
});

it('finishes a guest schedule save when Home refuses the custody read', async () => {
  const host = await home({ encryptionSecret: new Uint8Array(32).fill(27) });
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {} });
  sessionLifecycleRpc.registerSessionSpawnNewRpcHandlers({ rpcHandlerManager: rpc,
    requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_workflow_home',
      readInstallation: async () => ({ machineId: attribution.machineId, identity: { installationId: attribution.installationId,
        version: 1, createdAt: 1, publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url'),
        privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') } }),
      spawnLifecycleHandler: async () => { throw new Error('Keeping custody does not start a Session'); } },
  });
  const controller = new AbortController();
  const request = (operation: 'retain' | 'retire') => sealSessionRequesterBootstrapRpcRequestV1({
    request: { kind: 'requester_session_bootstrap_v1', scope: 'workflow_trigger',
      input: { executionTarget: { serverId: attribution.serverId, machineId: attribution.machineId }, scopeId: 'schedule', operation },
      requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: { token: credentials.token } } },
    installationId: attribution.installationId, installationPublicKey: host.keyPair.publicKey, randomBytes: tweetnacl.randomBytes,
  });
  const save = (operation: 'retain' | 'retire') => rpc.invokeLocal(RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY, request(operation),
    { signal: controller.signal, rpcContext: { callerAuthority: 'present_user',
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: attribution.machineId,
        installationId: attribution.installationId, role: 'use', encryptionMode: 'plain' },
      verifyMachineAdmissionCurrent: async () => true } });
  expect(await save('retain')).toEqual({ ok: true });
  expect(await save('retire')).toEqual({ ok: true });
  host.setUnavailablePath('/v1/account/encryption/currentness');
  let outcome: unknown;
  const saving = save('retain').then(result => { outcome = result; });
  try {
    await vi.waitFor(() => expect(outcome).toMatchObject({ ok: false, errorCode: 'project_requester_home_unavailable' }));
  } finally { controller.abort(); await saving; }
});
afterAll(async () => { await runtimeFixture?.dispose(); runtimeFixture = undefined; });
afterEach(async () => {
  await sessionControlFixture?.dispose(); sessionControlFixture = undefined;
  restore?.(); restore = undefined;
  await app?.close(); app = undefined;
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
  vi.unstubAllEnvs();
});

it.each([
  ['workflow', 'owner'], ['workflow', 'member'], ['workflow', 'misbound'], ['workflow', 'missing-home'],
  ['direct', 'owner'], ['direct', 'member'],
] as const)('admits %s owner MCP with retained Home custody (%s)', async (ingress, caller) => {
  const custodianAccountId = caller === 'member' ? 'alice' : 'bob';
  const host = await home({ custodianAccountId });
  const birth = { ...attribution, serverId: configuration.activeServerId };
  const homeServerIdentityId = 'srv_workflow_home';
  let currentHome: string | null = caller === 'missing-home' ? null : homeServerIdentityId;
  const { adoptServerProfileHomeConnectionDescriptor } = await import('@/server/serverProfiles');
  const { readMcpExecutionSource, assertMcpStdioExecutionSupported } = await import('@/mcp/runtime/mcpExecutionSource');
  await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: birth.serverId, createIfMissing: true,
    observation: 'exact', descriptor: { v: 1, homeServerIdentityId, canonicalServerUrl: 'https://workflow-home.example.test',
      revision: 1, endpoints: [{ kind: 'https', url: 'https://workflow-home.example.test' }] } });
  const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution: birth, sessionId: 'session',
    serverHttpBaseUrl: origin, boundary: host.boundary });
  const boundary = { serverId: birth.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
    getObservedServerIdentityId: () => currentHome };
  const beforePreparation = host.requests.length;
  // Direct receivers must not need Workflow's adapter to retain the receiving
  // Home when their already-admitted profile supplies its exact identity.
  const requester = { credentials, attribution: birth,
    machineAdmission: { actorAccountId: birth.accountId, custodianAccountId }, verifyMachineAdmissionCurrent: current };
  const prepared = ingress === 'workflow' ? await prepareWorkflowSessionRequester({ ...requester, boundary })
    : await prepareRequesterSessionBootstrap({ ...requester, ownRequestEvidence: { kind: 'admitted' },
      boundary: ingress === 'direct' ? { serverId: boundary.serverId,
        serverHttpBaseUrl: boundary.serverHttpBaseUrl, happyHomeDir: boundary.happyHomeDir } : boundary });
  if (caller === 'missing-home') {
    expect(prepared).toBeNull();
    expect(host.requests).toHaveLength(beforePreparation);
    return;
  }
  if (!prepared) throw new Error('Workflow requester preparation failed');
  requesterCredentialOwner.bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: prepared.admitted,
    boundary: { ...host.boundary, getObservedServerIdentityId: boundary.getObservedServerIdentityId } });
  try {
    const custody = await prepared.admitted.bindSession('session', host.correspondence.sessionCreationTag);
    if (!custody) throw new Error('Workflow Session custody failed');
    vi.stubEnv(REQUESTER_SESSION_ID_ENV, 'session');
    const child = await runWithServerHttpBaseUrl(origin, () => readRequesterSessionCredentialsForChild(custody.path));
    if (!child) throw new Error('Workflow child credentials unavailable');
    expect(child.requesterSessionCredentialScope?.requesterSession?.homeServerIdentityId).toBe(homeServerIdentityId);
    // Real requester preparation, protected birth writer and child opener feed
    // the exact MCP consumer. A different Session must not borrow this birth.
    const beforeMcp = host.readReturnedRows().machine;
    const admission = readMcpExecutionSource({ credentials: child, catalogCredentials: child,
      sessionId: caller === 'misbound' ? 'another-session' : 'session', machineId: birth.machineId, serverHttpBaseUrl: origin })
      .then(source => assertMcpStdioExecutionSupported(source, false));
    if (caller === 'owner' || caller === 'member') {
      // Isolation off places the requester's own stdio where its Agent runs:
      // a Use guest is admitted there and stays separated (owner 2026-11-23).
      await expect(admission).resolves.toMatchObject({ kind: 'requester',
        identity: { kind: 'isolated', separationRequired: caller === 'member' }, hostHomeServerIdentityId: homeServerIdentityId });
      if (caller === 'member') {
        const source = await admission;
        for (const isolationEnabled of [true, undefined]) {
          await expect(assertMcpStdioExecutionSupported(source, isolationEnabled)).rejects.toMatchObject({
            code: 'agent_isolation_unavailable', details: { reason: 'agent_launch_kind_unavailable' } });
        }
      } else {
        currentHome = 'srv_replaced_home';
        expect(await prepared.admitted.isCurrent()).toBe(false);
      }
    } else {
      await expect(admission).rejects.toMatchObject({ code: 'agent_isolation_unavailable',
        details: { reason: caller === 'misbound' ? 'session_requester_unavailable' : 'agent_launch_kind_unavailable' } });
    }
    expect(host.readReturnedRows().machine - beforeMcp).toBe(caller === 'misbound' ? 0 : 1);
  } finally { await prepared.cleanupOnFailure(); }
});

it('admits requester MCP through the exact Home of a named profile without its own descriptor', async () => {
  const host = await home({ custodianAccountId: 'bob' });
  const { adoptServerProfileHomeConnectionDescriptor, resolveServerProfileHomeIdentityId,
    setServerProfileEndpointsById } = await import('@/server/serverProfiles');
  const { readMcpExecutionSource, assertMcpStdioExecutionSupported } = await import('@/mcp/runtime/mcpExecutionSource');
  const named = 'stack_fixture__id_isolated';
  const descriptorOwner = 'env_fixture';
  const homeServerIdentityId = 'srv_requester_alias_home';
  const birth = { ...attribution, serverId: named };
  vi.stubEnv('HAPPIER_HOME_DIR', directory!);
  vi.stubEnv('HAPPIER_SERVER_URL', origin);
  vi.stubEnv('HAPPIER_ACTIVE_SERVER_ID', named);
  reloadConfiguration();
  onTestFinished(() => { vi.unstubAllEnvs(); reloadConfiguration(); });
  const canonicalServerUrl = 'https://requester-home.test';
  await setServerProfileEndpointsById({ id: descriptorOwner, serverUrl: canonicalServerUrl, webappUrl: canonicalServerUrl });
  await setServerProfileEndpointsById({ id: named, serverUrl: canonicalServerUrl, localServerUrl: origin,
    webappUrl: canonicalServerUrl });
  const descriptor = { v: 1 as const, homeServerIdentityId, canonicalServerUrl, revision: 1,
    endpoints: [{ kind: 'https' as const, url: canonicalServerUrl }] };
  await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: descriptorOwner, observation: 'exact', descriptor });
  await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: named, observation: 'exact', descriptor });
  expect(await resolveServerProfileHomeIdentityId(descriptorOwner)).toBe(homeServerIdentityId);
  expect(await resolveServerProfileHomeIdentityId(named)).toBeNull();
  const getObservedServerIdentityId = () => homeServerIdentityId;
  const machineBoundary = { ...host.boundary, getObservedServerIdentityId };
  const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution: birth,
    boundary: { serverId: named, serverHttpBaseUrl: origin, happyHomeDir: directory!, getObservedServerIdentityId },
    machineAdmission: { actorAccountId: birth.accountId, custodianAccountId: 'bob' },
    verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({
      credentials, attribution: birth, sessionId: 'session', serverHttpBaseUrl: origin, boundary: machineBoundary,
    }) });
  if (!prepared) throw new Error('Named profile requester preparation failed');
  onTestFinished(() => prepared.cleanupOnFailure());
  requesterCredentialOwner.bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: prepared.admitted,
    boundary: machineBoundary });
  const custody = await prepared.admitted.bindSession('session', host.correspondence.sessionCreationTag);
  if (!custody) throw new Error('Named profile Session custody failed');
  vi.stubEnv(REQUESTER_SESSION_ID_ENV, 'session');
  const child = await runWithServerHttpBaseUrl(origin, () => readRequesterSessionCredentialsForChild(custody.path));
  if (!child) throw new Error('Named profile child credentials unavailable');

  const fetchHome = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchHome);
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const input = { credentials: child, catalogCredentials: child, sessionId: 'session', machineId: birth.machineId,
    serverHttpBaseUrl: origin };
  const requestsBeforeAdmission = host.requests.length;
  const readAdmittedSessionHome = vi.fn(async () => null);
  await expect(readMcpExecutionSource({ ...input, readAdmittedSessionHome, serverHttpBaseUrl: 'https://other.example.test' }))
    .rejects.toMatchObject({ details: { reason: 'session_requester_unavailable' } });
  expect(readAdmittedSessionHome).not.toHaveBeenCalled();
  await expect(readMcpExecutionSource({ ...input, readAdmittedSessionHome }))
    .rejects.toMatchObject({ details: { reason: 'requester_authority_unavailable' } });
  expect(fetchHome).not.toHaveBeenCalled();

  const facts = { kind: 'session_home' as const, homeServerIdentityId, serverHttpBaseUrl: 'https://requester-home.test' };
  const homeReadEntered = createDeferred();
  const homeReadResult = createDeferred<typeof facts>();
  const pending = readMcpExecutionSource({ ...input, readAdmittedSessionHome: () => {
    homeReadEntered.resolve();
    return homeReadResult.promise;
  } });
  await Promise.race([homeReadEntered.promise, pending.then(() => {
    throw new Error('Requester MCP settled before reading the daemon Home');
  })]);
  expect(fetchHome).not.toHaveBeenCalled();
  expect(host.requests).toHaveLength(requestsBeforeAdmission);
  homeReadResult.resolve(facts);
  await expect(pending.then(source => assertMcpStdioExecutionSupported(source, false)))
    .resolves.toMatchObject({ kind: 'requester', hostHomeServerIdentityId: homeServerIdentityId });
  expect(await resolveServerProfileHomeIdentityId(named)).toBeNull();
  const requestsAfterAdmission = host.requests.length;
  await expect(readMcpExecutionSource({ ...input,
    readAdmittedSessionHome: async () => ({ ...facts, homeServerIdentityId: 'srv_other_home' }) }))
    .rejects.toMatchObject({ code: 'agent_isolation_unavailable', details: { reason: 'session_requester_unavailable' } });
  expect(fetchHome).not.toHaveBeenCalled();
  expect(host.requests).toHaveLength(requestsAfterAdmission);
});

async function home(options: Readonly<{ sessionId?: string; creationMachineId?: string; bot?: boolean; custodianAccountId?: string; requesterReadsOnly?: boolean;
  machineGrantCount?: number; pqEnrollmentAvailable?: boolean; serveSignedSessionOpen?: boolean;
  sessionActive?: boolean; sessionActionCallerId?: string; sessionSeq?: number; encryptionSecret?: Uint8Array; beforeProfileRead?: () => Promise<void>;
  acceptInactiveModelIntent?: (metadata: unknown) => void;
  transcriptStoredContentUnavailable?: boolean;
  beforeMachineAccessRead?: () => Promise<void>; beforeSettingsRead?: () => Promise<void>; accountSettingsCiphertext?: string; accountSettings?: Readonly<Record<string, unknown>>; contentKeyFingerprint?: string; rotatedContentKeyFingerprint?: string;
  serveEncryptedReviewRole?: Readonly<{ contentRoot: Uint8Array; instructions: string }> }> = {}) {
  const sessionId = options.sessionId ?? 'session';
  const custodianAccountId = options.custodianAccountId ?? 'alice';
  directory = await mkdtemp(join(tmpdir(), 'requester-custody-'));
  app = fastify();
  // The Home frames signed reads as a POST body (97b90c85251; plain http Homes too since ff895781dbd), so every fixture Home unframes them.
  enableExternalActionHttpBody(app.withTypeProvider());
  const keyPair = tweetnacl.sign.keyPair();
  let installationId = 'installation';
  let accountId = 'bob';
  let access = true;
  let signedAdmissionAvailable = true;
  let accountMode: 'plain' | 'e2ee' = options.encryptionSecret ? 'e2ee' : 'plain';
  let sessionRole: 'owner' | 'view' = 'owner';
  let sessionDeleted = false;
  let loseDuringVerification = false;
  let revokedBearer: string | undefined;
  let unavailablePath: string | null = null;
  let acpCatalog: AcpCatalogRecordV1 = { v: 1, definitions: [] };
  let settingsAvailable = true;
  let machineRowsReturned = 0;
  let grantRowsReturned = 0;
  let machineRole: 'manage' | 'use' = options.machineGrantCount ? 'manage' : 'use';
  const requests: Array<{ path: string; url: string; bearer: string | undefined; purpose: string | string[] | undefined; sessionActionAuthorized?: true }> = [];
  const pendingInputs: unknown[] = [];
  let sessionActionAuthorization: ExternalActionExecutionAuthorizationV1 | undefined;
  const hasSignedSessionActionAuthority = (request: FastifyRequest) => {
    const root = sessionActionAuthorization;
    const signature = request.headers[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER.toLowerCase()];
    const encodedTarget = request.headers[EXTERNAL_ACTION_RESOLVED_TARGET_HEADER.toLowerCase()];
    const target = typeof encodedTarget === 'string' ? decodeExternalActionResolvedTargetV1(encodedTarget) : null;
    // Root verification signs the original Machine target; Session HTTP reads
    // use the separately projected Session target under that same signed root.
    const targetMatches = target?.kind === 'session' && target.sessionId === sessionId
      || request.method === 'POST' && request.url === '/v1/actions/session.open/execution-authorization/verify'
        && root?.binding.target.kind === 'machine' && target?.kind === 'machine'
        && target.machineId === root.binding.target.machineId;
    return access && root?.binding.accountId === accountId
      && (root.binding.target.kind === 'session' && root.binding.target.sessionId === sessionId
        || root.binding.actionId === 'session.open' && root.binding.target.kind === 'machine' && root.binding.target.machineId === 'machine')
      && root.binding.machineId === 'machine'
      && root.binding.installationId === installationId
      && request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER.toLowerCase()] === root.token
      && request.headers[EXTERNAL_ACTION_EFFECT_ACTION_HEADER.toLowerCase()] === root.binding.actionId
      && targetMatches && target !== null
      && typeof signature === 'string' && verifyExternalActionMachineRequestV1({ authorizationToken: root.token,
        effectActionId: root.binding.actionId, target, installationId, requestId: root.binding.requestId,
        method: request.method, path: request.url, publicKey: keyPair.publicKey, signature,
        ...(request.body === undefined ? {} : { body: request.body }) });
  };
  app.addHook('preHandler', async (request, reply) => {
    const signed = hasSignedSessionActionAuthority(request);
    // Record and match the route path; reads may add a query such as the profile projection.
    const path = request.url.split('?', 1)[0]!;
    requests.push({ path, url: request.url, bearer: request.headers.authorization, purpose: request.headers['x-happier-request-purpose'],
      ...(signed ? { sessionActionAuthorized: true as const } : {}) });
    if (revokedBearer && request.headers.authorization === `Bearer ${revokedBearer}`)
      return reply.code(401).send({ error: 'invalid_token' });
    if (request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER.toLowerCase()] && !signed)
      return reply.code(403).send({ error: 'access_denied' });
    if (path === unavailablePath) return reply.code(503).send({ error: 'home_unavailable' });
  });
  app.get('/v1/account/profile', async () => { await options.beforeProfileRead?.(); return { id: accountId }; });
  app.get('/v1/account/encryption', async () => ({ mode: accountMode, updatedAt: 1 }));
  app.get('/v1/account/encryption/currentness', async () => ({ mode: accountMode, version: 1,
    ...(options.accountSettingsCiphertext ? { settingsVersion: 1, accountScopedWriteV2At: 1 } : {}),
    ...(options.pqEnrollmentAvailable ? { pqEnrollmentAvailable: true } : {}),
    ...(options.rotatedContentKeyFingerprint ? { rotatedContentKeyFingerprint: options.rotatedContentKeyFingerprint } : {}),
    signingKeyFingerprint: null, contentKeyFingerprint: options.contentKeyFingerprint ?? null, updatedAt: 1 }));
  if (options.sessionActionCallerId) app.get('/v1/artifacts', async (request, reply) =>
    request.headers.authorization === `Bearer ${credentials.token}`
      ? artifactKindListResponse([]) : reply.code(403).send({ error: 'access_denied' }));
  app.post('/v1/actions/session.open/execution-authorization/verify', async () => ({ ok: access }));
  app.post('/v1/actions/session.message.send/execution-authorization/verify', async (_request, reply) =>
    access ? { ok: true } : reply.code(403).send({ error: 'access_denied' }));
  if (options.acceptInactiveModelIntent) {
    app.post('/v1/actions/session.model.set/execution-authorization/verify', async (request, reply) =>
      hasSignedSessionActionAuthority(request) ? { ok: true } : reply.code(403).send({ error: 'access_denied' }));
    app.patch(`/v2/sessions/${sessionId}`, async (request, reply) => {
      if (!hasSignedSessionActionAuthority(request)) return reply.code(403).send({ error: 'access_denied' });
      const patch = SessionMetadataInactiveModelIntentOwnerPatchV1Schema.parse(request.body);
      if (patch.ownerMetadata.t !== 'plain') throw new Error('Expected Plain Session model metadata');
      options.acceptInactiveModelIntent?.(patch.ownerMetadata.v);
      return { success: true, metadataLayoutVersion: patch.metadataLayoutVersion,
        sharedMetadata: { version: patch.sharedMetadata.expectedVersion + 1 },
        agentState: { version: patch.agentState.expectedVersion + 1 } };
    });
  }
  if (options.transcriptStoredContentUnavailable) {
    app.post('/v1/actions/session.fork/execution-authorization/verify', async (request, reply) =>
      hasSignedSessionActionAuthority(request) ? { ok: true } : reply.code(403).send({ ok: false }));
  }
  app.post(`/v2/sessions/${sessionId}/pending`, async request => {
    pendingInputs.push(request.body);
    return { didWrite: true, terminal: false };
  });
  app.get('/v2/account/settings', async (_request, reply) => { await options.beforeSettingsRead?.(); return settingsAvailable
    ? options.accountSettingsCiphertext ? { content: { t: 'encrypted', c: options.accountSettingsCiphertext }, version: 1 }
      : accountMode === 'plain' ? { content: { t: 'plain', v: options.accountSettings ?? {} }, version: 1 } : { content: null, version: 0 }
    : reply.code(500).send({ error: 'database_unavailable' }); });
  app.get('/v1/account/entity-rows/acp', async () => ({ status: 'present', revision: 1, content: { t: 'plain', v: acpCatalog } }));
  const reviewRole = options.serveEncryptedReviewRole;
  if (reviewRole) app.get(PROMPT_LIBRARY_ROWS_ROUTE_V1, async (request, reply) => {
    if (request.headers.authorization !== `Bearer ${credentials.token}`) return reply.code(403).send();
    return { status: 'listed', rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({
      key, revision: 1, content: sealPromptLibraryContentV1({
        record: key === 'role-overrides' ? { key, value: { v: 1, overrides: { reviewer: {
          roleId: 'reviewer', instructionsOverride: roleInstructionsFromTextV1(reviewRole.instructions),
        } } } } : emptyPromptLibraryRecordV1(key),
        mode: 'e2ee', material: { type: 'contentRoot', contentRoot: reviewRole.contentRoot },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
      }),
    })) };
  });
  app.get('/v1/machines/machine/access', async (_request, reply) => {
    await options.beforeMachineAccessRead?.();
    if (access) grantRowsReturned += options.machineGrantCount ?? 0;
    return access ? {
    machineId: 'machine', custodian: { accountId: custodianAccountId, displayName: 'Custodian' },
    access: { custodian: { accountId: custodianAccountId, displayName: 'Custodian' }, role: machineRole, resourceMode: 'plain', accessState: 'ready',
      effectiveAccessClass: 'full' },
    canManage: machineRole === 'manage', grants: Array.from({ length: options.machineGrantCount ?? 0 }, (_, index) => ({
      machineId: 'machine', principal: { kind: 'account', accountId: `recipient-${index}` }, level: 'view',
      display: { name: `Recipient ${index}` }, readiness: 'ready',
      audience: [{ accountId: `recipient-${index}`, displayName: `Recipient ${index}`, readiness: 'ready', reason: null, canPrepareKeys: false }],
      removal: { losesAccessAccountIds: [`recipient-${index}`] },
    })), ownDirectGrant: true, ownAccessSources: [],
  } : reply.code(403).send({ kind: 'refused', code: 'access_denied' });
  });
  // The publication read exposes the one Machine's access without its grant roster.
  // Currentness inspects authority; the encoded content is not opened.
  const machineRows = Array.from({ length: 128 }, (_, index) => ({
    id: index === 0 ? 'machine' : `unrelated-machine-${index}`, metadata: 'opaque-machine-content', metadataVersion: 1,
    daemonState: null, daemonStateVersion: 0, installationId: 'installation', revokedAt: null, replacedByMachineId: null,
    access: { custodian: { accountId: custodianAccountId, displayName: 'Custodian' }, role: machineRole, resourceMode: 'plain', accessState: 'ready' },
  }));
  app.get('/v1/machines', async () => { machineRowsReturned += machineRows.length; return machineRows; });
  app.get('/v1/machines/machine', async (_request, reply) => {
    await options.beforeMachineAccessRead?.();
    if (access) machineRowsReturned++;
    return access ? { machine: machineRows[0] } : reply.code(404).send({ error: 'machine_unavailable' });
  });
  app.post('/v1/machines/machine/admission/verify', async (request, reply) => {
    // The network adapter is the external Home boundary; the real signer and verifier remain in-process.
    const body = request.body as { context: SocketRpcMachineAdmissionContextV1; method?: string;
      purpose?: { kind: 'requester_session_currentness'; sessionId: string };
      proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    if (!body?.context || !body.method && !body.purpose) throw new Error('Missing fresh C41 request');
    const purpose = body.purpose?.kind === 'requester_session_currentness' && body.purpose.sessionId === sessionId
      && body.method === undefined ? { purpose: body.purpose }
      : body.purpose === undefined && Object.values(PRIVATE_SPAWN_SESSION_RPC_METHODS).some(method => body.method === `machine:${method}`)
        ? { method: body.method! } : null;
    if (!purpose) return reply.code(403).send({ error: 'wrong_currentness_purpose' });
    const valid = verifyMachineInstallationProof({ publicKey: keyPair.publicKey, proof: body.proof,
      payload: { version: 1, accountId: custodianAccountId, machineId: 'machine', installationId: 'installation',
        rpcAdmission: { context: body.context, ...purpose } } });
    expect(body.context.actorAccountId).toBe(accountId);
    if (loseDuringVerification) installationId = 'replacement';
    return valid && access && signedAdmissionAvailable ? { v: 1, ok: true } : reply.code(403).send({ error: 'access_denied' });
  });
  const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag: `create:v1:${'a'.repeat(43)}`,
    recipe: { execution: { machineId: options.creationMachineId ?? 'machine', directory: { kind: 'path', path: '/workspace' } },
      organization: { folderId: null, tagIds: [] }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
      ...(options.bot ? { identity: { bot: { kind: 'bot' }, createdAsBot: true } } : {}),
      configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: null,
      terminal: null, agentSessionStartupInstructionsMarkerV1: null, checkout: null } });
  const modelMetadata = options.acceptInactiveModelIntent ? buildSessionMetadataEnvelopeFields({
    credentials, accountEncryptionMode: 'plain', storedContentMode: 'plain', agentState: null,
    writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }),
    metadata: { machineId: 'machine', path: '/workspace', flavor: 'codex', codexSessionId: 'same-native-session',
      sessionCreationCorrespondenceV1: correspondence },
  }) : undefined;
  app.get(`/v2/sessions/${sessionId}`, async (request, reply) => sessionDeleted
    ? reply.code(404).send({ error: 'Session not found' }) : options.requesterReadsOnly
    && request.headers.authorization !== `Bearer ${credentials.token}`
    && !hasSignedSessionActionAuthority(request)
    ? reply.code(403).send({ error: 'access_denied' }) : ({ session: createSessionRecordFixture({ id: sessionId, seq: options.sessionSeq ?? 0,
    active: options.sessionActive === true, encryptionMode: accountMode, metadata: options.encryptionSecret
      ? encryptSessionPayload({ ctx: { encryptionKey: options.encryptionSecret, encryptionVariant: 'legacy' },
          payload: { machineId: 'machine', path: '/workspace', codexSessionId: 'same-native-session', sessionCreationCorrespondenceV1: correspondence } })
      : JSON.stringify({ machineId: 'machine', path: '/workspace', codexSessionId: 'same-native-session',
      ...(options.bot ? { bot: { kind: 'bot' }, createdAsBot: true } : {}),
      sessionCreationCorrespondenceV1: correspondence }), dataEncryptionKey: null,
    ...(modelMetadata ? { metadataLayoutVersion: modelMetadata.metadataLayoutVersion,
      metadata: modelMetadata.sharedMetadata.ciphertext, ownerMetadata: modelMetadata.ownerMetadata } : {}),
    share: sessionRole === 'owner' ? null : { accessLevel: 'view', canApprovePermissions: false },
  }) }));
  if (options.sessionActionCallerId) {
    app.get(`/v2/sessions/${options.sessionActionCallerId}`, async (request, reply) => options.requesterReadsOnly
      && request.headers.authorization !== `Bearer ${credentials.token}`
      ? reply.code(403).send({ error: 'access_denied' }) : ({ session: createSessionRecordFixture({
        id: options.sessionActionCallerId!, seq: 0, active: true, encryptionMode: accountMode,
        metadata: JSON.stringify({ machineId: 'machine', path: '/workspace', codexSessionId: 'caller-native-session',
          sessionCreationCorrespondenceV1: correspondence }), dataEncryptionKey: null, share: null,
      }) }));
  }
  if (options.transcriptStoredContentUnavailable) {
    app.get(`/v1/sessions/${sessionId}/messages`, async (_request, reply) =>
      reply.code(503).send({ error: 'session_transcript_stored_content_unavailable', message: 'private transcript fixture detail' }));
  }
  app.get(`/v1/access-keys/${sessionId}/machine`, async () => ({ accessKey: { id: 'existing' } }));
  {
    app.get(AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, async (request, reply) =>
      request.headers.authorization === `Bearer ${credentials.token}`
        ? ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] })
        : reply.code(403).send({ error: 'access_denied' }));
  }
  // A protected guest Send asks Home only whether its admission needs a private matcher (cc109480856).
  app.get(AUTOMATION_SESSION_SEND_SELECTION_HTTP_PATH_V1, async () => ({ status: 'ready' }));
  app.post('/v3/automations/runs/workflow-storage', async () => ({ runs: [] }));
  await app.ready();
  restore = installAxiosFastifyAdapter({ app, origin });
  const boundary: RequesterSessionMachineAdmissionBoundary = { machineId: 'machine', daemonToken: 'alice-daemon',
    isHomeCurrent: () => true, readInstallation: () => ({ installationId, privateKey: keyPair.secretKey }) };
  return { boundary, requests, pendingInputs, correspondence, keyPair, setAccess: (value: boolean) => { access = value; },
    setSignedAdmissionAvailable: (value: boolean) => { signedAdmissionAvailable = value; },
    setMachineRole: (value: 'manage' | 'use') => { machineRole = value; for (const row of machineRows) row.access.role = value; },
    readReturnedRows: () => ({ machine: machineRowsReturned, grants: grantRowsReturned }),
    setSessionActionAuthorization: (value: ExternalActionExecutionAuthorizationV1) => { sessionActionAuthorization = value; },
    revokeBearer: (token: string) => { revokedBearer = token; },
    setUnavailablePath: (value: string | null) => { unavailablePath = value; },
    setSettingsAvailable: (value: boolean) => { settingsAvailable = value; },
    setAcpCatalog: (record: AcpCatalogRecordV1) => { acpCatalog = record; },
    setAccountId: (value: string) => { accountId = value; }, setAccountMode: (value: 'plain' | 'e2ee') => { accountMode = value; },
    setSessionRole: (value: 'owner' | 'view') => { sessionRole = value; },
    setSessionDeleted: (value: boolean) => { sessionDeleted = value; },
    replaceDuringVerification: () => { loseDuringVerification = true; } };
}

describe('requester Session lifecycle custody', () => {
  it('refuses Account key material in a bootstrap at the registered Session RPC', async () => {
    const host = await home({ encryptionSecret: new Uint8Array(32).fill(23) });
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'e2ee',
      encryptionKey: new Uint8Array(32).fill(8), encryptionVariant: 'dataKey', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: attribution.machineId,
        resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => attribution.installationId,
        verifyMachineAdmission: async () => true }) });
    sessionLifecycleRpc.registerSessionSpawnNewRpcHandlers({ rpcHandlerManager: rpc,
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_original_home',
        spawnLifecycleHandler: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
          errorMessage: 'Fixture declines launch after requester validation' }) },
    });
    const request = { kind: 'requester_session_bootstrap_v1',
      input: { executionTarget: { serverId: attribution.serverId, machineId: attribution.machineId },
        directory: { kind: 'path', path: directory! },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
      requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: { token: credentials.token } } };
    const invoke = (material: object) => rpc.invokeLocal(RPC_METHODS.SESSION_SPAWN_NEW, {
      ...request, requesterBootstrap: { ...request.requesterBootstrap, credentials: { token: credentials.token, ...material } },
    }, { rpcContext: { machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
      installationId: 'installation', role: 'use', encryptionMode: 'e2ee' }, verifyMachineAdmissionCurrent: async () => true } });
    const key = Buffer.alloc(32, 8).toString('base64');
    await invoke({});
    expect(host.requests.some(({ path }) => path === '/v1/account/profile')).toBe(true);
    for (const material of [{ secret: key }, { encryption: { publicKey: key, machineKey: key } }]) {
      host.requests.length = 0;
      expect({ response: await invoke(material), homeReads: host.requests.map(({ path }) => path) }).toEqual({
        response: { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' }, homeReads: [],
      });
    }
  });

  it.each(['plain', 'e2ee'] as const)('retires %s requester custody only after definite non-admission at Resume', async mode => {
    const secret = new Uint8Array(32).fill(23);
    const host = await home(mode === 'e2ee' ? { encryptionSecret: secret } : {});
    const requesterCredentials = { ...credentials, encryption: mode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials: requesterCredentials,
      homeServerIdentityId: 'srv_original_home',
      machineAdmission: { custodianAccountId: 'alice', role: 'use' } });
    const child = spawn(process.execPath, ['-e', 'process.exitCode = 0'], { stdio: 'ignore' });
    const pid = child.pid;
    if (pid === undefined) throw new Error('Missing requester child fixture');
    await new Promise<void>((resolve, reject) => { child.once('exit', () => resolve()); child.once('error', reject); });
    const exited = createOnChildExited({ trackedSessionsByKey: new Map([[legacyPidSessionTrackingKey(pid), { trackingKey: legacyPidSessionTrackingKey(pid), pid, happySessionId: binding.sessionId,
      startedBy: 'daemon', requesterWorkAttributionV1: attribution } satisfies TrackedSession]]),
      spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: () => null });
    await exited(pid, { reason: 'process-exited', code: 0, signal: null });
    await expect(access(custody.path)).resolves.toBeUndefined();
    const recover = () => requesterCredentialOwner.resolveRequesterSessionBootstrap({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
    const resumed = await recover();
    expect(resumed?.getBoundSessionId()).toBe(binding.sessionId);
    await resumed?.dispose();
    await expect(access(custody.path)).resolves.toBeUndefined();
    host.setAccess(false);
    expect(await recover()).toBeNull();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('retires only the deleted requester Session through the existing deletion subscription', async () => {
    await home();
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'deleted',
      attribution, credentials, machineAdmission: { custodianAccountId: 'alice', role: 'use' } });
    const retained = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'retained', attribution, credentials });
    const workflow = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'deleted',
      attribution, credentials, scope: 'workflow_trigger' });
    for (const sessionId of ['deleted', 'retained']) await writeGitTurnIdentity(sessionId, { person: null }, { isolated: false });
    let deleted: ((change: { sessionId: string }) => void | Promise<void>) | undefined;
    const dispose = await subscribeManagedSessionDirectoryRemoval({
      directories: createManagedSessionDirectories({ activeServerDir: directory! }), token: 'custodian-fixture',
      stopSession: async () => ({ status: 'not_found' }),
      onSessionDeletedChange: listener => { deleted = listener; return () => { deleted = undefined; }; },
      onSessionAccessReset: () => () => {},
      requesterCustody: { happyHomeDir: directory!, serverId: attribution.serverId },
    });
    try {
      if (!deleted) throw new Error('Missing existing deletion subscription');
      await deleted({ sessionId: 'deleted' });
      await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(access(gitTurnIdentityFile('deleted'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(access(gitTurnIdentityFile('retained'))).resolves.toBeUndefined();
      await expect(access(retained.path)).resolves.toBeUndefined();
      await expect(access(workflow.path)).resolves.toBeUndefined();
      await deleted({ sessionId: 'deleted' });
    } finally { dispose(); }
  });
  // A guest's materialized Agent home is kept while its Session exists (resume)
  // and goes with that Session's custody when the Session is deleted.
  async function guestHomes(happyHomeDir: string) {
    const base = resolveConnectedServicesMaterializationBaseDir(happyHomeDir);
    const guestBase = resolveRequesterSessionRuntimeDirectories({ activeServerDir: happyHomeDir,
      connectedServicesMaterializationBaseDir: base, attribution }).connectedServicesMaterializationBaseDir;
    const make = async (root: string, key: string) => {
      const path = join(root, normalizeMaterializationKeyForPath(key));
      await mkdir(join(path, 'codex', 'sessions'), { recursive: true });
      await writeFile(join(path, 'codex', 'session_index.jsonl'), '{}\n');
      return path;
    };
    return { deleted: await make(guestBase, 'csm_1_deleted'), kept: await make(guestBase, 'csm_2_kept'),
      legacy: await make(guestBase, 'csm_3_legacy'), owner: await make(base, 'csm_4_owner') };
  }

  it('retires the bearer and settles the deletion when the deleted guest home cannot be removed', async () => {
    await home();
    const homes = await guestHomes(directory!);
    const locked = join(homes.deleted, 'codex', 'locked');
    await mkdir(locked, { recursive: true });
    await writeFile(join(locked, 'held.txt'), 'held');
    await chmod(locked, 0o555);
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'deleted',
      attribution, credentials, materializationKey: 'csm_1_deleted' });
    const warn = vi.spyOn(logger, 'warn');
    let deleted: ((change: { sessionId: string }) => void | Promise<void>) | undefined;
    const dispose = await subscribeManagedSessionDirectoryRemoval({
      directories: createManagedSessionDirectories({ activeServerDir: directory! }), token: 'custodian-fixture',
      stopSession: async () => ({ status: 'not_found' }),
      onSessionDeletedChange: listener => { deleted = listener; return () => { deleted = undefined; }; },
      onSessionAccessReset: () => () => {},
      requesterCustody: { happyHomeDir: directory!, serverId: attribution.serverId },
    });
    try {
      if (!deleted) throw new Error('Missing existing deletion subscription');
      await expect(deleted({ sessionId: 'deleted' })).resolves.toBeUndefined();
      await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(access(join(locked, 'held.txt'))).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Agent home'), expect.objectContaining({ sessionId: 'deleted' }));
    } finally { dispose(); warn.mockRestore(); await chmod(locked, 0o755); }
  });

  it.each(['identity-root', 'requester-accounts'] as const)('refuses to remove through a symlinked %s when the Session is deleted', async link => {
    await home();
    const outside = await mkdtemp(join(tmpdir(), 'guest-home-outside-'));
    onTestFinished(() => rm(outside, { recursive: true, force: true }));
    await mkdir(join(outside, 'codex'), { recursive: true });
    await writeFile(join(outside, 'codex', 'keep.txt'), 'outside');
    const base = resolveConnectedServicesMaterializationBaseDir(directory!);
    const guestBase = resolveRequesterSessionRuntimeDirectories({ activeServerDir: directory!,
      connectedServicesMaterializationBaseDir: base, attribution }).connectedServicesMaterializationBaseDir;
    const segment = normalizeMaterializationKeyForPath('csm_1_deleted');
    if (link === 'identity-root') {
      await mkdir(guestBase, { recursive: true });
      await symlink(outside, join(guestBase, segment), 'dir');
    } else {
      await mkdir(join(outside, 'account-bob', segment, 'codex'), { recursive: true });
      await writeFile(join(outside, 'account-bob', segment, 'codex', 'keep.txt'), 'outside');
      await mkdir(base, { recursive: true });
      await symlink(outside, join(base, 'requester-accounts'), 'dir');
    }
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'deleted',
      attribution, credentials, materializationKey: 'csm_1_deleted' });
    expect(await requesterCredentialOwner.retireRequesterSessionCredentialCustody(
      { happyHomeDir: directory!, serverId: attribution.serverId, sessionId: 'deleted' }, 'session_deleted')).toBe(true);
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
    const kept = link === 'identity-root' ? join(outside, 'codex', 'keep.txt') : join(outside, 'account-bob', segment, 'codex', 'keep.txt');
    expect(await readFile(kept, 'utf8')).toBe('outside');
  });

  it('removes a deleted guest Session home with its custody and leaves every other home', async () => {
    await home();
    const homes = await guestHomes(directory!);
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'deleted',
      attribution, credentials, materializationKey: 'csm_1_deleted', machineAdmission: { custodianAccountId: 'alice', role: 'use' } });
    expect(JSON.parse(await readFile(custody.path, 'utf8')).materializationKey).toBe('csm_1_deleted');
    const kept = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'kept',
      attribution, credentials, materializationKey: 'csm_2_kept' });
    let deleted: ((change: { sessionId: string }) => void | Promise<void>) | undefined;
    const dispose = await subscribeManagedSessionDirectoryRemoval({
      directories: createManagedSessionDirectories({ activeServerDir: directory! }), token: 'custodian-fixture',
      stopSession: async () => ({ status: 'not_found' }),
      onSessionDeletedChange: listener => { deleted = listener; return () => { deleted = undefined; }; },
      onSessionAccessReset: () => () => {},
      requesterCustody: { happyHomeDir: directory!, serverId: attribution.serverId },
    });
    try {
      if (!deleted) throw new Error('Missing existing deletion subscription');
      await deleted({ sessionId: 'deleted' });
      await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(access(homes.deleted)).rejects.toMatchObject({ code: 'ENOENT' });
      for (const path of [kept.path, homes.kept, homes.legacy, homes.owner]) await expect(access(path)).resolves.toBeUndefined();
      // A replayed deletion fact finds nothing left and still settles.
      await deleted({ sessionId: 'deleted' });
    } finally { dispose(); }
  });

  it.each(['deleted', 'machine-access-lost', 'session-role-withdrawn'] as const)(
    'cold recovery after an unclean stop removes the guest home only when the Session is %s', async cause => {
      const host = await home();
      const homes = await guestHomes(directory!);
      const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
      const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials,
        homeServerIdentityId: 'srv_original_home', materializationKey: 'csm_1_deleted' });
      const recover = () => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ ...binding,
        serverId: attribution.serverId, serverHttpBaseUrl: origin, expectedAttribution: attribution, machineAdmissionBoundary: host.boundary });
      // A stopped Session's home survives its custody being recovered.
      const resumed = await recover();
      expect(resumed?.getBoundSessionId()).toBe(binding.sessionId);
      await resumed?.dispose();
      await expect(access(homes.deleted)).resolves.toBeUndefined();
      if (cause === 'deleted') host.setSessionDeleted(true);
      if (cause === 'machine-access-lost') host.setAccess(false);
      if (cause === 'session-role-withdrawn') host.setSessionRole('view');
      await expect(recover()).resolves.toBeNull();
      await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
      if (cause === 'deleted') await expect(access(homes.deleted)).rejects.toMatchObject({ code: 'ENOENT' });
      else await expect(access(homes.deleted)).resolves.toBeUndefined();
      for (const path of [homes.kept, homes.legacy, homes.owner]) await expect(access(path)).resolves.toBeUndefined();
    });

  it.each(['plain', 'e2ee'] as const)('recovers closed native-target Sync custody without a fabricated host member (%s)', async mode => {
    const secret = new Uint8Array(32).fill(27);
    const host = await home({ sessionId: 'native-sync', ...(mode === 'e2ee' ? { encryptionSecret: secret } : {}) });
    const requesterCredentials = mode === 'e2ee' ? { token: credentials.token, encryption: { type: 'legacy' as const, secret } } : credentials;
    const workspace = ManagedWorkspaceRefV2WriteSchema.parse({ v: 2, kind: 'managed', id: 'native-workspace',
      serverId: 'srv_original_home', managedId: 'managed-target', rootPath: '/guest/repo',
      controller: { machineId: attribution.machineId, installationId: attribution.installationId }, createdAtMs: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'native-sync', attribution, workspace };
    const sourceExecutionIdentity = mode === 'e2ee'
      ? { kind: 'isolated' as const, requester: attribution, separationRequired: true } : undefined;
    const custody = await requesterCredentialOwner.createWorkspaceSyncManagedTargetCredentialCustody({ ...binding,
      credentials: requesterCredentials, homeServerIdentityId: workspace.serverId,
      ...(sourceExecutionIdentity ? { sourceExecutionIdentity } : {}) });
    const stored = JSON.parse(await readFile(custody.path, 'utf8'));
    expect(stored).toMatchObject({ v: 2, scope: 'workspace_sync_relationship', endpointRole: 'managed_target', workspace });
    expect(stored.credentials).toEqual(await encodeRequesterCredentials(requesterCredentials));
    expect(stored.executionIdentity).toBeUndefined();
    expect(stored.machineAdmission).toBeUndefined();
    expect(stored.sourceExecutionIdentity).toEqual(sourceExecutionIdentity);
    // The actual unchanged v1 reader must refuse rather than drop the native locator.
    expect(createStoredReadSchema(CustodySchema).safeParse(stored).success).toBe(false);
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution,
      scope: 'workspace_sync_relationship', endpointRole: 'managed_target' })).toEqual({ status: 'ready', bindings: [{
      sessionId: binding.relationshipId, scope: 'workspace_sync_relationship', endpointRole: 'managed_target', attribution, workspace,
    }] });
    const recovered = await requesterCredentialOwner.resolveWorkspaceSyncManagedTargetCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
    expect(recovered).toEqual({ credentials: decodeStoredCredentials(await encodeRequesterCredentials(requesterCredentials)), workspace,
      ...(sourceExecutionIdentity ? { sourceExecutionIdentity } : {}) });
    expect(host.requests.some(request => request.path.startsWith('/v2/sessions/'))).toBe(false);
    vi.stubEnv(REQUESTER_SESSION_ID_ENV, binding.relationshipId);
    expect(await readRequesterSessionCredentialsForChild(custody.path)).toBeNull();
  });

  it.each(['managed', 'controller', 'installation', 'root', 'home', 'reference', 'account'] as const)('refuses a substituted native-target %s binding without replacing retained custody', async mismatch => {
    const host = await home({ sessionId: 'native-binding' });
    const workspace = ManagedWorkspaceRefV2WriteSchema.parse({ v: 2, kind: 'managed', id: 'native-workspace',
      serverId: 'srv_original_home', managedId: 'managed-target', rootPath: '/guest/repo',
      controller: { machineId: attribution.machineId, installationId: attribution.installationId }, createdAtMs: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'native-binding', attribution, workspace };
    const custody = await requesterCredentialOwner.createWorkspaceSyncManagedTargetCredentialCustody({ ...binding, credentials });
    const substituted = { ...binding,
      ...(mismatch === 'account' ? { attribution: { ...attribution, accountId: 'other-account' } } : {}),
      workspace: { ...workspace,
        ...(mismatch === 'managed' ? { managedId: 'other-target' } : {}),
        ...(mismatch === 'root' ? { rootPath: '/guest/other' } : {}),
        ...(mismatch === 'home' ? { serverId: 'other-home' } : {}),
        ...(mismatch === 'reference' ? { id: 'other-reference' } : {}),
        controller: { ...workspace.controller,
          ...(mismatch === 'controller' ? { machineId: 'other-controller' } : {}),
          ...(mismatch === 'installation' ? { installationId: 'other-installation' } : {}) } } };
    await expect(requesterCredentialOwner.resolveWorkspaceSyncManagedTargetCredentialCustody({ ...substituted,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).resolves.toBeNull();
    await expect(requesterCredentialOwner.createWorkspaceSyncManagedTargetCredentialCustody({ ...substituted, credentials }))
      .rejects.toThrow('requester_session_custody_mismatch');
    expect(JSON.parse(await readFile(custody.path, 'utf8')).workspace).toEqual(workspace);
  });

  it.each(['plain', 'e2ee'] as const)('discovers each custody scope in the current Home store and recovers Sync with its captured identity (%s)', async mode => {
    const secret = new Uint8Array(32).fill(19);
    const host = await home({ sessionId: 'sync-relationship', ...(mode === 'e2ee' ? { encryptionSecret: secret } : {}) });
    const requesterCredentials = mode === 'e2ee' ? { token: credentials.token, encryption: { type: 'legacy' as const, secret } } : credentials;
    const binding = { happyHomeDir: directory!, relationshipId: 'sync-relationship', attribution };
    const executionIdentity = { kind: 'isolated', requester: attribution, separationRequired: true } as const;
    const custody = await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding,
      credentials: requesterCredentials, executionIdentity, homeServerIdentityId: 'srv_original_home' });
    expect(custody.path).toBe(join(directory!, 'requester-session-credentials',
      'home-bob-home', 'relationship-sync-relationship.json'));
    const session = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'session', attribution, credentials });
    await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'schedule', scope: 'workflow_trigger', attribution, credentials });
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution })).toEqual({
      status: 'ready', bindings: [{ sessionId: 'session', attribution }] });
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution, scope: 'workflow_trigger' })).toEqual({
      status: 'ready', bindings: [{ sessionId: 'schedule', scope: 'workflow_trigger', attribution }] });
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution, scope: 'workspace_sync_relationship' })).toEqual({
      status: 'ready', bindings: [{ sessionId: binding.relationshipId, scope: 'workspace_sync_relationship', attribution }] });
    const recovered = await requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
    expect(recovered).toEqual({ credentials: decodeStoredCredentials(await encodeRequesterCredentials(requesterCredentials)), executionIdentity });
    await expect(requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding,
      credentials: requesterCredentials, executionIdentity: { ...executionIdentity, separationRequired: false },
      homeServerIdentityId: 'srv_original_home' })).rejects.toThrow('requester_session_custody_mismatch');
    expect(host.requests.some(request => request.path.startsWith('/v2/sessions/'))).toBe(false);
    expect(host.requests.filter(request => request.path === '/v1/account/profile')).not.toHaveLength(0);
    expect(host.requests.filter(request => request.path === '/v1/account/profile').every(request =>
      request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    vi.stubEnv(REQUESTER_SESSION_ID_ENV, binding.relationshipId);
    expect(await readRequesterSessionCredentialsForChild(custody.path)).toBeNull();
    await custody.cleanup();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(session.path)).resolves.toBeUndefined();
  });

  it.each(['requester', 'machine', 'identity'] as const)('refuses substituted Sync relationship %s custody', async mismatch => {
    const host = await home();
    const binding = { happyHomeDir: directory!, relationshipId: 'sync-relationship', attribution };
    const custody = await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
      executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    if (mismatch === 'requester') host.setAccountId('alice');
    if (mismatch === 'machine') host.setAccess(false);
    if (mismatch === 'identity') {
      const stored = JSON.parse(await readFile(custody.path, 'utf8'));
      stored.executionIdentity.requester.accountId = 'alice';
      await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify(stored) });
    }
    expect(await requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary })).toBeNull();
    if (mismatch !== 'identity') await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['owner', 'manager'] as const)('recovers Sync relationship SOURCE Account custody independently of the target native identity (%s)', async authority => {
    const host = await home({ sessionId: 'source-sync', ...(authority === 'owner'
      ? { custodianAccountId: attribution.accountId } : { machineGrantCount: 1 }) });
    const binding = { happyHomeDir: directory!, relationshipId: 'source-sync', attribution };
    const target = await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
      executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    const source = await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials });
    expect(source.path).not.toBe(target.path);
    const stored = JSON.parse(await readFile(source.path, 'utf8'));
    expect(stored).toMatchObject({ scope: 'workspace_sync_relationship', endpointRole: 'source', attribution });
    expect(stored.executionIdentity).toBeUndefined();
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution,
      scope: 'workspace_sync_relationship', endpointRole: 'source' })).toEqual({ status: 'ready', bindings: [
      { sessionId: binding.relationshipId, scope: 'workspace_sync_relationship', endpointRole: 'source', attribution },
    ] });
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution,
      scope: 'workspace_sync_relationship' })).toEqual({ status: 'ready', bindings: [
      { sessionId: binding.relationshipId, scope: 'workspace_sync_relationship', attribution },
    ] });
    expect(await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toMatchObject({ credentials });
    expect(host.requests.some(request => request.path.startsWith('/v2/sessions/'))).toBe(false);
    host.setAccess(false);
    expect(await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toBeNull();
    await expect(access(source.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(target.path)).resolves.toBeUndefined();
  });

  it.each([
    { computer: 'their own', signedIn: 'bob', keys: true, gainsAccountKey: true },
    { computer: 'another person\'s', signedIn: 'alice', keys: true, gainsAccountKey: false },
    { computer: 'a cloud', signedIn: 'bob', keys: false, gainsAccountKey: false },
  ])('gives a reopened Sync link the Account key only on the person\'s own computer ($computer computer)', async row => {
    const secret = new Uint8Array(32).fill(29);
    const own = row.signedIn === attribution.accountId;
    const host = await home({ sessionId: 'reopened-sync', encryptionSecret: secret, custodianAccountId: row.signedIn,
      ...(own ? {} : { machineGrantCount: 1 }) });
    const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
    const contentRoot = deriveAccountContentRootV2(secret);
    const encryption = { type: 'dataKey' as const, machineKey, publicKey: tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey, contentRoot };
    onTestFinished(await installOwnAccountSignIn({ directory: directory!, serverId: attribution.serverId, accountId: row.signedIn,
      encryption: row.keys ? encryption : null }));
    const requester = { token: credentials.token, encryption: row.keys ? encryption : null };
    const binding = { happyHomeDir: directory!, relationshipId: 'reopened-sync', attribution };
    const machineAdmission = { custodianAccountId: row.signedIn, role: 'manage' as const };
    const source = await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials: requester, machineAdmission });
    const kept = JSON.parse(await readFile(source.path, 'utf8')).credentials;
    expect(JSON.stringify(kept)).not.toContain(Buffer.from(contentRoot).toString('base64'));
    const workspace = ManagedWorkspaceRefV2WriteSchema.parse({ v: 2, kind: 'managed', id: 'native-workspace',
      serverId: 'srv_original_home', managedId: 'managed-target', rootPath: '/guest/repo',
      controller: { machineId: attribution.machineId, installationId: attribution.installationId }, createdAtMs: 1 });
    const cloud = await requesterCredentialOwner.createWorkspaceSyncManagedTargetCredentialCustody({ ...binding, workspace, credentials: requester, machineAdmission });
    const keptForCloud = JSON.parse(await readFile(cloud.path, 'utf8')).credentials;
    const reader = { serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary };

    const reopened = await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding, ...reader });
    expect(reopened?.credentials).toEqual(row.gainsAccountKey ? { ...decodeStoredCredentials(kept), encryption } : decodeStoredCredentials(kept));
    expect((await requesterCredentialOwner.resolveWorkspaceSyncManagedTargetCredentialCustody({ ...binding, workspace, ...reader }))?.credentials)
      .toEqual(decodeStoredCredentials(keptForCloud));
    expect(JSON.parse(await readFile(source.path, 'utf8')).credentials).toEqual(kept);
  });

  it('refuses SOURCE Manage-to-Use downgrade at the next boundary while retaining target native custody', async () => {
    const host = await home({ sessionId: 'source-downgrade', machineGrantCount: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'source-downgrade', attribution };
    const source = await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials });
    const target = await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
      executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    const fresh = { credentials, attribution, sessionId: binding.relationshipId, serverHttpBaseUrl: origin, boundary: host.boundary };
    const machineReads = () => host.requests.filter(request => request.path === '/v1/machines/machine').length;
    expect(await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toMatchObject({ credentials });
    host.setMachineRole('use');
    expect(await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toBeNull();
    let before = machineReads();
    expect(await requesterCredentialOwner.verifyWorkspaceSyncSourceMachineAdmissionCurrent(fresh)).toBe(false);
    expect(machineReads() - before).toBe(1);
    expect(await requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).not.toBeNull();
    await expect(access(source.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(target.path)).resolves.toBeUndefined();
    host.setMachineRole('manage');
    before = machineReads();
    expect(await requesterCredentialOwner.verifyWorkspaceSyncSourceMachineAdmissionCurrent(fresh)).toBe(true);
    expect(machineReads() - before).toBe(1);
    expect(host.requests.some(request => request.path.endsWith('/admission/verify'))).toBe(false);
  });

  it('recovers Sync relationship custody without a fictional Session proof', async () => {
    const host = await home({ machineGrantCount: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'relationship-without-session', attribution };
    await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials });
    await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
      executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    const fresh = { credentials, attribution, sessionId: binding.relationshipId, serverHttpBaseUrl: origin, boundary: host.boundary };
    // This Home has an actual Session named "session". Its signed Session proof
    // refuses the relationship id, as the real AccessKey/Session owner does.
    expect(await verifyRequesterSessionMachineAdmissionCurrent(fresh)).toBe(false);
    const beforeSync = host.requests.length;
    expect(await requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toMatchObject({ credentials });
    expect(await requesterCredentialOwner.verifyWorkspaceSyncSourceMachineAdmissionCurrent(fresh)).toBe(true);
    host.setMachineRole('use');
    expect(await requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).not.toBeNull();
    expect(await requesterCredentialOwner.verifyWorkspaceSyncRelationshipMachineAdmissionCurrent(fresh)).toBe(true);
    expect(host.requests.slice(beforeSync).some(request => request.path.endsWith('/admission/verify')
      || request.path.startsWith('/v2/sessions/'))).toBe(false);
    expect(await verifyRequesterSessionMachineAdmissionCurrent({ ...fresh, sessionId: 'session' })).toBe(true);
  });

  it.each(['source', 'target'] as const)('recovers Sync %s custody with fresh authenticated HTTP while another valid credential observes the same Account', async endpoint => {
    const host = await home({ machineGrantCount: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'other-token-sync', attribution };
    const custody = endpoint === 'source'
      ? await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials })
      : await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
        executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    const original = await readFile(custody.path, 'utf8');
    // Both credentials authenticate as this Account in the real HTTP fixture.
    // A different live Session holds the Account observation under its own token.
    const observation = acquireRequesterAccountEncryptionCurrentness({ accountId: attribution.accountId,
      token: 'other-valid-requester-token', serverBaseUrl: origin });
    const recover = () => endpoint === 'source'
      ? requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding, serverHttpBaseUrl: origin,
        machineAdmissionBoundary: host.boundary })
      : requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding, serverHttpBaseUrl: origin,
        machineAdmissionBoundary: host.boundary });
    try {
      await observation.read();
      expect(await recover()).not.toBeNull();
      await expect(readFile(custody.path, 'utf8')).resolves.toBe(original);
    } finally { await observation.dispose(); }
    expect(await recover()).not.toBeNull();
    expect(await readFile(custody.path, 'utf8')).toBe(original);
  });

  it.each(['source', 'target'] as const)('preserves Sync %s custody when Machine admission is unavailable, then retires a definite refusal', async endpoint => {
    const host = await home({ machineGrantCount: 1 });
    const binding = { happyHomeDir: directory!, relationshipId: 'unavailable-sync', attribution };
    const custody = endpoint === 'source'
      ? await requesterCredentialOwner.createWorkspaceSyncSourceCredentialCustody({ ...binding, credentials })
      : await requesterCredentialOwner.createWorkspaceSyncRelationshipCredentialCustody({ ...binding, credentials,
        executionIdentity: { kind: 'isolated', requester: attribution, separationRequired: true } });
    let homeCurrent = false;
    const boundary = { ...host.boundary, isHomeCurrent: () => homeCurrent };
    const recover = () => endpoint === 'source'
      ? requesterCredentialOwner.resolveWorkspaceSyncSourceCredentialCustody({ ...binding, serverHttpBaseUrl: origin, machineAdmissionBoundary: boundary })
      : requesterCredentialOwner.resolveWorkspaceSyncRelationshipCredentialCustody({ ...binding, serverHttpBaseUrl: origin, machineAdmissionBoundary: boundary });
    await expect(recover()).rejects.toMatchObject({ code: 'project_requester_home_unavailable', retryable: true });
    await expect(access(custody.path)).resolves.toBeUndefined();
    homeCurrent = true;
    host.setUnavailablePath('/v1/machines/machine');
    await expect(recover()).rejects.toMatchObject({ code: 'project_requester_home_unavailable', retryable: true });
    await expect(access(custody.path)).resolves.toBeUndefined();
    host.setUnavailablePath(null);
    host.setAccess(false);
    expect(await recover()).toBeNull();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['plain', 'e2ee'] as const)('retains %s requester birth across daemon restart admission refusal and resumes from the same disk custody', async mode => {
    const encryptionSecret = mode === 'e2ee' ? new Uint8Array(32).fill(23) : undefined;
    const requesterCredentials = encryptionSecret
      ? { token: credentials.token, encryption: { type: 'legacy' as const, secret: encryptionSecret } }
      : credentials;
    const host = await home({ encryptionSecret, requesterReadsOnly: true });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials: requesterCredentials,
      homeServerIdentityId: 'srv_original_home' });
    const original = await readFile(custody.path, 'utf8');
    // A restarted daemon has no tracked requester context. Its ordinary cold
    // discovery must keep the exact birth when Home refuses signed admission
    // even though the authenticated requester still has Machine access.
    const recover = () => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      happyHomeDir: directory!, sessionId: binding.sessionId, serverId: attribution.serverId,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary,
      legacyOwnerCredentials: { token: 'alice-daemon', encryption: null },
    });
    const running = await recover();
    expect(running?.getBoundSessionId()).toBe(binding.sessionId);
    expect(host.requests.filter(request => request.path.endsWith('/admission/verify'))).toHaveLength(1);
    await running?.dispose();
    host.setSignedAdmissionAvailable(false);
    expect(await recover()).toBeNull();
    expect(host.requests.filter(request => request.path.endsWith('/admission/verify'))).toHaveLength(2);
    expect(await readFile(custody.path, 'utf8')).toBe(original);
    host.setSignedAdmissionAvailable(true);
    const resumed = await recover();
    expect(host.requests.filter(request => request.path.endsWith('/admission/verify'))).toHaveLength(3);
    expect(resumed?.getBoundSessionId()).toBe(binding.sessionId);
    expect(resumed?.attribution).toEqual(attribution);
    expect(resumed?.credentials.token).toBe(requesterCredentials.token);
    await resumed?.dispose();
    host.setAccountId('another-person');
    expect(await recover()).toBeNull();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['direct', 'cold', 'session-binding'] as const)('retires ordinary crash custody only after definite %s recovery refusal', async recovery => {
    const host = await home();
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    const other = await createRequesterSessionCredentialCustody({ ...binding, sessionId: 'cara-session',
      attribution: { ...attribution, accountId: 'cara' }, credentials: { token: 'cara-fixture', encryption: null } });
    const recover = () => recovery !== 'direct'
      ? requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ ...binding, serverId: attribution.serverId,
        serverHttpBaseUrl: origin, expectedAttribution: attribution, machineAdmissionBoundary: host.boundary })
      : resolveRequesterSessionCredentials({ ...binding, serverHttpBaseUrl: origin,
        verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution,
          sessionId: binding.sessionId, serverHttpBaseUrl: origin, boundary: host.boundary }) });
    const admitted = await recover();
    expect(admitted).not.toBeNull();
    if (admitted && 'dispose' in admitted) await admitted.dispose();
    if (recovery === 'session-binding') host.setSessionRole('view');
    else host.setAccess(false);
    // The runner crashes after revocation, leaving custody for recovery.
    await expect(promisify(execFile)(process.execPath, ['-e', 'process.exitCode = 1']))
      .rejects.toMatchObject({ code: 1 });
    await expect(access(custody.path)).resolves.toBeUndefined();
    await expect(recover()).resolves.toBeNull();
    // The direct caller supplies only an opaque boolean; cold recovery owns
    // the Home evidence that distinguishes withdrawal from unavailability.
    if (recovery === 'direct') await expect(access(custody.path)).resolves.toBeUndefined();
    else await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(other.path)).resolves.toBeUndefined();
    host.setAccess(true);
    host.setSessionRole('owner');
    if (recovery !== 'direct') {
      await expect(recover()).resolves.toBeNull();
      await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    }
    const recovered = await recover();
    expect(recovered).not.toBeNull();
    if (recovered && 'dispose' in recovered) await recovered.dispose();
    await expect(access(custody.path)).resolves.toBeUndefined();
    await expect(access(other.path)).resolves.toBeUndefined();
  });

  it.each(['home-withdrawal', 'machine-refusal', 'session-role-withdrawal'] as const)(
    'retires direct Session custody only when %s recovery yields definite withdrawal', async failure => {
      const host = await home();
      let homeCurrent = true;
      const boundary = { ...host.boundary, isHomeCurrent: () => homeCurrent };
      const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
      const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials });
      const recover = () => resolveRequesterSessionCredentials({ ...binding, serverHttpBaseUrl: origin,
        verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution,
          sessionId: binding.sessionId, serverHttpBaseUrl: origin, boundary }) });
      expect((await recover())?.token).toBe(credentials.token);
      if (failure === 'home-withdrawal') homeCurrent = false;
      if (failure === 'machine-refusal') host.setAccess(false);
      if (failure === 'session-role-withdrawal') host.setSessionRole('view');
      await expect(recover()).resolves.toBeNull();
      if (failure === 'session-role-withdrawal') await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
      else await expect(access(custody.path)).resolves.toBeUndefined();
      homeCurrent = true;
      host.setAccess(true);
      host.setSessionRole('owner');
      if (failure === 'session-role-withdrawal') {
        await expect(recover()).resolves.toBeNull();
        await createRequesterSessionCredentialCustody({ ...binding, credentials });
      }
      expect((await recover())?.token).toBe(credentials.token);
      await expect(access(custody.path)).resolves.toBeUndefined();
    });

  it.each(['machine-home', 'binding-home', 'network', 'cancelled', 'retargeted-home', 'home-changed-during-read', 'invalid-home-response', 'invalid-admission-response'] as const)(
    'retains requester recovery custody across %s and admits after recovery', async failure => {
      let homeCurrent = true;
      let changeHomeDuringRead = failure === 'home-changed-during-read';
      const host = await home({ beforeMachineAccessRead: async () => {
        if (changeHomeDuringRead) homeCurrent = false;
      } });
      const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
      const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
      const controller = new AbortController();
      const boundary = { ...host.boundary, isHomeCurrent: () => homeCurrent };
      const recover = (signal?: AbortSignal) => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
        ...binding, serverId: attribution.serverId, serverHttpBaseUrl: origin, expectedAttribution: attribution,
        machineAdmissionBoundary: boundary, signal });
      try {
        if (failure === 'machine-home') host.setUnavailablePath('/v1/machines/machine');
        if (failure === 'binding-home') host.setUnavailablePath('/v2/sessions/session');
        if (failure === 'network') vi.spyOn(axios, 'get').mockRejectedValueOnce(new axios.AxiosError('fixture transport failure', 'ECONNRESET'));
        if (failure === 'invalid-home-response') {
          const get = axios.get.bind(axios);
          vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
            const response = await get(url, config);
            return String(url).endsWith('/v2/sessions/session') ? { ...response, data: { session: { id: 'session' } } } : response;
          });
        }
        if (failure === 'invalid-admission-response') {
          const post = axios.post.bind(axios);
          vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
            const response = await post(url, body, config);
            return String(url).endsWith('/admission/verify') ? { ...response, data: {} } : response;
          });
        }
        if (failure === 'cancelled') controller.abort();
        if (failure === 'retargeted-home') homeCurrent = false;
        if (['cancelled', 'retargeted-home', 'home-changed-during-read', 'invalid-home-response', 'invalid-admission-response'].includes(failure))
          await expect(recover(controller.signal)).resolves.toBeNull();
        else await expect(recover()).rejects.toMatchObject({ code: 'project_requester_home_unavailable', retryable: true });
        await expect(access(custody.path)).resolves.toBeUndefined();
      } finally { vi.restoreAllMocks(); host.setUnavailablePath(null); homeCurrent = true; changeHomeDuringRead = false; }
      const admitted = await recover();
      expect(admitted?.getBoundSessionId()).toBe('session');
      await admitted?.dispose();
    });

  it('reads one exact Machine per binding evaluation without its inventory or grant roster, and refuses later revocation', async () => {
    const host = await home({ machineGrantCount: 128 });
    const phases = vi.spyOn(logger, 'debug');
    const verify = () => verifyRequesterSessionCredentialBinding({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({
        credentials, attribution, sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }) });
    try {
      // Report cold and warm fixtures; counts, rather than timing noise, gate cost.
      for (let iteration = 0; iteration < 2; iteration++) {
        phases.mockClear();
        expect(await verify()).toBe(true);
        console.info('REQLATENCY fixture warmup', iteration, JSON.stringify(phases.mock.calls
          .filter(([label]) => label === '[PluginExec] Requester currentness phase').map(([, phase]) => phase)));
      }
      host.requests.length = 0;
      phases.mockClear();
      const before = host.readReturnedRows();
      expect(await verify()).toBe(true);
      const paths = host.requests.map(request => request.path);
      const measured = phases.mock.calls.filter(([label]) => label === '[PluginExec] Requester currentness phase')
        .map(([, phase]) => phase);
      console.info('REQLATENCY fixture phases', JSON.stringify(measured));
      const after = host.readReturnedRows();
      expect({ machine: after.machine - before.machine, grants: after.grants - before.grants }).toEqual({ machine: 1, grants: 0 });
      expect(paths.filter(path => path === '/v1/machines/machine')).toHaveLength(1);
      expect(paths.filter(path => path === '/v1/machines' || path.endsWith('/access'))).toHaveLength(0);
      expect(paths.filter(path => path === '/v1/account/profile')).toHaveLength(1);
      expect(host.requests.filter(request => request.path.startsWith('/v2/sessions/session')).map(request => request.purpose))
        .toEqual(['session-detail:requester-binding']);
      expect(paths.filter(path => path.endsWith('/admission/verify'))).toHaveLength(1);
      host.setAccess(false);
      expect(await verify()).toBe(false);
    } finally { phases.mockRestore(); }
  });
  it.each(['plain', 'e2ee'] as const)('shares one in-flight Settings read across 16 identical requester admissions, then reads fresh again (%s)', async mode => {
    // Invocation Settings reuse the disk projection only when the request origin is the configured Home.
    vi.stubEnv('HAPPIER_SERVER_URL', origin);
    reloadConfiguration();
    onTestFinished(() => { vi.unstubAllEnvs(); reloadConfiguration(); });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const secret = new Uint8Array(32).fill(31);
    const requesterCredentials = { ...credentials, encryption: mode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
    const host = await home({ beforeSettingsRead: () => held, ...(mode === 'e2ee' ? { encryptionSecret: secret } : {}) });
    const phases = vi.spyOn(logger, 'infoFile');
    const prepare = () => prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: requesterCredentials, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials: requesterCredentials, attribution,
        sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }), boundSessionId: 'session' });
    const pending = Promise.all(Array.from({ length: 16 }, prepare));
    let reads = 0;
    try {
      await expect.poll(() => phases.mock.calls.filter(([label, fact]) => label === '[accountSettings] Bootstrap phase'
        && fact !== null && typeof fact === 'object' && 'phase' in fact && fact.phase === 'cache_read'
        && 'status' in fact && fact.status === 'completed').length).toBe(16);
      await expect.poll(() => host.requests.filter(request => request.path === '/v2/account/settings').length).toBeGreaterThan(0);
      reads = host.requests.filter(request => request.path === '/v2/account/settings').length;
    } finally { release(); phases.mockRestore(); }
    const admitted = await pending;
    try {
      expect(reads).toBe(1);
      expect(admitted.every(value => value?.admitted.accountSettingsContext!.source === 'network')).toBe(true);
      expect(new Set(admitted.map(value => value?.admitted.savedSecretOperationContext)).size).toBe(16);
      const next = await prepare();
      expect(next).not.toBeNull();
      await next?.cleanupOnFailure();
      expect(host.requests.filter(request => request.path === '/v2/account/settings')).toHaveLength(2);
    } finally { await Promise.all(admitted.map(value => value?.cleanupOnFailure())); }
  });

  it('reads distinct requester credential scopes once each', async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const host = await home({ beforeSettingsRead: () => held });
    const rotated = { ...credentials, token: credentials.token.replace('.signature', '.rotated') };
    const pending = Promise.all([credentials, rotated].map(requesterCredentials => prepareRequesterSessionBootstrap({
      ownRequestEvidence: { kind: 'admitted' },
      credentials: requesterCredentials, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials: requesterCredentials,
        attribution, sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }), boundSessionId: 'session' })));
    try { await expect.poll(() => host.requests.filter(request => request.path === '/v2/account/settings').length).toBe(2); }
    finally { release(); }
    const admitted = await pending;
    try { expect(admitted.every(value => value !== null)).toBe(true); }
    finally { await Promise.all(admitted.map(value => value?.cleanupOnFailure())); }
  });

  it('does not reuse a superseded Account read when the requester Account switches mid-flight', async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const host = await home({ beforeSettingsRead: () => held });
    const controller = new AbortController();
    const prepare = (accountId: string, token: string, signal?: AbortSignal) => prepareRequesterSessionBootstrap({
      ownRequestEvidence: { kind: 'admitted' },
      credentials: { token, encryption: null }, attribution: { ...attribution, accountId }, signal,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({
        credentials: { token, encryption: null }, attribution: { ...attribution, accountId },
        sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }) });
    const old = prepare('bob', credentials.token, controller.signal).catch(() => null);
    await expect.poll(() => host.requests.filter(request => request.path === '/v2/account/settings').length).toBe(1);
    controller.abort();
    host.setAccountId('alice');
    const aliceToken = `e30.${Buffer.from(JSON.stringify({ sub: 'alice' })).toString('base64url')}.fixture`;
    const next = prepare('alice', aliceToken);
    try { await expect.poll(() => host.requests.filter(request => request.path === '/v2/account/settings').length).toBe(2); }
    finally { release(); }
    expect(await old).toBeNull();
    const admitted = await next;
    try { expect(admitted?.admitted.attribution.accountId).toBe('alice'); }
    finally { await admitted?.cleanupOnFailure(); }
  });

  it.each(['plain', 'e2ee'] as const)('admits early original requester input through exact retained Session custody without another credential box (%s)', async mode => {
    const sessionId = 'c123456789012345678901234';
    const secret = new Uint8Array(32).fill(31);
    const requesterCredentials = { ...credentials, encryption: mode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
    const host = await home({ sessionId, sessionActive: true, requesterReadsOnly: true, ...(mode === 'e2ee' ? { encryptionSecret: secret } : {}) });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials: requesterCredentials, attribution, sessionId,
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: requesterCredentials, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: sessionId, preparedSessionId: sessionId });
    if (!prepared) throw new Error('Missing real retained requester bootstrap');
    const identity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
      installationId: attribution.installationId, createdAt: 1, publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url'),
      privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') });
    const handlers = new Map<string, RpcHandler>();
    const admittedInputs: unknown[] = [];
    const input = { sessionId, message: 'Queue before the native child exists', localId: 'requester-early-input', reply: 'none' };
    const target = { kind: 'session' as const, sessionId };
    const authentication = { kind: 'account' as const, tokenEpoch: 1 };
    const material = { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(secret) };
    const binding = { serverIdentityId: 'srv_requester_home', accountId: 'bob', authentication,
      actionId: 'session.message.send', requestId: 'early-input-root', target };
    const envelope = mode === 'e2ee' ? sealExternalActionRequestV2({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding, material, input, randomBytes: tweetnacl.randomBytes })
      : { v: 1 as const, requestId: binding.requestId, target, input };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-early-input', binding: {
      accountId: 'bob', custodianAccountId: 'alice', authentication, accountEncryptionMode: mode,
      serverIdentityId: 'srv_requester_home', machineId: 'machine', installationId: attribution.installationId,
      actionId: 'session.message.send', requestId: envelope.requestId,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target,
    } });
    host.setSessionActionAuthorization(authorization);
    registerExternalActionRpcHandler({ registerHandler: (method, handler) => { handlers.set(method, handler); } }, {
      machineId: 'machine', currentServerId: attribution.serverId, currentServerHttpBaseUrl: origin,
      resolveAccountId: async () => 'alice', resolveInstallationId: () => attribution.installationId,
      externalActionMachineRequestPrivateKey: host.keyPair.secretKey, verifyExecutionAuthorization: current,
      executor: createActionExecutor(createUnavailableActionTransportDeps()),
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'alice-daemon', encryption: null } }),
      prepareRequesterAccountContext: async request => {
        let requesterTargetResolver: ReturnType<typeof createDaemonExternalActionTargetResolver> | undefined;
        const requester = await prepareInstalledRequesterAccountActionContext({ ...request,
          purpose: { kind: 'external_action' }, machineId: 'machine', serverId: attribution.serverId, serverHttpBaseUrl: origin,
          resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: 'machine', serverIdentityId: 'srv_requester_home' }),
          // The fixture retains this Session custody across ingress attempts.
          resolveRequesterSessionBootstrap: async id => id === sessionId ? { ...prepared.admitted, release: async () => {} } : null,
          createExecutor: admitted => {
            requesterTargetResolver = createDaemonExternalActionTargetResolver({ credentials: admitted.credentials, serverApiUrl: origin });
            return createActionExecutor(createCliActionDeps({ token: admitted.credentials.token,
              credentials: admitted.credentials, sessionId: '', ...(mode === 'e2ee'
                ? { mode: 'e2ee' as const, ctx: { encryptionKey: secret, encryptionVariant: 'legacy' as const } }
                : { mode: 'plain' as const, ctx: null }), serverId: attribution.serverId,
              serverIdentityId: 'srv_requester_home', serverHttpBaseUrl: origin,
              externalActionMachineRequestPrivateKey: host.keyPair.secretKey,
              externalActionMachineInstallationId: attribution.installationId,
              machineActionDirectTargetTransport: { machineId: attribution.machineId, invoke: async () => {
                throw new Error('Early Session input uses the installed Machine admission transport');
              } },
              machineAdmissionTransport: async (raw, options) => {
                const request = SessionPendingEnqueueByMachineRequestV1Schema.parse(raw);
                expect(options?.callerInputAuthorization?.token).toBe(authorization.token);
                expect(request.targetMachineId).toBe(attribution.machineId);
                const message = request.content.t === 'plain' ? request.content.v
                  : decryptSessionPayload({ ctx: { encryptionKey: secret, encryptionVariant: 'legacy' }, ciphertextBase64: request.content.c });
                expect(message).toMatchObject({ content: { text: input.message }, meta: { happierInputRequestV1: { producer: 'happierApp' } } });
                if (mode === 'e2ee') expect(request.requestEqualityEvidenceV1).toMatchObject({ kind: 'e2eeTag' });
                admittedInputs.push(request);
                return { status: 'accepted', localId: request.localId };
              } }));
          },
        });
        return requester ? { ...requester, resolveTarget: requesterTargetResolver } : null;
      },
    });
    const dispatch = ExternalActionDaemonDispatchRequestSchema.parse({
      actionId: 'session.message.send', envelope, executionAuthorization: authorization,
      principal: { accountId: 'bob', authentication, authority: 'present_user' },
      placement: { machineId: 'machine', target: { kind: 'machine', machineId: 'machine' } },
    });
    let rawResponse: unknown;
    const invoke = async (request = dispatch) => {
      rawResponse = await handlers.get(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1)?.(request,
        { authorization: ACTION_API_SERVER_ORIGIN, signal: new AbortController().signal });
      return parseExternalActionDaemonDispatchResult(rawResponse);
    };
    const executionFor = (result: Awaited<ReturnType<typeof invoke>>, request = dispatch) => {
      if (result?.kind !== 'response') return null;
      if (result.prepared.response.v === 1) return result.prepared.response.execution;
      const root = request.executionAuthorization?.binding;
      return request.envelope.v === 2 && root && 'authentication' in root
        ? openExternalActionResponseV2({ request: request.envelope, envelope: result.prepared.response,
          binding: { serverIdentityId: root.serverIdentityId, accountId: root.accountId, authentication: root.authentication,
            actionId: root.actionId, requestId: root.requestId, target: root.target }, material }) : null;
    };
    const changedRoot = (change: Readonly<{ accountId?: string; serverIdentityId?: string; installationId?: string; sessionId?: string }>) => {
      const target = { kind: 'session' as const, sessionId: change.sessionId ?? sessionId };
      const nextBinding = { ...binding, target, accountId: change.accountId ?? binding.accountId,
        serverIdentityId: change.serverIdentityId ?? binding.serverIdentityId };
      const nextInput = { ...input, sessionId: target.sessionId };
      const envelope = mode === 'e2ee' ? sealExternalActionRequestV2({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding: nextBinding, material, input: nextInput, randomBytes: tweetnacl.randomBytes })
        : { v: 1 as const, requestId: binding.requestId, target, input: nextInput };
      return ExternalActionDaemonDispatchRequestSchema.parse({ ...dispatch, envelope,
        principal: { accountId: nextBinding.accountId, authentication, authority: 'present_user' },
        executionAuthorization: { ...authorization, binding: { ...authorization.binding, ...nextBinding,
          installationId: change.installationId ?? attribution.installationId,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } });
    };
    let expectedAdmissions = 1;
    const expectRefused = async (request = dispatch) => {
      const result = await runWithServerHttpBaseUrl(origin, () => invoke(request));
      expect(result).not.toBeNull();
      expect(executionFor(result, request)?.ok).not.toBe(true);
      expect(admittedInputs).toHaveLength(expectedAdmissions);
      expect(host.pendingInputs).toHaveLength(0);
    };
    try {
      const result = await runWithServerHttpBaseUrl(origin, invoke);
      const execution = executionFor(result);
      expect(execution, JSON.stringify({ resultKind: result?.kind,
        refusalCode: result?.kind === 'invalid_request' ? result.errorCode : undefined,
        requestedPaths: host.requests.map(request => request.path) }))
        .toEqual({ ok: true, result: { status: 'accepted', localId: input.localId } });
      expect(admittedInputs).toHaveLength(1);
      expect(host.pendingInputs).toHaveLength(0);
      for (const change of [{ accountId: 'another-requester' }, { serverIdentityId: 'srv_another_home' },
        { installationId: 'another-installation' }, { sessionId: 'c223456789012345678901234' }]) {
        await expectRefused(changedRoot(change));
      }
      // A supplied but unopened box must not fall back to retained Session custody.
      const wrongRecipient = sealExternalActionRequesterAccountContextV1({ authorization,
        purpose: { kind: 'external_action' }, credentials: await encodeRequesterCredentials(requesterCredentials), ...(mode === 'e2ee' ? { transportMaterial: material } : {}),
        ...installationRecipientFixture(tweetnacl.sign.keyPair()), randomBytes: tweetnacl.randomBytes });
      await expectRefused({ ...dispatch, executionAuthorization: wrongRecipient });
      host.setAccess(false);
      await expectRefused();
      host.setAccess(true);
      // A successful send does not make subsequent Home evidence available.
      // Exercise the next-send refusal through registered RPC and retained
      // Session custody, then recover with the same durable input identity.
      host.setUnavailablePath(`/v2/sessions/${sessionId}`);
      const unavailable = await runWithServerHttpBaseUrl(origin, invoke);
      expect(unavailable).toMatchObject({ kind: 'response' });
      expect(executionFor(unavailable)).toMatchObject({ ok: false,
        errorCode: 'target_unavailable', effectAttempted: false });
      expect(admittedInputs).toHaveLength(1);
      host.setUnavailablePath(null);
      expect(executionFor(await runWithServerHttpBaseUrl(origin, invoke)))
        .toEqual({ ok: true, result: { status: 'accepted', localId: input.localId } });
      expectedAdmissions = 2;
      expect(admittedInputs).toHaveLength(expectedAdmissions);
      expect(admittedInputs.map(request => SessionPendingEnqueueByMachineRequestV1Schema.parse(request).localId))
        .toEqual([input.localId, input.localId]);
      await prepared.cleanupOnFailure();
      await expectRefused();
    } finally { identity.mockRestore(); await prepared.cleanupOnFailure(); }
  });
  it.each(['inactive', 'active'] as const)('changes the exact foreign Session model without a second Account Settings read (%s)', async activity => {
    const sessionId = 'c123456789012345678901234';
    const callerSessionId = 'c987654321098765432109876';
    const writes: unknown[] = [];
    const borrowedSessionIds: string[] = [];
    const active = activity === 'active';
    const host = await home({ sessionId, sessionActionCallerId: callerSessionId, sessionActive: active, requesterReadsOnly: true,
      acceptInactiveModelIntent: metadata => writes.push(metadata) });
    // This test's Home is a new connection for the process-wide automation index.
    reconnectCliActionAutomationsV1({ token: credentials.token, serverHttpBaseUrl: origin });
    const prepared = await admitRequesterSessionBootstrap({
      bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: await encodeRequesterCredentials(credentials) },
      provenRequest: { request: null },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_requester_home' }, existingSessionId: sessionId,
      context: { signal: new AbortController().signal,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: attribution.machineId,
          installationId: attribution.installationId, role: 'use', encryptionMode: 'plain' },
        verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId,
          serverHttpBaseUrl: origin, boundary: host.boundary }) },
    });
    if (!prepared) throw new Error('Missing retained requester bootstrap');
    const identity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
      installationId: attribution.installationId, createdAt: 1, publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url'),
      privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') });
    const handlers = new Map<string, RpcHandler>();
    let releases = 0;
    const actionId = 'session.model.set';
    const target = { kind: 'session' as const, sessionId };
    const authentication = { kind: 'account' as const, tokenEpoch: 1 };
    const selection = { agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'fixture-deep',
      providerConnectionId: active ? 'pc_replacement' : null };
    const envelope = { v: 1 as const, requestId: 'retained-model-set', target,
      input: { sessionId, modelId: selection.modelId, providerConnectionId: selection.providerConnectionId } };
    const sessionActionOrigin = active ? { v: 1 as const, requestId: envelope.requestId, sourceTurnId: 'source-turn',
      callerPermissionMode: 'default' as const, caller: { kind: 'session' as const, sessionId: callerSessionId, starterDepth: 0, turnDepth: 0 } } : undefined;
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-retained-model-set', binding: {
      accountId: 'bob', custodianAccountId: 'alice', authentication, accountEncryptionMode: 'plain', serverIdentityId: 'srv_requester_home',
      machineId: 'machine', installationId: attribution.installationId, actionId, requestId: envelope.requestId,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target,
      ...(sessionActionOrigin ? { sessionActionOrigin,
        sessionActionSource: { machineId: 'machine', installationId: attribution.installationId } } : {}),
    } });
    host.setSessionActionAuthorization(authorization);
    registerExternalActionRpcHandler({ registerHandler: (method, handler) => { handlers.set(method, handler); } }, {
      machineId: 'machine', currentServerId: attribution.serverId, currentServerHttpBaseUrl: origin,
      resolveAccountId: async () => 'alice', resolveInstallationId: () => attribution.installationId,
      externalActionMachineRequestPrivateKey: host.keyPair.secretKey,
      executor: createActionExecutor(createUnavailableActionTransportDeps()),
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'alice-daemon', encryption: null } }),
      verifyExecutionAuthorization: async input => await verifyExternalActionExecutionAuthorizationCurrent({
        ...input, installationId: attribution.installationId, privateKey: host.keyPair.secretKey, serverHttpBaseUrl: origin,
      }),
      prepareRequesterAccountContext: async request => {
        let resolveTarget: ReturnType<typeof createDaemonExternalActionTargetResolver> | undefined;
        const requester = await prepareInstalledRequesterAccountActionContext({ ...request, purpose: { kind: 'external_action' },
          machineId: 'machine', serverId: attribution.serverId, serverHttpBaseUrl: origin,
          resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: 'machine', serverIdentityId: 'srv_requester_home' }),
          resolveRequesterSessionBootstrap: async id => {
            borrowedSessionIds.push(id);
            return id === sessionId ? { ...prepared.admitted, release: async () => { releases++; } } : null;
          },
          createExecutor: admitted => {
            resolveTarget = createDaemonExternalActionTargetResolver({ credentials: admitted.credentials, serverApiUrl: origin });
            return createActionExecutor(createCliActionDeps({ credentials: admitted.credentials, token: admitted.credentials.token,
              sessionId: '', mode: 'plain', ctx: null, serverId: attribution.serverId, serverIdentityId: 'srv_requester_home', serverHttpBaseUrl: origin,
              externalActionMachineInstallationId: attribution.installationId, externalActionMachineRequestPrivateKey: host.keyPair.secretKey,
              savedSecretOperationContext: admitted.savedSecretOperationContext,
              actionsSettingsProvider: createSnapshotActionSettingsProvider(
                () => admitted.savedSecretOperationContext.readSnapshot()!, admitted.savedSecretOperationContext),
            }));
          },
        });
        return requester ? { ...requester, resolveTarget } : null;
      },
    });
    const dispatch = ExternalActionDaemonDispatchRequestSchema.parse({ actionId, envelope, executionAuthorization: authorization,
      principal: { accountId: 'bob', authentication, authority: active ? 'account_automation' : 'present_user',
        ...(sessionActionOrigin ? { sessionActionOrigin } : {}) },
      placement: { machineId: 'machine', target: { kind: 'machine', machineId: 'machine' } } });
    const failureCause = { code: 'agent_startup_failed', phase: 'client_start', failureReason: 'authentication_required',
      httpStatus: 401, providerErrorCode: 'invalid_api_key' };
    const runnerPackets: SocketRpcRequestPayload[] = [];
    if (active) socketBoundary.connect = auth => {
      expect(auth).toMatchObject({ token: credentials.token });
      return createApiSessionSocketStub({ emitWithAck: (event, payload) => {
        expect(event).toBe(SOCKET_RPC_EVENTS.CALL);
        const packet = payload as SocketRpcRequestPayload;
        runnerPackets.push(packet);
        return { ok: true, result: { ok: false, status: 'apply_failed', requestedSelection: selection,
          activeSelection: { ...selection, modelId: 'incumbent', providerConnectionId: null }, failureCause } };
      } });
    };
    try {
      const countSettingsReads = () => host.requests.filter(request => request.path === '/v2/account/settings').length;
      expect(countSettingsReads()).toBe(1);
      host.setSettingsAvailable(false);
      host.requests.length = 0;
      const raw = await runWithServerHttpBaseUrl(origin, () => handlers.get(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1)?.(dispatch,
        { authorization: ACTION_API_SERVER_ORIGIN, signal: new AbortController().signal }));
      const result = parseExternalActionDaemonDispatchResult(raw);
      expect(result, JSON.stringify({ execution: result?.kind === 'response' && result.prepared.response.v === 1
        ? result.prepared.response.execution : raw, requests: host.requests.map(request => request.path) })).toMatchObject({ kind: 'response', prepared: { response: {
        execution: active ? { ok: false, errorCode: 'apply_failed', details: { failureCause } }
          : { ok: true, result: { status: 'intent_updated', sessionId } },
      } } });
      if (active) {
        expect(runnerPackets).toMatchObject([{ method: `${sessionId}:${SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION}`,
          externalActionExecution: { target, effectActionId: actionId, authorization: { token: authorization.token } } }]);
        expect(runnerPackets[0]?.externalActionExecution?.authorization).not.toHaveProperty('requesterAccountContext');
        expect(writes).toHaveLength(0);
      } else {
        expect(writes).toMatchObject([{ runtime: { modelSelectionIntentV1: { selection } } }]);
      }
      expect(borrowedSessionIds).toEqual([sessionId]);
      expect(countSettingsReads()).toBe(0);
      expect(host.requests.some(request => request.bearer === 'Bearer alice-daemon')).toBe(false);
      expect(releases).toBe(1);
    } finally { socketBoundary.connect = undefined; identity.mockRestore(); await prepared.cleanupOnFailure(); }
  });

  it('admits requester preparation once, avoids Machine rechecks for admitted readers, and refuses the next admission after revocation', async () => {
    const host = await home();
    const prepare = () => prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution,
        sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }) });
    const prepared = await prepare();
    if (!prepared) throw new Error('Missing requester bootstrap');
    const admissions = () => host.requests.filter(request => request.path.endsWith('/admission/verify')).length;
    try {
      expect(admissions()).toBe(1);
      host.requests.length = 0;
      for (let reader = 0; reader < 16; reader++) {
        await expect(prepared.admitted.isCurrent()).resolves.toBe(true);
      }
      expect(admissions()).toBe(0);
      host.setAccess(false);
      await expect(prepared.admitted.isCurrent()).resolves.toBe(true);
      await expect(prepare()).resolves.toBeNull();
      // The next admission refuses at its authenticated Machine-access read,
      // before Home needs another signed admission verification.
      expect(host.requests.filter(request => request.path === '/v1/machines/machine')).toHaveLength(1);
      expect(admissions()).toBe(0);
      await prepared.admitted.dispose();
      await expect(prepared.admitted.isCurrent()).resolves.toBe(false);
    } finally { await prepared.cleanupOnFailure(); }
  });

  it.each([['historical', true], ['active', false]] as const)('runs an unencrypted Account\'s own work on a computer with %s keys: %s', async (custody, runs) => {
    await home();
    const installed = decodeStoredCredentials({ token: credentials.token, secret: Buffer.alloc(32, 8).toString('base64'),
      ...(custody === 'historical' ? { custody } : {}) });
    if (!installed) throw new Error('Missing canonical installed credentials');
    const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: installed, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: async () => true });
    try {
      expect(prepared !== null).toBe(runs);
      // The work gets no keys; the computer keeps them for the person's older encrypted Sessions.
      if (prepared) expect(prepared.admitted).toMatchObject({ accountEncryptionMode: 'plain', credentials: { encryption: null } });
      expect(installed.encryption).not.toBeNull();
    } finally { await prepared?.cleanupOnFailure(); }
  });

  it.each(['plain', 'e2ee'] as const)('borrows installed credentials without withdrawing their finite-runtime identity and retains private scope restrictions (%s)', async mode => {
    const host = await home();
    host.setAccountMode(mode);
    const serialized = { token: credentials.token,
      ...(mode === 'e2ee' ? { secret: Buffer.alloc(32, 8).toString('base64') } : {}) };
    const installed = decodeStoredCredentials(serialized);
    const stored = decodeStoredCredentials(serialized);
    if (!installed || !stored) throw new Error('Missing canonical installed credentials');
    const prepare = () => prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: installed, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: async () => sameStoredCredentials(installed, stored) });
    const prepared = await prepare();
    try {
      expect(prepared, 'Requester scoping must not invalidate the supplying installed owner').not.toBeNull();
      expect(sameStoredCredentials(installed, stored)).toBe(true);
      expect(installed.requesterSessionCredentialScope).toBeUndefined();
      expect(prepared?.admitted.credentials.requesterSessionCredentialScope).toEqual({
        serverId: attribution.serverId, serverHttpBaseUrl: origin,
      });
      bindRequesterSessionCredentialScope(installed, { serverId: 'other-home', serverHttpBaseUrl: 'https://other-home.test' });
      await expect(prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: installed, attribution,
        boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
        verifyMachineAdmissionCurrent: async () => true })).rejects.toThrow('requester_session_credential_scope_mismatch');
      expect(installed.requesterSessionCredentialScope?.serverId).toBe('other-home');
    } finally { await prepared?.cleanupOnFailure(); }
  });

  it.each(['/v1/account/profile', '/v2/sessions/session', '/v1/machines/machine', '/v1/machines/machine/admission/verify', 'admission-timeout', 'machine-access-timeout'])(
    'preserves requester custody across an unavailable Home read at %s without treating it as revocation', async path => {
      const host = await home();
      const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
        serverHttpBaseUrl: origin, boundary: host.boundary });
      const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution, boundSessionId: 'session',
        boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
        verifyMachineAdmissionCurrent: current });
      if (!prepared) throw Error('Missing real requester bootstrap');
      const context = prepared.admitted.savedSecretOperationContext;
      const snapshot = context.readSnapshot();
      await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'session', attribution,
        credentials, homeServerIdentityId: 'srv_original_home' });
      const recover = () => resolveRequesterSessionBootstrap({ happyHomeDir: directory!, sessionId: 'session', attribution,
        serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
      try {
        if (path === 'admission-timeout') {
          // Axios is the Home transport boundary. Reproduce the exact loaded
          // Machine-admission ECONNABORTED without a production timer.
          vi.spyOn(axios, 'post').mockRejectedValueOnce(new axios.AxiosError('never-log-request', 'ECONNABORTED'));
        } else if (path === 'machine-access-timeout') {
          const get = axios.get.bind(axios);
          vi.spyOn(axios, 'get').mockImplementation((url, config) => String(url).endsWith('/v1/machines/machine')
            ? Promise.reject(new axios.AxiosError('never-log-request', 'ECONNABORTED')) : get(url, config));
        } else host.setUnavailablePath(path);
        await expect(recover()).rejects.toMatchObject({ code: 'project_requester_home_unavailable', retryable: true });
        expect(context.readSnapshot()).toBe(snapshot);
        host.setUnavailablePath(null);
        vi.restoreAllMocks();
        const recovered = await recover();
        expect(await recovered?.isCurrent()).toBe(true);
        await recovered?.dispose();
        host.setAccess(false);
        expect(await recover()).toBeNull();
        expect(await context.isCurrent()).toBe(true);
        await prepared.admitted.dispose();
        expect(context.readSnapshot()).toBeNull();
      } finally { host.setUnavailablePath(null); vi.restoreAllMocks(); await prepared.cleanupOnFailure(); }
    },
  );

  it('reopens a protected guest Session with its fresh sign-in while the old observer is still held', async () => {
    const secret = new Uint8Array(32).fill(23);
    const host = await home({ encryptionSecret: secret });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution, homeServerIdentityId: 'srv_original_home' };
    const freshToken = credentials.token.replace(/\.signature$/, '.fresh-signature');
    const sockets = new Map<string, ReturnType<typeof createApiSessionSocketStub>>();
    const refused = createDeferred();
    let revoked = false;
    socketBoundary.connect = auth => {
      const { token } = auth as { token: string };
      const socket = createApiSessionSocketStub();
      sockets.set(token, socket);
      if (token === credentials.token) {
        const connect = socket.connect.getMockImplementation()!;
        socket.connect.mockImplementation(() => {
          if (!revoked) return connect();
          socket.trigger('connect_error', Object.assign(new Error('invalid-token'), { data: { statusCode: 401, error: 'invalid-token' } }));
          refused.resolve();
          return socket;
        });
      }
      return socket;
    };
    // A Session on Alice's computer can still retain Bob's old observation at revocation.
    const old = acquireRequesterAccountEncryptionCurrentness({ ...attribution, serverBaseUrl: origin, token: credentials.token });
    try {
      await old.read();
      revoked = true;
      host.revokeBearer(credentials.token);
      const oldSocket = sockets.get(credentials.token)!;
      oldSocket.connected = false;
      oldSocket.trigger('disconnect', 'io server disconnect');
      await refused.promise;
      await createRequesterSessionCredentialCustody({ ...binding,
        credentials: { token: freshToken, encryption: { type: 'legacy', secret } } });
      const recovered = await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
        machineAdmissionBoundary: host.boundary });
      try {
        expect(recovered?.credentials.token).toBe(freshToken);
        expect(await recovered?.isCurrent()).toBe(true);
        expect(sockets.has(freshToken)).toBe(true);
        await expect(old.read()).rejects.toMatchObject({ code: 'not_authenticated', response: { status: 401 } });
        await old.dispose();
        expect(await recovered?.isCurrent()).toBe(true);
        expect(host.requests.some(request => request.bearer === 'Bearer alice-daemon'
          && request.path === '/v1/account/encryption/currentness')).toBe(false);
      } finally { await recovered?.dispose(); }
    } finally { await old.dispose(); socketBoundary.connect = undefined; }
  });

  it('recovers protected Session custody when a peer with its exact credential disposes during admission', async () => {
    const secret = new Uint8Array(32).fill(23);
    const host = await home({ encryptionSecret: secret });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    await createRequesterSessionCredentialCustody({ ...binding, homeServerIdentityId: 'srv_original_home',
      credentials: { ...credentials, encryption: { type: 'legacy', secret } } });
    const recover = () => resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary });

    // A separate admitted bearer keeps the shared Account channel alive.
    const peer = acquireRequesterAccountEncryptionCurrentness({ accountId: attribution.accountId, serverBaseUrl: origin,
      token: 'other-admitted-credential' });
    try {
      await peer.read();
      const first = await recover();
      if (!first) throw new Error('Missing initial requester recovery');
      const entered = createDeferred();
      const release = createDeferred();
      const get = axios.get.bind(axios);
      const read = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        if (String(url).endsWith('/v2/sessions/session')) {
          entered.resolve();
          await release.promise;
        }
        return get(url, config);
      });
      const pending = recover();
      try {
        await Promise.race([entered.promise, pending.then(() => { throw new Error('Recovery finished before Session binding'); })]);
        await first.dispose();
        release.resolve();
        const recovered = await pending;
        expect(recovered?.getBoundSessionId()).toBe(binding.sessionId);
        expect(await recovered?.isCurrent()).toBe(true);
      } finally {
        release.resolve();
        read.mockRestore();
        await first.dispose();
        await pending.then(recovered => recovered?.dispose(), () => {});
      }
    } finally { await peer.dispose(); }
  });

  it('checks saved Workflow custody while the start that saved it ends', async () => {
    await home();
    const { acquireWorkflowRequesterCredentials, retainWorkflowRequesterCredentials } = await import('../workflows/requesterCustody');
    const binding = { happyHomeDir: directory!, scopeId: 'guest-run', attribution };
    await retainWorkflowRequesterCredentials({ ...binding, credentials });
    // The signed start holds the guest's Account observation for its own lifetime.
    const start = acquireRequesterAccountEncryptionCurrentness({ accountId: attribution.accountId, serverBaseUrl: origin,
      token: credentials.token });
    await start.read();
    const entered = createDeferred();
    const release = createDeferred();
    const get = axios.get.bind(axios);
    const read = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      if (String(url).includes('/v1/account/profile')) {
        entered.resolve();
        await release.promise;
      }
      return get(url, config);
    });
    const pending = acquireWorkflowRequesterCredentials({ ...attribution, ...binding, serverHttpBaseUrl: origin });
    try {
      await Promise.race([entered.promise, pending.then(() => { throw new Error('The check ended before its profile read'); })]);
      await start.dispose();
      release.resolve();
      const requester = await pending;
      expect(requester?.attribution).toEqual(attribution);
    } finally {
      release.resolve();
      read.mockRestore();
      await start.dispose();
      await pending.then(requester => requester?.release(), () => {});
    }
  });

  it.each([
    { localAccountId: 'bob', refused: true },
    { localAccountId: 'owner', refused: false },
  ])('binds a proofless Session bootstrap to the installed Account ($localAccountId)', async ({ localAccountId, refused }) => {
    await home({ encryptionSecret: new Uint8Array(32).fill(23), custodianAccountId: 'owner', pqEnrollmentAvailable: true });
    const installedCredentials = { ...credentials,
      token: `e30.${Buffer.from(JSON.stringify({ sub: localAccountId })).toString('base64url')}.fixture` };
    const prepare = admitRequesterSessionBootstrap({
      bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: await encodeRequesterCredentials(credentials) },
      provenRequest: { request: {} },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!, installedCredentials,
        getObservedServerIdentityId: () => 'srv_original_home' },
      context: { signal: new AbortController().signal, machineAdmission: {
        actorAccountId: attribution.accountId, custodianAccountId: 'owner', machineId: attribution.machineId,
        installationId: attribution.installationId, role: 'use', encryptionMode: 'e2ee',
      }, verifyMachineAdmissionCurrent: async () => true },
    });
    try {
      if (refused) await expect(prepare).rejects.toMatchObject({ errorCode: 'target_not_local', effectAttempted: false });
      else await expect(prepare).resolves.toMatchObject({ admitted: { settingsWithheld: true } });
    } finally { await prepare.then(result => result?.cleanupOnFailure(), () => undefined); }
  });

  it('consumes admitted foreign Session custody without re-deciding Home PQ admission', async () => {
    const secret = new Uint8Array(32).fill(23);
    const keyPair = tweetnacl.box.keyPair.fromSecretKey(secret);
    const host = await home({ encryptionSecret: secret, custodianAccountId: 'owner', pqEnrollmentAvailable: true });
    const projected = await encodeRequesterCredentials({ ...credentials, encryption: {
      type: 'dataKey', publicKey: keyPair.publicKey, machineKey: keyPair.secretKey,
    } });
    const foreignCredentials = decodeStoredCredentials(projected);
    if (!foreignCredentials) throw new Error('Requester credential decoding failed');
    const boundary = { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_original_home' };
    const machineAdmission = { actorAccountId: attribution.accountId, custodianAccountId: 'owner',
      machineId: attribution.machineId, installationId: attribution.installationId,
      role: 'use' as const, encryptionMode: 'e2ee' as const };
    // The authenticated requester must still match the admitted subject.
    expect(await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: foreignCredentials,
      attribution: { ...attribution, accountId: 'mallory' }, boundary,
      machineAdmission: { ...machineAdmission, actorAccountId: 'mallory' },
      verifyMachineAdmissionCurrent: async () => true })).toBeNull();
    const admitted = await admitRequesterSessionBootstrap({ bootstrap: { v: 1,
      disposition: 'ordinary_requester', credentials: projected }, provenRequest: { request: {} }, boundary, existingSessionId: 'session',
      context: { signal: new AbortController().signal, machineAdmission,
        verifyMachineAdmissionCurrent: async () => true } });
    try {
      expect(admitted?.admitted.credentials).toEqual(foreignCredentials);
      expect(await admitted?.admitted.isCurrent()).toBe(true);
      // Without the requester's keys their Settings can't be opened, so they aren't read.
      expect(host.requests.some(request => request.path === '/v2/account/settings')).toBe(false);
    } finally { await admitted?.cleanupOnFailure(); }
  });

  it("opens and reopens a guest's Session without their withheld Settings, with read-only Actions", async () => {
    const secret = new Uint8Array(32).fill(23);
    const keyPair = tweetnacl.box.keyPair.fromSecretKey(secret);
    const host = await home({ encryptionSecret: secret, custodianAccountId: 'owner', accountSettingsCiphertext: sealAccountScopedBlobCiphertext({
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
      kind: 'account_settings', material: { type: 'contentRoot', contentRoot: new Uint8Array(32).fill(24) },
      payload: { actionsSettingsV1: { v: 1, actions: { 'session.message.send': { enabled: false } } } }, randomBytes: tweetnacl.randomBytes,
    }) });
    const guest = await encodeRequesterCredentials({ ...credentials, encryption: {
      type: 'dataKey', publicKey: keyPair.publicKey, machineKey: keyPair.secretKey } });
    const expectWithheld = async (session: AdmittedRequesterSessionBootstrap | null | undefined) => {
      if (!session) throw new Error('The guest Session was refused');
      expect(session.settingsWithheld).toBe(true);
      const snapshot = session.savedSecretOperationContext.readSnapshot()!;
      // A Session process receives its policy through the Account settings schema.
      const received = ProtectedSessionRunSettingsSchema.parse(projectProtectedSessionRunSettings(snapshot)).actionsSettingsV1;
      expect(isActionEnabledByActionsSettings('session.message.send', snapshot.settings.actionsSettingsV1, { surface: 'agent' })).toBe(false);
      expect(received.actions['session.message.send']?.approvalRequiredSurfaces).toContain('agent');
      for (const policy of [snapshot.settings.actionsSettingsV1, received]) {
        expect(isActionEnabledByActionsSettings('session.spawn_new', policy, { surface: 'agent' })).toBe(false);
        expect(isActionEnabledByActionsSettings('session.list', policy, { surface: 'agent' })).toBe(true);
        expect(isActionEnabledByActionsSettings('session.message.send', policy, { surface: 'ui' })).toBe(true);
      }
      expect(await session.ensureAccountSettingsCurrent()).toBe(true);
      expect(await session.refreshAccountSettings(9)).toBe(true);
      expect(await session.isCurrent()).toBe(true);
    };
    const machineAdmission = { actorAccountId: attribution.accountId, custodianAccountId: 'owner',
      machineId: attribution.machineId, installationId: attribution.installationId,
      role: 'use' as const, encryptionMode: 'e2ee' as const };
    const born = await admitRequesterSessionBootstrap({ bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: guest }, provenRequest: { request: {} },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_original_home' }, existingSessionId: 'session',
      context: { signal: new AbortController().signal, machineAdmission, verifyMachineAdmissionCurrent: async () => true } });
    try {
      await expectWithheld(born?.admitted);
      expect(await born?.admitted.bindExistingSession('session')).not.toBeNull();
    } finally { await born?.admitted.dispose(); }
    const reopen = () => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      happyHomeDir: directory!, sessionId: 'session', serverId: attribution.serverId, expectedAttribution: attribution,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => 'srv_original_home' } });
    const reopened = await reopen();
    try { await expectWithheld(reopened); } finally { await reopened?.dispose(); }
    expect(host.requests.some(request => request.path.startsWith('/v2/account/settings'))).toBe(false);
    host.setAccess(false);
    expect(await reopen()).toBeNull();
  });

  it("follows an encrypted guest's own Off and Ask choices from the start, after newer ones and after a restart", async () => {
    const keyPair = tweetnacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(23));
    const host = await home({ encryptionSecret: new Uint8Array(32).fill(23), custodianAccountId: 'owner' });
    const guest = await encodeRequesterCredentials({ ...credentials, encryption: {
      type: 'dataKey', publicKey: keyPair.publicKey, machineKey: keyPair.secretKey } });
    const choices = (settingsVersion: number, send: 'free' | 'ask' | 'off'): Parameters<typeof requesterCredentialOwner.retainRequesterActionChoices>[0]['choices'] => ({ settingsVersion, settings: ActionsSettingsV1Schema.parse({ v: 1, defaultsMigration: ACTIONS_SETTINGS_DEFAULTS_MIGRATION_V1, actions: {
      'session.message.send': send === 'free' ? {} : send === 'off' ? { disabledSurfaces: ['agent'] } : { approvalRequiredSurfaces: ['agent'] } } }) });
    const readSend = (session: AdmittedRequesterSessionBootstrap | null | undefined) => {
      const snapshot = session!.savedSecretOperationContext.readSnapshot()!;
      const received = ProtectedSessionRunSettingsSchema.parse(projectProtectedSessionRunSettings(snapshot)).actionsSettingsV1;
      expect(isActionEnabledByActionsSettings('session.spawn_new', received, { surface: 'agent' })).toBe(true);
      const row = received.actions['session.message.send'];
      return row?.disabledSurfaces?.includes('agent') ? 'off' : row?.approvalRequiredSurfaces?.includes('agent') ? 'ask' : 'free';
    };
    const send = (next: ReturnType<typeof choices>) => requesterCredentialOwner.retainRequesterActionChoices({
      happyHomeDir: directory!, attribution, choices: next });
    await send(choices(4, 'ask'));
    const born = await admitRequesterSessionBootstrap({ bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: guest }, provenRequest: { request: {} },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_original_home' }, existingSessionId: 'session',
      context: { signal: new AbortController().signal, verifyMachineAdmissionCurrent: async () => true, machineAdmission: {
        actorAccountId: attribution.accountId, custodianAccountId: 'owner', machineId: attribution.machineId, installationId: attribution.installationId,
        role: 'use', encryptionMode: 'e2ee' } } });
    try {
      expect(readSend(born?.admitted)).toBe('ask');
      expect(await born?.admitted.bindExistingSession('session')).not.toBeNull();
      // The running Session's own process is told too, so its Agent's tools change with them.
      const told: unknown[] = [];
      const release = born?.admitted.subscribeLiveSessionSettings?.(settings => {
        const row = settings?.actionsSettingsV1?.actions['session.message.send'];
        told.push([settings?.settingsVersion, row?.disabledSurfaces?.includes('agent') ? 'off' : row?.approvalRequiredSurfaces?.includes('agent') ? 'ask' : 'free',
          settings?.settingsWithheld]);
      });
      await send(choices(6, 'off'));
      expect(readSend(born?.admitted)).toBe('off');
      // An answer that was under way does not bring older choices back.
      await send(choices(5, 'free'));
      expect(readSend(born?.admitted)).toBe('off');
      await send(choices(7, 'free'));
      release?.();
      await send(choices(8, 'off'));
      expect(told).toEqual([[4, 'ask', true], [6, 'off', true], [7, 'free', true]]);
    } finally { await born?.admitted.dispose(); }
    const path = requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId: 'session', attribution });
    const kept = JSON.parse(await readFile(path, 'utf8'));
    expect(kept.actionChoices).toMatchObject({ settingsVersion: 8 });
    // A restarted daemon knows only what the Session's own record kept; here that is newer than this process knows.
    await writeFile(path, JSON.stringify({ ...kept, actionChoices: choices(9, 'ask') }));
    const reopened = await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      happyHomeDir: directory!, sessionId: 'session', serverId: attribution.serverId, expectedAttribution: attribution,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => 'srv_original_home' } });
    try { expect(readSend(reopened)).toBe('ask'); } finally { await reopened?.dispose(); }
    expect(host.requests.some(request => request.path.startsWith('/v2/account/settings'))).toBe(false);
  });

  it.each(['scheduled Workflow', 'claimed Workflow Run', 'Session'] as const)(
    'reopens saved own %s after recovery-key replacement', async work => {
      const secret = new Uint8Array(32).fill(23);
      const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
      const publicKey = tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey;
      const contentRoot = new Uint8Array(32).fill(29);
      const installedCredentials = { ...credentials, token: credentials.token.replace(/fixture$/, 'repaired'),
        encryption: { type: 'rotatedContent' as const, contentRoot, recoveryLocator: new Uint8Array(32).fill(31) } };
      const host = await home({
        encryptionSecret: secret, custodianAccountId: attribution.accountId, machineGrantCount: 1,
        contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(publicKey),
        rotatedContentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(await deriveAccountXWingDraft11PublicKey(contentRoot)),
        accountSettingsCiphertext: sealAccountScopedBlobCiphertext({
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
          kind: 'account_settings', material: { type: 'contentRoot', contentRoot },
          payload: { workDepthLimit: 5 }, randomBytes: tweetnacl.randomBytes,
        }),
      });
      const binding = { attribution, happyHomeDir: directory!, homeServerIdentityId: 'srv_original_home',
        serverHttpBaseUrl: origin };
      const machineAdmission = { actorAccountId: attribution.accountId, custodianAccountId: attribution.accountId,
        role: 'manage' as const, encryptionMode: 'e2ee' as const };
      const predecessor = { ...credentials, encryption: { type: 'dataKey' as const, publicKey, machineKey } };
      const assertInstalledKeys = (reopened: { credentials: { token: string; encryption: AccountEncryptionCredentials | null } } | null) => {
        expect(reopened?.credentials.token === credentials.token).toBe(true);
        const encryption = reopened?.credentials.encryption;
        expect(encryption?.type).toBe('rotatedContent');
        expect(encryption?.type === 'rotatedContent' && tweetnacl.verify(encryption.contentRoot, contentRoot)).toBe(true);
      };
      if (work === 'Session') {
        const session = { ...binding, sessionId: 'session' };
        const reopen = () => resolveRequesterSessionBootstrap({ ...session, machineAdmissionBoundary: host.boundary,
          readInstalledAccountCredentials: async () => installedCredentials });
        await createRequesterSessionCredentialCustody({ ...session, machineAdmission, credentials });
        await expect(reopen()).resolves.toBeNull();
        await createRequesterSessionCredentialCustody({ ...session, machineAdmission, credentials: predecessor });
        const reopened = await reopen();
        try { assertInstalledKeys(reopened); } finally { await reopened?.dispose(); }
      } else {
        const { acquireWorkflowRequesterCredentials, retainWorkflowRequesterCredentials } = await import('../workflows/requesterCustody');
        const workflow = { ...attribution, ...binding, scopeId: 'saved-work', installedCredentials };
        const kind = work === 'scheduled Workflow' ? { automationId: 'schedule' } : { fromRunClaim: true as const };
        const reopen = () => acquireWorkflowRequesterCredentials(workflow, 'automationId' in kind ? kind.automationId : undefined);
        await retainWorkflowRequesterCredentials({ ...workflow, ...kind, machineAdmission, credentials });
        await expect(reopen()).rejects.toMatchObject({ effectAttempted: false });
        await retainWorkflowRequesterCredentials({ ...workflow, ...kind, machineAdmission, credentials: predecessor });
        const reopening = reopen();
        await expect(reopening).resolves.not.toBeNull();
        const reopened = await reopening;
        try { assertInstalledKeys(reopened); } finally { await reopened?.release(); }
      }
    },
  );

  it('recovers current Settings on the admitted owner installation while retaining rootless Session custody', async () => {
    const secret = new Uint8Array(32).fill(23);
    const keyPair = tweetnacl.box.keyPair.fromSecretKey(secret);
    const contentRoot = new Uint8Array(32).fill(24);
    const ciphertext = sealAccountScopedBlobCiphertext({
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
      kind: 'account_settings', material: { type: 'contentRoot', contentRoot },
      payload: { workDepthLimit: 5 }, randomBytes: tweetnacl.randomBytes,
    });
    const host = await home({ encryptionSecret: secret, custodianAccountId: attribution.accountId,
      accountSettingsCiphertext: ciphertext, machineGrantCount: 1,
      contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(keyPair.publicKey) });
    const stored = { token: credentials.token, encryption: {
      type: 'dataKey' as const, publicKey: keyPair.publicKey, machineKey: keyPair.secretKey, contentRoot,
    } };
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const durable = await createRequesterSessionCredentialCustody({ ...binding, credentials: stored,
      machineAdmission: { custodianAccountId: attribution.accountId, role: 'manage' }, homeServerIdentityId: 'srv_original_home' });
    const installed = { ...stored, token: credentials.token.replace(/fixture$/, 'installed-session'), credentialProvenance: 'stored_session' as const };
    const input = {
      ...binding, serverId: attribution.serverId, expectedAttribution: attribution, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => 'srv_original_home' },
      readInstalledAccountCredentials: async () => installed,
    };
    const recovered = await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody(input);
    try {
      expect(recovered?.accountSettingsContext.settings.workDepthLimit).toBe(5);
      expect(recovered?.credentials.token).toBe(credentials.token);
      expect(await recovered?.isCurrent()).toBe(true);
      const { credentials: retained } = CustodySchema.parse(JSON.parse(await readFile(durable.path, 'utf8')));
      // The existing private record keeps its public seal key and predecessor pair.
      expect(decodeStoredCredentials(retained)?.accountXWingPublicKey).toEqual(await deriveAccountXWingDraft11PublicKey(contentRoot));
      expect(decodeStoredCredentials(retained)?.encryption).toEqual({
        type: 'dataKey', publicKey: keyPair.publicKey, machineKey: keyPair.secretKey,
      });
    } finally { await recovered?.dispose(); }
    expect(await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      ...input, readInstalledAccountCredentials: async () => ({ ...installed, encryption: {
        ...installed.encryption, machineKey: new Uint8Array(32).fill(25),
      } }),
    })).toBeNull();
  });

  it('starts an implicit attached Review for the own-Machine E2EE Session requester', async () => {
    vi.stubEnv('HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED', '1');
    const secret = new Uint8Array(32).fill(23);
    const keyPair = tweetnacl.box.keyPair.fromSecretKey(secret);
    const contentRoot = new Uint8Array(32).fill(24);
    const instructions = 'Use the encrypted Account reviewer instructions.';
    const ciphertext = sealAccountScopedBlobCiphertext({
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
      kind: 'account_settings', material: { type: 'contentRoot', contentRoot },
      payload: { workDepthLimit: 5 }, randomBytes: tweetnacl.randomBytes,
    });
    const stored = { token: credentials.token, encryption: {
      type: 'dataKey' as const, publicKey: keyPair.publicKey, machineKey: keyPair.secretKey, contentRoot,
    } };
    // The Home attests the Account's current content key, as a real E2EE Home does.
    const { contentKeyFingerprint } = (await createAccountEncryptionCurrentnessRequestFixture(stored)()).data;
    const host = await home({ encryptionSecret: secret, custodianAccountId: attribution.accountId,
      accountSettingsCiphertext: ciphertext, machineGrantCount: 1, contentKeyFingerprint: contentKeyFingerprint ?? undefined,
      serveEncryptedReviewRole: { contentRoot, instructions } });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    await createRequesterSessionCredentialCustody({ ...binding, credentials: stored,
      machineAdmission: { custodianAccountId: attribution.accountId, role: 'manage' }, homeServerIdentityId: 'srv_original_home' });
    const bootstrap = await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      ...binding, serverId: attribution.serverId, expectedAttribution: attribution, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => 'srv_original_home' },
      readInstalledAccountCredentials: async () => ({ ...stored,
        token: credentials.token.replace(/fixture$/, 'installed-session'), credentialProvenance: 'stored_session' }),
    });
    if (!bootstrap) throw new Error('Own-Machine Session could not reopen');
    let registration: ReturnType<typeof registerExecutionRunRpcHandlers> | undefined;
    const daemonAdmission = vi.spyOn(daemonControlHttp, 'daemonPost').mockImplementation(async path => {
      expect(path).toBe(EXECUTION_RUN_ADMISSION_PATH);
      return { admitted: true };
    });
    try {
      expect(bootstrap.settingsWithheld).toBeUndefined();
      expect(bootstrap.accountSettingsContext.settings.workDepthLimit).toBe(5);
      const projectDaemonSettings = () => ProtectedSessionRunSettingsSchema.parse(projectProtectedSessionRunSettings({
        settings: bootstrap.accountSettingsContext.settings,
      }));
      projectDaemonSettings();
      const scope = buildExecutionRunProfileCatalog([], {
        resolveReviewScmScope: request => resolveReviewScmScope({ ...request, registry: createScmBackendRegistry([]) }),
      });
      // The Home stamps the Session owner on Start and on Run observation.
      const sessionOwner = { scopePrefix: binding.sessionId, callerAuthority: 'present_user',
        authorization: { kind: 'session.write', sessionId: binding.sessionId, authority: 'sessionOwner' } } as const;
      const client = createEncryptedRpcTestClient({
        ...sessionOwner,
        registerHandlers: rpc => {
          registration = registerExecutionRunRpcHandlers(rpc, {
            sessionId: binding.sessionId, cwd: directory!, machineId: attribution.machineId,
            runtimeAccountId: attribution.accountId, serverId: attribution.serverId, serverUrl: origin,
            parentProvider: 'claude', sendAcp: async () => {}, executionRunProfileCatalog: scope,
            resolveRunReportPolicy: async () => ({ preset: 'important' }),
            // Substitute only the private daemon transport. The runner receives
            // the daemon's bounded projection and has no Account operation.
            readProtectedRunSettings: async () => projectDaemonSettings(),
            // The Session registrar reads this from the same custody record.
            readRequesterWorkAttributionV1: async () => bootstrap.attribution,
            // As in the protected launch: no local Account operation, and the
            // daemon's real Role overrides producer behind the private channel.
            resolveAccountSettingsSnapshot: Object.assign(async () => null, {
              readOperationContext: () => null,
              readAdmittedFacts: async (demand: { kind: string }) => {
                if (demand.kind !== 'role_overrides') throw new Error('requester_admitted_facts_unavailable');
                // The daemon dispatch runs this producer under the Session Home URL.
                const response = await runWithServerHttpBaseUrl(origin, () => readAdmittedRoleOverrides({ bootstrap, startRoles: undefined, isCurrent: async () => true }));
                if (!response.ok || response.result.kind !== 'admitted_facts') throw new Error(response.ok ? 'unexpected' : response.error.code);
                return response.result.facts;
              },
            }),
          });
        },
      });
      const before = host.requests.filter(request => request.path === PROMPT_LIBRARY_ROWS_ROUTE_V1).length;
      const modelId = getAgentStaticModels('claude', { catalogOnly: true })[0]?.id;
      if (!modelId) throw new Error('Missing fixture Reviewer model');
      const reply = await client.call(SESSION_RPC_METHODS.EXECUTION_RUN_START, {
        intent: 'review', modelSelection: null, modelId,
        backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, instructions: 'Review the change.',
        permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
      });
      const after = host.requests.filter(request => request.path === PROMPT_LIBRARY_ROWS_ROUTE_V1).length;
      // This separate control keeps the operation on the daemon side. It
      // identifies which branch refused even when the receipt drops diagnostics.
      const ownerRead = await runWithServerHttpBaseUrl(origin, () => prepareActiveAccountRoleOverrides({ operationContext: bootstrap.savedSecretOperationContext }));
      expect(ownerRead, JSON.stringify({ ownerRead, paths: host.requests.slice(before).map(request => request.path) })).toMatchObject({ status: 'ready', overrides: { reviewer: { instructionsOverride: roleInstructionsFromTextV1(instructions) } } });
      expect(reply, JSON.stringify({ reply, catalogReadsDuringStart: after - before }))
        .toMatchObject({ runId: expect.any(String) });
      const listRuns = async (from = client) => (await from.call(SESSION_RPC_METHODS.EXECUTION_RUN_LIST, {}) as { runs: unknown[] }).runs;
      expect(await listRuns()).toEqual([expect.objectContaining({ intent: 'review' })]);
      // A caller the Home does not name as this Session's owner sees none of the owner's Runs.
      expect(await listRuns(createEncryptedRpcTestClient({ ...sessionOwner, manager: client.manager, registerHandlers: () => {},
        authorization: { kind: 'session.write', sessionId: binding.sessionId } }))).toEqual([]);
      // The bounded Run provisions and prompts its native runtime after the start reply.
      const runId = (reply as { runId: string }).runId;
      await vi.waitFor(async () => {
        const state = await client.call(SESSION_RPC_METHODS.EXECUTION_RUN_GET, { runId });
        expect(reviewerInputs.join('\n'), JSON.stringify(state).slice(0, 3000)).toContain(instructions);
      }, { timeout: 20_000 });
      // The ended Run stays listed with its outcome.
      await vi.waitFor(async () => expect(await listRuns()).toEqual([
        expect.objectContaining({ runId, status: expect.stringMatching(/^(succeeded|failed)$/) }),
      ]), { timeout: 20_000 });
    } finally {
      registration?.dispose();
      daemonAdmission.mockRestore();
      await bootstrap.dispose();
      vi.unstubAllEnvs();
    }
  });

  it('keeps the exact requester custody refusal cause when a retained Session cannot resume', async () => {
    const host = await home();
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    let observedHomeIdentity = 'srv_original_home';
    const recover = (expectedAttribution = attribution) => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({
      ...binding, serverId: attribution.serverId, expectedAttribution, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => observedHomeIdentity },
    });

    const admitted = await captureRequesterCurrentnessRefusal(recover);
    expect(admitted.value?.getBoundSessionId()).toBe(binding.sessionId);
    expect(admitted.branch).toBeUndefined();
    await admitted.value?.dispose();

    observedHomeIdentity = 'srv_replacement_home';
    const homeRefusal = await captureRequesterCurrentnessRefusal(recover);

    observedHomeIdentity = 'srv_original_home';
    const accountRefusal = await captureRequesterCurrentnessRefusal(() => recover({ ...attribution, accountId: 'another-account' }));
    expect({ home: homeRefusal, account: accountRefusal }).toEqual({
      home: { value: null, branch: 'requester_session_custody_home_mismatch' },
      account: { value: null, branch: 'requester_session_custody_account_mismatch' },
    });

    host.setUnavailablePath('/v2/sessions/session');
    const failedRecordRead = await captureRequesterCurrentnessRefusal(() => recover().catch((error: unknown) => error));
    expect(failedRecordRead).toMatchObject({
      value: { code: 'project_requester_home_unavailable', retryable: true },
      branch: 'requester_session_custody_record_read_failed',
    });

    const runtimeUnavailable = requesterCredentialOwner.createRequesterSessionRuntimeContextResolver({
      trackedSessions: new Map(),
      getCreateRuntime: () => null,
      recoverBootstrap: () => recover(),
    });
    await expect(captureRequesterCurrentnessRefusal(() => runtimeUnavailable(binding.sessionId, binding.attribution)))
      .resolves.toEqual({ value: null, branch: 'requester_session_custody_runtime_unavailable' });

    host.setUnavailablePath(null);
    const recovered = await recover();
    expect(recovered?.getBoundSessionId()).toBe(binding.sessionId);
    await recovered?.dispose();

    const original = JSON.parse(await readFile(custody.path, 'utf8')) as object;
    await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify({ ...original,
      credentials: { token: credentials.token, secret: Buffer.alloc(32, 8).toString('base64') } }) });
    host.setAccountMode('e2ee');
    const stale = await captureRequesterCurrentnessRefusal(recover);
    await stale.value?.dispose();
    // Another person's encrypted Account continues here with its Settings withheld, never opened with a kept key.
    expect(stale.branch).toBeUndefined();
    expect(stale.value).toMatchObject({ accountEncryptionMode: 'e2ee', settingsWithheld: true });
  });

  it.each(['protected', 'legacy'] as const)('preserves a retryable Home read failure during %s requester recovery and admits only after recovery', async kind => {
    const host = await home();
    if (kind === 'protected') await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'session', attribution, credentials,
      homeServerIdentityId: 'srv_original_home' });
    const recover = () => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
      serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary, expectedAttribution: attribution, legacyOwnerCredentials: kind === 'legacy'
        ? bindRequesterSessionCredentialScope({ ...credentials }, { serverId: attribution.serverId, serverHttpBaseUrl: origin,
          requesterSession: { sessionId: 'session', attribution, homeServerIdentityId: 'srv_original_home' } }) : credentials });
    host.setSettingsAvailable(false);
    const failure = await recover().then(() => { throw new Error('Home failure must refuse requester recovery'); }, error => error as unknown);
    expect(failure).toMatchObject({ code: 'project_requester_home_unavailable' });
    const response = AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: false,
      error: projectRunnerDaemonPluginServicesFailure(failure) });
    expect(response).toMatchObject({ ok: false, error: { code: 'project_requester_home_unavailable',
      cause: { stage: 'dispatch', code: 'project_requester_home_unavailable' } } });
    expect(resolveSessionRunnerFailureExitCode(failure)).toBe(1);
    host.setSettingsAvailable(true);
    const recovered = await recover();
    expect(recovered?.getBoundSessionId()).toBe('session');
    expect(await recovered?.isCurrent()).toBe(true);
    await recovered?.dispose();
    host.setAccess(false);
    expect(await recover()).toBeNull();
  });

  it.each(['protected', 'legacy', 'missing', 'missing_sent', 'missing_encrypted', 'missing_old_refused', 'missing_other_record'] as const)('resolves %s existing-Session custody through the real local resume registration and refuses revoked or substituted ownership', async custodyKind => {
    const sessionId = 'caaaaaaaaaaaaaaaaaaaaaaaa';
    const missing = custodyKind.startsWith('missing');
    const accountSecret = new Uint8Array(32).fill(31);
    const accountMode = custodyKind === 'missing_encrypted' ? 'e2ee' as const : 'plain' as const;
    const host = await home({ sessionId, sessionSeq: 17, requesterReadsOnly: true, serveSignedSessionOpen: true,
      ...(accountMode === 'e2ee' ? { encryptionSecret: accountSecret } : {}) });
    if (custodyKind === 'protected') await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId, attribution, credentials,
      homeServerIdentityId: 'srv_original_home' });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId,
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
      installationId: 'installation', role: 'use' as const, encryptionMode: accountMode };
    const launched: SpawnSessionOptions[] = [];
    onTestFinished(async () => { for (const options of launched) await options.requesterSessionRuntimeContext?.dispose(); });
    let localAdmission: Awaited<ReturnType<typeof authorizeMachineRpcRequest>> | undefined;
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: async request => localAdmission = await authorizeMachineRpcRequest(request, {
        machineId: 'machine', resolveInstallationId: () => host.boundary.readInstallation()?.installationId ?? null,
        resolveCustodianAccountId: async () => 'alice',
        verifyMachineAdmission: async ({ context, method, signal }) => {
          const installation = host.boundary.readInstallation();
          return !!installation && await verifyMachineRpcAdmissionCurrent({ context, method,
            privateKey: installation.privateKey, daemonToken: host.boundary.daemonToken,
            serverHttpBaseUrl: origin, signal });
        },
      }) });
    const registry = new ConnectedServiceRuntimeRegistry();
    const trackedSessions = new Map<SessionTrackingKey, TrackedSession>();
    let requester: Awaited<ReturnType<typeof createRequesterSessionRuntimeContext>> = null;
    const control = sessionControlFixture = await createRequesterSessionControlRuntimeFixture({ happyHomeDir: directory!, activeServerDir: directory!,
      serverId: attribution.serverId, serverHttpBaseUrl: origin, machineId: 'machine', custodianAccountId: 'alice',
      credentials, connectedServicesMaterializationBaseDir: join(directory!, 'materialized'), registry, trackedSessions,
      getRequester: () => requester, resolveQualifiedConnectedAccountV4Support: () => 'indeterminate' });
    const resolve = async (sessionId: string, expected?: typeof attribution) => {
      const bootstrap = await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!, sessionId,
        serverId: attribution.serverId, expectedAttribution: expected ?? attribution, serverHttpBaseUrl: origin,
        machineAdmissionBoundary: custodyKind === 'missing_other_record'
          ? { ...host.boundary, getObservedServerIdentityId: () => 'srv_portable_bob_home' } : host.boundary,
        legacyOwnerCredentials: custodyKind === 'legacy'
          ? bindRequesterSessionCredentialScope({ ...credentials }, { serverId: attribution.serverId, serverHttpBaseUrl: origin,
            requesterSession: { sessionId, attribution, homeServerIdentityId: 'srv_original_home' } }) : credentials });
      if (!bootstrap) return null;
      requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap, activeServerDir: directory!,
        connectedServicesMaterializationBaseDir: join(directory!, 'materialized'),
        resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
          machineId: 'machine', machineIdProvider: () => 'machine', runtimeId: 'runtime', happyHomeDir: directory!,
          logger: { debug: () => {}, info: () => {}, warn: () => {} },
          processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: trackedSessions, connectedServiceRuntimeRegistry: registry,
          connectedServiceAuthGroupPreTurnSwitchCoordinator: control.runtime.connectedServiceAuthGroupPreTurnSwitchCoordinator,
        } });
      return requester;
    };
    sessionLifecycleRpc.registerPrivateSpawnSessionRpcHandlers({ rpcHandlerManager: rpc,
      spawnLifecycleHandler: createSpawnNewSessionLifecycleActionHandler({ serverId: attribution.serverId,
        // Model the physical child's launch and its subsequent native-open observation.
        spawnSession: async options => { launched.push(options); return { type: 'success', sessionId }; },
        awaitAgentSessionOpen: async ({ sessionId: openedSessionId }) => {
          const launch = launched.at(-1);
          if (!launch || launch.existingSessionId !== openedSessionId) throw new Error('Expected the launched Session');
          const address = { sessionId: openedSessionId, cwd: launch.directory };
          return { status: 'opened', request: launch.resume
            ? { ...address, kind: 'resume', providerSessionId: launch.resume }
            : { ...address, kind: 'create' } };
        },
        stopSession: async () => { throw new Error('An opened fixture runner must not be retired'); },
      }),
      requesterSessionRuntime: { serverId: attribution.serverId, resolve,
        // As in the daemon: what a started Session keeps stays, everything else ends with the call.
        release: runtime => releaseUnretainedRequesterSessionRuntimeContext(runtime, launched.map(options => options.requesterSessionRuntimeContext)) },
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_portable_bob_home' },
    });
    const input = { type: 'resume-session' as const, sessionId, directory: '/workspace',
      backendTarget: { kind: 'backend' as const, backendId: 'codex', sourceKind: 'built_in' as const }, resume: 'same-native-session',
      permissionMode: 'read-only' as const,
      initialTranscriptAfterSeq: 99, initialGoal: { objective: 'Finish the task' }, spawnNonce: 'resume-attempt' };
    const constraints = { models: null, permissionModes: ['read-only' as const] };
    const resumeAdmission = { machineAdmission, verifyMachineAdmissionCurrent: current, callerInputConstraints: constraints };
    const options = { rpcContext: { ...resumeAdmission, callerAuthority: 'account_automation' as const } };
    const deps = createCliActionDeps({ token: credentials.token, credentials, sessionId: '', mode: 'plain', ctx: null,
      serverId: attribution.serverId, serverIdentityId: 'srv_portable_bob_home', serverHttpBaseUrl: origin,
      machineActionDirectTargetTransport: { machineId: 'machine', invoke: (method, request, localOptions) =>
        rpc.invokeLocal(method, request, { ...localOptions, ...options }) },
    });
    if (!deps.sessionOpen) throw new Error('Missing canonical Session open owner');
    // The caller names another person, so it must carry that person's own admitted custody; without it the shared transport
    // refuses before any Machine call (56ed2b52213). Missing custody has none to carry.
    const callerCustody = missing ? null : (await resolve(sessionId))?.bootstrap ?? null;
    const resumeContext = { ...resumeAdmission, ...(callerCustody ? { requesterSessionBootstrap: callerCustody } : {}),
      surface: 'cli' as const, authority: options.rpcContext.callerAuthority };
    const resume = () => runWithServerHttpBaseUrl(origin, () => deps.sessionOpen!({ sessionId,
      serverId: 'srv_portable_bob_home', intent: 'resume', resumeRequest: input }, resumeContext));
    const openInput = { serverId: 'srv_portable_bob_home', sessionId, intent: 'resume', resumeRequest: input };
    let beforeReopening: (() => void) | undefined;
    const pressThroughHome = async (authority: 'present_user' | 'account_automation', requestId: string,
      actionId: 'session.open' | 'session.message.send' = 'session.open') => {
      const accountPrincipal = { accountId: 'bob', authority,
        authentication: { kind: 'account' as const, tokenEpoch: 1 } };
      const target = actionId === 'session.open' ? { kind: 'machine' as const, machineId: 'machine' } : { kind: 'session' as const, sessionId };
      const actionInput = actionId === 'session.open' ? openInput
        : { sessionId, message: 'Go on', localId: `${requestId}-message`, reply: 'none' };
      const transportMaterial = { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(accountSecret) };
      const envelope = accountMode === 'e2ee' ? sealExternalActionRequestV2({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, material: transportMaterial, input: actionInput,
        binding: { serverIdentityId: 'srv_portable_bob_home', accountId: 'bob', authentication: accountPrincipal.authentication,
          actionId, requestId, target }, randomBytes: tweetnacl.randomBytes })
        : { v: 1 as const, requestId, target, input: actionInput };
      const authorization = sealExternalActionRequesterAccountContextV1({ authorization: { v: 1, token: 'home-resume-root',
        binding: { accountId: 'bob', custodianAccountId: 'alice', authentication: accountPrincipal.authentication,
          accountEncryptionMode: accountMode, serverIdentityId: 'srv_portable_bob_home', machineId: 'machine', installationId: 'installation',
          actionId, requestId: envelope.requestId, target,
          ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}),
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } },
        credentials: { token: credentials.token }, accountProofKeys: resolveAccountProofKeys(credentials), purpose: { kind: 'external_action' },
        ...(accountMode === 'e2ee' ? { transportMaterial,
          invocation: { caller: { kind: 'host' }, surface: 'ui', authority, requesterPolicy: { actionId, requestId, approvalRequired: false } } } : {}),
        ...installationRecipientFixture(host.keyPair), randomBytes: tweetnacl.randomBytes });
      host.setSessionActionAuthorization(authorization);
      const result = await executeExternalAction({ actionId, envelope, principal: accountPrincipal,
        currentMachineId: 'machine', currentServerId: attribution.serverId, currentInstallationId: 'installation',
        executionAuthorization: authorization, externalActionMachineRequestPrivateKey: host.keyPair.secretKey,
        verifyExecutionAuthorization: current,
        resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'alice-daemon', encryption: null }, serverApiUrl: origin }),
        executor: createActionExecutor(deps),
        prepareRequesterAccountContext: async request => {
          let resolveTarget: ReturnType<typeof createDaemonExternalActionTargetResolver> | undefined;
          const prepared = await prepareRequesterAccountActionContext({ ...request, purpose: { kind: 'external_action' },
            machineId: 'machine', installationId: 'installation', installationPrivateKey: host.keyPair.secretKey,
            serverId: attribution.serverId, serverIdentityId: 'srv_portable_bob_home', serverHttpBaseUrl: origin, isCurrent: current,
            createExecutor: requester => {
              resolveTarget = createDaemonExternalActionTargetResolver({ credentials: requester.credentials,
                serverApiUrl: requester.serverHttpBaseUrl });
              const executor = createActionExecutor(createCliActionDeps({ token: requester.credentials.token,
              credentials: requester.credentials, sessionId: '', mode: 'plain', ctx: null, serverId: attribution.serverId,
              serverIdentityId: 'srv_portable_bob_home', serverHttpBaseUrl: requester.serverHttpBaseUrl,
              externalActionMachineRequestPrivateKey: host.keyPair.secretKey, externalActionMachineInstallationId: 'installation',
              machineActionDirectTargetTransport: { machineId: 'machine', invoke: (method, request, localOptions) => {
                beforeReopening?.();
                // The live ingress hands the opened request, with the person's own sign-in, to the receiving handler.
                return rpc.invokeLocal(method, request, { ...localOptions, rpcContext: { ...options.rpcContext, callerAuthority: authority,
                  callerInputAuthorization: localOptions?.localActionContext?.externalActionExecutionAuthorization } });
              } },
              // The Home keeps the message; here only the reopening that follows it matters.
              machineAdmissionTransport: async raw => ({ status: 'accepted',
                localId: SessionPendingEnqueueByMachineRequestV1Schema.parse(raw).localId }),
              }));
              return { execute: (actionId, actionInput, context) => runWithServerHttpBaseUrl(requester.serverHttpBaseUrl,
                () => executor.execute(actionId, actionInput, context)) };
            },
          });
          return prepared && resolveTarget ? { ...prepared, resolveTarget } : null;
        },
      });
      if (result.kind !== 'response') return result;
      return result.prepared.response.v === 2 && envelope.v === 2
        ? openExternalActionResponseV2({ request: envelope, envelope: result.prepared.response, material: transportMaterial,
          binding: { serverIdentityId: 'srv_portable_bob_home', accountId: 'bob', authentication: accountPrincipal.authentication,
            actionId, requestId, target } })
        : result.response.v === 1 ? result.response.execution : null;
    };
    const custodyPath = requesterCredentialOwner.requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId, attribution });
    if (custodyKind === 'missing_old_refused') {
      // The computer was off at the withdrawal: the sign-in the Home refuses now still lies there.
      await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId, attribution,
        credentials: { token: 'bob-refused-sign-in', encryption: null }, homeServerIdentityId: 'srv_portable_bob_home' });
      await pressThroughHome('present_user', 'person-resume');
      expect(launched).toHaveLength(1);
      expect(launched[0]?.requesterSessionBootstrap?.credentials.token).toBe(credentials.token);
      expect(await readFile(custodyPath, 'utf8')).not.toContain('bob-refused-sign-in');
      return;
    }
    if (custodyKind === 'missing_other_record') {
      // A record with other facts still lies there. It is never overwritten, and the person reads the ordinary refusal.
      await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId, attribution,
        credentials: { token: 'bob-refused-sign-in', encryption: null }, homeServerIdentityId: 'srv_other_home' });
      const kept = await readFile(custodyPath, 'utf8');
      const refusal = await pressThroughHome('present_user', 'person-resume');
      expect(refusal, JSON.stringify(refusal)).toMatchObject({ ok: false, errorCode: 'requester_session_custody_unavailable' });
      expect(launched).toHaveLength(0);
      expect(await readFile(custodyPath, 'utf8')).toBe(kept);
      return;
    }
    const resumed = await resume();
    if (missing) {
      // A caller whose local custody is missing receives the same typed refusal as the receiving Machine.
      expect(resumed).toMatchObject({ ok: false, errorCode: 'requester_session_custody_unavailable' });
      // A caller that skips the guard still meets the receiving Machine's own refusal.
      await expect(rpc.invokeLocal(RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE, input, options)).resolves.toMatchObject({
        type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorDetail: { kind: 'launch_error', code: 'requester_session_custody_unavailable' } });
      expect(launched).toHaveLength(0);
      // Nobody pressed anything: the saved sign-in was withdrawn, and only the person brings it again.
      if (accountMode === 'e2ee') {
        // An encrypted guest's Session has its own start and its own Resume; this road neither opens it nor keeps anything.
        await expect(pressThroughHome('present_user', 'person-resume')).resolves.toMatchObject({ ok: false, errorCode: 'target_not_local' });
        expect(launched).toHaveLength(0);
        await expect(access(custodyPath)).rejects.toMatchObject({ code: 'ENOENT' });
        return;
      }
      const actionId = custodyKind === 'missing_sent' ? 'session.message.send' as const : 'session.open' as const;
      let reopenings = 0;
      beforeReopening = () => { reopenings += 1; };
      await pressThroughHome('account_automation', 'automatic-resume', actionId);
      expect(reopenings).toBeGreaterThan(0);
      expect(launched).toHaveLength(0);
      // Somebody who may only look into another person's Session leaves no sign-in there.
      reopenings = 0;
      beforeReopening = () => { reopenings += 1; host.setSessionRole('view'); };
      await pressThroughHome('present_user', 'visitor-resume', actionId);
      expect(reopenings).toBeGreaterThan(0);
      expect(launched).toHaveLength(0);
      await expect(access(custodyPath)).rejects.toMatchObject({ code: 'ENOENT' });
      beforeReopening = undefined;
      host.setSessionRole('owner');
      const pressed = await pressThroughHome('present_user', 'person-resume', actionId);
      expect(pressed, JSON.stringify(pressed)).toMatchObject({ ok: true, result: { status: actionId === 'session.open' ? 'opened' : 'accepted' } });
      expect(launched).toHaveLength(1);
      expect(launched[0]?.requesterSessionBootstrap?.getBoundSessionId()).toBe(sessionId);
      await expect(access(custodyPath)).resolves.toBeUndefined();
      return;
    }
    expect(resumed, JSON.stringify({ admission: localAdmission?.ok === false ? localAdmission.admissionPredicate : localAdmission?.ok,
      errorCode: resumed && typeof resumed === 'object' ? Reflect.get(resumed, 'errorCode') : null }))
      .toMatchObject({ ok: true, status: 'opened', sessionId });
    expect(launched).toHaveLength(1);
    expect(launched[0]).toMatchObject({ existingSessionId: sessionId, resume: 'same-native-session',
      requesterWorkAttributionV1: attribution, callerInputConstraints: constraints,
      initialTranscriptAfterSeq: 17, initialGoal: { objective: 'Finish the task' } });
    expect(launched[0]?.requesterSessionBootstrap?.credentials.token).toBe(credentials.token);
    expect(launched[0]?.requesterSessionBootstrap?.getBoundSessionId()).toBe(sessionId);
    // The started Session goes on using this person's sign-in after the call that started it has ended.
    expect(await launched[0]?.requesterSessionBootstrap?.isCurrent()).toBe(true);
    await expect(runWithServerHttpBaseUrl(origin, () => deps.sessionOpen!({ sessionId,
      serverId: 'srv_portable_bob_home', intent: 'resume', resumeRequest: { ...input, sessionId: 'cbbbbbbbbbbbbbbbbbbbbbbbb' } }, resumeContext)))
      .resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    const admitted = await pressThroughHome('account_automation', 'resume-ingress');
    expect(admitted, JSON.stringify(admitted)).toMatchObject({ ok: true, result: { status: 'opened', sessionId } });
    expect(host.requests.some(request => request.path.startsWith('/v2/sessions/') && request.sessionActionAuthorized)).toBe(true);
    expect(host.requests.filter(request => request.path.startsWith('/v2/sessions/'))
      .every(request => request.bearer === `Bearer ${credentials.token}` || request.sessionActionAuthorized)).toBe(true);
    // The replay owner reconstructs this original private context after the
    // deciding caller has selected the executor. Resume must not use that
    // caller's broader closure in place of the original permission ceiling.
    const originalContext: RpcActionExecutorContext = { ...resumeAdmission, requesterSessionBootstrap: callerCustody!, surface: 'ui',
      authority: 'account_automation', serverId: 'srv_portable_bob_home' };
    const contextualExecutor = createActionExecutor(createCliActionDeps({ token: credentials.token, credentials, sessionId: '', mode: 'plain', ctx: null,
      serverId: attribution.serverId, serverIdentityId: 'srv_portable_bob_home', serverHttpBaseUrl: origin,
      machineActionDirectTargetTransport: { machineId: 'machine', invoke: (method, request, localOptions) => {
        const delivered: RpcActionExecutorContext | undefined = localOptions?.localActionContext;
        return rpc.invokeLocal(method, request, { ...localOptions, rpcContext: { ...options.rpcContext,
          callerAuthority: delivered?.authority ?? 'present_user', callerInputConstraints: delivered?.callerInputConstraints } });
      } },
    }));
    const resumedWithOrigin = await runWithServerHttpBaseUrl(origin, () => contextualExecutor.execute('session.open', openInput, originalContext));
    expect(resumedWithOrigin, JSON.stringify(resumedWithOrigin)).toMatchObject({ ok: true, result: { status: 'opened', sessionId } });
    expect(launched.at(-1)?.callerInputConstraints).toEqual(constraints);
    const resumedFromMetadata = await runWithServerHttpBaseUrl(origin, () => contextualExecutor.execute('session.open', {
      serverId: 'srv_portable_bob_home', sessionId, intent: 'resume',
    }, originalContext));
    expect(resumedFromMetadata, JSON.stringify(resumedFromMetadata)).toMatchObject({ ok: true, result: { status: 'opened', sessionId } });
    expect(launched.at(-1)?.callerInputConstraints).toEqual(constraints);
    const admittedLaunches = launched.length;
    await expect(rpc.invokeLocal(RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE, input, {
      rpcContext: { ...options.rpcContext, machineAdmission: { ...machineAdmission, actorAccountId: 'eve' } },
    })).resolves.toMatchObject({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
      errorDetail: { kind: 'launch_error', code: 'requester_session_custody_unavailable' } });
    expect(launched).toHaveLength(admittedLaunches);
    host.setAccess(false);
    await expect(resolve(sessionId)).resolves.toBeNull();
    await expect(access(requesterCredentialOwner.requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId, attribution })))
      .rejects.toMatchObject({ code: 'ENOENT' });
    await expect(rpc.invokeLocal(RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE, input, options))
      .resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN', effectAttempted: false });
    await expect(resume()).resolves.toMatchObject({ ok: false });
    expect(launched).toHaveLength(admittedLaunches);
  });

  it.skipIf(process.platform === 'win32').each(['bob', 'alice'])('carries authenticated Account admission into managed ACP first use (custodian %s)', async custodianAccountId => {
    const host = await home({ custodianAccountId });
    vi.stubEnv('HAPPIER_HOME_DIR', directory!);
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary });
    const prepared = await admitRequesterSessionBootstrap({
      bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials(credentials) },
      provenRequest: { request: null },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      context: { signal: new AbortController().signal, machineAdmission: { actorAccountId: 'bob', custodianAccountId, machineId: 'machine', installationId: 'installation', role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: current },
    });
    if (!prepared) throw new Error('Missing admitted custody');
    const context = prepared.admitted.savedSecretOperationContext;
    const record = AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{ id: 'custodian-managed', name: 'custodian-managed', title: 'Managed', createdAt: 1, updatedAt: 1,
      launch: { kind: 'npm', package: '@fixture/agent', version: '1.2.3', args: ['--acp'] }, env: { HAPPIER_HOME_DIR: { t: 'literal', v: join(directory!, 'authored-home') } },
    }] });
    expect(await context.commitAcpCatalog({ catalog: { status: 'ready', record, revision: 1 } }))
      .toMatchObject({ status: 'ready', revision: 1 });
    host.setAcpCatalog(record);
    const command = resolveAgentCliManagedCommandPathForRuntime(getAcpNpmRuntimeSpec(record.definitions[0]!, 'bob')!, { processEnv: process.env });
    await mkdir(dirname(command), { recursive: true }); await writeFile(command, '#!/bin/sh\nexit 0\n'); await chmod(command, 0o755);
    const workspace = join(dirname(dirname(command)), 'workspace');
    await mkdir(join(workspace, 'node_modules', '@fixture', 'agent'), { recursive: true });
    await writeFile(join(workspace, 'node_modules', '@fixture', 'agent', 'package.json'), JSON.stringify({ name: '@fixture/agent', version: '1.2.3', bin: { actual: 'agent.js' } }));
    await mkdir(join(workspace, 'node_modules', '.bin'), { recursive: true });
    await writeFile(join(workspace, 'node_modules', '.bin', 'actual'), '#!/bin/sh\nexit 0\n'); await chmod(join(workspace, 'node_modules', '.bin', 'actual'), 0o755);
    const launch = await resolveAccountConfiguredAcpLaunch('custodian-managed', context);
    await expect(launch.resolveHostLaunch({ cwd: directory! })).resolves.toMatchObject({ command, args: ['--acp'], env: { HAPPIER_HOME_DIR: join(directory!, 'authored-home') } });
    const handlers = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {} });
    const owner = createAgentInstallJobOwner({ accountId: custodianAccountId, readTrackedSessions: () => [], readAcpCatalog: () => undefined,
      readRegistry: () => ({ agents: [{ id: 'custom-acp', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1,
        pluginId: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1.pluginId }] }) });
    try {
      registerMachineAgentInstallJobRpcHandlers({ owner, rpcHandlerManager: handlers });
      if (custodianAccountId !== 'bob') {
        const ingress = { signal: new AbortController().signal, requesterSessionBootstrap: prepared.admitted,
          machineAdmission: { actorAccountId: 'bob', custodianAccountId, machineId: 'machine', installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
          verifyMachineAdmissionCurrent: current };
        const installed = DaemonAgentInstallStartResponseSchema.parse(await handlers.invokeLocal(RPC_METHODS.DAEMON_AGENTS_INSTALL_START,
          { agentId: 'custom-acp', definitionId: record.definitions[0]!.id, intent: 'install', consent: { vendorRecipe: false } }, { rpcContext: ingress }));
        expect(installed.ok).toBe(true); if (!installed.ok) throw new Error('Foreign install was not admitted');
        await vi.waitFor(() => expect(owner.read({ jobId: installed.jobId, cursor: 0 }, 'bob')).toMatchObject({ done: true, outcome: { kind: 'succeeded' } }));
        const custodianJobs = owner.list(custodianAccountId);
        expect(custodianJobs.ok).toBe(true);
        if (!custodianJobs.ok) throw new Error('Custodian job list unavailable');
        expect(custodianJobs.jobs).toEqual([]);
        expect(host.requests.filter(request => request.path === '/v1/account/entity-rows/acp').every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
        expect(await handlers.invokeLocal(RPC_METHODS.DAEMON_AGENTS_INSTALL_READ, { jobId: installed.jobId, cursor: 0 }, { rpcContext: { ...ingress,
          machineAdmission: { ...ingress.machineAdmission, actorAccountId: custodianAccountId } } })).toMatchObject({ ok: false, errorCode: 'job_not_found' });
      }
    } finally { await owner.shutdown(); }
    await prepared.cleanupOnFailure();
  });
  it('hydrates a sealed handoff preflight for an ephemeral requester read without retaining transfer custody', async () => {
    const host = await home({ creationMachineId: 'source-machine' });
    const hydrate = sessionLifecycleRpc.withSessionHandoffRequesterBootstrap;
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const request = { kind: 'requester_session_handoff_preflight_bootstrap_v1' as const,
      input: { sessionId: 'session', sourceMachineId: 'source-machine', targetMachineId: 'machine',
        targetPath: '/destination', sourceSessionStorageMode: 'persisted' as const },
      requesterBootstrap: { v: 1 as const, disposition: 'ordinary_requester' as const,
        credentials: encodeStoredCredentials(credentials) } };
    const sealed = sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1({ request,
      installationId: 'installation', installationPublicKey: host.keyPair.publicKey,
      randomBytes: length => new Uint8Array(length).fill(7) });
    const boundary = { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_requester_home',
      readInstallation: async () => ({ machineId: 'machine', identity: { installationId: 'installation',
        version: 1 as const, createdAt: 1, publicKey: Buffer.from(host.keyPair.publicKey).toString('base64url'),
        privateKey: Buffer.from(host.keyPair.secretKey).toString('base64url') } }) };
    let bootstrap: requesterCredentialOwner.AdmittedRequesterSessionBootstrap | undefined;
    const context = { signal: new AbortController().signal, callerAuthority: 'present_user' as const,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
        installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
      verifyMachineAdmissionCurrent: current };
    const result = await hydrate({ method: RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3,
      input: sealed, context, boundary, handler: async (_input, admitted) => {
        bootstrap = admitted?.requesterSessionBootstrap;
        return { ok: true, sessionId: bootstrap?.getBoundSessionId(), current: await bootstrap?.isCurrent() };
      } });
    expect(result).toEqual({ ok: true, sessionId: 'session', current: true });
    expect(host.requests.every(request => request.path.endsWith('/admission/verify') || request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    expect(host.requests.some(request => request.path.includes('/access-keys/'))).toBe(false);
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution })).toEqual({ status: 'ready', bindings: [] });
    expect(await bootstrap?.isCurrent()).toBe(false);
    expect(await hydrate({ method: RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3,
      input: { ...sealed, input: { ...sealed.input, sessionId: 'another-session' } }, context, boundary,
      handler: async () => ({ ok: true }) })).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    const cancelled = new AbortController();
    const cancellation = new Error('Caller cancelled native preflight');
    await expect(hydrate({ method: RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3,
      input: sealed, context: { ...context, signal: cancelled.signal }, boundary,
      handler: async (_input, admitted) => {
        bootstrap = admitted?.requesterSessionBootstrap;
        cancelled.abort(cancellation);
        cancelled.signal.throwIfAborted();
        return { ok: true };
      } })).rejects.toBe(cancellation);
    expect(await bootstrap?.isCurrent()).toBe(false);
  });
  it('signs the exact requester Session currentness purpose without pretending to spawn a Session', async () => {
    const host = await home();
    expect(await verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary })).toBe(true);
  });
  it.each(['own handoff', 'foreign handoff'] as const)('binds target prepare to the requester Account (%s)', async handoff => {
    const host = await home({ creationMachineId: 'source-machine' });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => undefined,
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
        resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation',
        verifyMachineAdmission: current }) });
    const registration = { rpcHandlerManager: rpc, runtimeConfig: { activeServerDir: directory! },
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_requester_home' } };
    registerMachineSessionHandoffRpcHandlers(registration);
    const sourceExports = createSessionHandoffSourceExportStore({ activeServerDir: directory! });
    if (handoff === 'foreign handoff') {
      await sourceExports.save({ handoffId: 'handoff', sessionId: 'other-session', sourceMachineId: 'other-source',
        targetMachineId: 'machine', exportedAtMs: 1 });
    }
    const before = host.requests.length;
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice',
      machineId: 'machine', installationId: 'installation', role: 'use', encryptionMode: 'plain' } as const;
    const result = await rpc.handleRequest({ method: `machine:${RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3}`,
      callerAuthority: 'present_user', machineAdmission,
      params: { kind: 'requester_session_handoff_bootstrap_v1', input: { handoffId: 'handoff', operationId: 'prepare',
        sessionId: 'session', sourceMachineId: 'source-machine', targetMachineId: 'machine',
        negotiatedTransportStrategy: 'direct_peer', sourceSessionStorageMode: 'persisted', targetPath: '/destination',
        handoffMetadataV2: { agentBundleTransferPublication: { transferId: 'session-handoff:handoff:agent-bundle-file',
          sizeBytes: 0, manifestHash: `sha256:${'0'.repeat(64)}` } } },
      requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials({ ...credentials }) } } });
    if (handoff === 'foreign handoff') {
      expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      expect(await sourceExports.load('handoff')).toMatchObject({ sessionId: 'other-session', sourceMachineId: 'other-source' });
    } else {
      // The target enforces requester placement after binding the caller's custody.
      expect(result).toMatchObject({ ok: false, errorCode: 'agent_isolation_unavailable' });
    }
    const reads = host.requests.slice(before).filter(request => request.path !== '/v1/machines/machine/admission/verify');
    expect(reads.some(request => request.path.startsWith('/v2/sessions/session'))).toBe(true);
    expect(reads.every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);

    const custody = await admitRequesterSessionBootstrap({
      bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials(credentials) },
      provenRequest: { request: null },
      boundary: registration.requesterBootstrapBoundary,
      context: { signal: new AbortController().signal, machineAdmission, verifyMachineAdmissionCurrent: current },
      existingSessionId: 'session',
    });
    if (!custody || !await custody.admitted.bindExistingSession('session')) throw new Error('Missing guest Session custody');
    try {
      // Home signature verification is the ingress boundary here. The receiving RPC and persisted job are real.
      const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-handoff-continuation', binding: {
        accountId: 'bob', custodianAccountId: 'alice', authentication: { kind: 'account', tokenEpoch: 1 },
        serverIdentityId: 'srv_requester_home', machineId: 'machine', installationId: 'installation',
        actionId: 'session.handoff.status.get', requestId: 'root-request', requestEnvelopeDigest: 'a'.repeat(43),
        target: { kind: 'machine', machineId: 'machine' },
        handoffAdmission: { sessionId: 'session', sourceMachineId: 'source-machine', targetMachineId: 'machine',
          sourceInstallationId: 'source-installation', targetInstallationId: 'installation' },
        handoffContinuation: { handoffId: 'handoff', rootRequestId: 'root-request', rootRequestEnvelopeDigest: 'b'.repeat(43) },
      } });
      const status = await rpc.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3, { handoffId: 'handoff' }, {
        admissionResult: { ok: true }, rpcContext: { callerAuthority: 'present_user', machineAdmission,
          verifyMachineAdmissionCurrent: current, callerInputAuthorization: authorization,
          requesterSessionBootstrap: custody.admitted },
      });
      if (handoff === 'foreign handoff') expect(status).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      else expect(status).toMatchObject({ handoffId: 'handoff', status: { status: 'pending' } });
    } finally { await custody.cleanupOnFailure(); }
  });
  it('retains the cross-Account Separate-users handoff requester for signed status after pending prepare', async () => {
    const host = await home({ creationMachineId: 'source-machine' });
    const { prepareMemberSessionHandoffImport } = await import('@/session/handoff/agentBundle/memberImport');
    const { deriveAgentIsolationMemberIdentity } = await import('@/daemon/agentIsolation/provisioning');
    const { createSessionHandoffPrepareTargetJobStore } = await import('@/session/handoff/prepare/sessionHandoffPrepareTargetJobStore');
    const homeId = 'srv_requester_home';
    const nativeIdentity = deriveAgentIsolationMemberIdentity({ requester: attribution, homeServerIdentityId: homeId });
    const member = { ...nativeIdentity, agentUid: 997, agentGid: 987 };
    const readMember = async () => ({ identity: member, daemonObservation: {
      daemonIdentity: 'nonRoot' as const, daemonUid: 1000, daemonUsername: 'daemon', daemonPrimaryGroup: 'daemon',
    } });
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice',
      machineId: 'machine', installationId: 'installation', role: 'use', encryptionMode: 'plain' } as const;
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {} });
    const trackedSessions = new Map<SessionTrackingKey, TrackedSession>();
    const registry = new ConnectedServiceRuntimeRegistry();
    const materializationDir = join(directory!, 'materialized');
    const control = sessionControlFixture = await createRequesterSessionControlRuntimeFixture({
      happyHomeDir: directory!, activeServerDir: directory!, serverId: attribution.serverId, serverHttpBaseUrl: origin,
      machineId: 'machine', custodianAccountId: 'alice', credentials, connectedServicesMaterializationBaseDir: materializationDir,
      registry, trackedSessions, getRequester: () => null, resolveQualifiedConnectedAccountV4Support: () => 'indeterminate',
    });
    const resolve = requesterCredentialOwner.createRequesterSessionRuntimeContextResolver({
      trackedSessions,
      getCreateRuntime: () => (bootstrap, signal) => createRequesterSessionRuntimeContext({
        bootstrap, signal, providerAccountUsageStore: createProviderAccountUsageStore(), activeServerDir: directory!,
        connectedServicesMaterializationBaseDir: materializationDir, resolveQualifiedConnectedAccountV4Support: () => 'indeterminate',
        coordinatorInput: { machineId: 'machine', machineIdProvider: () => 'machine', runtimeId: 'runtime', happyHomeDir: directory!,
          logger: { debug: () => {}, info: () => {}, warn: () => {} },
          processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: trackedSessions, connectedServiceRuntimeRegistry: registry,
          connectedServiceAuthGroupPreTurnSwitchCoordinator: control.runtime.connectedServiceAuthGroupPreTurnSwitchCoordinator },
      }),
      recoverBootstrap: ({ sessionId, attribution: expectedAttribution, signal }) =>
        requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!, sessionId,
          serverId: attribution.serverId, expectedAttribution, signal, serverHttpBaseUrl: origin,
          machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => homeId } }),
    });
    const transfer = createDeferred();
    const jobs = createSessionHandoffPrepareTargetJobStore({ activeServerDir: directory! });
    const handoffId = 'handoff';
    let prepareBootstrap: requesterCredentialOwner.AdmittedRequesterSessionBootstrap | undefined;
    registerMachineSessionHandoffRpcHandlers({
      rpcHandlerManager: rpc, runtimeConfig: { activeServerDir: directory! }, localMachineId: 'machine',
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => homeId },
      requesterSessionRuntime: { serverId: attribution.serverId, resolve, release: runtime => runtime.dispose() },
      prepareMemberImport: context => {
        prepareBootstrap = context?.requesterSessionBootstrap;
        return prepareMemberSessionHandoffImport(context, { platform: 'linux', agentIsolation: {
          read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1',
            status: { kind: 'unavailable', code: 'provisioning_unavailable' }, workspaceRoots: [] }),
          readMember,
        } });
      },
      acquirePayloadTransport: async () => ({ strategy: 'direct_peer', release: async () => {},
        requestPayload: async () => {
          await transfer.promise;
          throw new Error('Fixture transfer closed');
        },
      }),
    });
    const phase = (actionId: 'session.handoff.prepare_target' | 'session.handoff.status.get' | 'session.handoff.abort') => ({
      admissionResult: { ok: true as const },
      rpcContext: {
        callerAuthority: 'account_automation' as const, machineAdmission, verifyMachineAdmissionCurrent: current,
        // Home signature verification terminates at this authenticated ingress.
        callerInputAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-handoff-continuation', binding: {
          accountId: 'bob', custodianAccountId: 'alice', authentication: { kind: 'account', tokenEpoch: 1 },
          admittedMachineRole: machineAdmission.role,
          serverIdentityId: homeId, machineId: 'machine', installationId: 'installation',
          actionId, requestId: 'root-request', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
          handoffAdmission: { sessionId: 'session', sourceMachineId: 'source-machine', targetMachineId: 'machine',
            sourceInstallationId: 'source-installation', targetInstallationId: 'installation' },
          handoffContinuation: { handoffId, rootRequestId: 'root-request', rootRequestEnvelopeDigest: 'b'.repeat(43) },
        } }),
      },
    });
    const prepare = async (targetPath: string) => rpc.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3, {
      kind: 'requester_session_handoff_bootstrap_v1',
      input: { handoffId, sessionId: 'session', sourceMachineId: 'source-machine', targetMachineId: 'machine',
        stateTransfer: 'transfer', workspaceAction: { kind: 'none' }, targetPath,
        negotiatedTransportStrategy: 'direct_peer', sourceSessionStorageMode: 'persisted',
        handoffMetadataV2: { agentBundleTransferPublication: { transferId: `session-handoff:${handoffId}:agent-bundle-file`,
          sizeBytes: 0, manifestHash: `sha256:${'0'.repeat(64)}`, endpointCandidates: [
            { kind: 'http', url: 'http://127.0.0.1:1111', expiresAt: Date.now() + 60_000, authorizationToken: 'fixture' },
          ] } } },
      requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: await encodeRequesterCredentials(credentials) },
    }, phase('session.handoff.prepare_target'));
    const custodyPath = requesterCredentialOwner.requesterSessionCredentialPath({
      happyHomeDir: directory!, sessionId: 'session', attribution,
    });
    try {
      await expect(prepare('/outside-member-root')).resolves.toMatchObject({
        ok: false, errorCode: 'workspace_private_checkout_review_required',
      });
      await expect(access(custodyPath)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(prepare(member.workspaceRoot)).resolves.toMatchObject({ handoffId, status: { status: 'pending' } });
      await expect(access(custodyPath)).resolves.toBeUndefined();
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3, { handoffId },
        phase('session.handoff.status.get'))).resolves.toMatchObject({ handoffId, status: { status: 'pending' } });
      transfer.resolve();
      await expect.poll(() => prepareBootstrap?.isCurrent()).toBe(false);
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3, { handoffId },
        phase('session.handoff.status.get'))).resolves.toMatchObject({ handoffId, status: { status: 'awaiting_recovery' } });
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3, { handoffId, reason: 'cancelled' },
        phase('session.handoff.abort'))).resolves.toMatchObject({ handoffId, status: { status: 'aborted' } });
      await expect(access(custodyPath)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(prepare(member.workspaceRoot)).resolves.toMatchObject({ handoffId, status: { status: 'aborted' } });
      await expect(access(custodyPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      transfer.resolve();
      try {
        if (await jobs.findByHandoffId(handoffId)) {
          await expect.poll(async () => (await jobs.findByHandoffId(handoffId))?.status.status)
            .toMatch(/^(awaiting_recovery|aborted)$/);
        }
      } finally {
        if (await prepareBootstrap?.isCurrent()) await prepareBootstrap?.dispose();
      }
    }
  });

  it('uses admitted requester credentials at the source handoff coordinator instead of the daemon sign-in', async () => {
    const sessionId = `c${'b'.repeat(24)}`;
    const host = await home({ sessionId });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId,
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: sessionId, preparedSessionId: sessionId });
    if (!custody) throw new Error('Missing requester bootstrap');
    const daemonFile = join(directory!, 'daemon-access.key');
    await writePrivateOwnerFile({ path: daemonFile,
      contents: JSON.stringify(encodeStoredCredentials({ token: 'alice-daemon', encryption: null })) });
    const controller = new WorkspaceSyncController({
      adapter: createWorkspaceSyncMutagenAdapter({ resolveWorkspaceRef: () => null,
        // Genuine engine transport; this handoff does not request workspace synchronization.
        send: async () => { throw new Error('Unexpected Mutagen request'); } }),
      lifecycle: { start: async () => { throw new Error('Unexpected sidecar spawn'); }, stop: async () => undefined },
      localServerId: attribution.serverId, localMachineId: 'machine', resolveWorkspaceRef: () => null,
      rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory: join(directory!, 'workspace-locks') }),
    });
    const coordinate = createTrackedSessionHandoffCoordinator({ expectedAccountServerId: attribution.serverId,
      readCredentials: async () => decodeStoredCredentials(JSON.parse(await readFile(daemonFile, 'utf8'))),
      workspaceSyncAdapter: createWorkspaceSyncHandoffAdapter({ sync: controller,
        bootstrap: async () => { throw new Error('Unexpected workspace materialization'); } }),
      // Genuine target RPC boundary: the target's capability preflight (1c5887800c6) precedes the source Start; nothing else may be called.
      callMachine: async ({ method }) => {
        if (method === RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET) return { protocolVersion: 3, atomicTargetResume: false, targetCleanup: false };
        throw new Error('Unexpected target RPC');
      },
    });
    const before = host.requests.length;
    const input = { operationId: 'handoff-operation', actionInput: { sessionId, targetMachineId: 'destination', targetPath: '/target' },
      context: { surface: 'rpc' as const, requesterSessionBootstrap: custody.admitted }, signal: new AbortController().signal,
      start: async () => ({ ok: false as const, errorCode: 'source_export_refused', error: 'source_export_refused' }),
      publishOwnerUpdate: () => undefined };
    const result = await runWithServerHttpBaseUrl(origin, () => coordinate(input));
    expect(result).toMatchObject({ ok: false, errorCode: 'source_export_refused' });
    const reads = host.requests.slice(before).filter(request => request.path !== '/v1/machines/machine/admission/verify');
    expect(reads.some(request => request.path.startsWith(`/v2/sessions/${sessionId}`)), JSON.stringify(reads.map(request => request.path))).toBe(true);
    expect(reads.every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
  });
  it('adopts the exact existing requester Session on the destination without rewriting its source creation recipe', async () => {
    const host = await home({ creationMachineId: 'source-machine' });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: 'session', preparedSessionId: 'session' });
    if (!custody) throw new Error('Missing requester bootstrap');
    // New creation still requires a recipe bound to this Machine, unlike existing-Session handoff adoption.
    expect(await custody.admitted.bindSession('session', host.correspondence.sessionCreationTag)).toBeNull();
    const bindExisting = Reflect.get(custody.admitted, 'bindExistingSession');
    expect(typeof bindExisting).toBe('function');
    if (typeof bindExisting !== 'function') throw new Error('Missing existing Session custody adoption');
    expect(await bindExisting('different-session')).toBeNull();
    const bound = await bindExisting('session');
    expect(bound).not.toBeNull();
    if (!bound) throw new Error('Missing bound requester custody');
    expect(JSON.parse(await readFile(bound.path, 'utf8'))).toMatchObject({ sessionId: 'session', attribution,
      credentials: { token: credentials.token } });
    expect(custody.admitted.getBoundSessionId()).toBe('session');
    expect(await custody.admitted.isCurrent()).toBe(true);
    expect(host.correspondence.recipe.execution.machineId).toBe('source-machine');
    host.setAccess(false);
    expect(await bindExisting('session')).toBeNull();
  });
  it.each(['disposed', 'different-parent', 'admitted'] as const)('keeps %s stop on the exact admitted requester Session before the process boundary', async state => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: 'session', preparedSessionId: 'session' });
    if (!custody) throw new Error('Missing requester bootstrap');
    const stopped: string[] = [];
    // This callback is the genuine process-stop boundary; all custody/admission remains real.
    const executor = createMachineSessionStopLifecycleActionExecutor({ stopSession: async sessionId => {
      stopped.push(sessionId); return { status: 'requested' }; } });
    if (state === 'disposed') await custody.admitted.dispose();
    const result = await executor.execute('session.stop', { sessionId: state === 'different-parent' ? 'different-session' : 'session' }, {
      surface: 'rpc', signal: new AbortController().signal, requesterSessionBootstrap: custody.admitted,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
        installationId: 'installation', role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: current });
    if (state === 'admitted') {
      expect(result).toMatchObject({ ok: true, result: { status: 'requested' } }); expect(stopped).toEqual(['session']);
    } else { expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable' }); expect(stopped).toEqual([]); }
  });
  it.each(['disposed', 'different-parent', 'admitted'] as const)('keeps %s handoff metadata reads in the exact requester custody', async state => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: 'session', preparedSessionId: 'session' });
    if (!custody) throw new Error('Missing requester bootstrap');
    if (state === 'disposed') await custody.admitted.dispose();
    const before = host.requests.filter(request => request.path.startsWith('/v2/sessions/')).length;
    const metadata = await runWithServerHttpBaseUrl(origin, () => loadSessionHandoffRemoteMetadata(
      state === 'different-parent' ? 'different-session' : 'session', {
        signal: new AbortController().signal, requesterSessionBootstrap: custody.admitted,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
          installationId: 'installation', role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: current,
      }));
    const reads = host.requests.filter(request => request.path.startsWith('/v2/sessions/')).slice(before);
    if (state === 'admitted') {
      expect(metadata).toMatchObject({ path: '/workspace', codexSessionId: 'same-native-session' });
      expect(reads.length).toBeGreaterThan(0);
      expect(reads.every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    } else { expect(metadata).toBeNull(); expect(reads).toEqual([]); }
  });
  it.each(['disposed', 'different-parent'] as const)('refuses %s continue before requester or custodian Account effects', async state => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: 'session', preparedSessionId: 'session' });
    if (!custody) throw new Error('Missing requester bootstrap');
    const input = SessionContinueWithReplayRpcParamsSchema.parse({ directory: '/workspace',
      backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
      replay: { previousSessionId: state === 'different-parent' ? 'different-session' : 'session' } });
    runtimeFixture ??= await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.codex'] } });
    const bridge = getSessionHostBridge();
    await expect(bridge.resolveContinueWithReplayBackendTarget({ backendTarget: input.backendTarget })).resolves.toMatchObject({ ok: true });
    const handler = createContinueWithReplayLifecycleActionHandler({ sessionHostBridge: bridge,
      spawnSession: async () => { throw new Error('Unexpected physical launch'); } });
    const executor = createSessionLifecycleRpcActionExecutor({ 'session.continue_with_replay': handler });
    if (state === 'disposed') await custody.admitted.dispose();
    const before = host.requests.filter(request => request.path.startsWith('/v2/sessions/')).length;
    const result = await executor.execute('session.continue_with_replay', input, { surface: 'rpc',
      signal: new AbortController().signal, requesterSessionBootstrap: custody.admitted,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
        installationId: 'installation', role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: current });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { type: 'error',
      errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE } });
    expect(host.requests.filter(request => request.path.startsWith('/v2/sessions/'))).toHaveLength(before);
  });
  it.each(['disposed', 'different-parent', 'admitted'] as const)('keeps %s fork preflight bound to the original requester Session through the lifecycle Action adapter', async (state) => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: 'session', preparedSessionId: 'session' });
    if (!custody) throw new Error('Missing requester bootstrap');
    const effects: string[] = [];
    const fork = createForkSessionLifecycleActionHandler({ sessionHostBridge: getSessionHostBridge(), handlers: {
      spawnSession: async () => { effects.push('spawn'); return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'Unexpected spawn' }; },
      stopSession: async () => { effects.push('stop'); return false; },
    } });
    const executor = createSessionLifecycleRpcActionExecutor({ 'session.fork': fork });
    const context = { surface: 'rpc' as const, signal: new AbortController().signal,
      requesterSessionBootstrap: custody.admitted, machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice',
        machineId: 'machine', installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
      verifyMachineAdmissionCurrent: current };
    if (state === 'disposed') await custody.admitted.dispose();
    const before = host.requests.filter(request => request.path === '/v2/sessions/session').length;
    const input = SessionForkRpcParamsSchema.parse({ v: 1,
      parentSessionId: state === 'different-parent' ? 'different-session' : 'session',
      forkPoint: { type: 'latest' }, strategy: 'replay' });
    if (state === 'admitted') runtimeFixture ??= await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.codex'] } });
    const result = await executor.execute('session.fork', input, context);
    expect(effects).toEqual([]);
    if (state === 'admitted') {
      // This fixture deliberately has no executable backend. It establishes
      // the real Account preflight, not native fork or physical launch evidence.
      const reads = host.requests.filter(request => request.path === '/v2/sessions/session').slice(before);
      expect(reads.length).toBeGreaterThan(0);
      expect(reads.every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    } else {
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { ok: false, errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE } });
      expect(host.requests.filter(request => request.path === '/v2/sessions/session')).toHaveLength(before);
    }
    await custody.cleanupOnFailure();
  });

  it.each([
    { selectedSeq: 7, errorCode: 'session_transcript_stored_content_unavailable' },
    { selectedSeq: 0, errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST },
  ])('retains the Fork refusal for selected seq $selectedSeq in a signed Action on another Account’s Machine', async ({
    selectedSeq, errorCode,
  }) => {
    const sessionId = 'c123456789012345678901234';
    const machineId = attribution.machineId;
    const homeId = 'srv_requester_home';
    const host = await home({ sessionId, sessionSeq: 7, requesterReadsOnly: true, transcriptStoredContentUnavailable: true });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId,
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current, boundSessionId: sessionId, preparedSessionId: sessionId });
    if (!custody) throw new Error('Missing retained requester custody');
    onTestFinished(custody.cleanupOnFailure);
    runtimeFixture ??= await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.codex'] } });
    const method = RPC_METHODS.SESSION_FORK;
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId,
      installationId: attribution.installationId, role: 'use', encryptionMode: 'plain' } as const;
    const rpc = new RpcHandlerManager({ scopePrefix: machineId, encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, {
        machineId, resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => attribution.installationId,
        resolveHomeServerIdentityId: async () => homeId, verifyMachineAdmission: current,
      }) });
    const fork = createForkSessionLifecycleActionHandler({ sessionHostBridge: getSessionHostBridge(), handlers: {
      spawnSession: async () => { throw new Error('Selected-message refusal must precede launch'); },
      stopSession: async () => { throw new Error('Selected-message refusal must not stop the parent'); },
    }, deps: { currentMachineId: machineId } });
    sessionLifecycleRpc.registerSessionLifecycleRpcHandlers({ rpcHandlerManager: rpc,
      actionIds: ['session.fork'], actionExecutor: createSessionLifecycleRpcActionExecutor({ 'session.fork': fork }) });
    const authentication = { kind: 'account', tokenEpoch: 1 } as const;
    const principal = { accountId: 'bob', authentication, authority: 'present_user' } as const;
    const target = { kind: 'session', sessionId } as const;
    const envelope = { v: 1 as const, requestId: 'fork-cutoff', target,
      input: { sessionId, forkPoint: { type: 'seq' as const, upToSeqInclusive: selectedSeq }, strategy: 'replay' as const } };
    const authorization = sealExternalActionRequesterAccountContextV1({ authorization: { v: 1, token: 'home-fork-root',
      binding: { accountId: 'bob', custodianAccountId: 'alice', authentication, accountEncryptionMode: 'plain',
        serverIdentityId: homeId, machineId, installationId: attribution.installationId,
        actionId: 'session.fork', requestId: envelope.requestId, target,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } },
      credentials: { token: credentials.token }, accountProofKeys: resolveAccountProofKeys(credentials), purpose: { kind: 'external_action' },
      ...installationRecipientFixture(host.keyPair), randomBytes: tweetnacl.randomBytes });
    host.setSessionActionAuthorization(authorization);
    const result = await executeExternalAction({ actionId: 'session.fork', envelope, principal,
      currentMachineId: machineId, currentAccountId: 'alice', currentServerId: attribution.serverId,
      currentInstallationId: attribution.installationId, executionAuthorization: authorization, machineAdmission,
      externalActionMachineRequestPrivateKey: host.keyPair.secretKey, verifyExecutionAuthorization: current,
      executor: createActionExecutor(createUnavailableActionTransportDeps()),
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'alice-daemon', encryption: null }, serverApiUrl: origin }),
      prepareRequesterAccountContext: async request => {
        let resolveTarget: ReturnType<typeof createDaemonExternalActionTargetResolver> | undefined;
        const prepared = await prepareRequesterAccountActionContext({ ...request, purpose: { kind: 'external_action' },
          machineId, installationId: attribution.installationId, installationPrivateKey: host.keyPair.secretKey,
          serverId: attribution.serverId, serverIdentityId: homeId, serverHttpBaseUrl: origin, isCurrent: current,
          createExecutor: requester => {
            resolveTarget = createDaemonExternalActionTargetResolver({ credentials: requester.credentials, serverApiUrl: origin });
            return createActionExecutor(createCliActionDeps({ token: requester.credentials.token,
              credentials: requester.credentials, sessionId: '', mode: 'plain', ctx: null, serverId: attribution.serverId,
              serverIdentityId: homeId, serverHttpBaseUrl: origin, externalActionMachineRequestPrivateKey: host.keyPair.secretKey,
              externalActionMachineInstallationId: attribution.installationId,
              // The installed socket's local delivery is the boundary. Keep the
              // normal machine result decoder, lifecycle handler and Action envelope.
              machineActionDirectTargetTransport: { machineId, invoke: (requestedMethod, input, options) => {
                expect(requestedMethod).toBe(method);
                expect(options?.rpcContext?.machineAdmission).toEqual(machineAdmission);
                return rpc.invokeLocal(method, input, { ...options, rpcContext: {
                  ...options?.rpcContext, requesterSessionBootstrap: custody.admitted, verifyMachineAdmissionCurrent: current,
                } });
              } },
            }));
          },
        });
        return prepared && resolveTarget ? { ...prepared, resolveTarget } : null;
      },
    });
    expect(result, result.kind === 'invalid_request' ? JSON.stringify(result) : undefined).toMatchObject({
      kind: 'response', response: { v: 1, execution: { ok: false, errorCode } },
    });
    const transcriptReads = host.requests.filter(row => row.path.startsWith(`/v1/sessions/${sessionId}/messages`));
    if (selectedSeq === 0) {
      expect(transcriptReads).toEqual([]);
    } else {
      expect(result).toMatchObject({ response: { execution: {
        effectAttempted: false, failureCause: { phase: 'session.fork_cutoff', errorCode, httpStatus: 503 },
      } } });
      expect(JSON.stringify(result)).not.toContain('private transcript fixture detail');
      expect(host.requests.some(row => row.path === `/v2/sessions/${sessionId}` && row.sessionActionAuthorized)).toBe(true);
      expect(transcriptReads).toContainEqual(expect.objectContaining({
        url: expect.stringMatching(new RegExp(`/v1/sessions/${sessionId}/messages\\?.*beforeSeq=8`)),
        bearer: `Bearer ${credentials.token}`,
      }));
    }
    expect(host.requests.some(row => row.path === '/v1/sessions')).toBe(false);
  });

  it('projects full-sign-in and host visibility before requester approval without retaining credential material', async () => {
    const host = await home();
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
        serverHttpBaseUrl: origin, boundary: host.boundary }) });
    if (!custody) throw new Error('Missing requester bootstrap');
    const input = { executionTarget: { serverId: attribution.serverId, machineId: attribution.machineId },
      directory: { kind: 'path', path: '/workspace' },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } };
    const deps = createCliActionDeps({ token: credentials.token, credentials, sessionId: '', mode: 'plain', ctx: null,
      requesterSessionBootstrap: custody.admitted });
    const preview = await deps.buildApprovalPreview?.({ actionId: 'session.spawn_new', input,
      context: { surface: 'mcp' }, defaultPreview: { actionId: 'session.spawn_new', actionArgs: input, summary: 'Start Session' } });
    expect(preview).toMatchObject({ requesterCredentialDisclosure: {
      disposition: 'ordinary_requester', accountId: attribution.accountId, machineId: attribution.machineId,
      fullSignIn: true, selectedPurposeRuntimeAuth: true, hostCanInspectLocalProcess: true,
    } });
    expect(JSON.stringify(preview)).not.toContain(credentials.token);
    expect(JSON.stringify(preview)).not.toContain('requesterSessionBootstrap');
    await custody.cleanupOnFailure();
  });

  it('uses exact admitted Session credentials for serviceability and performs no read after custody disposal', async () => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      boundSessionId: 'session', preparedSessionId: 'session', verifyMachineAdmissionCurrent: current });
    if (!custody) throw new Error('Missing requester bootstrap');
    const options = { sessionId: 'session', credentials: { token: 'alice-daemon', encryption: null },
      requesterSessionBootstrap: custody.admitted };
    // HTTP is the genuine boundary. An unavailable socket is not evidence of
    // serviceability, but the reader must never use Alice's Account authority.
    await runWithServerHttpBaseUrl(origin, () => probeAlreadyRunningExistingSessionServiceability(options));
    const reads = host.requests.filter(request => request.path === '/v2/sessions/session');
    expect(reads).not.toHaveLength(0);
    expect(reads.every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    await custody.admitted.dispose();
    const before = reads.length;
    await runWithServerHttpBaseUrl(origin, () => probeAlreadyRunningExistingSessionServiceability(options));
    expect(host.requests.filter(request => request.path === '/v2/sessions/session')).toHaveLength(before);
    await custody.cleanupOnFailure();
  });

  it.each(['rpc', 'trusted-child'] as const)('launches the admitted lifecycle with actual %s requester custody and refuses it after custody disposal', async (originKind) => {
    const host = await home();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const custody = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current });
    expect(custody).not.toBeNull();
    if (!custody) throw new Error('Missing requester bootstrap');
    const launched: SpawnSessionOptions[] = [];
    const handler = createSpawnNewSessionLifecycleActionHandler({ serverId: attribution.serverId,
      // Physical process launch is the boundary, not Session admission or custody.
      spawnSession: async options => { launched.push(options); return { type: 'success', sessionId: 'bob-child' }; } });
    const input = { directory: '/workspace', machineId: attribution.machineId,
      backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
      sessionCreationTag: host.correspondence.sessionCreationTag, sessionCreationCorrespondence: host.correspondence };
    const context = { requesterSessionBootstrap: custody.admitted,
      ...(originKind === 'rpc' ? { machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
        installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const } } : {}),
      verifyMachineAdmissionCurrent: current };
    expect(await handler(input, context)).toMatchObject({ type: 'success', sessionId: 'bob-child' });
    expect(launched).toHaveLength(1);
    expect(launched[0]?.requesterSessionBootstrap).toBe(custody.admitted);
    expect(launched[0]?.requesterWorkAttributionV1).toEqual(attribution);
    host.setAccess(false);
    // This handler consumes an admitted invocation. A new request must pass
    // admission independently; Machine withdrawal does not dispose this one.
    expect(await handler(input, context)).toMatchObject({ type: 'success', sessionId: 'bob-child' });
    expect(launched).toHaveLength(2);
    await custody.admitted.dispose();
    expect(await handler(input, context)).toMatchObject({ type: 'error' });
    expect(launched).toHaveLength(2);
    await custody.cleanupOnFailure();
  });

  it('starts a Manage grantee Workflow agent Session with the Run admission role and no second Machine read', async () => {
    const host = await home({ custodianAccountId: 'alice' });
    host.setMachineRole('manage');
    const boundary = { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
      getObservedServerIdentityId: () => 'srv_workflow_home' };
    const transport = createWorkflowRunMachineTransport({ runId: 'manage-agent-run', credentials,
      requesterWorkAttributionV1: attribution, boundary,
      // The signed Run claim carries the role admitted for this installation.
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: attribution.machineId,
        installationId: attribution.installationId, role: 'manage', encryptionMode: 'plain' },
      isCurrent: async () => true,
      transport: { machineId: attribution.machineId, invoke: async () => { throw new Error('Unexpected Machine transport'); } } });
    let prepared: Awaited<ReturnType<typeof prepareWorkflowSessionRequester>> = null;
    try {
      const savedSecretOperationContext = await transport.resolveSavedSecretOperationContext();
      if (!savedSecretOperationContext) throw new Error('Missing admitted Workflow Run');
      const reads = host.readReturnedRows().machine;
      const startup = { credentials, attribution, boundary, savedSecretOperationContext,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice' },
        verifyMachineAdmissionCurrent: async () => true };
      prepared = await prepareWorkflowSessionRequester(startup);
      if (!prepared) throw new Error('Missing Workflow requester bootstrap');
      const launched: SpawnSessionOptions[] = [];
      const handler = createMachineSessionSpawnRpcHandler({ serverId: attribution.serverId,
        handlers: { spawnSession: async options => { launched.push(options); return { type: 'success', sessionId: 'manage-agent-child' }; } } });
      expect(await handler({ directory: '/workspace', machineId: attribution.machineId,
        backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
        sessionCreationTag: host.correspondence.sessionCreationTag, sessionCreationCorrespondence: host.correspondence },
      { requesterSessionBootstrap: prepared.admitted })).toMatchObject({ type: 'success', sessionId: 'manage-agent-child' });
      expect(launched).toHaveLength(1);
      expect(launched[0]?.requesterSessionBootstrap?.savedSecretOperationContext.machineAdmission)
        .toMatchObject({ actorAccountId: 'bob', custodianAccountId: 'alice', role: 'manage' });
      expect(host.readReturnedRows().machine).toBe(reads);
    } finally { await prepared?.cleanupOnFailure(); await transport.dispose(); }
  });

  it.each([false, true])('keeps admitted Workflow startup custody after observation ends but refuses released custody (released=%s)', async released => {
    const host = await home();
    const observation = new AbortController();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const prepared = await prepareWorkflowSessionRequester({ credentials, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home' },
      verifyMachineAdmissionCurrent: current, signal: observation.signal });
    if (!prepared) throw new Error('Missing Workflow requester bootstrap');
    prepared.admitted.bindRuntimeMachineAdmissionCurrentness(current);
    try {
      observation.abort();
      if (released) await prepared.cleanupOnFailure();
      const custody = await prepared.admitted.bindSession('session', host.correspondence.sessionCreationTag);
      if (released) expect(custody).toBeNull();
      else {
        expect(custody).not.toBeNull();
        expect(await prepared.admitted.isCurrent()).toBe(true);
        host.setAccess(false);
        expect(await prepared.admitted.isCurrent()).toBe(true);
        expect(await prepareWorkflowSessionRequester({ credentials, attribution,
          boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
            getObservedServerIdentityId: () => 'srv_workflow_home' },
          verifyMachineAdmissionCurrent: current })).toBeNull();
      }
    } finally { await prepared.cleanupOnFailure(); }
  });

  it.each([['plain', 'start', 'app'], ['e2ee', 'start', 'app'], ['plain', 'resume', 'app'], ['e2ee', 'resume', 'app'],
    // This computer claims a Run that the person's API token started with its own sign-in.
    ['plain', 'start', 'token']] as const)('opens a Session of the person signed in here from their own Workflow step like their own click (%s, %s, started from their %s)', async (mode, intent, startedFrom) => {
    const secret = new Uint8Array(32).fill(23);
    const host = await home({ custodianAccountId: 'bob', ...(mode === 'e2ee' ? { encryptionSecret: secret } : {}) });
    vi.stubEnv('HAPPIER_HOME_DIR', directory!);
    reloadConfiguration();
    onTestFinished(() => { vi.unstubAllEnvs(); reloadConfiguration(); });
    const own = { ...credentials, encryption: mode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
    const launched: SpawnSessionOptions[] = [];
    const receiver = new RpcHandlerManager({ scopePrefix: attribution.machineId, encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: attribution.machineId,
        resolveInstallationId: () => attribution.installationId, resolveCustodianAccountId: async () => 'bob',
        resolveHomeServerIdentityId: async () => 'srv_workflow_home',
        readAgentIsolation: () => ({ enabled: false, status: { kind: 'disabled' } }),
        verifyMachineAdmission: async () => true }) });
    sessionLifecycleRpc.registerPrivateSpawnSessionRpcHandlers({ rpcHandlerManager: receiver,
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home', installedCredentials: own },
      spawnLifecycleHandler: createSpawnNewSessionLifecycleActionHandler({ serverId: attribution.serverId,
        spawnSession: async options => { launched.push(options); return { type: 'success', sessionId: 'session' }; },
        // A resumed Session counts as started once its Agent opened.
        awaitAgentSessionOpen: async ({ sessionId }) => ({ status: 'opened', request: { sessionId, cwd: '/workspace', kind: 'resume',
          providerSessionId: 'native-session' } }),
        stopSession: async () => { throw new Error('An opened runner must not be retired'); } }) });
    const cancellation = new AbortController();
    const run = createWorkflowRunMachineTransport({ runId: 'own-run', credentials: own, requesterWorkAttributionV1: attribution,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'bob', machineId: attribution.machineId,
        installationId: attribution.installationId, role: 'manage', encryptionMode: mode },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home' },
      isCurrent: async () => !cancellation.signal.aborted,
      transport: { machineId: attribution.machineId, invoke: (method, input, options) => receiver.invokeLocal(method, input, options) } });
    const correspondence = { ...host.correspondence, recipe: { ...host.correspondence.recipe, identity: undefined,
      allowedTools: ['Read'], unlistedTools: 'deny' as const } };
    const open = () => run.transport.invoke(RPC_METHODS.SPAWN_HAPPY_SESSION, { directory: '/workspace', machineId: attribution.machineId,
      backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' }, permissionMode: 'read-only',
      ...(intent === 'resume' ? { type: 'resume-session', sessionId: 'session', resume: 'native-session' }
        : { type: 'spawn-in-directory', sessionCreationTag: correspondence.sessionCreationTag, sessionCreationCorrespondence: correspondence }) },
    { localActionContext: { executionRunWorkflowRunId: 'own-run', requesterWorkAttributionV1: attribution,
      ...(startedFrom === 'token' ? { actionCaller: { kind: 'workflowRun', runId: 'own-run', authorization: { admittedPermissionCeiling: 'default',
        principal: { kind: 'api', accountId: 'bob', principalId: 'bob', credentialId: 'token-of-bob' } } } } : {}) } });
    try {
      expect(await open()).toMatchObject({ type: 'success' });
      expect(launched).toHaveLength(1);
      expect(launched[0]!.requesterSessionBootstrap).toBeUndefined();
      // Who asked, and what the step allows.
      expect(launched[0]).toMatchObject({ requesterWorkAttributionV1: attribution, permissionMode: 'read-only',
        ...(intent === 'start' ? { allowedTools: ['Read'], unlistedTools: 'deny', sessionCreationCorrespondence: correspondence } : { existingSessionId: 'session' }) });
      // A stopped Run starts nothing more.
      cancellation.abort();
      expect(await open()).not.toMatchObject({ type: 'success' });
      expect(launched).toHaveLength(1);
    } finally { await run.dispose(); }
  });

  it.each(['started', 'refused'] as const)('gives a Session that a Workflow step of a guest opens its own requester custody after the Run ends (%s)', async launch => {
    const custodianAccountId = 'alice';
    const host = await home({ custodianAccountId });
    vi.stubEnv('HAPPIER_HOME_DIR', directory!);
    reloadConfiguration();
    onTestFinished(() => { vi.unstubAllEnvs(); reloadConfiguration(); });
    const requesterCredentials = credentials;
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials: requesterCredentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    let child: SpawnSessionOptions['requesterSessionBootstrap'];
    const receiver = new RpcHandlerManager({ scopePrefix: attribution.machineId, encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: attribution.machineId,
        resolveInstallationId: () => attribution.installationId, resolveCustodianAccountId: async () => custodianAccountId,
        resolveHomeServerIdentityId: async () => 'srv_workflow_home',
        readAgentIsolation: () => ({ enabled: false, status: { kind: 'disabled' } }),
        verifyMachineAdmission: async () => true }) });
    const installed = { token: createOtherComputerSignInToken(custodianAccountId, attribution.machineId), encryption: null };
    sessionLifecycleRpc.registerPrivateSpawnSessionRpcHandlers({ rpcHandlerManager: receiver,
      requesterBootstrapBoundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home', installedCredentials: installed },
      spawnLifecycleHandler: createSpawnNewSessionLifecycleActionHandler({ serverId: attribution.serverId,
        // The Agent process is the boundary. Its launch binds the custody it was given, as the daemon's launch does.
        spawnSession: async options => {
          child = options.requesterSessionBootstrap;
          child!.bindRuntimeMachineAdmissionCurrentness(current);
          expect(await child!.bindSession('session', host.correspondence.sessionCreationTag)).not.toBeNull();
          return launch === 'started' ? { type: 'success', sessionId: 'session' }
            : { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'The Agent did not start' };
        } }) });
    const run = createWorkflowRunMachineTransport({ runId: 'ending-run', credentials: requesterCredentials, requesterWorkAttributionV1: attribution,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId, machineId: attribution.machineId,
        installationId: attribution.installationId, role: 'manage', encryptionMode: 'plain' },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home' },
      isCurrent: async () => true,
      transport: { machineId: attribution.machineId, invoke: (method, input, options) => receiver.invokeLocal(method, input, options) } });
    const recover = () => resolveRequesterSessionBootstrap({ happyHomeDir: directory!, sessionId: 'session', attribution,
      readInstalledAccountCredentials: async () => installed,
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
    try {
      expect(await run.transport.invoke(RPC_METHODS.SPAWN_HAPPY_SESSION, { type: 'spawn-in-directory', directory: '/workspace', machineId: attribution.machineId,
        backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
        sessionCreationTag: host.correspondence.sessionCreationTag, sessionCreationCorrespondence: host.correspondence },
      { localActionContext: { executionRunWorkflowRunId: 'ending-run', requesterWorkAttributionV1: attribution } }))
        .toMatchObject({ type: launch === 'started' ? 'success' : 'error' });
    } finally { await run.dispose(); }
    // The Run is over before the Session's first turn.
    expect(await child!.isCurrent()).toBe(launch === 'started');
    // A later turn runs after this computer's daemon restarted, from the saved custody alone.
    await child!.dispose();
    const recovered = await recover();
    expect(recovered?.getBoundSessionId() ?? null).toBe(launch === 'started' ? 'session' : null);
    if (launch === 'started') expect(await recovered!.isCurrent()).toBe(true);
    await recovered?.dispose();
  });

  it.each(['bob', 'alice'] as const)('binds native Account credential use to verified Workflow requester/custodian identity (%s)', async custodianAccountId => {
    const host = await home({ custodianAccountId });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const prepared = await prepareWorkflowSessionRequester({ credentials, attribution,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home' },
      verifyMachineAdmissionCurrent: current });
    if (!prepared) throw new Error('Missing Workflow requester bootstrap');
    try {
      expect(prepared.admitted.allowNativeAccountCredentials).toBe(custodianAccountId === 'bob');
      prepared.admitted.bindRuntimeMachineAdmissionCurrentness(current);
      expect(await prepared.admitted.bindSession('session', host.correspondence.sessionCreationTag)).not.toBeNull();
      const recovered = await resolveRequesterSessionBootstrap({ happyHomeDir: directory!, sessionId: 'session', attribution,
        // The daemon of this computer is signed in to its custodian's Account.
        readInstalledAccountCredentials: async () => custodianAccountId === 'bob' ? credentials : null,
        serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary });
      expect(recovered?.allowNativeAccountCredentials).toBe(custodianAccountId === 'bob');
      await recovered?.dispose();
      host.setAccess(false);
      expect(await prepared.admitted.isCurrent()).toBe(true);
      expect(await resolveRequesterSessionBootstrap({ happyHomeDir: directory!, sessionId: 'session', attribution,
        serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toBeNull();
    } finally { await prepared.cleanupOnFailure(); }
  });

  it.each(['ui', 'cli', 'agent', 'misbound', 'foreign'] as const)('carries %s Workflow requester custody through spawn isolation into an external Agent child', async caller => {
    const custodianAccountId = caller === 'foreign' ? 'alice' : 'bob';
    const refusesNative = caller === 'misbound' || caller === 'foreign';
    const host = await home({ custodianAccountId });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    // The omitted admission is the wiring negative: the same bearer and
    // attribution cannot independently authorize using the Machine's native login.
    const prepared = await prepareWorkflowSessionRequester({ credentials, attribution,
      ...(caller !== 'misbound' ? { machineAdmission: { actorAccountId: 'bob', custodianAccountId } } : {}),
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_workflow_home' },
      verifyMachineAdmissionCurrent: current });
    if (!prepared) throw new Error('Missing Workflow requester bootstrap');
    prepared.admitted.bindRuntimeMachineAdmissionCurrentness(current);
    const pluginId = `acme.fix96-${caller}`;
    const plugin = await createAuthoredAdmittedPluginRuntimeFixture({ happyHomeDir: directory!, controller: pluginReloadController,
      plugins: [{ manifest: createPluginManifestV2Fixture({ id: pluginId, contributes: { agents: [{ id: 'agent',
        title: 'External native Agent', runtime: { kind: 'custom' }, primary: 'sessions',
        capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } }] } }),
        files: { 'daemon.mjs': `import { factory } from './agent.mjs';
          export function activate(api) { api.agents.register('agent', factory, {
            sessionRunnerFactory: { module: './agent.mjs', export: 'factory', runtimeApiVersion: 1 }
          }); }`,
          'agent.mjs': `export function factory() { return { sessions: {
            async open() { throw new Error('The OS child boundary owns this launch proof'); }
          } }; }` } }] });
    const resources = createProviderLaunchResourceScope();
    const redaction = createProviderRedactionLease({ values: [] });
    let nativeChildren = 0;
    const handler = createMachineSessionSpawnRpcHandler({ serverId: attribution.serverId, handlers: {
      spawnSession: async options => {
        expect(options.requesterSessionBootstrap).toBe(prepared.admitted);
        const identity = await resolveSpawnBackendIdentity({ agentTarget: options.agentTarget, backendTarget: options.backendTarget,
          existingSessionId: '', resume: '', credentials });
        if (!identity.ok) throw new Error(`External Agent fixture identity refused: ${identity.error.type}`);
        const launchOptions = { ...options, backendTarget: identity.effectiveBackendTargetV2 };
        const custody = await options.requesterSessionBootstrap!.bindSession('session', host.correspondence.sessionCreationTag);
        expect(custody).not.toBeNull();
        const services = await prepareDaemonConnectedServices({ options: launchOptions, normalizedExistingSessionId: '', requestedSessionId: 'session',
          effectiveResume: '', catalogAgentId: identity.catalogAgentId, credentials,
          activeServerDir: join(directory!, 'servers', attribution.serverId),
          api: await ApiClient.create(credentials), connectedServiceRefreshCoordinator: null, processEnv: {},
          connectedServicesMaterializationBaseDir: join(directory!, 'materialized'), pluginRuntimeRegistry: plugin.registry,
          isAccountRuntimeCurrent: prepared.admitted.isCurrent });
        if (!services.ok) return services.result;
        const child = await prepareDaemonSpawnChildEnvironment({ options: { ...launchOptions, existingSessionId: 'session',
          requesterSessionCredentialFile: custody!.path }, resolvedAgentId: `${pluginId}/agent`,
          effectiveModelSelection: undefined, terminal: undefined, profileEnvironmentVariables: {}, daemonSpawnHooks: null,
          pluginRuntimeRegistry: plugin.registry, processEnv: {}, connectedServiceAuth: services.auth,
          connectedServiceMaterializationIdentity: services.materializationIdentity,
          providerBindingAttempt: null, providerAgentTargetKey: null, providerDiagnosticRedactionLease: redaction,
          launchResourceScope: resources });
        if (!child.ok) return child.result;
        const receipt = join(directory!, 'native-child-receipt.json');
        await promisify(execFile)(process.execPath, ['-e', `const fs = require('node:fs');
          const custody = JSON.parse(fs.readFileSync(process.env.HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE, 'utf8'));
          fs.writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({ sessionId: process.env.HAPPIER_SESSION_REQUESTER_SESSION_ID,
            accountId: custody.attribution.accountId }));`], {
          env: buildScopedProcessEnv({ baseEnv: {}, explicitEnv: child.extraEnvForChild, unsetEnvKeys: child.spawnEnvironment.unsetEnvKeys }),
        });
        nativeChildren++;
        expect(JSON.parse(await readFile(receipt, 'utf8'))).toEqual({ sessionId: 'session', accountId: 'bob' });
        return { type: 'success', sessionId: 'session' };
      },
    } });
    vi.stubEnv('HAPPIER_HOME_DIR', directory!);
    reloadConfiguration();
    try {
      const result = await handler({ directory: directory!, agentTarget: { kind: 'agent', identity: { pluginId, localId: 'agent' } } }, {
        signal: new AbortController().signal, requesterSessionBootstrap: prepared.admitted,
        localActionContext: { surface: refusesNative ? 'cli' : caller === 'agent' ? 'agent' : caller === 'ui' ? 'ui' : 'cli',
          authority: caller === 'agent' ? 'account_automation' : 'present_user' },
      });
      expect(result, JSON.stringify(result)).toMatchObject(refusesNative
        ? { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED', errorDetail: { code: 'requester_agent_credential_isolation_unavailable' } }
        : { type: 'success', sessionId: 'session' });
      expect(nativeChildren).toBe(refusesNative ? 0 : 1);
    } finally {
      try {
        await resources.release(); redaction.close();
        await plugin.dispose(); await prepared.cleanupOnFailure();
      } finally { vi.unstubAllEnvs(); reloadConfiguration(); }
    }
  });

  it.each([
    { role: 'use', signedIn: true },
    { role: 'manage', signedIn: false },
    { role: 'manage', signedIn: true },
  ] as const)('retains shared Machine $role admission when acquiring a native Saved Secret (own sign-in: $signedIn)', async ({ role, signedIn }) => {
    const host = await home({ custodianAccountId: 'alice', ...(signedIn ? { accountSettings: applyAccountSettingsSavedSecretMutation({}, {
      kind: 'replacePluginSecret', target: { pluginId: 'acme.session-vault', localId: 'token' }, expectedSecretId: null,
      expectedSecretUpdatedAt: null, secretId: formatSavedSecretCatalogReferenceV1({ kind: 'shared_resource', id: 'bob-vault-token' }),
    }).settings } : {}), ...(role === 'manage' ? { machineGrantCount: 1 } : {}) });
    const prepared = await admitRequesterSessionBootstrap({
      bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials(credentials) },
      provenRequest: { request: null },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      context: { signal: new AbortController().signal,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine', installationId: 'installation', role, encryptionMode: 'plain' },
        verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution,
          sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary }) },
    });
    if (!prepared) throw new Error('Missing admitted requester custody');
    onTestFinished(prepared.cleanupOnFailure);
    let nativeVaultReads = 0;
    const homeGet = axios.get.bind(axios);
    const transport = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      if (url === 'https://vault.test/session-field') {
        nativeVaultReads++;
        return { status: 200, data: { value: 'private-session-vault-value' } };
      }
      return await homeGet(url, config);
    });
    onTestFinished(() => transport.mockRestore());
    const plugin = definePlugin({ id: 'acme.session-vault', version: '1.0.0', displayName: 'Session vault',
      entrypoints: { daemon: './daemon.mjs' },
      settings: { connection: { version: 1, title: 'Session vault', target: { kind: 'plugin' }, scope: 'account',
        fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }] } },
      secretSources: { field: {
        declaration: { title: 'Session credential' }, runtime: { async acquire() {
          const response = await axios.get<{ value: string }>('https://vault.test/session-field');
          return { ok: true, value: response.data.value };
        } },
      } } });
    const source = await createAuthoredAdmittedPluginRuntimeFixture({
      plugins: [{ manifest: plugin.manifest, files: { 'daemon.mjs': 'export function activate() {}' },
        instantiateCommittedModule: () => ({ activate: plugin.activate }) }], coldStart: true,
      async resolveContributes(happyHomeDir) {
        return createResolvedContributionRegistry(projectLoadedPluginContributes({
          loadResult: await loadInstalledPlugins({ happyHomeDir }), provenance: 'external' }));
      },
    });
    onTestFinished(() => source.dispose());
    const context = prepared.admitted.savedSecretOperationContext;
    const resourceId = 'session-vault-field';
    expect(context.commitCatalog({ state: 'ready', resources: [{ resourceId,
      ownerAccountId: 'bob', relationship: 'owner', displayName: 'Session field', kind: 'token', encryptionMode: 'plain',
      revision: 1, materialStatus: 'ready', storedContent: sealSavedSecretResourceStoredContentV1({ resourceId, mode: 'plain',
        content: { v: 2, name: 'Session field', kind: 'token', source: { kind: 'external',
          contribution: { pluginId: 'acme.session-vault', localId: 'field' }, account: 'bob', reference: 'selected-field' } } }) }] })).toBe(true);
    const snapshot = context.readSnapshot();
    if (!snapshot) throw new Error('Missing admitted Saved Secret catalog');
    const ref = formatSavedSecretCatalogReferenceV1({ kind: 'shared_resource', id: resourceId });
    const acquisition = acquireSavedSecretMaterializerForOperation({ snapshot, references: [{ ref }],
      operationContext: context, secretSources: source.registry.secretSources });
    if (role === 'use') await expect(acquisition).rejects.toMatchObject({ reason: 'reference_forbidden' });
    else expect((await acquisition).resolve(ref)).toMatchObject(signedIn ? { status: 'ready', value: 'private-session-vault-value' }
      : { status: 'temporarily_unavailable', sourceFailure: { code: 'source_unavailable', repair: 'configure' },
        failureCause: { phase: 'secrets.vault_read', errorCode: 'source_unavailable' } });
    expect(nativeVaultReads).toBe(role === 'manage' && signedIn ? 1 : 0);
    expect(JSON.stringify(snapshot)).not.toContain('private-session-vault-value');
  });

  it('retires only an unadopted bootstrap Saved Secret catalog on launch failure', async () => {
    const host = await home();
    const active = getActiveAccountSettingsSnapshot();
    const result = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
        serverHttpBaseUrl: origin, boundary: host.boundary }) });
    expect(result).not.toBeNull();
    if (!result) throw new Error('Missing requester bootstrap');
    const context = result.admitted.savedSecretOperationContext;
    expect(context.commitCatalog({ state: 'ready', resources: [{ resourceId: 'unadopted-secret',
      ownerAccountId: 'bob', displayName: 'Bob token', kind: 'token', encryptionMode: 'plain',
      revision: 1, materialStatus: 'ready', storedContent: sealSavedSecretResourceStoredContentV1({
        resourceId: 'unadopted-secret', mode: 'plain',
        content: { v: 1, name: 'Bob token', kind: 'token', value: 'bob-private-material' },
      }) }] })).toBe(true);
    const captured = context.readSnapshot();
    if (!captured) throw new Error('Missing admitted catalog');
    const materializer = createSavedSecretMaterializerFromSnapshotV1(captured, { isCurrent: () => context.readSnapshot() === captured });
    const reference = formatSavedSecretCatalogReferenceV1({ kind: 'shared_resource', id: 'unadopted-secret' });
    expect(materializer.resolve(reference)).toMatchObject({ status: 'ready', value: 'bob-private-material' });

    await result.cleanupOnFailure();

    expect(context.readSnapshot()).toBeNull();
    expect(materializer.resolve(reference)).toEqual({ status: 'temporarily_unavailable' });
    expect(await context.isCurrent()).toBe(false);
    expect(context.commitCatalog({ state: 'ready', resources: [] })).toBe(false);
    expect(getActiveAccountSettingsSnapshot()).toBe(active);
  });

  it('retires a bound but unadopted launch catalog and protected custody on launch failure', async () => {
    const host = await home();
    const active = getActiveAccountSettingsSnapshot();
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    const result = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: { ...credentials }, attribution,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory! },
      verifyMachineAdmissionCurrent: current });
    expect(result).not.toBeNull();
    if (!result) throw new Error('Missing requester bootstrap');
    result.admitted.bindRuntimeMachineAdmissionCurrentness(current);
    const bound = await result.admitted.bindSession('session', host.correspondence.sessionCreationTag);
    expect(bound).not.toBeNull();
    if (!bound) throw new Error('Missing bound requester custody');
    expect(await readFile(bound.path, 'utf8')).toContain(credentials.token);
    const context = result.admitted.savedSecretOperationContext;
    expect(context.commitCatalog({ state: 'ready', resources: [{ resourceId: 'failed-bound-secret',
      ownerAccountId: 'bob', displayName: 'Bob token', kind: 'token', encryptionMode: 'plain',
      revision: 1, materialStatus: 'ready', storedContent: sealSavedSecretResourceStoredContentV1({
        resourceId: 'failed-bound-secret', mode: 'plain',
        content: { v: 1, name: 'Bob token', kind: 'token', value: 'bob-private-material' },
      }) }] })).toBe(true);
    const captured = context.readSnapshot();
    if (!captured) throw new Error('Missing admitted catalog');
    const materializer = createSavedSecretMaterializerFromSnapshotV1(captured, { isCurrent: () => context.readSnapshot() === captured });
    const reference = formatSavedSecretCatalogReferenceV1({ kind: 'shared_resource', id: 'failed-bound-secret' });
    expect(materializer.resolve(reference)).toMatchObject({ status: 'ready', value: 'bob-private-material' });

    await result.cleanupOnFailure();

    expect(context.readSnapshot()).toBeNull();
    expect(materializer.resolve(reference)).toEqual({ status: 'temporarily_unavailable' });
    expect(await context.isCurrent()).toBe(false);
    expect(context.commitCatalog({ state: 'ready', resources: [] })).toBe(false);
    await expect(readFile(bound.path, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(getActiveAccountSettingsSnapshot()).toBe(active);
    expect(result.admitted.getBoundSessionId()).toBe('session');
  });

  it('retains the birth Home separately from the saved profile through private child custody', async () => {
    await home();
    const birth = { ...attribution, serverId: configuration.activeServerId };
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'birth-home',
      attribution: birth, credentials, homeServerIdentityId: 'srv_distinct_birth_home' });
    const previous = process.env[REQUESTER_SESSION_ID_ENV];
    process.env[REQUESTER_SESSION_ID_ENV] = 'birth-home';
    try {
      const child = await readRequesterSessionCredentialsForChild(custody.path);
      expect(child?.requesterSessionCredentialScope).toMatchObject({ serverId: birth.serverId,
        requesterSession: { sessionId: 'birth-home', attribution: birth, homeServerIdentityId: 'srv_distinct_birth_home' } });
      expect(JSON.stringify(child)).not.toContain('homeServerIdentityId');
      let installationReads = 0;
      for (const currentHome of ['srv_retargeted_home', null]) {
        expect(await resolveRequesterSessionBootstrap({ happyHomeDir: directory!, sessionId: 'birth-home', attribution: birth,
          serverHttpBaseUrl: origin, machineAdmissionBoundary: { machineId: birth.machineId, daemonToken: 'daemon-boundary',
            isHomeCurrent: () => true, getObservedServerIdentityId: () => currentHome,
            // Installation storage is an OS boundary; withdrawal must precede opening it.
            readInstallation() { installationReads++; throw new Error('Unexpected installation read'); } } })).toBeNull();
      }
      expect(installationReads).toBe(0);
    } finally {
      if (previous === undefined) delete process.env[REQUESTER_SESSION_ID_ENV];
      else process.env[REQUESTER_SESSION_ID_ENV] = previous;
    }
  });

  it('reads additive custody fields without dropping exact bounds or private decryption material, but rejects malformed required fields', async () => {
    const host = await home();
    const childAttribution = { ...attribution, serverId: configuration.activeServerId };
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution: childAttribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials });
    const stored = { v: 1, sessionId: 'session', futureOuter: 'ignored',
      attribution: { ...childAttribution, futureAttribution: 'ignored' },
      credentials: { ...encodeStoredCredentials(credentials), futureCredential: 'ignored' } };
    await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify(stored) });
    const current = () => verifyRequesterSessionMachineAdmissionCurrent({ credentials, attribution: childAttribution, sessionId: 'session',
      serverHttpBaseUrl: origin, boundary: host.boundary });
    expect(await resolveRequesterSessionCredentials({ ...binding, serverHttpBaseUrl: origin,
      verifyMachineAdmissionCurrent: current })).toMatchObject({ ...credentials, credentialProvenance: 'stored_session' });
    const e2ee: Credentials = { token: credentials.token, encryption: { type: 'dataKey',
      publicKey: new Uint8Array(32).fill(8), machineKey: new Uint8Array(32).fill(7) } };
    const encoded = encodeStoredCredentials(e2ee);
    const encrypted = encryptSecretStringV1('bob-private-secret', deriveSettingsSecretsKeyForCredentials(e2ee),
      length => new Uint8Array(length).fill(1));
    const e2eeStored = { ...stored, machineAdmission: { custodianAccountId: childAttribution.accountId }, credentials: { ...encoded, futureCredential: 'ignored',
      encryption: { ...encoded.encryption, futureEncryption: 'ignored' } } };
    await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify(e2eeStored) });
    const previousSessionId = process.env[REQUESTER_SESSION_ID_ENV];
    process.env[REQUESTER_SESSION_ID_ENV] = 'session';
    const release = publishServerHttpRuntimeOrigin('http://127.0.0.1:48186', 'iroh');
    try {
      const child = await readRequesterSessionCredentialsForChild(custody.path);
      expect(child).toMatchObject({ ...e2ee, credentialProvenance: 'stored_session' });
      if (!child) throw new Error('Missing protected child credentials');
      expect(child.encryption).toEqual(e2ee.encryption);
      expect(child.requesterSessionCredentialScope).toEqual({ serverId: childAttribution.serverId,
        serverHttpBaseUrl: 'http://127.0.0.1:48186',
        requesterSession: { sessionId: binding.sessionId, attribution: childAttribution,
          machineAdmission: { custodianAccountId: childAttribution.accountId } } });
      expect(JSON.stringify(child)).not.toContain('requesterSessionCredentialScope');
      expect(decryptSecretStringWithKeysV1(encrypted, deriveSettingsSecretsReadKeysForCredentials(child))).toBe('bob-private-secret');
      await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify({ ...e2eeStored,
        credentials: { ...e2eeStored.credentials, token: 7 } }) });
      expect(await readRequesterSessionCredentialsForChild(custody.path)).toBeNull();
      expect(await resolveRequesterSessionCredentials({ ...binding, serverHttpBaseUrl: origin,
        verifyMachineAdmissionCurrent: current })).toBeNull();
      await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify({ ...stored,
        attribution: { ...stored.attribution, installationId: 7 } }) });
      expect(await readRequesterSessionCredentialsForChild(custody.path)).toBeNull();
      expect(await resolveRequesterSessionCredentials({ ...binding, serverHttpBaseUrl: origin,
        verifyMachineAdmissionCurrent: current })).toBeNull();
    } finally {
      release();
      if (previousSessionId === undefined) delete process.env[REQUESTER_SESSION_ID_ENV];
      else process.env[REQUESTER_SESSION_ID_ENV] = previousSessionId;
    }
  });

  it.each(['missing', 'missing, then again after the first one was disposed', 'malformed', 'wrong-session', 'wrong-home'] as const)('recovers Pending requester birth only from absent exact custody (%s)', async state => {
    const host = await home();
    const sealed = sealSessionRequesterBootstrapRpcRequestV1({ installationId: attribution.installationId,
      installationPublicKey: host.keyPair.publicKey, randomBytes: tweetnacl.randomBytes,
      request: { kind: 'requester_session_bootstrap_v1', input: { executionTarget: { serverId: attribution.serverId,
        machineId: attribution.machineId }, directory: { kind: 'path', path: '/tmp/project' },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
        requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: { token: credentials.token },
          sessionId: state === 'wrong-session' ? 'another-session' : 'session', sessionCreationDisposition: 'created' } } });
    const path = requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId: 'session', attribution });
    if (state === 'malformed') await writePrivateOwnerFile({ path, contents: '{bad' });
    let consumed = 0;
    const recover = () => requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
      serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
      machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => 'srv_original_home' },
      expectedAttribution: attribution, pendingBootstrap: { descriptor: { target: { homeId: state === 'wrong-home' ? 'srv_foreign_home' : 'srv_original_home',
        accountId: attribution.accountId, machineId: attribution.machineId, installationId: attribution.installationId,
        sessionId: 'session' }, requestId: 'pending-birth', requesterBootstrap: sealed.requesterBootstrap },
        consume: async () => {
          if (consumed > 0) throw new Error('The Home already took this one back');
          const retained = CustodySchema.safeParse(JSON.parse(await readFile(path, 'utf8')) as unknown);
          expect(retained.success).toBe(true);
          if (!retained.success) return;
          expect(retained.data.sessionId).toBe('session');
          expect(retained.data.attribution).toEqual(attribution);
          expect(retained.data.credentials.token === credentials.token).toBe(true);
          consumed++;
        } } });
    let recovered = await recover();
    if (state === 'missing, then again after the first one was disposed') {
      const first = recovered;
      if (!first) throw new Error('Missing the first recovery');
      await first.dispose();
      expect(await first.isCurrent()).toBe(false);
      recovered = await recover();
      expect(await recovered?.isCurrent()).toBe(true);
      expect(recovered?.credentials.token === credentials.token).toBe(true);
    }
    if (state.startsWith('missing')) {
      expect(recovered?.getBoundSessionId()).toBe('session');
      expect(recovered?.attribution).toEqual(attribution);
      expect(consumed).toBe(1);
    } else { expect(recovered === null).toBe(true); expect(consumed).toBe(0); }
    await recovered?.dispose();
  });

  const ownKeys = (() => {
    const secret = new Uint8Array(32).fill(23);
    const { publicKey, secretKey: machineKey } = tweetnacl.box.keyPair.fromSecretKey(secret);
    return { secret, encryption: { type: 'dataKey' as const, publicKey, machineKey, contentRoot: new Uint8Array(32).fill(24) } };
  })();
  /** This computer's own sign-in, where the daemon keeps it. */
  const installOwnKeys = async (encryption: AccountEncryptionCredentials = ownKeys.encryption) => {
    onTestFinished(await installOwnAccountSignIn({ directory: directory!, serverId: attribution.serverId, accountId: attribution.accountId, encryption }));
  };

  it('recovers only the exact cold handoff Session from existing protected custody with current Home admission', async () => {
    const host = await home();
    await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'session', attribution, credentials,
      homeServerIdentityId: 'srv_original_home' });
    const recover = Reflect.get(requesterCredentialOwner, 'resolveRequesterSessionBootstrapFromCustody') as
      (input: unknown) => Promise<import('./requesterSessionCredentials').AdmittedRequesterSessionBootstrap | null>;
    expect(typeof recover).toBe('function');
    const input = { happyHomeDir: directory!, serverId: attribution.serverId, sessionId: 'session',
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary };
    const recovered = await recover(input);
    expect(recovered?.getBoundSessionId()).toBe('session');
    expect(recovered?.credentials.token).toBe(credentials.token);
    expect(host.requests.filter(request => request.path === '/v1/account/profile')).toHaveLength(1);
    expect(await recover({ ...input, sessionId: 'another-session' })).toBeNull();
    host.setAccess(false);
    expect(await recover(input)).toBeNull();
    recovered?.savedSecretOperationContext.withdrawCatalog();
  });

  it.each([false, true])('recovers legacy Session ownership with retained Home and attribution=%s without writing requester custody', async stamped => {
    const host = await home();
    const recover = requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody;
    const retained = bindRequesterSessionCredentialScope({ ...credentials }, { serverId: attribution.serverId,
      serverHttpBaseUrl: origin, requesterSession: { sessionId: 'session', attribution, homeServerIdentityId: 'srv_original_home' } });
    const recovered = await recover({ happyHomeDir: directory!, serverId: attribution.serverId, sessionId: 'session',
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary, legacyOwnerCredentials: retained,
      ...(stamped ? { expectedAttribution: attribution } : {}) });
    expect(recovered?.getBoundSessionId()).toBe('session');
    expect(recovered?.homeServerIdentityId).toBe('srv_original_home');
    expect(recovered?.attribution).toEqual(attribution);
    expect(await recovered?.isCurrent()).toBe(true);
    const snapshot = { status: 'ok' as const, capturedAtMs: 1000, logicalCpus: 4, rows: [10, 20].map(pid => ({
      pid, ppid: pid === 10 ? 1 : 10, start: { startTimeMs: pid }, principal: { kind: 'uid' as const, value: '1000' },
      name: 'happier', memory: null, cpuTimeUs: null })) };
    const roots = listHappierProcessRoots({ snapshot, selfPid: 10, platform: 'darwin', daemonScopeKey: '123456789abc',
      trackedSessions: [{ pid: 20, happySessionId: 'session', processStartTimeMs: 20,
        requesterWorkAttributionV1: recovered?.attribution }] });
    const rows = resolveProcessOwnership({ snapshot, roots, daemonPrincipal: snapshot.rows[0]!.principal,
      daemonScopeKey: '123456789abc', platform: 'darwin' });
    expect(projectMachineProcesses(createProcessOwnershipReadFixture({ snapshot, roots, rows }, { platform: 'darwin', bootTimeMs: undefined }),
      { machineId: 'machine', scope: 'happier', view: 'tree' }, { accountId: 'bob', custodianAccountId: 'bob' },
      { platform: 'darwin', selfPid: 10, allProcessesVisible: false, confirmed: [],
        requesterForOwner: (owner, roots) => resolveProcessOwnerRequester(owner, roots,
          { target: attribution, custodianAccountId: 'bob' }) })).toMatchObject({ state: 'live', totals: { happier: { processCount: 2 } } });
    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, serverId: attribution.serverId,
      machineId: attribution.machineId, installationId: attribution.installationId })).toEqual({ status: 'ready', bindings: [] });
    await recovered?.dispose();
  });

  it('does not invent a historical Home from current authenticated legacy ownership', async () => {
    const host = await home();
    expect(await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
      serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary, legacyOwnerCredentials: credentials })).toBeNull();
  });

  it('does not treat a declared but unavailable requester scope as ordinary Account absence', async () => {
    const host = await home();
    const unavailable = { ...credentials };
    Object.defineProperty(unavailable, 'requesterSessionCredentialScope', { value: undefined, enumerable: false });
    const reads = host.requests.length;
    expect(await requesterCredentialOwner.resolveRequesterSessionExecutionIdentityForHost({ happyHomeDir: directory!,
      serverId: attribution.serverId, serverHttpBaseUrl: origin, sessionId: 'session', machineId: 'machine',
      hostHomeServerIdentityId: 'srv_original_home', credentials: unavailable, runtimeContext: null,
      isCurrent: () => true })).toEqual({ kind: 'unknown', reason: 'session_requester_unavailable' });
    expect(host.requests).toHaveLength(reads);
  });

  it.each(['different Session', 'different HTTP Home', 'missing retained Home', 'retargeted Home', 'unavailable Home'] as const)(
    'refuses legacy recovery with %s without rebinding original custody', async mismatch => {
      const host = await home();
      const retained = bindRequesterSessionCredentialScope({ ...credentials }, { serverId: attribution.serverId,
        serverHttpBaseUrl: mismatch === 'different HTTP Home' ? 'https://other-home.test' : origin,
        requesterSession: { sessionId: mismatch === 'different Session' ? 'another-session' : 'session', attribution,
          ...(mismatch === 'missing retained Home' ? {} : { homeServerIdentityId: 'srv_original_home' }) } });
      expect(await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
        serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
        machineAdmissionBoundary: { ...host.boundary, getObservedServerIdentityId: () => mismatch === 'unavailable Home'
          ? null : mismatch === 'retargeted Home' ? 'srv_other_home' : 'srv_original_home' },
        legacyOwnerCredentials: retained })).toBeNull();
      expect(retained.requesterSessionCredentialScope?.requesterSession?.homeServerIdentityId)
        .toBe(mismatch === 'missing retained Home' ? undefined : 'srv_original_home');
    });

  it.each(['shared Session', 'changed installation', 'lost access', 'foreign custody', 'malformed custody'] as const)(
    'does not infer legacy Session ownership after %s', async failure => {
      const host = await home();
      if (failure === 'shared Session') host.setSessionRole('view');
      if (failure === 'changed installation') host.replaceDuringVerification();
      if (failure === 'lost access') host.setAccess(false);
      if (failure === 'foreign custody') await createRequesterSessionCredentialCustody({ happyHomeDir: directory!,
        sessionId: 'session', attribution: { ...attribution, installationId: 'old-installation' }, credentials });
      if (failure === 'malformed custody') await writePrivateOwnerFile({
        path: requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId: 'session', attribution }), contents: '{}' });
      expect(await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
        serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
        machineAdmissionBoundary: host.boundary, legacyOwnerCredentials: { ...credentials }, expectedAttribution: attribution })).toBeNull();
    });

  it.each(['serverId', 'accountId', 'machineId', 'installationId'] as const)(
    'does not replace a retained requester %s with the legacy owner identity', async field => {
      const host = await home();
      expect(await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
        serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
        machineAdmissionBoundary: host.boundary, legacyOwnerCredentials: { ...credentials },
        expectedAttribution: { ...attribution, [field]: 'different-requester' } })).toBeNull();
    });

  it('recovers exact retained custody independently of an unreadable unrelated Session reference', async () => {
    const host = await home();
    await createRequesterSessionCredentialCustody({ happyHomeDir: directory!, sessionId: 'session', attribution, credentials,
      homeServerIdentityId: 'srv_original_home' });
    await writePrivateOwnerFile({ path: requesterSessionCredentialPath({ happyHomeDir: directory!, sessionId: 'unrelated', attribution }), contents: '{}' });
    const recovered = await requesterCredentialOwner.resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: directory!,
      serverId: attribution.serverId, sessionId: 'session', serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary, expectedAttribution: attribution, legacyOwnerCredentials: { ...credentials } });
    expect(recovered?.getBoundSessionId()).toBe('session');
    expect(await recovered?.isCurrent()).toBe(true);
    await recovered?.dispose();
  });

  it('discovers only this Home and installed Machine from existing protected custody, and names a malformed or unsafe file unreadable', async () => {
    await home();
    const input = { happyHomeDir: directory!, serverId: attribution.serverId, machineId: attribution.machineId,
      installationId: attribution.installationId };
    expect(await listRequesterSessionCredentialBindings(input)).toEqual({ status: 'ready', bindings: [] });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials });
    await createRequesterSessionCredentialCustody({ ...binding, sessionId: 'other-home',
      attribution: { ...attribution, serverId: 'other-home' }, credentials });
    await createRequesterSessionCredentialCustody({ ...binding, sessionId: 'old-installation',
      attribution: { ...attribution, installationId: 'old-installation' }, credentials });
    await createRequesterSessionCredentialCustody({ ...binding, sessionId: 'other-machine',
      attribution: { ...attribution, machineId: 'other-machine' }, credentials });
    await replacePrivateBearerFile({ path: custody.path, contents: JSON.stringify({ v: 1, sessionId: 'session',
      futureOuter: true, attribution: { ...attribution, futureAttribution: true },
      credentials: { ...encodeStoredCredentials(credentials), futureCredential: true } }) });
    expect(await listRequesterSessionCredentialBindings(input)).toEqual({ status: 'ready', bindings: [{ sessionId: 'session', attribution }] });
    if (process.platform !== 'win32') {
      await chmod(custody.path, 0o644);
      expect(await listRequesterSessionCredentialBindings(input)).toEqual({ status: 'ready', bindings: [],
        unreadable: [{ sessionId: 'session', reason: 'requester_session_custody_unavailable' }] });
      await chmod(custody.path, 0o600);
    }
    const malformedPath = requesterSessionCredentialPath({ ...binding, sessionId: 'malformed' });
    await writePrivateOwnerFile({ path: malformedPath, contents: JSON.stringify({ v: 1, sessionId: 'session',
      attribution, credentials: encodeStoredCredentials(credentials) }) });
    // One bad file is named and skipped; the other bindings stay listed and an exact read still refuses.
    const namedMalformed = { status: 'ready', bindings: [{ sessionId: 'session', attribution }],
      unreadable: [{ sessionId: 'malformed', reason: 'requester_session_custody_unavailable' }] };
    expect(await listRequesterSessionCredentialBindings(input)).toEqual(namedMalformed);
    expect(await listRequesterSessionCredentialBindings({ ...input, sessionId: 'malformed' }))
      .toEqual({ status: 'unavailable', reason: 'requester_session_custody_unavailable' });
    await replacePrivateBearerFile({ path: malformedPath, contents: JSON.stringify({ v: 1, sessionId: 'malformed',
      attribution: { ...attribution, serverId: 'another-home' }, credentials: encodeStoredCredentials(credentials) }) });
    expect(await listRequesterSessionCredentialBindings(input)).toEqual(namedMalformed);
  });

  it('retires custody containing a predecessor Account content root and lists the other Sessions', async () => {
    await home();
    const binding = { happyHomeDir: directory!, sessionId: 'live', attribution };
    await createRequesterSessionCredentialCustody({ ...binding, credentials });
    const sessionId = 'retired';
    const path = requesterSessionCredentialPath({ ...binding, sessionId });
    await writePrivateOwnerFile({ path, contents: JSON.stringify({ v: 1, sessionId, attribution, credentials: {
      token: credentials.token,
      encryption: {
        publicKey: Buffer.alloc(32, 5).toString('base64'),
        machineKey: Buffer.alloc(32, 6).toString('base64'),
        contentRoot: Buffer.alloc(32, 7).toString('base64'),
      },
    } }) });

    expect(await listRequesterSessionCredentialBindings({ happyHomeDir: directory!, ...attribution })).toEqual({
      status: 'ready', bindings: [{ sessionId: 'live', attribution }],
    });
    await expect(readPrivateOwnerFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('recovers a Bot with exact protected requester custody and removes access after final revoke', async () => {
    const host = await home({ bot: true });
    const binding = { happyHomeDir: directory!, sessionId: 'session', attribution };
    const custody = await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    const alice = getActiveAccountSettingsSnapshot();
    const recovered = await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary });
    onTestFinished(async () => { await recovered?.dispose(); });
    expect(recovered?.getBoundSessionId()).toBe('session');
    expect(recovered?.credentials).toMatchObject({ ...credentials, credentialProvenance: 'stored_session' });
    expect(recovered?.credentials.requesterSessionCredentialScope).toEqual({ serverId: attribution.serverId, serverHttpBaseUrl: origin });
    expect(JSON.stringify(recovered?.credentials)).not.toContain('requesterSessionCredentialScope');
    expect(recovered?.settingsWithheld).toBeUndefined();
    expect(recovered?.accountSettingsContext.source).toBe('network');
    expect(getActiveAccountSettingsSnapshot()).toBe(alice);
    expect(await recovered?.isCurrent()).toBe(true);
    expect(host.requests.filter(request => !request.path.endsWith('/admission/verify'))
      .every(request => request.bearer === `Bearer ${credentials.token}`)).toBe(true);
    expect(host.requests.filter(request => request.path.endsWith('/admission/verify'))
      .every(request => request.bearer === 'Bearer alice-daemon')).toBe(true);
    expect(await resolveRequesterSessionBootstrap({ ...binding, attribution: { ...attribution, accountId: 'eve' },
      serverHttpBaseUrl: origin, machineAdmissionBoundary: host.boundary })).toBeNull();
    host.setSessionRole('view');
    expect(await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary })).toBeNull();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
    // A new admitted rejoin supplies fresh custody after withdrawal retired it.
    host.setSessionRole('owner');
    await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    host.setAccountMode('e2ee');
    // This fixture has no live socket. Independent recovery reads the changed Home encryption
    // and continues on this other person's computer without the Account's key or its Settings.
    const encrypted = await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary });
    onTestFinished(async () => { await encrypted?.dispose(); });
    expect(encrypted).toMatchObject({ accountEncryptionMode: 'e2ee', settingsWithheld: true, credentials: { encryption: null } });
    await recovered?.dispose();
    host.setAccountMode('plain'); host.setAccess(false);
    expect(await recovered?.savedSecretOperationContext.isCurrent()).toBe(false);
    host.setAccess(true);
    await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    const reconnected = await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary });
    onTestFinished(async () => { await reconnected?.dispose(); });
    expect(await reconnected?.savedSecretOperationContext.isCurrent()).toBe(true);
    expect(reconnected?.getBoundSessionId()).toBe('session');
    expect(recovered?.savedSecretOperationContext.readSnapshot()).toBeNull();
    expect(host.correspondence.recipe.identity).toEqual({ bot: { kind: 'bot' }, createdAsBot: true });
    host.setAccess(false);
    // Revocation is enforced by the next admission, not by rechecking admitted work.
    expect(await reconnected?.isCurrent()).toBe(true);
    expect(await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary })).toBeNull();
    await expect(access(custody.path)).rejects.toMatchObject({ code: 'ENOENT' });
    host.setAccess(true);
    expect(await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary })).toBeNull();
    await createRequesterSessionCredentialCustody({ ...binding, credentials, homeServerIdentityId: 'srv_original_home' });
    const restored = await resolveRequesterSessionBootstrap({ ...binding, serverHttpBaseUrl: origin,
      machineAdmissionBoundary: host.boundary });
    onTestFinished(async () => { await restored?.dispose(); });
    expect(restored?.getBoundSessionId()).toBe('session');
    await expect(access(custody.path)).resolves.toBeUndefined();
  });

  it('binds runtime currentness to the actual Session after custody binding', async () => {
    const host = await home();
    const rpc = new AbortController();
    let observedHome = 'srv_retained_birth_home';
    let beforeHomeRead: (() => Promise<void>) | undefined;
    const result = await admitRequesterSessionBootstrap({ bootstrap: { v: 1, disposition: 'ordinary_requester',
      credentials: { token: credentials.token }, sessionId: 'session', sessionCreationDisposition: 'rejoined' },
      provenRequest: { request: null },
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: origin, happyHomeDir: directory!,
        getObservedServerIdentityId: () => 'srv_retained_birth_home' },
      context: { signal: rpc.signal, machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice',
        machineId: 'machine', installationId: 'installation', role: 'use', encryptionMode: 'plain' },
        verifyMachineAdmissionCurrent: async () => !rpc.signal.aborted } });
    expect(result).not.toBeNull();
    const admitted = result!.admitted;
    onTestFinished(() => admitted.dispose());
    expect(admitted.homeServerIdentityId).toBe('srv_retained_birth_home');
    expect(admitted.preparedSessionId).toBe('session');
    expect(admitted.getBoundSessionId()).toBeNull();
    const bindRuntimeCurrentness = Reflect.get(requesterCredentialOwner,
      'bindRequesterSessionRuntimeMachineAdmissionCurrentness') as
      (input: Readonly<{ bootstrap: typeof admitted; boundary: RequesterSessionMachineAdmissionBoundary }>) => void;
    expect(typeof bindRuntimeCurrentness).toBe('function');
    bindRuntimeCurrentness({ bootstrap: admitted,
      boundary: { ...host.boundary, getObservedServerIdentityId: async () => {
        await beforeHomeRead?.();
        return observedHome;
      } } });
    expect(await admitted.isCurrent()).toBe(true);
    expect(host.requests.some(request => request.path.endsWith('/admission/verify'))).toBe(false);
    const beforeBinding = host.requests.length;
    const bound = await result!.admitted.bindSession('session', host.correspondence.sessionCreationTag);
    expect(bound).not.toBeNull();
    expect(host.requests.slice(beforeBinding).filter(request => request.path === '/v1/account/profile')).toHaveLength(0);
    expect(JSON.parse(await readFile(bound!.path, 'utf8'))).toMatchObject({
      attribution, homeServerIdentityId: 'srv_retained_birth_home',
    });
    expect(admitted.getBoundSessionId()).toBe('session');
    rpc.abort();
    expect(await admitted.savedSecretOperationContext.isCurrent()).toBe(true);
    host.setAccess(false);
    expect(await admitted.savedSecretOperationContext.isCurrent()).toBe(true);
    // The retained post-binding fence applies to a new binding attempt.
    expect(await admitted.bindSession('session', host.correspondence.sessionCreationTag)).toBeNull();
    observedHome = 'srv_replaced_home';
    expect(await admitted.savedSecretOperationContext.isCurrent()).toBe(false);
    observedHome = 'srv_retained_birth_home';
    let enteredHome!: () => void;
    let releaseHome!: () => void;
    const entered = new Promise<void>(resolve => { enteredHome = resolve; });
    const held = new Promise<void>(resolve => { releaseHome = resolve; });
    beforeHomeRead = async () => { enteredHome(); await held; };
    const pendingCurrentness = admitted.isCurrent();
    await entered;
    try { await admitted.dispose(); }
    finally { releaseHome(); }
    expect(await pendingCurrentness).toBe(false);
    expect(await admitted.savedSecretOperationContext.isCurrent()).toBe(false);
    expect(admitted.savedSecretOperationContext.readSnapshot()).toBeNull();
    expect(await readFile(bound!.path, 'utf8')).toContain(credentials.token);
  });

  it('refuses wrong authenticated requester and an installation replaced during fresh verification', async () => {
    const host = await home();
    const input = { credentials, attribution, sessionId: 'session', serverHttpBaseUrl: origin, boundary: host.boundary };
    host.setAccountId('alice');
    expect(await verifyRequesterSessionMachineAdmissionCurrent(input)).toBe(false);
    host.setAccountId('bob'); host.replaceDuringVerification();
    expect(await verifyRequesterSessionMachineAdmissionCurrent(input)).toBe(false);
  });
});
