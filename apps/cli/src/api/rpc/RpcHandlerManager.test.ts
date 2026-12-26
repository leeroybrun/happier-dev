import { installationRecipientFixture, installationXWingFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { createOtherComputerSignInToken } from '@/testkit/http/otherComputerSignIn';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { createActionExecutor, sealExternalActionRequestV2 } from '@happier-dev/protocol/actions';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, createActionAutomationPortV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { managedMachineActionEndpointPathV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, parseExternalActionDaemonDispatchResult } from '@happier-dev/protocol/actions/externalActionApi';
import { registerExternalActionRpcHandler } from '@/rpc/handlers/externalAction';
import { readSignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { logger as fileLogger } from '@/ui/logger';

import { RpcHandlerManager } from './RpcHandlerManager';
import { RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS } from '@happier-dev/protocol/socketRpc';
import { SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/socketRpc';
import { AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1 } from '@happier-dev/protocol/automations/event';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { ActionFailureCauseV1Schema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { decodeBase64, encodeBase64, encrypt, decrypt } from '@/api/encryption';
import type { Socket } from 'socket.io-client';
import type { RpcHandlerContext } from './types';
import { computeExternalActionRequestEnvelopeDigestV1, computeExternalActionSocketRpcRequestDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent, readMachineRpcAdmissionCurrent } from '@/api/machine/machineRpcAuthorization';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { WorkspaceSyncSourceRoutingV1Schema, WorkspaceSyncSourceWriterTargetRoutingV1Schema, WorkspaceSyncTargetRoutingV1Schema,
  WorkspaceSyncSeedRoutingV1Schema, WorkspaceSyncSourceExecutionV1Schema } from '@happier-dev/protocol/socketRpc';
import { socketRpcCodec, type SocketRpcContent } from '@happier-dev/sync-client';
import { computeWorkspaceSyncPolicyDigest } from '@happier-dev/protocol';
import { deriveWorkspaceSyncRelationshipId } from '@/workspaces/sync/workspaceSyncRelationshipIdentity';
import axios, { CanceledError } from 'axios';
import tweetnacl from 'tweetnacl';
import { prepareRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import type { PrepareExternalActionRequesterAccountContext } from '@/daemon/externalActions/executeExternalAction';
import { openExternalActionRequesterAccountContextV1, sealExternalActionRequesterAccountContextV1,
  type ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { encodeRequesterCredentials, type StoredCredentials } from '@/persistence';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { prepareAccountSettingsV2Content } from '@/settings/accountSettings/updateAccountSettingsV2WithRetry';
import { verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { deriveBoxPublicKeyFromSeed, deriveBoxSecretKeyFromSeed, sealBoxBundle, openBoxBundleWithSecretKey } from '@happier-dev/protocol/crypto/boxBundle';
import * as installationStore from '@/daemon/identity/store';
import { HandoffTargetReplacementPreflightV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { isDeepStrictEqual } from 'node:util';
import { ProviderBoundModelRefSchema } from '@happier-dev/protocol/providers/model-selection';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { buildActionExecutorContextForRpc } from '@/rpc/handlers/_actionDispatchAdapter';
import { ExecutionRunStartResponseSchema, readExecutionRunStartRunCreation, withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ExecutionRunStartRequestSchema } from '@happier-dev/protocol/execution/runs/startRequest';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

it.each(['registered', 'retained'] as const)('closes selected receiving admission while existing creation drains, then reopens on release (%s handler)', async binding => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'session', encryptionMode: 'plain', logger: () => {} });
  let releaseCreation!: () => void;
  const held = new Promise<void>(resolve => { releaseCreation = resolve; });
  let starts = 0;
  const handler = async () => { starts++; await held; return { runId: 'run' }; };
  rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, binding === 'registered' ? handler : async () => ({ runId: 'public' }));
  const invoke = () => binding === 'registered'
    ? rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_START, {})
    : rpc.invokeLocalHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, {}, handler);
  rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_LIST, async () => ({ runs: [] }));
  const creating = invoke();
  const reopen = rpc.pauseRequestAdmission([SESSION_RPC_METHODS.EXECUTION_RUN_START], {
    details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated'),
  });
  const idle = rpc.waitForIdle(undefined, [SESSION_RPC_METHODS.EXECUTION_RUN_START]);
  try {
    const late = invoke();
    expect(starts).toBe(1);
    expect(rpc.getInFlightRequestCount()).toBe(1);
    const transported = await rpc.handleRequest({ method: `session:${SESSION_RPC_METHODS.EXECUTION_RUN_START}`, params: {} });
    expect(transported).toMatchObject({ errorCode: RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE });
    expect(readExecutionRunStartRunCreation(transported.details)).toBe('noRunCreated');
    releaseCreation();
    await creating;
    await idle;
    const refused = await late as { errorCode: string; details?: unknown };
    expect(refused).toMatchObject({ errorCode: RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE });
    expect(readExecutionRunStartRunCreation(refused.details)).toBe('noRunCreated');
    await expect(rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_LIST, {})).resolves.toEqual({ runs: [] });
    reopen();
    await expect(invoke()).resolves.toEqual({ runId: 'run' });
  } finally { releaseCreation(); reopen(); await creating; }
});

it('preserves closed-gate no-Run evidence through the bound encrypted transport codec', async () => {
  const key = new Uint8Array(32).fill(9);
  const content: SocketRpcContent = { mode: 'e2ee', cipher: {
    encryptRaw: async value => encodeBase64(encrypt(key, 'legacy', value)),
    decryptRaw: async value => decrypt(key, 'legacy', decodeBase64(value)),
  } };
  const rpc = new RpcHandlerManager({ scopePrefix: 'session', encryptionMode: 'e2ee', encryptionKey: key, encryptionVariant: 'legacy', logger: () => {} });
  const method = `session:${SESSION_RPC_METHODS.EXECUTION_RUN_START}`;
  const callId = '0123456789abcdef0123456789abcdef';
  const handler = vi.fn(async () => ({ runId: 'unexpected' }));
  rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, handler);
  const reopen = rpc.pauseRequestAdmission([SESSION_RPC_METHODS.EXECUTION_RUN_START], {
    details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated'),
  });
  try {
    const params = await socketRpcCodec.encodeParams(content, {}, { method, callId });
    const result = await rpc.handleRequest({ method, params });
    const decoded = await socketRpcCodec.decodeResult(content, { ok: true, result }, callId) as { details?: unknown };
    expect(readExecutionRunStartRunCreation(decoded.details)).toBe('noRunCreated');
    expect(handler).not.toHaveBeenCalled();
  } finally { reopen(); }
});

const bindingCallId = '0123456789abcdef0123456789abcdef';
const boundWorkspaceModel = ProviderBoundModelRefSchema.parse({ agentTargetKey: 'codex', providerConnectionId: null, modelId: 'bound-model' });

it.each<{
  controllerCustodian: string; member: boolean; receivingRole?: 'manage' | 'use';
  receivingMismatch?: 'actorAccountId' | 'machineId' | 'installationId';
  sourceRole?: 'manage' | 'use'; viaSocket?: boolean; untrustedReceiving?: boolean;
}>([
  { controllerCustodian: 'source-owner', member: false },
  { controllerCustodian: 'controller-owner', member: false },
  { controllerCustodian: 'source-owner', member: true },
  { controllerCustodian: 'controller-owner', member: true },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage' },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage', viaSocket: true },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'use', sourceRole: 'manage' },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage', receivingMismatch: 'actorAccountId' },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage', receivingMismatch: 'machineId' },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage', receivingMismatch: 'installationId' },
  { controllerCustodian: 'controller-owner', member: true, receivingRole: 'manage', untrustedReceiving: true },
])('admits owner or verified receiving Manage for finite prepare-between, refusing Use/foreign claims ($controllerCustodian, member=$member, receiving=$receivingRole, mismatch=$receivingMismatch, socket=$viaSocket, untrusted=$untrustedReceiving)', async ({ controllerCustodian, member, receivingRole, receivingMismatch, sourceRole, viaSocket, untrustedReceiving }) => {
  const [{ PROJECT_ACTION_INPUT_SCHEMAS_V1 }, { ExternalActionRequestEnvelopeV1Schema }, signing, installedContent,
    { computeExternalActionRequestEnvelopeDigestV1 }] = await Promise.all([
    import('@happier-dev/protocol/actions/projectActionFamily'), import('@happier-dev/protocol/actions/externalActionApi'),
    import('@/api/externalActionExecutionAuthorization'), import('./workspaceSyncTargetContent'),
    import('@happier-dev/protocol/actions/externalActionExecutionAuthorization'),
  ]);
  const controller = tweetnacl.sign.keyPair();
  const worker = tweetnacl.sign.keyPair();
  const actorAccountId = member ? 'borrower' : controllerCustodian;
  const admission = { actorAccountId, custodianAccountId: 'source-owner', machineId: 'source',
    installationId: 'source-installation', role: sourceRole ?? (member ? 'use' as const : 'manage' as const), encryptionMode: 'plain' as const };
  const input = PROJECT_ACTION_INPUT_SCHEMAS_V1['projects.script.run'].parse({ workspace: { serverId: 'home',
    workspaceId: 'source-ref', machineId: 'source', rootPath: '/source' }, selection: { kind: 'named', name: 'test' } });
  const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'run', input,
    target: { kind: 'machine', machineId: 'worker' } });
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'finite-root', binding: {
    accountId: actorAccountId, custodianAccountId: 'worker-owner', authentication: { kind: 'terminal', tokenEpoch: 1 },
    accountEncryptionMode: 'plain', serverIdentityId: 'home', machineId: 'worker', installationId: 'worker-installation',
    actionId: 'projects.script.run', requestId: 'run', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
    target: envelope.target,
    // Home binds the admitted Sync source into every Project preparation root (62e7ae8da3f).
    workspaceSyncAdmission: { relationshipId: deriveWorkspaceSyncRelationshipId('run'), sourceWorkspaceRefId: 'source-ref',
      source: admission },
  } });
  const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId: 'sync-run',
    accountServerId: 'home', sourceMachineId: 'source', sourceRootPath: '/source', originalActionEnvelope: envelope,
    sourceContext: { machineAdmission: admission, callerAuthority: 'account_automation', workspaceWrites: 'allow' } });
  const destination = { machineId: 'controller', installationId: 'controller-installation',
    installationPublicKey: encodeBase64(controller.publicKey, 'base64url') };
  const receiving = receivingRole ? { actorAccountId, custodianAccountId: controllerCustodian,
    machineId: destination.machineId, installationId: destination.installationId, role: receivingRole,
    encryptionMode: 'plain' as const, ...(receivingMismatch ? { [receivingMismatch]: 'foreign' } : {}) } : undefined;
  const method = `controller:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN}`;
  const content = installedContent.createWorkspaceSyncTargetContent({ destination, method, routing: source });
  const params = { sourceWorkspaceRefId: 'source-ref', targetWorkspaceRefId: 'worker-ref' };
  const encoded = await socketRpcCodec.encodeParams(content, params, { method, callId: bindingCallId });
  const packet = WorkspaceSyncSourceExecutionV1Schema.parse({ method, requestId: 'packet', params: encoded,
    externalActionExecution: signing.createExternalActionMachineRpcExecution({ context: {
      externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target }, effectActionId: root.binding.actionId,
      installationId: root.binding.installationId, method, requestId: 'packet', params: encoded,
      privateKey: worker.secretKey, workspaceSyncSourceRouting: source }) });
  const identity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
    installationId: destination.installationId, createdAt: 1,
    publicKey: destination.installationPublicKey, privateKey: encodeBase64(controller.secretKey, 'base64url') });
  const post = vi.spyOn(axios, 'post').mockImplementation(async (_url, raw) => {
    const body = raw as { proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    expect(verifyMachineInstallationProof({ publicKey: controller.publicKey, proof: body.proof,
      payload: { version: 1, machineId: 'controller', installationId: destination.installationId,
        accountId: controllerCustodian, rpcAdmission: { context: admission, method, callerInputAuthorization: root,
          workspaceSyncSourceRouting: source, workspaceSyncSourceExecution: packet } } })).toBe(true);
    return { status: 200, data: { v: 1, ok: true,
      ...(receiving && !untrustedReceiving ? { receivingMachineAdmission: receiving } : {}) } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: 'controller', localMachineId: 'controller', encryptionMode: 'plain',
    logger: () => {}, authorizeRequest: (request, source) => authorizeMachineRpcRequest(request, { machineId: 'controller',
      resolveCustodianAccountId: async () => controllerCustodian, resolveInstallationId: () => destination.installationId,
      verifyMachineAdmission: received => readMachineRpcAdmissionCurrent({ ...received, privateKey: controller.secretKey,
        daemonToken: 'controller-token', serverHttpBaseUrl: 'https://home.invalid',
        workspaceSyncSourceReceiver: { machineId: 'controller', installationId: destination.installationId, accountId: controllerCustodian } }) }, source) });
  let effects = 0;
  rpc.registerHandler(RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN, (body, context) => {
    expect(body).toEqual(params);
    expect(context?.callerInputAuthorization?.binding).toEqual(root.binding);
    expect(context?.workspaceSyncSourceExecution).toEqual(packet);
    effects += 1;
    return { prepared: true };
  });
  const request = { method, params: encoded, machineAdmission: admission, callerAuthority: 'account_automation' as const,
    callerInputAuthorization: root, workspaceSyncSourceRouting: source, workspaceSyncSourceExecution: packet,
    ...(receiving && (viaSocket || untrustedReceiving) ? { receivingMachineAdmission: receiving } : {}) };
  const invoke = async (value: typeof request) => {
    const result = await rpc.handleRequest(value, undefined, viaSocket ? 'authenticated_home_socket' : undefined);
    if (result && typeof result === 'object' && 'errorCode' in result) return result;
    return socketRpcCodec.decodeResult(content, { ok: true, result }, bindingCallId);
  };
  try {
    const receivingManager = receivingRole === 'manage' && !receivingMismatch && !untrustedReceiving;
    if (member && !receivingManager) {
      expect(await invoke(request)).toMatchObject({ errorCode: 'agent_isolation_unavailable' });
      expect(effects).toBe(0);
      expect(post).toHaveBeenCalledTimes(viaSocket ? 0 : 1);
      return;
    }
    expect(await invoke(request)).toEqual({ prepared: true });
    expect(post).toHaveBeenCalledTimes(viaSocket ? 0 : 1);
    const changed = await socketRpcCodec.encodeParams(content, { ...params, sourceWorkspaceRefId: 'other-source' },
      { method, callId: bindingCallId });
    const changedPacket = WorkspaceSyncSourceExecutionV1Schema.parse({ ...packet, params: changed,
      externalActionExecution: signing.createExternalActionMachineRpcExecution({ context: {
        externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target }, effectActionId: root.binding.actionId,
        installationId: root.binding.installationId, method, requestId: 'packet', params: changed,
        privateKey: worker.secretKey, workspaceSyncSourceRouting: source }) });
    expect(await invoke({ ...request, params: changed, workspaceSyncSourceExecution: changedPacket }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(effects).toBe(1);
  } finally { post.mockRestore(); identity.mockRestore(); }
});

it.each<{ member: boolean; receivingRole?: 'manage' | 'use' }>([
  { member: false }, { member: true }, { member: true, receivingRole: 'manage' }, { member: true, receivingRole: 'use' },
])('admits owner or receiving Manage for Project seed, refusing Use with retained proofs (member=$member, receiving=$receivingRole)', async ({ member, receivingRole }) => {
  const [{ OpenProjectInputV1Schema }, { ExternalActionRequestEnvelopeV1Schema }, signing, installedContent] = await Promise.all([
    import('@happier-dev/protocol/projects/openProjectV1'), import('@happier-dev/protocol/actions/externalActionApi'),
    import('@/api/externalActionExecutionAuthorization'), import('./workspaceSyncTargetContent'),
  ]);
  const parent = tweetnacl.sign.keyPair();
  const chosen = tweetnacl.sign.keyPair();
  const homeId = 'srv_installed_seed_home';
  const writer = { machineId: 'physical-source-parent', installationId: 'physical-source-installation' };
  const actorAccountId = member ? 'borrower' : 'source-owner';
  const admission = { actorAccountId, custodianAccountId: 'source-owner', machineId: 'source-child',
    installationId: 'source-child-installation', role: member ? 'use' as const : 'manage' as const, encryptionMode: 'plain' as const };
  const policy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [] as string[], extraIncludePatterns: [] as string[] };
  const contentPolicy = { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) };
  const input = OpenProjectInputV1Schema.parse({ serverId: homeId, machineId: 'chosen-target',
    source: { kind: 'workspace', workspaceId: 'logical-source', checkout: { serverId: homeId,
      workspaceId: 'logical-source', machineId: admission.machineId, rootPath: '/source/workspace' } },
    materialization: { kind: 'sync', targetPath: '/chosen/workspace', workspaceAction: { kind: 'copy_once', contentPolicy } } });
  const requestId = 'project-request';
  const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId,
    target: { kind: 'machine', machineId: input.machineId }, input });
  const { computeExternalActionRequestEnvelopeDigestV1 } = await import('@happier-dev/protocol/actions/externalActionExecutionAuthorization');
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'current-project-root', binding: {
    accountId: actorAccountId, principalId: actorAccountId, credentialId: 'pat', grant: API_TOKEN_FULL_GRANT_V1,
    custodianAccountId: 'target-owner', serverIdentityId: homeId, machineId: input.machineId,
    installationId: 'chosen-installation', actionId: 'projects.open', requestId: envelope.requestId,
    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target: envelope.target,
    // Home binds the admitted Sync source into every Project Sync Open root (62e7ae8da3f).
    workspaceSyncAdmission: { relationshipId: deriveWorkspaceSyncRelationshipId(requestId),
      sourceWorkspaceRefId: 'logical-source', source: admission } } });
  const constraints = { models: API_TOKEN_FULL_GRANT_V1.models, permissionModes: API_TOKEN_FULL_GRANT_V1.permissionModes };
  const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId: 'workspace-operation',
    accountServerId: homeId, sourceMachineId: admission.machineId, sourceRootPath: '/source/workspace', originalActionEnvelope: envelope,
    sourceContext: { machineAdmission: admission, callerAuthority: 'account_automation', callerInputConstraints: constraints,
      workspaceWrites: 'allow' } });
  const sourceWriterTarget = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1, sourceWriter: writer, source,
    target: { v: 1, phase: 'prepare', operationId: source.operationId, accountServerId: homeId,
      targetMachineId: input.machineId, targetRootPath: '/chosen/workspace' } });
  const target = WorkspaceSyncTargetRoutingV1Schema.parse({ ...sourceWriterTarget.target,
    targetContext: { ...source.sourceContext, machineAdmission: { ...admission, custodianAccountId: 'target-owner',
      machineId: input.machineId, installationId: root.binding.installationId } } });
  const seed = WorkspaceSyncSeedRoutingV1Schema.parse({ v: 1, sourceWriterTarget, target });
  const destination = { ...writer, installationPublicKey: Buffer.from(parent.publicKey).toString('base64url') };
  const packetMethod = `${writer.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN}`;
  const packetContent = installedContent.createWorkspaceSyncTargetContent({ destination, method: packetMethod, routing: source });
  const packetParams = await socketRpcCodec.encodeParams(packetContent, input, { method: packetMethod, callId: bindingCallId });
  const packet = WorkspaceSyncSourceExecutionV1Schema.parse({ method: packetMethod, requestId: 'source-packet', params: packetParams,
    externalActionExecution: signing.createExternalActionMachineRpcExecution({ context: {
      externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target }, effectActionId: 'projects.open',
      installationId: root.binding.installationId, method: packetMethod, requestId: 'source-packet', params: packetParams,
      privateKey: chosen.secretKey, workspaceSyncSourceRouting: source }) });
  const method = `${writer.machineId}:${RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE}`;
  const params = { t: 'workspace_sync_seed_v1', operationId: source.operationId, sourceWorkspaceRefId: 'physical-source-ref',
    targetMachineId: 'physical-target-parent', contentPolicy };
  const identity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
    ...writer, createdAt: 1, publicKey: destination.installationPublicKey,
    privateKey: Buffer.from(parent.secretKey).toString('base64url') });
  let current = true;
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe(`https://installed-seed-home.invalid/v1/machines/${writer.machineId}/admission/verify`);
    const body = raw as { proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    expect(raw).toMatchObject({ context: admission, method, callerInputAuthorization: root,
      workspaceSyncSeedRouting: seed, workspaceSyncSourceExecution: packet });
    expect(verifyMachineInstallationProof({ publicKey: parent.publicKey, proof: body.proof, payload: { version: 1,
      ...writer, accountId: 'source-owner', rpcAdmission: { context: admission, method, callerInputAuthorization: root,
        workspaceSyncSeedRouting: seed, workspaceSyncSourceExecution: packet } } })).toBe(true);
    return current ? { status: 200, data: { v: 1, ok: true,
      ...(receivingRole ? { receivingMachineAdmission: { ...admission, ...writer, role: receivingRole } } : {}) } }
      : { status: 403, data: { error: 'access_denied' } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: writer.machineId, localMachineId: writer.machineId,
    encryptionMode: 'plain', logger: () => {}, authorizeRequest: request => authorizeMachineRpcRequest(request, {
      machineId: writer.machineId, resolveCustodianAccountId: async () => 'source-owner', resolveInstallationId: () => writer.installationId,
      verifyMachineAdmission: request => readMachineRpcAdmissionCurrent({ ...request,
        workspaceSyncSeedReceiver: { ...writer, accountId: 'source-owner' }, privateKey: parent.secretKey,
        daemonToken: 'source-owner-token', serverHttpBaseUrl: 'https://installed-seed-home.invalid' }) }) });
  let executions = 0;
  rpc.registerHandler(RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE, (body, context) => {
    expect(body).toEqual(params);
    expect(context).toMatchObject({ machineAdmission: admission, callerAuthority: 'account_automation',
      callerInputConstraints: constraints, callerInputAuthorization: root, workspaceSyncSeedRouting: seed,
      workspaceSyncSourceExecution: packet });
    executions += 1;
    return { prepared: true, actorAccountId: context?.machineAdmission?.actorAccountId };
  });
  const content = installedContent.createWorkspaceSyncTargetContent({ destination, method, routing: seed });
  const request = { method, machineAdmission: admission, callerAuthority: 'account_automation' as const,
    callerInputConstraints: constraints, callerInputAuthorization: root, workspaceSyncSeedRouting: seed,
    workspaceSyncSourceExecution: packet };
  const invoke = async (changed: Partial<typeof request> = {}, body: unknown = params) => {
    const result = await rpc.handleRequest({ ...request, ...changed,
      params: await socketRpcCodec.encodeParams(content, body, { method, callId: bindingCallId }) });
    if (result && typeof result === 'object' && 'errorCode' in result) return result;
    return await socketRpcCodec.decodeResult(content, { ok: true, result }, bindingCallId);
  };
  try {
    if (member && receivingRole !== 'manage') {
      expect(await invoke()).toMatchObject({ errorCode: 'agent_isolation_unavailable' });
      expect(executions).toBe(0);
      return;
    }
    expect(await invoke()).toEqual({ prepared: true, actorAccountId });
    expect(await invoke({}, { ...params, t: 'workspace_file_download_v1' })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await invoke({}, { ...params, operationId: 'unrelated-operation' })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await invoke({ callerInputAuthorization: { ...root, token: 'forged-root' } })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await invoke({ workspaceSyncSourceExecution: { ...packet, params: 'substituted-source-packet' } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await invoke({ workspaceSyncSeedRouting: { ...seed, sourceWriterTarget: WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...sourceWriterTarget,
      source: { ...source, sourceRootPath: '/substituted/source' } }) } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    expect(await invoke({ method: `${writer.machineId}:${RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_RELEASE}` }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    current = false;
    expect(await invoke()).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(executions).toBe(1);
  } finally { post.mockRestore(); identity.mockRestore(); }
});

it.each(['ordinary Account-codec baseline', 'installation-sealed request', 'physical-parent installation-sealed request'] as const)(
  'opens an installation-sealed TARGET and binds its reply without borrowing the chosen child Account key: %s', async transport => {
  const target = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(41));
  const targetMachineId = 'chosen-target-child';
  const targetInstallationId = 'chosen-target-installation';
  const physicalParent = transport === 'physical-parent installation-sealed request';
  const recipientMachineId = physicalParent ? 'physical-target-parent' : targetMachineId;
  const recipientInstallationId = physicalParent ? 'physical-target-installation' : targetInstallationId;
  const homeId = 'srv_installed_target_home';
  // A Manage borrower keeps native placement on the chosen target (owner ruling 2026-11-15);
  // a Can use borrower needs its own member capture, covered by the handoff capture suites.
  const machineAdmission = { actorAccountId: 'borrower', custodianAccountId: 'target-owner', machineId: targetMachineId,
    installationId: targetInstallationId, role: 'manage' as const, encryptionMode: 'e2ee' as const };
  const constraints = { models: [boundWorkspaceModel], permissionModes: null };
  // Home issuance/current grants are independently exercised by the server integration suite.
  // This owner test mocks only the Home HTTP transport and the installed-key OS reader.
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-issued-target-root', binding: {
    accountId: 'borrower', principalId: 'borrower', credentialId: 'pat', grant: { ...API_TOKEN_FULL_GRANT_V1, models: [boundWorkspaceModel] },
    custodianAccountId: 'source-owner', serverIdentityId: homeId, machineId: 'source-child',
    installationId: 'source-child-installation', actionId: 'session.handoff', requestId: 'workspace-operation',
    requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: 'source-child' },
    handoffAdmission: { sessionId: 'source-session', sourceMachineId: 'source-child', targetMachineId,
      sourceInstallationId: 'source-child-installation', targetInstallationId },
  } });
  const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId: root.binding.requestId,
    accountServerId: homeId, sourceMachineId: 'source-child', sourceRootPath: '/source/workspace', sourceSessionId: 'source-session',
    sourceContext: { machineAdmission: { actorAccountId: 'borrower', custodianAccountId: 'source-owner', machineId: 'source-child',
      installationId: 'source-child-installation', role: 'use', encryptionMode: 'e2ee' },
      callerAuthority: 'account_automation', callerInputConstraints: constraints, workspaceWrites: 'allow' } });
  const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1,
    sourceWriter: { machineId: 'physical-source-parent', installationId: 'physical-source-installation' },
    source, target: { v: 1, phase: 'preflight', operationId: root.binding.requestId,
      accountServerId: homeId, targetMachineId, targetRootPath: '/chosen/workspace' } });
  // The second hop retains D's Home admission and original B snapshot; P2 is only the installed physical recipient.
  const targetRouting = physicalParent ? WorkspaceSyncTargetRoutingV1Schema.parse({ ...routing.target,
    targetContext: { machineAdmission, callerAuthority: 'account_automation', callerInputConstraints: constraints,
      workspaceWrites: 'allow' } }) : undefined;
  const method = `${recipientMachineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT}`;
  const params = HandoffTargetReplacementPreflightV1Schema.parse({ v: 1, operationId: root.binding.requestId,
    serverId: homeId, machineId: targetMachineId, targetPath: routing.target.targetRootPath });
  const identity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
    installationId: recipientInstallationId, createdAt: 1,
    publicKey: Buffer.from(target.publicKey).toString('base64url'), privateKey: Buffer.from(target.secretKey).toString('base64url') });
  let homeVerified = false;
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe(`https://installed-target-home.invalid/v1/machines/${recipientMachineId}/admission/verify`);
    const body = raw as { context: typeof machineAdmission; method: string; callerInputAuthorization: typeof root;
      workspaceSyncSourceWriterTargetRouting: typeof routing; proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    expect(body.context).toEqual(machineAdmission);
    expect(body.callerInputAuthorization).toEqual(root);
    expect(body.workspaceSyncSourceWriterTargetRouting).toEqual(routing);
    if (targetRouting) expect(raw).toMatchObject({ workspaceSyncTargetRouting: targetRouting });
    const payload = { version: 1 as const, machineId: recipientMachineId, installationId: recipientInstallationId,
      accountId: 'target-owner', rpcAdmission: { context: machineAdmission, method,
        ...(targetRouting ? { workspaceSyncTargetRouting: targetRouting } : {}),
        callerInputAuthorization: root, workspaceSyncSourceWriterTargetRouting: routing } };
    expect(verifyMachineInstallationProof({ payload, proof: body.proof, publicKey: target.publicKey })).toBe(true);
    homeVerified = true;
    return { status: 200, data: { v: 1, ok: true } };
  });
  const accountKey = new Uint8Array(32).fill(17);
  const accountContent: SocketRpcContent = { mode: 'e2ee', cipher: {
    encryptRaw: async value => encodeBase64(encrypt(accountKey, 'dataKey', value)),
    decryptRaw: async value => decrypt(accountKey, 'dataKey', decodeBase64(value)),
  } };
  const rpc = new RpcHandlerManager({ scopePrefix: recipientMachineId, localMachineId: recipientMachineId,
    encryptionKey: accountKey, encryptionVariant: 'dataKey', logger: () => {},
    authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: recipientMachineId,
      resolveCustodianAccountId: async () => 'target-owner', resolveInstallationId: () => recipientInstallationId,
      verifyMachineAdmission: received => verifyMachineRpcAdmissionCurrent({ ...received, privateKey: target.secretKey,
        ...(physicalParent ? { workspaceSyncTargetReceiver: { machineId: recipientMachineId, installationId: recipientInstallationId } } : {}),
        daemonToken: 'installed-target-token', serverHttpBaseUrl: 'https://installed-target-home.invalid' }) }) });
  let observed = 0;
  rpc.registerHandler(RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT, async (input, context) => {
    expect(homeVerified).toBe(true);
    expect(input).toEqual(params);
    expect(context?.callerInputAuthorization).toEqual(root);
    expect(context?.machineAdmission).toEqual(machineAdmission);
    expect(context).toMatchObject({ workspaceSyncSourceWriterTargetRouting: routing });
    observed += 1;
    return { admitted: true, originalActor: context?.machineAdmission?.actorAccountId };
  });
  const request = { method, machineAdmission, callerAuthority: 'account_automation' as const, callerInputConstraints: constraints,
    callerInputAuthorization: root, workspaceSyncSourceWriterTargetRouting: routing,
    ...(targetRouting ? { workspaceSyncTargetRouting: targetRouting } : {}) };
  try {
    // The same Home/domain baseline must pass before any failure is attributed to cipher selection.
    const baseline = await rpc.handleRequest({ ...request,
      params: await socketRpcCodec.encodeParams(accountContent, params, { method, callId: bindingCallId }) });
    expect(await socketRpcCodec.decodeResult(accountContent, { ok: true, result: baseline }, bindingCallId))
      .toEqual({ admitted: true, originalActor: 'borrower' });
    expect(observed).toBe(1);
    const refused = async (changed: Partial<typeof request>, changedParams: unknown = params) => {
      const result = await rpc.handleRequest({ ...request, ...changed,
        params: await socketRpcCodec.encodeParams(accountContent, changedParams, { method, callId: bindingCallId }) });
      const decoded = socketRpcCodec.decodeResult(accountContent, { ok: true, result }, bindingCallId);
      if (result && typeof result === 'object' && !Array.isArray(result)
        && 'error' in result && typeof result.error === 'string'
        && 'errorCode' in result && typeof result.errorCode === 'string') {
        // A refusal before request decoding has no bound reply/call id. The public
        // codec rejects that raw typed refusal rather than treating it as a result.
        await expect(decoded).rejects.toMatchObject({ name: 'RpcError', rpcErrorCode: RPC_ERROR_CODES.FORBIDDEN });
      } else {
        expect(await decoded).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      }
    };
    await refused({ callerInputAuthorization: { ...root, token: 'forged-root' } });
    await refused({ workspaceSyncSourceWriterTargetRouting: { ...routing,
      sourceWriter: { ...routing.sourceWriter, installationId: 'forged-writer' } } });
    await refused({}, { ...params, targetPath: '/unrelated/root' });
    if (targetRouting) {
      await refused({ workspaceSyncTargetRouting: { ...targetRouting, operationId: 'unrelated-operation' } });
      await refused({ workspaceSyncTargetRouting: { ...targetRouting,
        targetContext: { ...targetRouting.targetContext, callerAuthority: 'present_user' } } });
    }
    expect(observed).toBe(1);
    if (transport === 'ordinary Account-codec baseline') return;

    const replySeed = tweetnacl.randomBytes(32);
    const recipient = { machineId: recipientMachineId, installationId: recipientInstallationId };
    // This is an incoming wire fixture, built with the existing canonical box primitives.
    // Its known installed fixture seed is not delegated to the production caller.
    const installedContent: SocketRpcContent = { mode: 'e2ee', cipher: {
      encryptRaw: async value => JSON.stringify({ v: 1, kind: 'workspace_sync_target_request_v1', ...recipient,
        ciphertext: Buffer.from(sealBoxBundle({ recipientPublicKey: deriveBoxPublicKeyFromSeed(target.secretKey.subarray(0, 32)),
          plaintext: new TextEncoder().encode(JSON.stringify({ v: 1, kind: 'workspace_sync_target_request_v1', ...recipient,
            method, routing, replyPublicKey: Buffer.from(deriveBoxPublicKeyFromSeed(replySeed)).toString('base64url'), rpc: value })),
          randomBytes: tweetnacl.randomBytes })).toString('base64url') }),
      decryptRaw: async ciphertext => {
        const outer: unknown = JSON.parse(ciphertext);
        if (!outer || typeof outer !== 'object' || !('ciphertext' in outer) || typeof outer.ciphertext !== 'string'
          || !('v' in outer) || outer.v !== 1 || !('kind' in outer) || outer.kind !== 'workspace_sync_target_response_v1'
          || !('machineId' in outer) || outer.machineId !== recipient.machineId
          || !('installationId' in outer) || outer.installationId !== recipient.installationId) return null;
        const opened = openBoxBundleWithSecretKey({ bundle: new Uint8Array(Buffer.from(outer.ciphertext, 'base64url')),
          recipientSecretKey: deriveBoxSecretKeyFromSeed(replySeed) });
        if (!opened) return null;
        const inner: unknown = JSON.parse(new TextDecoder().decode(opened));
        if (!inner || typeof inner !== 'object' || !('v' in inner) || inner.v !== 1
          || !('kind' in inner) || inner.kind !== 'workspace_sync_target_response_v1'
          || !('machineId' in inner) || inner.machineId !== recipient.machineId
          || !('installationId' in inner) || inner.installationId !== recipient.installationId
          || !('method' in inner) || inner.method !== method || !('routing' in inner)
          || !isDeepStrictEqual(inner.routing, routing) || !('rpc' in inner)) return null;
        return inner.rpc;
      },
    } };
    const sealed = await socketRpcCodec.encodeParams(installedContent, params, { method, callId: bindingCallId });
    if (typeof sealed !== 'string') throw new Error('The installed request fixture was not encrypted');
    const sealedFrame: unknown = JSON.parse(sealed);
    if (!sealedFrame || typeof sealedFrame !== 'object' || !('ciphertext' in sealedFrame)
      || typeof sealedFrame.ciphertext !== 'string') throw new Error('The installed request fixture was not sealed');
    const fixturePlaintext = openBoxBundleWithSecretKey({
      bundle: new Uint8Array(Buffer.from(sealedFrame.ciphertext, 'base64url')),
      recipientSecretKey: deriveBoxSecretKeyFromSeed(target.secretKey.subarray(0, 32)),
    });
    if (!fixturePlaintext) throw new Error('The installed request fixture cannot be opened by its recipient');
    expect(JSON.parse(new TextDecoder().decode(fixturePlaintext))).toMatchObject({
      method, routing, machineId: recipientMachineId, installationId: recipientInstallationId,
    });
    await expect(socketRpcCodec.decodeRequestParams(accountContent, sealed, method)).rejects.toMatchObject({ rpcErrorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    // Unopened frames establish no V2 call id or reply recipient; only a typed refusal can leave the receiver.
    for (const changedFrame of [
      { ...sealedFrame, installationId: 'replacement-installation' },
      { ...sealedFrame, unexpected: true },
    ]) {
      const refused = await rpc.handleRequest({ ...request, params: JSON.stringify(changedFrame) });
      expect(refused).toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    }
    const changedRouting = await rpc.handleRequest({ ...request, params: sealed,
      workspaceSyncSourceWriterTargetRouting: { ...routing, source: { ...routing.source, sourceRootPath: '/substituted/source' } } });
    expect(changedRouting).toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    expect(observed).toBe(1);
    const result = await rpc.handleRequest({ ...request, params: sealed });
    expect(await socketRpcCodec.decodeResult(installedContent, { ok: true, result }, bindingCallId))
      .toEqual({ admitted: true, originalActor: 'borrower' });
    expect(observed).toBe(2);
    await expect(socketRpcCodec.decodeResult(accountContent, { ok: true, result }, bindingCallId))
      .rejects.toMatchObject({ rpcErrorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    await expect(socketRpcCodec.decodeResult(installedContent, { ok: true, result }, 'f'.repeat(32)))
      .rejects.toMatchObject({ rpcErrorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
    await expect(socketRpcCodec.decodeResult(installedContent, { ok: true, result: sealed }, bindingCallId))
      .rejects.toMatchObject({ rpcErrorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
  } finally { post.mockRestore(); identity.mockRestore(); }
});

it.each(['plain', 'e2ee'] as const)('admits %s requester work through the existing RPC carrier without sending Account keys', async mode => {
  const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(18));
  const machineKey = new Uint8Array(32).fill(7);
  // Bob's work on Alice's Machine holds the sign-in the Home made for that Machine.
  const credentials: StoredCredentials = { token: createOtherComputerSignInToken('bob', 'machine'), encryption: mode === 'plain' ? null
    : { type: 'legacy', secret: new Uint8Array(32).fill(29) } };
  const encodedCredentials = await encodeRequesterCredentials(credentials);
  const accountProofKeys = resolveAccountProofKeys(credentials);
  const method = 'machine:machines.managed.list';
  const purposeMethod = 'machines.managed.list';
  const params = { homeId: 'home' };
  const invocation: ExternalActionRequesterInvocationV1 = { caller: { kind: 'plugin', pluginId: 'happier.agent.codex',
    contributionLocalId: 'automation' }, surface: 'plugin', authority: 'account_automation',
    callerPermissionMode: 'default', callerInputConstraints: { models: [boundWorkspaceModel], permissionModes: ['default'] },
    workspaceWrites: 'deny', defaultSessionId: 'original-session' };
  const authorization: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'home-root', binding: {
    accountId: 'bob', custodianAccountId: 'alice', authentication: { kind: 'account', tokenEpoch: 1 },
    accountEncryptionMode: mode, serverIdentityId: 'home', machineId: 'machine', installationId: 'installation',
    actionId: 'machines.managed.list', requestId: 'original-request', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine', machineId: 'machine' },
  } };
  const seal = (root = authorization, payload = params, purposeMethod = 'machines.managed.list') => sealExternalActionRequesterAccountContextV1({ authorization: root,
    credentials: encodedCredentials, accountProofKeys, invocation, purpose: { kind: 'machine_rpc', method: purposeMethod, params: payload },
    ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
  const settings = prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials, raw: {}, envelopeKind: mode === 'plain' ? 'plain' : 'encrypted' });
  let current = true;
  let retired: (() => Promise<boolean>) | undefined;
  const get = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
    expect(config?.headers?.Authorization).toBe(`Bearer ${credentials.token}`);
    if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
    if (String(url).endsWith('/v2/account/settings')) return { status: 200, data: { content: settings, version: 1 } };
    if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
      mode, version: 1, signingKeyFingerprint: mode === 'plain' ? null : 'signing',
      contentKeyFingerprint: credentials.encryption?.type === 'legacy' ? computeAccountEncryptionMigrateKeyFingerprintV1(
        tweetnacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(credentials.encryption.secret)).publicKey) : null, updatedAt: 1,
    } };
    throw new Error('Unexpected requester HTTP read');
  });
  const index = vi.spyOn(axios, 'request').mockImplementation(async request => {
    if (request.url === `https://bob-home.test${AUTOMATION_ACTION_INDEX_HTTP_PATH_V1}`) {
      expect(request.headers?.Authorization).toBe(`Bearer ${credentials.token}`);
      return { status: 200, data: { v: 1, rows: [] } };
    }
    expect(request.url).toBe(`https://bob-home.test${managedMachineActionEndpointPathV1('machines.managed.list')}`);
    return { status: 200, data: { machines: [] } };
  });
  const post = vi.spyOn(axios, 'post').mockImplementation(async url => {
    expect(String(url)).toContain('/execution-authorization/verify');
    return { status: current ? 200 : 403, data: { ok: current } };
  });
  const prepare: PrepareExternalActionRequesterAccountContext = async ({ authorization: root, purpose, signal }) =>
    prepareRequesterAccountActionContext({ authorization: root, purpose: purpose ?? { kind: 'external_action' },
      machineId: 'machine', installationId: 'installation', installationPrivateKey: installation.secretKey,
      serverId: 'profile', serverIdentityId: 'home', serverHttpBaseUrl: 'https://bob-home.test', signal,
      // A computer holds its owner's own sign-in: Alice's for Bob as a guest, Bob's for his own.
      ownCredentials: root.binding.custodianAccountId === 'bob' ? credentials
        : { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'alice' })).toString('base64url')}.signature`, encryption: null },
      isCurrent: () => verifyExternalActionExecutionAuthorizationCurrent({ authorization: root,
        effectActionId: root.binding.actionId, target: root.binding.target, installationId: 'installation',
        privateKey: installation.secretKey, serverHttpBaseUrl: 'https://bob-home.test', signal }),
      createExecutor: admitted => {
        retired = admitted.isCurrent;
        if (root.binding.custodianAccountId !== root.binding.accountId) {
          expect(admitted.credentials.encryption).toBeNull();
          if (mode === 'e2ee') expect(admitted.accountSettingsContext).toBeNull();
        }
        return createCliActionExecutorFromCredentials({ credentials: admitted.credentials, serverId: 'profile',
          serverApiUrl: 'https://bob-home.test', serverIdentityId: 'home', machineId: 'machine',
          externalActionMachineInstallationId: 'installation', externalActionMachineRequestPrivateKey: installation.secretKey,
          readCredentials: async () => await admitted.isCurrent() ? admitted.credentials : null,
          actionsSettingsProvider: { getActionsSettings: () => normalizeActionsSettingsV1(admitted.accountSettingsContext?.settings.actionsSettingsV1),
            getAccountSettings: () => admitted.accountSettingsContext?.settings ?? null },
          // Native managed provider delivery is the external boundary; real policy and custody stay active.
          managedMachineAction: async request => {
            expect(request.context.externalActionExecutionAuthorization?.requesterAccountProjection?.accountId).toBe('bob');
            expect(request.context.externalActionExecutionAuthorization?.requesterHttpProjection?.accountId).toBe('bob');
            return { machines: [] };
          },
        });
      },
    });
  const config = { scopePrefix: 'machine', localMachineId: 'machine', logger: () => {},
    ...(mode === 'plain' ? { encryptionMode: 'plain' as const } : { encryptionKey: machineKey, encryptionVariant: 'dataKey' as const }),
    // Authenticated Home Machine admission is the network boundary; private Home root currentness stays real above.
    authorizeRequest: async () => ({ ok: true as const }), prepareRequesterAccountContext: prepare };
  const rpc = new RpcHandlerManager(config);
  rpc.registerHandler('machines.managed.list', async (args, context) => {
    const root = context?.callerInputAuthorization;
    if (!root?.requesterAccountExecutor) throw new Error('Missing admitted requester executor');
    expect(context?.callerAuthority).toBe('account_automation');
    expect(context?.callerInputConstraints).toEqual(invocation.callerInputConstraints);
    expect(buildActionExecutorContextForRpc({ ...context, callerInputAuthorization: root }))
      .toMatchObject({ authority: invocation.authority, surface: invocation.surface, actionCaller: invocation.caller,
        callerPermissionMode: invocation.callerPermissionMode, workspaceWrites: invocation.workspaceWrites,
        defaultSessionId: invocation.defaultSessionId });
    const child = await root.requesterAccountProjection?.sealRequesterAccountContext?.({ authorization: root,
      purpose: { kind: 'machine_rpc', method: purposeMethod, params }, ...installationRecipientFixture(installation) });
    expect(child).not.toBeNull();
    const opened = openExternalActionRequesterAccountContextV1({ authorization: child!, purpose: { kind: 'machine_rpc', method: purposeMethod, params },
      machineId: 'machine', installationId: 'installation', serverIdentityId: 'home', installationXWing: installationXWingFixture(installation.secretKey),
      includeInvocation: true });
    expect(opened?.invocation).toEqual(invocation);
    // The Account's public key travels so an Ask can be sealed to it; no private key does.
    expect(opened?.credentials).toEqual({ token: credentials.token,
      ...(mode === 'e2ee' ? { accountXWingPublicKey: encodedCredentials.accountXWingPublicKey } : {}) });
    return await root.requesterAccountExecutor.execute('machines.managed.list', args, { surface: 'ui',
      authority: context?.callerAuthority, serverId: 'profile', runtimeAccountId: 'bob',
      externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target, actionRequestId: root.binding.requestId });
  });
  const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
    installationId: 'installation', role: 'manage' as const, encryptionMode: mode };
  const run = async (root = seal(), payload = params) => {
    const response = await rpc.handleRequest({ method, params: mode === 'plain' ? payload : await sealRpcRequest(machineKey, method, payload),
      requestId: 'relay-request', machineAdmission, callerAuthority: 'present_user', callerInputAuthorization: root });
    return mode === 'plain' ? response : await openRpcResponse(machineKey, response);
  };
  const channel = await createRequesterCurrentnessSocketHarness();
  try {
    const admittedControl = await run();
    expect(admittedControl, JSON.stringify(admittedControl)).toMatchObject({ ok: true, result: { machines: [] } });
    expect(await retired?.()).toBe(false);
    expect(await run(seal(authorization, params, method))).toMatchObject({ ok: true, result: { machines: [] } });
    expect(await run(seal(authorization, params, 'other:machines.managed.list'))).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await run(seal(authorization, params, 'machines.managed.get'))).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    let freshSpawnEffects = 0;
    rpc.registerHandler(RPC_METHODS.SPAWN_HAPPY_SESSION, () => { freshSpawnEffects += 1; return { type: 'success' }; });
    const transition = { ...authorization, binding: { ...authorization.binding, actionId: 'session.agent.transition' } };
    const freshSpawn = { type: 'spawn-session', directory: '/project' };
    const freshRoot = sealExternalActionRequesterAccountContextV1({ authorization: transition,
      credentials: encodedCredentials, accountProofKeys, invocation,
      purpose: { kind: 'machine_rpc', method: RPC_METHODS.SPAWN_HAPPY_SESSION, params: freshSpawn },
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    const freshMethod = `machine:${RPC_METHODS.SPAWN_HAPPY_SESSION}`;
    const freshResponse = await rpc.handleRequest({ method: freshMethod, requestId: 'fresh-relay', machineAdmission,
      callerAuthority: 'present_user', callerInputAuthorization: freshRoot,
      params: mode === 'plain' ? freshSpawn : await sealRpcRequest(machineKey, freshMethod, freshSpawn) });
    expect(mode === 'plain' ? freshResponse : await openRpcResponse(machineKey, freshResponse))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(freshSpawnEffects).toBe(0);
    const resume = { type: 'resume-session', sessionId: 'original-session', directory: '/project' };
    const resumeRoot = sealExternalActionRequesterAccountContextV1({ authorization: transition,
      credentials: encodedCredentials, accountProofKeys, invocation,
      purpose: { kind: 'machine_rpc', method: RPC_METHODS.SPAWN_HAPPY_SESSION, params: resume },
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    const resumeResponse = await rpc.handleRequest({ method: freshMethod, requestId: 'resume-relay', machineAdmission,
      callerAuthority: 'present_user', callerInputAuthorization: resumeRoot,
      params: mode === 'plain' ? resume : await sealRpcRequest(machineKey, freshMethod, resume) });
    expect(mode === 'plain' ? resumeResponse : await openRpcResponse(machineKey, resumeResponse)).toMatchObject({ type: 'success' });
    expect(freshSpawnEffects).toBe(1);
    const sessionRpc = new RpcHandlerManager({ ...config, scopePrefix: 'original-session', scopeKind: 'session' });
    const sessionMethod = `original-session:${SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND}`;
    sessionRpc.registerHandler(SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
      (_input, context) => ({ accepted: true, authority: context?.callerAuthority }));
    for (const kind of ['account', 'terminal'] as const) {
      const sessionRoot = ExternalActionExecutionAuthorizationV1Schema.parse(sealExternalActionRequesterAccountContextV1({
        authorization: ExternalActionExecutionAuthorizationV1Schema.parse({
          ...transition, binding: { ...transition.binding, authentication: { kind, tokenEpoch: 1 },
            target: { kind: 'session', sessionId: 'original-session' } },
        }), credentials: encodedCredentials, accountProofKeys, invocation,
        purpose: { kind: 'machine_rpc', method: SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND, params: {} },
        ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes }));
      const response = await sessionRpc.handleRequest({ method: sessionMethod, requestId: `transition-${kind}`,
        callerAuthority: kind === 'terminal' ? 'account_automation' : 'present_user', callerInputAuthorization: sessionRoot,
        params: mode === 'plain' ? {} : await sealRpcRequest(machineKey, sessionMethod, {}) });
      expect(mode === 'plain' ? response : await openRpcResponse(machineKey, response), kind)
        .toMatchObject({ accepted: true, authority: 'account_automation' });
    }
    const voiceInvocation = { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' } as const;
    const voiceStart = ExecutionRunStartRequestSchema.parse({ intent: 'voice_agent',
      backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'read-only',
      retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming', bootstrapMode: 'none' });
    for (const target of [{ kind: 'machine', machineId: 'machine' },
      { kind: 'session', sessionId: 'original-session' }] as const) {
      for (const [actionId, runMethod] of [
        ['execution.run.start', SESSION_RPC_METHODS.EXECUTION_RUN_START],
        ['execution.run.ensure', SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE],
        ['execution.run.ensure_or_start', SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START],
      ] as const) {
        sessionRpc.registerHandler(runMethod, (_input, context) => {
          const admitted = buildActionExecutorContextForRpc(context!);
          return { admitted: true, surface: admitted.surface, authority: admitted.authority, caller: admitted.actionCaller };
        });
        const runInput = actionId === 'execution.run.start' ? voiceStart : actionId === 'execution.run.ensure'
          ? { runId: 'voice-run' } : { runId: 'voice-run', start: voiceStart };
        const runRoot = sealExternalActionRequesterAccountContextV1({ authorization: {
          ...authorization, binding: { ...authorization.binding, actionId, custodianAccountId: 'bob', target },
        }, credentials: encodedCredentials, accountProofKeys, invocation: voiceInvocation,
          purpose: { kind: 'machine_rpc', method: runMethod, params: runInput },
          ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
        const fullMethod = `original-session:${runMethod}`;
        const response = await sessionRpc.handleRequest({ method: fullMethod, requestId: `voice-${runMethod}`,
          authorization: { kind: 'session.write', sessionId: 'original-session' },
          callerAuthority: 'present_user', callerInputAuthorization: runRoot,
          params: mode === 'plain' ? runInput : await sealRpcRequest(machineKey, fullMethod, runInput) });
        expect(mode === 'plain' ? response : await openRpcResponse(machineKey, response), actionId)
          .toMatchObject({ admitted: true, surface: 'voice', authority: 'present_user', caller: { kind: 'host' } });
      }
    }
    // The source selects Before checks once; the Session receiver consumes that
    // admitted exact effect after opening the purpose-bound requester carrier.
    for (const rootActionId of ['execution.run.start', 'action.invoke'] as const) {
      let automationReads = 0;
      let nativeStarts = 0;
      const nativeResponse = ExecutionRunStartResponseSchema.parse({ runId: 'finite-admitted-run',
        callId: 'finite-call', sidechainId: 'finite-call' });
      const runMethod = SESSION_RPC_METHODS.EXECUTION_RUN_START;
      const fullMethod = `original-session:${runMethod}`;
      const root = { ...authorization, binding: { ...authorization.binding,
        actionId: rootActionId, custodianAccountId: 'bob',
        target: { kind: 'machine' as const, machineId: 'machine' } } };
      // Native execution is the process boundary. No model or vendor is invoked.
      const receiver = createActionExecutor({ executionRunStart: async () => {
        nativeStarts++;
        return nativeResponse;
      } });
      sessionRpc.registerHandler(runMethod, (input, context) => receiver.execute('execution.run.start', input,
        { ...buildActionExecutorContextForRpc({ ...context, actionId: 'execution.run.start' }), bypassApprovals: true }));
      const source = createActionExecutor({
        actionAutomations: createActionAutomationPortV1({ accountId: 'bob',
          // The Home Automation index is the network boundary; selection stays real.
          seed: async () => { automationReads++; return { v: 1, rows: [] }; },
          start: async () => ({ runs: [], notices: [] }),
          settle: async () => [],
        }),
        executionRunStart: async (_sessionId, start) => {
          const input = { ...start, sessionId: 'original-session' };
          const sealed = sealExternalActionRequesterAccountContextV1({ authorization: root,
            credentials: encodedCredentials, accountProofKeys, invocation: voiceInvocation,
            purpose: { kind: 'machine_rpc', method: runMethod, params: input },
            ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
          const response = await sessionRpc.handleRequest({ method: fullMethod, requestId: `continued-${rootActionId}`,
            authorization: { kind: 'session.write', sessionId: 'original-session' },
            callerAuthority: 'present_user', callerInputAuthorization: sealed,
            params: mode === 'plain' ? input : await sealRpcRequest(machineKey, fullMethod, input) });
          const result = mode === 'plain' ? response : await openRpcResponse(machineKey, response);
          expect(result, `${rootActionId}: ${JSON.stringify(result)}`).toMatchObject({ ok: true, result: { runId: 'finite-admitted-run' } });
          return nativeResponse;
        },
      });
      const result = await source.execute('execution.run.start', { ...voiceStart, sessionId: 'original-session' }, {
        surface: 'voice', authority: 'present_user', actionCaller: { kind: 'host' }, bypassApprovals: true,
        runtimeAccountId: 'bob', serverId: 'profile', serverIdentityId: 'home',
        externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target,
      });
      expect(result, `${rootActionId}: ${JSON.stringify(result)}`).toMatchObject({ ok: true });
      expect(nativeStarts, rootActionId).toBe(1);
      expect(automationReads, rootActionId).toBe(1);
      if (rootActionId === 'action.invoke') {
        for (const variant of ['wrong_method', 'foreign_credential'] as const) {
          const method = variant === 'wrong_method' ? SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE : runMethod;
          const input = variant === 'wrong_method' ? { runId: nativeResponse.runId }
            : { ...voiceStart, sessionId: 'original-session' };
          const sealed = sealExternalActionRequesterAccountContextV1({ authorization: variant === 'foreign_credential'
            ? { ...root, binding: { ...root.binding, accountId: 'foreign-person' } } : root,
            credentials: encodedCredentials, accountProofKeys, invocation: voiceInvocation,
            purpose: { kind: 'machine_rpc', method, params: input },
            ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
          const fullMethod = `original-session:${method}`;
          const response = await sessionRpc.handleRequest({ method: fullMethod, requestId: variant,
            authorization: { kind: 'session.write', sessionId: 'original-session' },
            callerAuthority: 'present_user', callerInputAuthorization: sealed,
            params: mode === 'plain' ? input : await sealRpcRequest(machineKey, fullMethod, input) });
          expect(mode === 'plain' ? response : await openRpcResponse(machineKey, response), variant)
            .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false });
          expect(nativeStarts, variant).toBe(1);
        }
      }
    }
    const runBinding = { ...authorization.binding, actionId: 'execution.run.start', custodianAccountId: 'bob',
      target: { kind: 'machine', machineId: 'machine' } as const };
    for (const binding of [
      { ...runBinding, machineId: 'another-machine' },
      { ...runBinding, target: { kind: 'machine', machineId: 'another-machine' } as const },
      { ...runBinding, target: { kind: 'session', sessionId: 'another-session' } as const },
      { ...runBinding, actionId: 'execution.run.ensure' },
    ]) {
      const runInput = voiceStart;
      const method = `original-session:${SESSION_RPC_METHODS.EXECUTION_RUN_START}`;
      const root = sealExternalActionRequesterAccountContextV1({ authorization: { ...authorization, binding },
        credentials: encodedCredentials, accountProofKeys, invocation: voiceInvocation,
        purpose: { kind: 'machine_rpc', method: SESSION_RPC_METHODS.EXECUTION_RUN_START, params: runInput },
        ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
      get.mockClear(); post.mockClear();
      const response = await sessionRpc.handleRequest({ method, requestId: 'wrong-run-binding',
        authorization: { kind: 'session.write', sessionId: 'original-session' },
        callerAuthority: 'present_user', callerInputAuthorization: root,
        params: mode === 'plain' ? runInput : await sealRpcRequest(machineKey, method, runInput) });
      expect(mode === 'plain' ? response : await openRpcResponse(machineKey, response))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false });
      expect(get).not.toHaveBeenCalled(); expect(post).not.toHaveBeenCalled();
    }
    expect(await run(seal(), { homeId: 'other' })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await run({ ...seal(), token: 'swapped-root' })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    get.mockClear();
    expect(await run(seal({ ...authorization, binding: { ...authorization.binding, serverIdentityId: 'another-home' } })))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(get).not.toHaveBeenCalled();
    current = false;
    expect(await run()).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  } finally { await channel.close(); get.mockRestore(); post.mockRestore(); index.mockRestore(); }
});

it('refuses unverified physical TARGET routing before exposing the existing preflight receiver', async () => {
  const machineAdmission = { actorAccountId: 'actor', custodianAccountId: 'owner', machineId: 'target-child',
    installationId: 'target-child-installation', role: 'use' as const, encryptionMode: 'plain' as const };
  const workspaceSyncTargetRouting = { v: 1 as const, phase: 'preflight' as const, operationId: 'move-1',
    accountServerId: 'home-1', targetMachineId: 'target-child', targetRootPath: '/child/workspace',
    targetContext: { machineAdmission, callerAuthority: 'account_automation' as const, workspaceWrites: 'deny' as const } };
  const rpc = new RpcHandlerManager({ scopePrefix: 'parent', encryptionMode: 'plain', logger: () => {} });
  rpc.registerHandler(RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT, () => ({ effect: 'receiver-reached' }));
  const request = { method: `parent:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT}`,
    params: { v: 1, operationId: 'move-1', serverId: 'home-1', machineId: 'target-child', targetPath: '/child/workspace' },
    workspaceSyncTargetRouting, callerAuthority: 'account_automation' as const };
  expect(await rpc.handleRequest(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  expect(await rpc.handleRequest({ ...request, machineAdmission })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it('keeps admitted current-service preparation on E2EE Machines while refusing the next withdrawn request', async () => {
  const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'use' as const, encryptionMode: 'e2ee' as const };
  const authorization = { kind: 'localServices.preview.admission.serverOrigin' as const };
  let current = true;
  let admittedWitness: unknown;
  const boundary = { machineId: 'machine-a', resolveCustodianAccountId: async () => 'alice',
    resolveInstallationId: () => 'installation-a', verifyMachineAdmission: async () => current };
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionKey: new Uint8Array(32).fill(7),
    encryptionVariant: 'dataKey', logger: () => {}, authorizeRequest: async request => {
      admittedWitness = request.machineAdmission;
      return authorizeMachineRpcRequest(request, boundary);
    } });
  const method = 'daemon.localServices.preview.admission';
  rpc.registerHandler(method, async (params: unknown, context?: RpcHandlerContext) => {
    const sameWitness = context?.machineAdmission === admittedWitness;
    const initiallyCurrent = await context?.verifyMachineAdmissionCurrent?.();
    await Promise.resolve();
    current = false;
    return { params, sameWitness, initiallyCurrent, currentAfterAwait: await context?.verifyMachineAdmissionCurrent?.() };
  });
  const params = { v: 1, kind: 'read', target: { kind: 'managed_service', machineId: 'machine-a', managedServiceId: 'web' } };
  expect(await rpc.handleRequest({ method: `machine-a:${method}`, params, authorization, machineAdmission }))
    .toEqual({ params, sameWitness: true, initiallyCurrent: true, currentAfterAwait: true });
  expect(await rpc.handleRequest({ method: `machine-a:${method}`, params, authorization, machineAdmission }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it('refuses stamped current-service admission without Machine proof or a verifier', async () => {
  const authorization = { kind: 'localServices.preview.admission.serverOrigin' as const };
  const method = 'machine-a:daemon.localServices.preview.admission';
  const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const };
  const boundary = { machineId: 'machine-a', resolveCustodianAccountId: async () => 'alice',
    resolveInstallationId: () => 'installation-a', verifyMachineAdmission: async () => true };
  for (const authorizeRequest of [undefined, (request: Parameters<typeof authorizeMachineRpcRequest>[0]) => authorizeMachineRpcRequest(request, boundary)]) {
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {}, authorizeRequest });
    rpc.registerHandler('daemon.localServices.preview.admission', () => ({ kind: 'admitted' }));
    const request = { method, params: { v: 1, kind: 'read' }, authorization };
    expect(await rpc.handleRequest(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    if (!authorizeRequest) expect(await rpc.handleRequest({ ...request, machineAdmission }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  }
});

it('keeps ordinary preview snapshots on the encrypted client transport', async () => {
  const key = new Uint8Array(32).fill(11);
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionKey: key, encryptionVariant: 'dataKey', logger: () => {} });
  rpc.registerHandler(RPC_METHODS.DAEMON_LOCAL_SERVICES_PREVIEW_SNAPSHOT, () => ({ previews: [] }));
  const method = `machine-a:${RPC_METHODS.DAEMON_LOCAL_SERVICES_PREVIEW_SNAPSHOT}`;
  expect(await openRpcResponse(key, await rpc.handleRequest({ method, params: await sealRpcRequest(key, method, {}) })))
    .toEqual({ previews: [] });
  expect(await openRpcResponse(key, await rpc.handleRequest({ method, params: {},
    authorization: { kind: 'localServices.preview.admission.serverOrigin' as const } })))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
});

it('refuses current-service admission without a protected server origin before exposing the owner', async () => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {} });
  rpc.registerHandler('daemon.localServices.preview.admission', () => ({ kind: 'admitted' }));
  expect(await rpc.handleRequest({ method: 'machine-a:daemon.localServices.preview.admission',
    params: { v: 1, kind: 'read', target: { kind: 'managed_service', machineId: 'machine-a', managedServiceId: 'web' } } }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it('refuses Machine access-loss custody without a reserved server-origin stamp', async () => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {} });
  const cleanup = vi.fn(async () => ({ kind: 'settled' }));
  rpc.registerHandler('daemon.machineAccessLoss', cleanup);
  expect(await rpc.handleRequest({ method: 'machine-a:daemon.machineAccessLoss',
    params: { v: 1, subjectAccountId: 'bob' } })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  expect(cleanup).not.toHaveBeenCalled();
});

it('admits caller-local Home labels but refuses a payload for another Machine before handler execution', async () => {
  const machineAdmission = { actorAccountId: 'alice', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'manage' as const, encryptionMode: 'plain' as const };
  const key = tweetnacl.sign.keyPair();
  let current = true;
  // Only Home's authenticated HTTP verification is substituted; admission and signing stay real.
  const network = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe('https://daemon-home.invalid/v1/machines/machine-a/admission/verify');
    const body = raw as { proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    expect(verifyMachineInstallationProof({ publicKey: key.publicKey, proof: body.proof, payload: {
      version: 1, machineId: 'machine-a', installationId: 'installation-a', accountId: 'alice',
      rpcAdmission: { context: machineAdmission, method: `machine-a:${RPC_METHODS.MACHINES_WORK_SUMMARY_GET}` },
    } })).toBe(true);
    return current ? { status: 200, data: { v: 1, ok: true } } : { status: 403, data: { error: 'access_denied' } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: request => authorizeMachineRpcRequest(request, {
      machineId: 'machine-a', resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation-a',
      verifyMachineAdmission: input => verifyMachineRpcAdmissionCurrent({ ...input, privateKey: key.secretKey,
        daemonToken: 'daemon-token', serverHttpBaseUrl: 'https://daemon-home.invalid' }),
    }) });
  const handled: unknown[] = [];
  rpc.registerHandler(RPC_METHODS.MACHINES_WORK_SUMMARY_GET, (params: unknown) => {
    handled.push(params);
    return { kind: 'current', requesters: [] };
  });
  const params = { serverId: 'browser-profile-for-home', machineId: 'machine-a' };
  const request = { method: `machine-a:${RPC_METHODS.MACHINES_WORK_SUMMARY_GET}`, params, machineAdmission };
  try {
    expect(await rpc.handleRequest(request)).toEqual({ kind: 'current', requesters: [] });
    expect(await rpc.handleRequest({ ...request, params: { ...params, machineId: 'other-machine' } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    current = false;
    expect(await rpc.handleRequest(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(handled).toEqual([params]);
  } finally { network.mockRestore(); }
});

it('admits authenticated socket work once but freshly admits local children and rejects foreign or unadmitted requesters', async () => {
  const machineAdmission = { actorAccountId: 'alice', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'manage' as const, encryptionMode: 'plain' as const };
  const method = RPC_METHODS.SCM_BACKEND_DESCRIBE;
  const prefixedMethod = `machine-a:${method}`;
  const key = tweetnacl.sign.keyPair();
  let current = true;
  let admissions = 0;
  let handled = 0;
  let admittedContext: RpcHandlerContext | undefined;
  // Only Home HTTP is substituted. The real authorizer still selects the
  // requester and verifies the installed daemon's real signed admission proof.
  const network = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe('https://daemon-home.invalid/v1/machines/machine-a/admission/verify');
    const body = raw as { context: unknown; proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    const context = SocketRpcMachineAdmissionContextV1Schema.parse(body.context);
    expect(verifyMachineInstallationProof({ publicKey: key.publicKey, proof: body.proof, payload: {
      version: 1, machineId: 'machine-a', installationId: 'installation-a', accountId: 'alice',
      rpcAdmission: { context, method: prefixedMethod },
    } })).toBe(true);
    const allowed = current && context.actorAccountId === 'alice';
    return { status: allowed ? 200 : 403, data: { v: 1, ok: allowed } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: (request, source) => {
      admissions++;
      return authorizeMachineRpcRequest(request, { machineId: 'machine-a',
        resolveHomeServerIdentityId: async () => 'home', resolveCustodianAccountId: async () => 'alice',
        resolveInstallationId: () => 'installation-a', verifyMachineAdmission: input => verifyMachineRpcAdmissionCurrent({
          ...input, privateKey: key.secretKey, daemonToken: 'daemon-token', serverHttpBaseUrl: 'https://daemon-home.invalid',
        }),
      }, source);
    } });
  rpc.registerHandler(method, async (_input, context) => {
    handled++;
    admittedContext = context;
    return { actor: context?.machineAdmission?.actorAccountId,
      current: await context?.verifyMachineAdmissionCurrent?.(), stillCurrent: await context?.verifyMachineAdmissionCurrent?.() };
  });
  const request = { method: prefixedMethod, params: {}, machineAdmission, callerAuthority: 'present_user' as const };
  try {
    expect(await rpc.handleRequest(request, undefined, 'authenticated_home_socket'))
      .toEqual({ actor: 'alice', current: true, stillCurrent: true });
    expect(admissions).toBe(1);
    expect(network).not.toHaveBeenCalled();
    if (!admittedContext) throw new Error('The socket owner was not reached');
    current = false;
    // Reusing the handler context does not carry an admission result into a
    // separate request, even though the original finite lifetime remains active.
    expect(await rpc.invokeLocal(method, {}, { rpcContext: admittedContext }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(network).toHaveBeenCalledTimes(1);
    current = true;
    expect(await rpc.invokeLocal(method, {}, { rpcContext: { ...admittedContext,
      machineAdmission: { ...machineAdmission, actorAccountId: 'foreign-account' } } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(network).toHaveBeenCalledTimes(2);
    expect(await rpc.handleRequest({ ...request, machineAdmission: { ...machineAdmission, installationId: 'other-installation' } },
      undefined, 'authenticated_home_socket')).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await rpc.invokeLocal(method, { machineId: 'other-machine' }, { rpcContext: admittedContext }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(network).toHaveBeenCalledTimes(2);
    expect(await rpc.invokeLocal(method, { machineAdmission }, { localActionContext: { authority: 'account_automation' } }))
      .toMatchObject({ errorCode: 'agent_isolation_unavailable' });
    expect(handled).toBe(1);
  } finally { network.mockRestore(); }
});

it('consumes Home socket admission once and freshly verifies peer requests carrying the same or copied facts', async () => {
  const machineAdmission = { actorAccountId: 'alice', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'manage' as const, encryptionMode: 'plain' as const };
  const method = RPC_METHODS.SCM_BACKEND_DESCRIBE;
  const prefixedMethod = `machine-a:${method}`;
  const key = tweetnacl.sign.keyPair();
  let current = true;
  let handled = 0;
  // Only Home HTTP is substituted; the real admission reader signs the exact
  // requester/method tuple and the real authorizer decides each peer request.
  const network = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe('https://daemon-home.invalid/v1/machines/machine-a/admission/verify');
    const body = raw as { context: unknown; proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    const context = SocketRpcMachineAdmissionContextV1Schema.parse(body.context);
    expect(verifyMachineInstallationProof({ publicKey: key.publicKey, proof: body.proof, payload: {
      version: 1, machineId: 'machine-a', installationId: 'installation-a', accountId: 'alice',
      rpcAdmission: { context, method: prefixedMethod },
    } })).toBe(true);
    return current ? { status: 200, data: { v: 1, ok: true } } : { status: 403, data: { error: 'access_denied' } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: (request, source) => authorizeMachineRpcRequest(request, { machineId: 'machine-a',
      resolveHomeServerIdentityId: async () => 'home',
      resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation-a',
      verifyMachineAdmission: input => verifyMachineRpcAdmissionCurrent({ ...input, privateKey: key.secretKey,
        daemonToken: 'daemon-token', serverHttpBaseUrl: 'https://daemon-home.invalid' }),
    }, source) });
  rpc.registerHandler(method, (_input, context) => {
    handled++;
    return { actor: context?.machineAdmission?.actorAccountId };
  });
  const request = { method: prefixedMethod, params: {}, machineAdmission, receivingMachineAdmission: machineAdmission,
    callerAuthority: 'present_user' as const };
  try {
    expect(await rpc.handleRequest(request, undefined, 'authenticated_home_socket')).toEqual({ actor: 'alice' });
    expect(network).not.toHaveBeenCalled();
    expect(handled).toBe(1);
    expect(await rpc.handleRequest(request)).toEqual({ actor: 'alice' });
    expect(network).toHaveBeenCalledTimes(1);
    expect(handled).toBe(2);
    current = false;
    expect(await rpc.handleRequest({ ...request, receivingMachineAdmission: { ...machineAdmission } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(network).toHaveBeenCalledTimes(2);
    expect(handled).toBe(2);
  } finally { network.mockRestore(); }
});

it.each([RPC_METHODS.SPAWN_HAPPY_SESSION, RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE])(
  'reuses admitted Session wake authority without admitting the private raw transport (%s)', async method => {
    let active = true;
    let rawAdmissions = 0;
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine-a',
        resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation-a',
        // Home refuses direct raw spawn for a grantee; the Action ingress has
        // already admitted Use. Only this genuine network boundary is replaced.
        verifyMachineAdmission: async () => { rawAdmissions++; return false; },
      }) });
    rpc.registerHandler(method, async (_input, context) => ({ type: 'success', sessionId: 'session-a',
      actor: context?.machineAdmission?.actorAccountId }));
    const request = { type: 'resume-session', sessionId: 'session-a', directory: '/repo' };
    for (const actor of ['bob', 'alice']) {
      const rpcContext = { machineAdmission: { actorAccountId: actor, custodianAccountId: 'alice',
        machineId: 'machine-a', installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const },
        verifyMachineAdmissionCurrent: async () => active };
      expect(await rpc.invokeLocal(method, request, { rpcContext }))
        .toEqual({ type: 'success', sessionId: 'session-a', actor });
      expect(rawAdmissions).toBe(0);
      active = false;
      expect(await rpc.invokeLocal(method, request, { rpcContext })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      active = true;
      expect(await rpc.invokeLocal(method, { ...request, machineId: 'foreign-machine' }, { rpcContext }))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(await rpc.invokeLocal(method, request, { rpcContext: { ...rpcContext,
        machineAdmission: { ...rpcContext.machineAdmission, installationId: 'replaced-installation' } } }))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    }
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-a',
      installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const };
    expect(await rpc.invokeLocal(method, request, { rpcContext: { machineAdmission } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await rpc.invokeLocal(method, { directory: '/repo' }, { rpcContext: { machineAdmission,
      verifyMachineAdmissionCurrent: async () => true } })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(rawAdmissions).toBe(2);
  },
);

it('finishes admitted Machine preparation and refuses the next request after authority withdrawal', async () => {
  const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const };
  let current = true;
  const boundary = { machineId: machineAdmission.machineId,
    resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation-a',
    verifyMachineAdmission: async () => current };
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: request => authorizeMachineRpcRequest(request, boundary) });
  rpc.registerHandler('prepare-effect', async (_params: unknown, context?: RpcHandlerContext) => {
    await Promise.resolve();
    current = false;
    return { effectAllowed: await context?.verifyMachineAdmissionCurrent?.() };
  });
  expect(await rpc.handleRequest({ method: 'machine-a:prepare-effect', params: {}, machineAdmission }))
    .toEqual({ effectAllowed: true });
  expect(await rpc.handleRequest({ method: 'machine-a:prepare-effect', params: {}, machineAdmission }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it('keeps accepted work on local cancellation after Machine authority withdrawal', async () => {
  const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-a',
    installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const };
  let current = true;
  let handlerContext: RpcHandlerContext | undefined;
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
    authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine-a',
      resolveCustodianAccountId: async () => 'alice', resolveInstallationId: () => 'installation-a',
      verifyMachineAdmission: async () => current }) });
  rpc.registerHandler('accepted-work', async (_params: unknown, context?: RpcHandlerContext) => {
    handlerContext = context;
    await new Promise<void>(resolve => context?.signal.addEventListener('abort', () => resolve(), { once: true }));
    return { accepted: true };
  });
  const boundary = createSocketEventBoundary();
  rpc.onSocketConnect(boundary.socket);
  const response = rpc.handleRequest({ method: 'machine-a:accepted-work', params: {}, machineAdmission, requestId: 'accepted-request' });
  await vi.waitFor(() => expect(handlerContext).toBeDefined());
  current = false;
  expect(await handlerContext?.verifyMachineAdmissionCurrent?.()).toBe(true);
  boundary.trigger('rpc-cancel', { requestId: 'accepted-request' });
  expect(await response).toEqual({ accepted: true });
  expect(await handlerContext?.verifyMachineAdmissionCurrent?.()).toBe(false);
});

it.each((['plain', 'e2ee'] as const).flatMap(mode => [
  { mode, method: 'daemon.approval.request.secretContinue.v1' },
  { mode, method: 'daemon.secrets.source.invoke.v1' },
]))('does not disclose confidential $method errors in $mode responses or logs', async ({ mode, method }) => {
  const secret = 'd26-recognizable-private-value';
  const logs: unknown[] = [];
  const key = new Uint8Array(32).fill(19);
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a',
    ...(mode === 'plain' ? { encryptionMode: 'plain' as const } : { encryptionKey: key, encryptionVariant: 'dataKey' as const }),
    logger: (message, data) => logs.push({ message, data }) });
  rpc.registerHandler(method, () => { throw new Error(`native input echoed ${secret}`); });
  const request = { method: `machine-a:${method}`, params: mode === 'plain'
    ? { choice: { kind: 'once', value: secret } }
    : await sealRpcRequest(key, `machine-a:${method}`, { choice: { kind: 'once', value: secret } }) };
  const response = await rpc.handleRequest(request);
  const opened = mode === 'plain' ? response : await openRpcResponse(key, response);
  expect(JSON.stringify({ opened, logs })).not.toContain(secret);
  expect(opened).toMatchObject({ errorCode: 'confidential_continuation_failed' });
});
it('negotiates compressed Machine RPC results and keeps the encrypted envelope explicit', async () => {
  const { StoredJsonContentEnvelopeSchema } = await import('@happier-dev/protocol');
  const { openSessionDataKeyBundle, openSessionDataKeyBundleV0 } = await import('@happier-dev/protocol/crypto/sessionDataKeyBundleWebCrypto');
  const key = new Uint8Array(32).fill(19);
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionKey: key,
    encryptionVariant: 'dataKey', logger: () => {} });
  const readResults = [
    [RPC_METHODS.SCM_STATUS_SNAPSHOT, { success: true, snapshot: { entries: Array.from({ length: 20000 }, (_, i) =>
      ({ path: `packages/workspace-module-${i}/src/runtime/entry.ts`, status: 'modified', staged: false, additions: 18, deletions: 4 })) } }],
    [RPC_METHODS.SCM_DIFF_COMMIT, { success: true, diff: '+export const runtimeRegistration = registerRuntimeEntry();\n'.repeat(24000) }],
    [RPC_METHODS.SCM_LOG_LIST, { success: true, entries: Array.from({ length: 2500 }, (_, i) =>
      ({ sha: i.toString(16).padStart(40, '0'), subject: 'refactor(runtime): preserve registration', author: 'Fixture' })) }],
    [RPC_METHODS.SCM_FILE_READ, { success: true, contentBase64: Buffer.from('export const runtimeRegistration = registerRuntimeEntry();\n'.repeat(10000)).toString('base64') }],
  ] as const;
  const { createServer } = await import('node:http');
  const { Server } = await import('socket.io');
  const { io: openSocket } = await import('socket.io-client');
  const { callSocketRpc } = await import('@happier-dev/sync-client');
  const http = createServer();
  const io = new Server(http, { transports: ['websocket'] });
  let reply: unknown;
  io.on('connection', socket => {
    socket.on(SOCKET_RPC_EVENTS.CALL, (request, ack) => {
      void rpc.handleRequest(request, result => {
        reply = result;
        ack({ ok: true, result });
      }, 'authenticated_home_socket');
    });
  });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback address');
  const caller = openSocket(`http://127.0.0.1:${address.port}`, { transports: ['websocket'], autoConnect: false });
  const measurements = [];
  try {
    await new Promise<void>(resolve => {
      caller.once('connect', resolve);
      caller.connect();
    });
    let ackBytes = 0;
    caller.io.engine.on('packet', packet => {
      // Engine.IO removes its one-byte message discriminator before delivery.
      if (packet.type === 'message' && typeof packet.data === 'string') ackBytes = 1 + Buffer.byteLength(packet.data);
    });
    for (const [method, value] of readResults) {
      rpc.registerHandler(method, () => value);
      const content = rpcContent(key);
      const call = (version?: 1) => callSocketRpc({
        socket: caller,
        target: { kind: 'machine', id: 'machine-a' },
        method,
        params: {},
        content: { ...content, ...(version === 1 ? { responseContentVersion: 1 } : {}) },
      });
      await expect(call()).resolves.toEqual(value);
      const before = ackBytes;
      if (typeof reply !== 'string') throw new Error('Expected legacy ciphertext');
      expect(await openSessionDataKeyBundleV0(decodeBase64(reply), key)).toMatchObject({ status: 'authenticated', value: { r: value } });
      await expect(call(1)).resolves.toEqual(value);
      const envelope = StoredJsonContentEnvelopeSchema.parse({ t: 'encrypted', c: reply });
      expect(StoredJsonContentEnvelopeSchema.safeParse({ t: 'encrypted', v: reply }).success).toBe(false);
      if (envelope.t !== 'encrypted') throw new Error('Expected encrypted fixture');
      const bytes = decodeBase64(envelope.c);
      measurements.push({ method, before, after: ackBytes, version: bytes[0] });
      expect(await openSessionDataKeyBundle(bytes, key)).toMatchObject({ status: 'authenticated', value: { r: value } });
    }
  } finally {
    caller.close();
    await io.close();
  }
  console.info('P03_NET_WIRE_RPC_ACK_BYTES', JSON.stringify(measurements));
  expect(measurements.map(({ version }) => version)).toEqual([1, 1, 1, 1]);
});

function rpcContent(key: Uint8Array): Extract<SocketRpcContent, { mode: 'e2ee' }> {
  return { mode: 'e2ee', cipher: {
    encryptRaw: async value => encodeBase64(encrypt(key, 'dataKey', value)),
    decryptRaw: async value => decrypt(key, 'dataKey', decodeBase64(value)),
  } };
}
function sealRpcRequest(key: Uint8Array, method: string, value: unknown) {
  return socketRpcCodec.encodeParams(rpcContent(key), value, { method, callId: bindingCallId });
}
async function openRpcResponse(key: Uint8Array, value: unknown) {
  // Pre-admission refusals have no authenticated call id and cannot claim success.
  if (typeof value !== 'string') return value;
  return socketRpcCodec.decodeResult(rpcContent(key), { ok: true, result: value }, bindingCallId);
}

it('preserves a Home-stamped Session Action origin and rejects malformed or user-labelled origins', async () => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'child', encryptionMode: 'plain', logger: () => {} });
  rpc.registerHandler('session.notes.set', (_input: unknown, context?: RpcHandlerContext) => ({
    authority: context?.callerAuthority, origin: context?.sessionActionOrigin,
  }));
  const origin = { v: 1 as const, caller: { kind: 'session' as const, sessionId: 'lead', starterDepth: 2, turnDepth: 3 },
    callerPermissionMode: 'default' as const, sourceTurnId: 'original-turn', requestId: 'original-request' };
  const request = { method: 'child:session.notes.set', params: { sessionId: 'child', notes: 'Notes' },
    callerAuthority: 'account_automation' as const, sessionActionOrigin: origin };
  expect(await rpc.handleRequest(request)).toEqual({ authority: 'account_automation', origin });
  for (const refused of [
    { ...request, callerAuthority: 'present_user' as const },
    { ...request, sessionActionOrigin: { ...origin, caller: { ...origin.caller, turnDepth: -1 } } },
    { ...request, method: 'child:session.message.send' },
  ]) expect(await rpc.handleRequest(refused)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  const malformed = { ...request, sessionActionOrigin: { ...origin, caller: { kind: 'session' as const, sessionId: 'lead' } } };
  // @ts-expect-error The transport boundary must reject a Session origin without host-stamped depths.
  expect(await rpc.handleRequest(malformed)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it.each([
  { method: SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND, actionId: 'session.message.send' as const, input: { text: 'hello' } },
  { method: RPC_METHODS.SESSION_USER_ACTION_ANSWER, actionId: 'session.user_action.answer' as const,
    input: { id: 'question-one', approved: true, answers: { Branch: ['Alpha, Beta'] } } },
])('binds the Home-issued input proof to the exact opaque RPC before opening it ($actionId)', async ({ method, actionId, input }) => {
  const encryptionKey = new Uint8Array(32).fill(17);
  const rpc = new RpcHandlerManager({ scopePrefix: 'session-a', localMachineId: 'machine-a',
    encryptionKey, encryptionVariant: 'dataKey', logger: () => {} });
  const effect = vi.fn(async (_input: unknown, context?: RpcHandlerContext) => ({
    proof: context?.callerInputAuthorization, constraints: context?.callerInputConstraints,
  }));
  rpc.registerHandler(method, effect);
  const target = { kind: 'session' as const, sessionId: 'session-a' };
  const request = { method: `session-a:${method}`,
    requestId: 'rpc-input-1', params: await sealRpcRequest(encryptionKey, `session-a:${method}`, input) };
  // The authenticated Home transport is the boundary here; downstream HTTP validates its signed token.
  const proof = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-issued-token', binding: {
    accountId: 'account-a', principalId: 'principal-a', credentialId: 'credential-a',
    serverIdentityId: 'server-a', machineId: 'machine-a', custodianAccountId: 'account-a',
    installationId: 'installation-a', actionId,
    requestId: request.requestId, target,
    grant: { ...API_TOKEN_FULL_GRANT_V1, permissionModes: ['read-only'] },
    requestEnvelopeDigest: computeExternalActionSocketRpcRequestDigestV1({ ...request, target }),
  } });
  const admitted = { ...request, callerInputAuthorization: proof,
    callerInputConstraints: { models: null, permissionModes: null } };
  expect(await openRpcResponse(encryptionKey, await rpc.handleRequest(admitted))).toEqual({
    proof, constraints: { models: null, permissionModes: ['read-only'] },
  });
  const wrongKeyRequest = { ...request,
    params: await sealRpcRequest(new Uint8Array(32).fill(18), request.method, input) };
  const wrongKeyReply = await rpc.handleRequest({ ...wrongKeyRequest,
    callerInputAuthorization: { ...proof, binding: { ...proof.binding,
      requestEnvelopeDigest: computeExternalActionSocketRpcRequestDigestV1({ ...wrongKeyRequest, target }),
    } },
  });
  expect(wrongKeyReply).toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
  const otherMethod = method === SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND
    ? RPC_METHODS.SESSION_USER_ACTION_ANSWER : SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND;
  const otherActionId = actionId === 'session.message.send' ? 'session.user_action.answer' : 'session.message.send';
  rpc.registerHandler(otherMethod, effect);
  const changedMethod = { ...request, method: `session-a:${otherMethod}`,
    params: await sealRpcRequest(encryptionKey, `session-a:${otherMethod}`, input) };
  for (const refused of [
    { ...admitted, params: 'not-valid-ciphertext' },
    { ...admitted, params: await sealRpcRequest(encryptionKey, request.method, { ...input, changed: true }) },
    { ...admitted, requestId: 'rpc-input-2' },
    { ...admitted, callerInputAuthorization: { ...proof, binding: { ...proof.binding, target: { kind: 'session' as const, sessionId: 'session-b' } } } },
    { ...admitted, callerInputAuthorization: { ...proof, binding: { ...proof.binding, machineId: 'machine-b' } } },
    { ...admitted, callerInputAuthorization: { ...proof, binding: { ...proof.binding, actionId: 'session.goal.set' } } },
    { ...admitted, callerInputAuthorization: { ...proof, binding: { ...proof.binding, actionId: otherActionId } } },
    { ...admitted, ...changedMethod, callerInputAuthorization: { ...proof, binding: { ...proof.binding,
      requestEnvelopeDigest: computeExternalActionSocketRpcRequestDigestV1({ ...changedMethod, target }),
    } } },
  ]) {
    expect(await openRpcResponse(encryptionKey, await rpc.handleRequest(refused)))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  }
  expect(effect).toHaveBeenCalledOnce();
});

it('retains the Home-admitted original Session proof at exact Project Machine ingress', async () => {
  const [{ OpenProjectInputV1Schema }, { ExternalActionRequestEnvelopeV1Schema }, { computeExternalActionRequestEnvelopeDigestV1 }] = await Promise.all([
    import('@happier-dev/protocol/projects/openProjectV1'), import('@happier-dev/protocol/actions/externalActionApi'),
    import('@happier-dev/protocol/actions/externalActionExecutionAuthorization'),
  ]);
  const machineAdmission = { actorAccountId: 'requester', custodianAccountId: 'custodian', machineId: 'target',
    installationId: 'target-install', role: 'use' as const, encryptionMode: 'plain' as const };
  const origin = { v: 1 as const, caller: { kind: 'session' as const, sessionId: 'source-session', starterDepth: 2, turnDepth: 3 },
    callerPermissionMode: 'default' as const, sourceTurnId: 'original-turn', requestId: 'original-request' };
  const input = OpenProjectInputV1Schema.parse({ serverId: 'home', machineId: 'target',
    source: { kind: 'folder', path: '/target/project' }, materialization: { kind: 'attach' } });
  const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: origin.requestId,
    target: { kind: 'machine', machineId: 'target' }, input });
  const proof = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-issued-token', binding: {
    accountId: 'requester', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home',
    machineId: 'target', custodianAccountId: 'custodian', installationId: 'target-install', actionId: 'projects.open',
    requestId: origin.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target: envelope.target,
    sessionActionOrigin: origin, sessionActionSource: { machineId: 'source', installationId: 'source-install' },
  } });
  const targetKey = tweetnacl.sign.keyPair();
  const method = `target:${RPC_METHODS.PROJECTS_OPEN}`;
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
    expect(String(url)).toBe('https://project-home.invalid/v1/machines/target/admission/verify');
    const body = raw as { proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof'] };
    expect(raw).toMatchObject({ context: machineAdmission, method });
    expect(verifyMachineInstallationProof({ publicKey: targetKey.publicKey, proof: body.proof, payload: {
      version: 1, machineId: 'target', installationId: 'target-install', accountId: 'custodian',
      rpcAdmission: { context: machineAdmission, method },
    } })).toBe(true);
    return { status: 200, data: { v: 1, ok: true } };
  });
  const rpc = new RpcHandlerManager({ scopePrefix: 'target', localMachineId: 'target', encryptionMode: 'plain',
    authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'target',
      resolveCustodianAccountId: async () => 'custodian', resolveInstallationId: () => 'target-install',
      verifyMachineAdmission: request => verifyMachineRpcAdmissionCurrent({ ...request, privateKey: targetKey.secretKey,
        daemonToken: 'custodian-token', serverHttpBaseUrl: 'https://project-home.invalid' }) }), logger: () => {} });
  let effects = 0;
  rpc.registerHandler(RPC_METHODS.PROJECTS_OPEN, (_input, context) => {
    effects += 1;
    return { proof: context?.callerInputAuthorization, origin: context?.sessionActionOrigin, authority: context?.callerAuthority };
  });
  // The authenticated Home is the mocked transport boundary. Its relay correlation is distinct from original Action identity.
  const request = { method, requestId: 'relay-correlation', params: input, originalActionEnvelope: envelope,
    machineAdmission, callerAuthority: 'account_automation' as const, sessionActionOrigin: origin, callerInputAuthorization: proof };
  try {
    expect(await rpc.handleRequest(request)).toEqual({ proof, origin, authority: 'account_automation' });
    for (const binding of [
      { ...proof.binding, accountId: 'other' }, { ...proof.binding, installationId: 'retired-install' },
      { ...proof.binding, actionId: 'projects.trust.list' },
      { ...proof.binding, sessionActionOrigin: { ...origin, sourceTurnId: 'other-turn' } },
    ]) expect(await rpc.handleRequest({ ...request, callerInputAuthorization: { ...proof, binding } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(await rpc.handleRequest({ ...request, params: { ...input, source: { kind: 'folder', path: '/unreviewed/project' } } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(effects).toBe(1);
  } finally { post.mockRestore(); }
});

it('rechecks Session transfer routing against the hosted namespace and decrypted init', async () => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'session-a', encryptionMode: 'plain', logger: () => {} });
  const effect = vi.fn(async () => ({ success: true }));
  rpc.registerHandler(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT, effect);
  const transferRouting = { method: RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT, t: 'session_attachment_upload_v1' as const, sessionId: 'session-a' };
  const request = { method: `session-a:${transferRouting.method}`, transferRouting,
    params: { t: transferRouting.t, sessionId: 'session-a', fileName: 'notes.txt' } };
  expect(await rpc.handleRequest(request)).toEqual({ success: true });
  for (const refused of [
    { ...request, transferRouting: { ...transferRouting, sessionId: 'session-b' } },
    { ...request, params: { ...request.params, sessionId: 'session-b' } },
    { ...request, params: { ...request.params, t: 'session_file_upload_v1' } },
  ]) {
    expect(await rpc.handleRequest(refused)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  }
  expect(effect).toHaveBeenCalledOnce();
});

function createDeferredVoid(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

it('settles an admitted held reply with its captured cipher while new requests use the adopted cipher', async () => {
  const previousKey = new Uint8Array(32).fill(11);
  const currentKey = new Uint8Array(32).fill(29);
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionKey: previousKey,
    encryptionVariant: 'dataKey', logger: () => {} });
  const admitted = createDeferredVoid();
  const release = createDeferredVoid();
  let effects = 0;
  rpc.registerHandler('held', async () => { effects += 1; admitted.resolve(); await release.promise; return { effects }; });
  rpc.registerHandler('current', () => ({ key: 'current' }));
  const oldReply = rpc.handleRequest({ method: 'machine:held', params: await sealRpcRequest(previousKey, 'machine:held', {}) });
  await admitted.promise;
  rpc.retireEncryptionContext();
  expect(await rpc.handleRequest({ method: 'machine:held', params: await sealRpcRequest(previousKey, 'machine:held', {}) }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
  expect(effects).toBe(1);
  rpc.adoptEncryptionContext({ encryptionKey: currentKey, encryptionVariant: 'dataKey' });
  expect(await openRpcResponse(currentKey, await rpc.handleRequest({
    method: 'machine:current', params: await sealRpcRequest(currentKey, 'machine:current', {}),
  }))).toEqual({ key: 'current' });
  release.resolve();
  expect(await openRpcResponse(previousKey, await oldReply)).toEqual({ effects: 1 });
  expect(effects).toBe(1);
});

function createSocketEventBoundary(clientType?: 'machine-scoped' | 'session-scoped') {
  const handlers = new Map<string, Array<(payload: unknown) => void>>();
  const socket = {
    auth: { clientType },
    emit: vi.fn(),
    on: vi.fn((event: string, handler: (payload: unknown) => void) => {
      const current = handlers.get(event) ?? [];
      current.push(handler);
      handlers.set(event, current);
      return socket;
    }),
  };
  return {
    // Socket.IO is the system boundary under test; only its event surface is needed here.
    socket: socket as unknown as Socket,
    emit: socket.emit,
    trigger(event: string, payload: unknown) {
      for (const handler of handlers.get(event) ?? []) {
        handler(payload);
      }
    },
  };
}

describe('RpcHandlerManager registration receipts', () => {
  it.each(['batch', 'legacy', 'legacy-rejection'] as const)('settles each method through a %s registration receipt', async (receipt) => {
    const accepted = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-1', encryptionMode: 'plain', logger: () => {},
      onRegistrationAcknowledged: accepted });
    const methods = Array.from({ length: 200 }, (_, index) => `method-${index}`);
    for (const method of methods) rpc.registerHandler(method, () => null);
    const boundary = createSocketEventBoundary('machine-scoped');
    rpc.onSocketConnect(boundary.socket, { offerRegistrationBatch: true });
    // An old Home reads just the first method and sends its existing receipt.
    const [first, ...remaining] = methods.map(method => `machine-1:${method}`);
    if (receipt === 'batch') {
      expect(boundary.emit.mock.calls).toEqual([['rpc-register', {
        method: first, batch: { v: 1, remainingMethods: remaining },
      }]]);
      boundary.trigger('rpc-registered-batch', { v: 1, registered: [first, ...remaining], rejected: [] });
      expect(boundary.emit.mock.calls).toHaveLength(1);
    } else {
      if (receipt === 'legacy') boundary.trigger('rpc-registered', { method: first });
      else boundary.trigger('rpc-error', { type: 'register', error: 'Forbidden' });
      for (const method of remaining) boundary.trigger('rpc-registered', { method });
      expect(boundary.emit.mock.calls.map(([, body]) => body.method)).toEqual([first, ...remaining]);
    }
    await expect(rpc.waitForRegisteredHandlers(receipt === 'legacy-rejection' ? methods.slice(1) : methods, { timeoutMs: 1000 })).resolves.toEqual({ status: 'ready' });
    expect(accepted.mock.calls.flat()).toEqual(receipt === 'legacy-rejection' ? remaining : [first, ...remaining]);
  });

  it.each(['direct', 'owned'] as const)('publishes method additions and reconnects without republishing %s handler replacements', async (registration) => {
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-1', encryptionMode: 'plain', logger: () => {} });
    const methods = Array.from({ length: 24 }, (_, index) => `core.method-${index}`);
    const register = (revision: number) => {
      const registerHandlers = () => {
        for (const method of methods) rpc.registerHandler(method, () => ({ revision }));
      };
      if (registration === 'owned') rpc.replaceOwnedHandlers('machine-surface', registerHandlers);
      else registerHandlers();
    };
    register(0);
    const boundary = createSocketEventBoundary();
    const registrations = () => boundary.emit.mock.calls
      .filter(([event]) => event === SOCKET_RPC_EVENTS.REGISTER)
      .map(([, payload]) => payload.method);
    rpc.onSocketConnect(boundary.socket);
    expect(registrations()).toEqual(methods.map(method => `machine-1:${method}`));
    // Keep one receipt pending: replacing a handler is not a registration retry.
    for (const method of methods.slice(1)) {
      boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: `machine-1:${method}` });
    }
    boundary.emit.mockClear();
    for (let revision = 1; revision <= 10; revision++) register(revision);
    expect(registrations()).toEqual([]);
    await expect(rpc.invokeLocal(methods[0], {})).resolves.toEqual({ revision: 10 });
    await expect(rpc.waitForRegisteredHandlers(methods.slice(1), { timeoutMs: 1_000 }))
      .resolves.toEqual({ status: 'ready' });
    expect(rpc.replayUnacknowledgedHandlerRegistrations()).toEqual([methods[0]]);

    boundary.emit.mockClear();
    rpc.registerHandler('core.added', () => ({ revision: 1 }));
    expect(registrations()).toEqual(['machine-1:core.added']);
    boundary.emit.mockClear();
    rpc.unregisterHandler(methods[0]);
    rpc.registerHandler(methods[0], () => ({ revision: 11 }));
    expect(registrations()).toEqual([`machine-1:${methods[0]}`]);

    rpc.onSocketDisconnect();
    boundary.emit.mockClear();
    rpc.onSocketConnect(boundary.socket);
    expect(registrations().sort()).toEqual([...methods, 'core.added'].map(method => `machine-1:${method}`).sort());
    await expect(rpc.invokeLocal(methods[0], {})).resolves.toEqual({ revision: 11 });
  });

  it.each(['machine-scoped', 'session-scoped'] as const)(
    'publishes only handlers owned by the %s socket across connect, late registration and replay',
    async (clientType) => {
      const rpc = new RpcHandlerManager({ scopePrefix: 'owner-1', encryptionMode: 'plain', logger: () => {} });
      const sessionMethods = [
        'execution.run.brokerAuthority.resolve.v1',
        'session.permission.respond',
        'session.user_action.answer',
        RPC_METHODS.TRANSCRIPT_PAGE,
        'session.unlisted',
        'managedServer.endpoint.unlisted',
        'abort',
      ];
      const machineMethods = [
        SESSION_RPC_METHODS.EXECUTION_RUN_START,
        SESSION_RPC_METHODS.EXECUTION_RUN_GET,
        SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
        RPC_METHODS.BASH,
        RPC_METHODS.STOP_SESSION,
        RPC_METHODS.SESSION_AGENT_TRANSITION,
        RPC_METHODS.SESSION_FORK,
        RPC_METHODS.SESSION_FORK_PROVIDER_SAFE,
        RPC_METHODS.SESSION_CONTINUE_WITH_REPLAY,
        RPC_METHODS.SESSION_SPAWN_NEW,
        RPC_METHODS.SPAWN_HAPPY_SESSION,
        RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT,
        RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT,
      ];
      const handler = async () => ({ ok: true });
      for (const method of [...machineMethods, ...sessionMethods.slice(0, -1)]) {
        rpc.registerHandler(method, handler);
      }
      const boundary = createSocketEventBoundary(clientType);
      const publishedMethods = () => boundary.emit.mock.calls
        .filter(([event]) => event === SOCKET_RPC_EVENTS.REGISTER)
        .map(([, payload]) => payload.method);
      const allowedMethods = clientType === 'machine-scoped'
        ? machineMethods : [...machineMethods, ...sessionMethods];
      const expected = allowedMethods.map((method) => `owner-1:${method}`).sort();

      rpc.onSocketConnect(boundary.socket);
      // Late registration takes a different publication path from initial connect.
      rpc.registerHandler('abort', handler);
      expect(publishedMethods().sort()).toEqual(expected);
      boundary.emit.mockClear();
      expect([...rpc.replayUnacknowledgedHandlerRegistrations()].sort()).toEqual([...allowedMethods].sort());
      expect(publishedMethods().sort()).toEqual(expected);
      boundary.emit.mockClear();
      rpc.onSocketDisconnect();
      rpc.onSocketConnect(boundary.socket);
      expect(publishedMethods().sort()).toEqual(expected);

      // Daemon Actions still consume local handlers, even when they cannot be published.
      expect(await rpc.invokeLocal('execution.run.start', {})).toEqual({ ok: true });
      expect(await rpc.invokeLocal(RPC_METHODS.SESSION_SPAWN_NEW, {})).toEqual({ ok: true });
    },
  );

  it('logs one safe correlated rejection after repeated reconnects and retries only recoverable registrations', () => {
    const logger = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-1', encryptionMode: 'plain', logger });
    rpc.registerHandler('session.unlisted', () => null);
    rpc.registerHandler('daemon.connectedAccounts.control.command', () => null);
    const boundary = createSocketEventBoundary();
    for (let reconnect = 0; reconnect < 3; reconnect++) {
      rpc.onSocketConnect(boundary.socket);
      rpc.onSocketDisconnect();
    }
    rpc.onSocketConnect(boundary.socket);
    boundary.trigger(SOCKET_RPC_EVENTS.ERROR, {
      type: 'register', method: 'machine-1:session.unlisted',
      error: 'RPC method not available', retryable: false, secret: 'must-not-log',
    });
    expect(logger.mock.calls).toEqual([['[RPC] [ERROR] Handler registration rejected', {
      method: 'machine-1:session.unlisted', error: 'RPC method not available', retryable: false,
    }]]);
    boundary.trigger(SOCKET_RPC_EVENTS.ERROR, {
      type: 'register', method: 'machine-1:daemon.connectedAccounts.control.command',
      error: 'Machine unavailable', retryable: true,
    });
    boundary.emit.mockClear();
    rpc.registerHandler('session.unlisted', () => null);
    expect(boundary.emit.mock.calls).toEqual([]);
    expect(rpc.replayUnacknowledgedHandlerRegistrations()).toEqual(['daemon.connectedAccounts.control.command']);
    rpc.onSocketDisconnect();
    boundary.emit.mockClear();
    rpc.onSocketConnect(boundary.socket);
    expect(boundary.emit.mock.calls.map(([, payload]) => payload.method)).toEqual([
      'machine-1:session.unlisted', 'machine-1:daemon.connectedAccounts.control.command',
    ]);
    expect(rpc.replayUnacknowledgedHandlerRegistrations()).toEqual([
      'session.unlisted', 'daemon.connectedAccounts.control.command',
    ]);
    boundary.emit.mockClear();
    rpc.registerHandler('session.unlisted', () => null);
    expect(boundary.emit.mock.calls).toEqual([]);
    // An older relay has no retry classification; an uncorrelated refusal
    // cannot turn a legitimate registration into a permanent denial.
    boundary.trigger(SOCKET_RPC_EVENTS.ERROR, { type: 'register', error: 'Forbidden' });
    boundary.trigger(SOCKET_RPC_EVENTS.ERROR, { type: 'register', method: 'other:session.unlisted', retryable: false, error: 'secret response' });
    expect(JSON.stringify(logger.mock.calls)).not.toContain('secret response');
    rpc.onSocketDisconnect();
    boundary.emit.mockClear();
    rpc.onSocketConnect(boundary.socket);
    expect(boundary.emit.mock.calls.map(([, payload]) => payload.method)).toEqual([
      'machine-1:session.unlisted', 'machine-1:daemon.connectedAccounts.control.command',
    ]);
  });

  it('surfaces registration errors from only the active socket epoch', () => {
    const onRegistrationError = vi.fn();
    const config = {
      scopePrefix: 'machine-1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey' as const,
      logger: () => {},
      onRegistrationError,
    };
    const rpc = new RpcHandlerManager(config);
    const first = createSocketEventBoundary();
    const second = createSocketEventBoundary();

    rpc.onSocketConnect(first.socket);
    first.trigger(SOCKET_RPC_EVENTS.ERROR, {
      type: 'register',
      error: 'client-upgrade-required',
      requirement: { v: 1 },
    });
    rpc.onSocketConnect(second.socket);
    first.trigger(SOCKET_RPC_EVENTS.ERROR, { type: 'register', error: 'stale-error' });
    second.trigger(SOCKET_RPC_EVENTS.ERROR, { type: 'unregister', error: 'not-a-registration-error' });

    expect(onRegistrationError).toHaveBeenCalledTimes(1);
    expect(onRegistrationError).toHaveBeenCalledWith({
      type: 'register',
      error: 'client-upgrade-required',
      requirement: { v: 1 },
    });
  });

  it('reports ready only after every required handler is acknowledged on the active socket', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionMode: 'plain',
      logger: () => {},
    });
    rpc.registerHandler('core.spawn', async () => ({ ok: true }));
    rpc.registerHandler('core.stop', async () => ({ ok: true }));
    rpc.registerHandler('optional.status', async () => ({ ok: true }));
    const boundary = createSocketEventBoundary();

    rpc.onSocketConnect(boundary.socket);
    const readiness = rpc.waitForRegisteredHandlers(
      ['core.spawn', 'core.stop'],
      { timeoutMs: 1_000 },
    );
    boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:optional.status' });
    boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.spawn' });

    let settled = false;
    void readiness.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.stop' });
    await expect(readiness).resolves.toEqual({ status: 'ready' });
  });

  it('disconnects old waiters and ignores stale acknowledgements after reconnect', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionMode: 'plain',
      logger: () => {},
    });
    rpc.registerHandler('core.spawn', async () => ({ ok: true }));
    const first = createSocketEventBoundary();
    const second = createSocketEventBoundary();

    rpc.onSocketConnect(first.socket);
    const firstReadiness = rpc.waitForRegisteredHandlers(['core.spawn'], { timeoutMs: 1_000 });
    rpc.onSocketConnect(second.socket);
    const secondReadiness = rpc.waitForRegisteredHandlers(['core.spawn'], { timeoutMs: 1_000 });

    first.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.spawn' });
    await expect(firstReadiness).resolves.toEqual({
      status: 'disconnected',
      missingMethods: ['core.spawn'],
    });

    let secondSettled = false;
    void secondReadiness.then(() => {
      secondSettled = true;
    });
    await Promise.resolve();
    expect(secondSettled).toBe(false);

    second.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.spawn' });
    await expect(secondReadiness).resolves.toEqual({ status: 'ready' });
  });

  it('returns the exact missing handlers when the readiness deadline expires', async () => {
    vi.useFakeTimers();
    try {
      const rpc = new RpcHandlerManager({
        scopePrefix: 'machine-1',
        encryptionMode: 'plain',
        logger: () => {},
      });
      rpc.registerHandler('core.spawn', async () => ({ ok: true }));
      rpc.registerHandler('core.stop', async () => ({ ok: true }));
      const boundary = createSocketEventBoundary();
      rpc.onSocketConnect(boundary.socket);

      const readiness = rpc.waitForRegisteredHandlers(
        ['core.spawn', 'core.stop'],
        { timeoutMs: 50 },
      );
      boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.spawn' });
      await vi.advanceTimersByTimeAsync(50);

      await expect(readiness).resolves.toEqual({
        status: 'timeout',
        missingMethods: ['core.stop'],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('replays every current unacknowledged handler when no subset is supplied', () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionMode: 'plain',
      logger: () => {},
    });
    rpc.registerHandler('core.spawn', async () => ({ ok: true }));
    rpc.registerHandler('optional.status', async () => ({ ok: true }));
    const boundary = createSocketEventBoundary();

    rpc.onSocketConnect(boundary.socket);
    boundary.trigger(SOCKET_RPC_EVENTS.REGISTERED, { method: 'machine-1:core.spawn' });
    boundary.emit.mockClear();

    expect(rpc.replayUnacknowledgedHandlerRegistrations()).toEqual(['optional.status']);
    expect(boundary.emit).toHaveBeenCalledTimes(1);
    expect(boundary.emit).toHaveBeenCalledWith(SOCKET_RPC_EVENTS.REGISTER, {
      method: 'machine-1:optional.status',
    });
  });
});

describe('RpcHandlerManager.invokeLocal', () => {
  it('hands the handler the access its own admission decided, not the access the caller arrived with', async () => {
    const arrived = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
      installationId: 'installed', encryptionMode: 'plain' as const, role: 'manage' as const };
    const lowered = { ...arrived, role: 'use' as const };
    let admitted: { ok: true; machineAdmission?: typeof lowered } = { ok: true, machineAdmission: lowered };
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: () => admitted });
    rpc.registerHandler(RPC_METHODS.SCM_BACKEND_DESCRIBE, (_input, context) => context?.machineAdmission);
    const rpcContext = { machineAdmission: arrived, signal: new AbortController().signal };
    await expect(rpc.invokeLocal(RPC_METHODS.SCM_BACKEND_DESCRIBE, {}, { rpcContext })).resolves.toEqual(lowered);
    // The same decision already taken for this call reaches the handler too.
    await expect(rpc.invokeLocal(RPC_METHODS.SCM_BACKEND_DESCRIBE, {}, { rpcContext, admissionResult: admitted }))
      .resolves.toEqual(lowered);
    // An admission that changes nothing keeps the access the caller arrived with.
    admitted = { ok: true };
    await expect(rpc.invokeLocal(RPC_METHODS.SCM_BACKEND_DESCRIBE, {}, { rpcContext })).resolves.toEqual(arrived);
  });

  it('retains admitted requester authority locally without deriving it from public input or causal context', async () => {
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain', logger: () => {} });
    const machineAdmission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine',
      installationId: 'installed', encryptionMode: 'plain' as const, role: 'use' as const };
    let current = true;
    rpc.registerHandler('demo.resume', async (_input, context) => {
      if (!context?.machineAdmission || !context.verifyMachineAdmissionCurrent || !await context.verifyMachineAdmissionCurrent()) return { ok: false };
      return { ok: true, accountId: context.machineAdmission.actorAccountId, authority: context.callerAuthority,
        permissionModes: context.callerInputConstraints?.permissionModes };
    });
    const options = { signal: new AbortController().signal, rpcContext: {
      machineAdmission, verifyMachineAdmissionCurrent: async () => current,
      callerAuthority: 'account_automation' as const, callerInputConstraints: { models: null, permissionModes: ['read-only' as const] },
    } };
    await expect(rpc.invokeLocal('demo.resume', {}, options)).resolves.toEqual({ ok: true, accountId: 'bob',
      authority: 'account_automation', permissionModes: ['read-only'] });
    const { callerInputConstraints, ...admittedAuthority } = options.rpcContext;
    await expect(rpc.invokeLocal('demo.resume', {}, { rpcContext: admittedAuthority,
      localActionContext: { callerInputConstraints },
    })).resolves.toEqual({ ok: true, accountId: 'bob', authority: 'account_automation', permissionModes: ['read-only'] });
    await expect(rpc.invokeLocal('demo.resume', { callerInputConstraints }, { rpcContext: admittedAuthority }))
      .resolves.toEqual({ ok: true, accountId: 'bob', authority: 'account_automation', permissionModes: undefined });
    await expect(rpc.invokeLocal('demo.resume', {}, { ...options,
      localActionContext: { callerInputConstraints: { models: null, permissionModes: null } },
    })).resolves.toEqual({ ok: true, accountId: 'bob', authority: 'account_automation', permissionModes: ['read-only'] });
    rpc.registerHandler('demo.ceiling', async (_input, context) => context?.callerInputConstraints ?? null);
    await expect(rpc.invokeLocal('demo.ceiling', {}, { localActionContext: { callerInputConstraints } }))
      .resolves.toEqual(callerInputConstraints);
    await expect(rpc.invokeLocal('demo.ceiling', { callerInputConstraints })).resolves.toBeNull();
    current = false;
    await expect(rpc.invokeLocal('demo.resume', {}, options)).resolves.toEqual({ ok: false });
    await expect(rpc.invokeLocal('demo.resume', { machineAdmission }, { localActionContext: { surface: 'ui', authority: 'present_user' } })).resolves.toEqual({ ok: false });
  });

  it('invokes a registered handler without encryption', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey',
      logger: () => {},
    });

    rpc.registerHandler('demo.method', async (params: any) => {
      return { ok: true, echoed: params };
    });

    const res = await rpc.invokeLocal('demo.method', { a: 1 });
    expect(res).toEqual({ ok: true, echoed: { a: 1 } });
  });

  it('returns a method-not-found error shape when handler is missing', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey',
      logger: () => {},
    });

    const res = await rpc.invokeLocal('missing.method', {});
    expect(res).toEqual({ error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
  });

  it('passes a host-only active-turn context to a local handler', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionMode: 'plain',
      logger: () => {},
    });
    const causalPermissionAuthority = {
      kind: 'admittedSessionInputV1',
      admittedPermissionCeiling: 'default',
    } as const;

    rpc.registerHandler('demo.active-turn', async (_params, context) => context?.localActionContext ?? null);

    await expect(rpc.invokeLocal('demo.active-turn', {}, {
      localActionContext: {
        surface: 'agent',
        callerPermissionMode: 'yolo',
        causalPermissionAuthority,
      },
    })).resolves.toEqual({
      surface: 'agent',
      callerPermissionMode: 'yolo',
      causalPermissionAuthority,
    });
  });
});

describe('RpcHandlerManager.handleRequest (plaintext)', () => {
  it('passes plaintext params through and returns plaintext results', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionMode: 'plain',
      logger: () => {},
    });

    rpc.registerHandler('demo.method', async (params: any) => {
      return { ok: true, echoed: params };
    });

    const res = await rpc.handleRequest({ method: 'sess_1:demo.method', params: { a: 1 } });
    expect(res).toEqual({ ok: true, echoed: { a: 1 } });
  });

  it('records a correlated failure without copying plaintext error details', async () => {
    const logger = vi.fn();
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionMode: 'plain',
      logger,
    });
    rpc.registerHandler('demo.failure', async () => {
      throw new Error('handler failed');
    });

    await expect(rpc.handleRequest({
      method: 'sess_1:demo.failure',
      params: {},
    })).resolves.toEqual({ error: 'handler failed',
      failureCause: { phase: 'rpc.handler', errorClass: 'Error', errorCode: null, httpStatus: null } });

    expect(logger.mock.calls).toEqual([['[RPC] Request completed', expect.objectContaining({
      method: 'demo.failure', requestId: expect.any(String), outcomeCode: 'unclassified_error',
    })]]);
    expect(JSON.stringify(logger.mock.calls)).not.toContain('handler failed');
  });

  it.each([
    { code: 'agent_error', outcomeCode: 'agent_error' },
    { code: 'private failure prose\ncredential', outcomeCode: 'unclassified_error' },
  ])('records a structured domain error instead of success ($outcomeCode)', async ({ code, outcomeCode }) => {
    const logger = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: 'sess_1', encryptionMode: 'plain', logger });
    const failure = { status: 'error', error: { code, message: 'private failure details' } };
    rpc.registerHandler('demo.structured-failure', async () => failure);
    await expect(rpc.handleRequest({ method: 'sess_1:demo.structured-failure', params: {} })).resolves.toEqual(failure);
    await expect(rpc.invokeLocal('demo.structured-failure', {})).resolves.toEqual(failure);
    expect(logger.mock.calls).toHaveLength(2);
    for (const call of logger.mock.calls) expect(call).toEqual(['[RPC] Request completed', expect.objectContaining({ outcomeCode })]);
    expect(JSON.stringify(logger.mock.calls)).not.toContain('private failure');
  });

  it.each([
    { error: 'discussion_post_denied', outcomeCode: 'discussion_post_denied' },
    { error: 'Private publication details must not enter diagnostics', outcomeCode: 'unclassified_error' },
    { error: undefined, status: 'restart_required', outcomeCode: 'restart_required' },
  ])('classifies a returned domain refusal without logging error prose ($outcomeCode)', async ({ outcomeCode, ...refusal }) => {
    const logger = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: 'sess_1', encryptionMode: 'plain', logger });
    rpc.registerHandler('demo.domain-refusal', async () => ({ v: 1, ok: false, ...refusal }));

    await expect(rpc.handleRequest({ method: 'sess_1:demo.domain-refusal', params: {} }))
      .resolves.toEqual({ v: 1, ok: false, ...refusal });
    expect(logger.mock.calls).toEqual([['[RPC] Request completed', expect.objectContaining({
      method: 'demo.domain-refusal', outcomeCode,
    })]]);
    if (outcomeCode === 'unclassified_error') expect(JSON.stringify(logger.mock.calls)).not.toContain(refusal.error);
  });

  it.each(['plain', 'e2ee'] as const)('preserves RPC codes and native causes through redacted %s responses', async mode => {
    const key = new Uint8Array(32).fill(23);
    const content: SocketRpcContent = mode === 'plain' ? { mode: 'plain' } : { mode: 'e2ee', cipher: {
      encryptRaw: async value => encodeBase64(encrypt(key, 'dataKey', value)),
      decryptRaw: async value => decrypt(key, 'dataKey', decodeBase64(value)),
    } };
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      ...(mode === 'plain' ? { encryptionMode: 'plain' as const } : { encryptionKey: key, encryptionVariant: 'dataKey' as const }),
      logger: () => {},
    });
    rpc.registerHandler('demo.typedFailure', async () => {
      throw new RpcError('workspace root is unsafe', 'workspace_root_unsafe');
    });
    rpc.registerHandler('demo.filesystemFailure', async () => {
      throw Object.assign(new Error('permission denied token=PRIVATE_TOKEN'), { code: 'EACCES' });
    });
    const finiteDetails = { kind: 'finiteCommand' as const, phase: 'teardown' as const, step: 1, exitCode: 7, signal: null };
    rpc.registerHandler('demo.teardownFailure', async () => {
      throw Object.assign(new RpcError('project_setup_step_failed', 'project_setup_step_failed'), { details: finiteDetails });
    });
    rpc.registerHandler('demo.invalidTeardownFailure', async () => {
      throw Object.assign(new RpcError('project_setup_step_failed', 'project_setup_step_failed'), {
        details: { ...finiteDetails, output: 'PRIVATE_PLUGIN_DETAILS' },
      });
    });
    const producerCause = ActionFailureCauseV1Schema.parse({ phase: 'machine.setup.apply', errorClass: 'Error', errorCode: 'ENOSPC', httpStatus: null });
    rpc.registerHandler('demo.pluginFailure', async () => {
      throw new PluginError({ code: 'STRUCTURED_QUESTION_SUBMISSION_UNCONFIRMED', message: 'Provider acknowledgment pending token=PRIVATE_TOKEN',
        retryable: true, failureCause: producerCause,
        details: { reason: 'PRIVATE_PLUGIN_DETAILS' } });
    });
    const businessFailure = { error: 'Business refusal', errorCode: 'business_refusal', failureCause: producerCause };
    rpc.registerHandler('demo.businessFailure', async () => businessFailure);
    const pluginLookalike = { name: 'PluginError', code: 'business_refusal', retryable: 'true' };
    rpc.registerHandler('demo.pluginLookalike', async () => pluginLookalike);
    rpc.registerHandler('demo.forwardedFailure', async () => {
      throw Object.assign(new Error('setup failed token=PRIVATE_TOKEN'), { failureCause: producerCause });
    });
    rpc.registerHandler('demo.activityFailure', async () => {
      throw Object.assign(new RpcError('setup failed token=PRIVATE_TOKEN', 'activity_unavailable', producerCause), {
        requestId: 'retained-activity-request', effectAttempted: false,
        details: { reason: 'PRIVATE_PLUGIN_DETAILS' },
      });
    });
    rpc.registerHandler('demo.attemptedFailure', async () => {
      throw Object.assign(new RpcError('activity failed', 'activity_unavailable', producerCause), {
        requestId: 'retained-attempted-request', effectAttempted: true,
      });
    });
    rpc.registerHandler('demo.invalidFailureMetadata', async () => {
      throw Object.assign(new RpcError('activity failed', 'activity_unavailable', producerCause), {
        requestId: { secret: 'PRIVATE_PLUGIN_DETAILS' }, effectAttempted: 'true',
      });
    });
    const invoke = async (name: string) => {
      const method = `sess_1:${name}`;
      const callId = '0123456789abcdef0123456789abcdef';
      const params = await socketRpcCodec.encodeParams(content, {}, { method, callId });
      const result = await rpc.handleRequest({ method, params });
      expect(JSON.stringify(result)).not.toContain('PRIVATE_TOKEN');
      expect(JSON.stringify(result)).not.toContain('PRIVATE_PLUGIN_DETAILS');
      return socketRpcCodec.decodeResult(content, { ok: true, result }, callId);
    };
    await expect(invoke('demo.typedFailure')).resolves.toEqual({
      error: 'workspace root is unsafe',
      errorCode: 'workspace_root_unsafe',
      failureCause: { phase: 'rpc.handler', errorClass: 'RpcError', errorCode: 'workspace_root_unsafe', httpStatus: null },
    });
    await expect(invoke('demo.teardownFailure')).resolves.toMatchObject({
      errorCode: 'project_setup_step_failed', details: finiteDetails,
    });
    const invalidFinite = await invoke('demo.invalidTeardownFailure');
    expect(invalidFinite).toMatchObject({ errorCode: 'project_setup_step_failed' });
    expect(invalidFinite).not.toHaveProperty('details');
    await expect(invoke('demo.pluginFailure')).rejects.toMatchObject({
      code: 'STRUCTURED_QUESTION_SUBMISSION_UNCONFIRMED', failureCause: producerCause,
      message: expect.stringContaining('Provider acknowledgment pending'),
    });
    await expect(invoke('demo.businessFailure')).resolves.toEqual(businessFailure);
    await expect(invoke('demo.pluginLookalike')).resolves.toEqual(pluginLookalike);
    const native = await invoke('demo.filesystemFailure');
    expect(native).toMatchObject({ error: expect.stringContaining('permission denied'),
      failureCause: { phase: 'rpc.handler', errorCode: 'EACCES', httpStatus: null } });
    expect(native).not.toHaveProperty('errorCode');
    expect(JSON.stringify(native)).not.toContain('PRIVATE_TOKEN');
    await expect(invoke('demo.forwardedFailure')).resolves.toEqual({ error: expect.stringContaining('setup failed'), failureCause: producerCause });
    const forwarded = await invoke('demo.activityFailure');
    expect(forwarded).toEqual({ error: expect.stringContaining('setup failed'), errorCode: 'activity_unavailable',
      requestId: 'retained-activity-request', effectAttempted: false, failureCause: producerCause });
    expect(JSON.stringify(forwarded)).not.toContain('PRIVATE_TOKEN');
    expect(JSON.stringify(forwarded)).not.toContain('PRIVATE_PLUGIN_DETAILS');
    await expect(invoke('demo.attemptedFailure')).resolves.toEqual({ error: 'activity failed', errorCode: 'activity_unavailable',
      requestId: 'retained-attempted-request', effectAttempted: true, failureCause: producerCause });
    await expect(invoke('demo.invalidFailureMetadata')).resolves.toEqual({ error: 'activity failed', errorCode: 'activity_unavailable',
      failureCause: producerCause });
  });

  it.each(['plain', 'e2ee'] as const)('refuses an unavailable private continuation without disclosing its operand in %s replies or logs', async mode => {
    const value = 'PRIVATE-UNAVAILABLE-DAEMON-D26';
    const logs: unknown[] = [];
    const key = new Uint8Array(32).fill(19);
    const method = RPC_METHODS.APPROVAL_REQUEST_SECRET_CONTINUE;
    const params = { choice: { kind: 'once', value } };
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      ...(mode === 'plain' ? { encryptionMode: 'plain' as const } : { encryptionKey: key, encryptionVariant: 'dataKey' as const }),
      logger: (message, data) => logs.push({ message, data }),
    });

    const res = await rpc.handleRequest({ method: `sess_1:${method}`,
      params: mode === 'plain' ? params : await sealRpcRequest(key, `sess_1:${method}`, params) });
    const opened = mode === 'plain' ? res : await openRpcResponse(key, res);
    expect(opened).toEqual({ error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
    expect(JSON.stringify({ res, opened, logs })).not.toContain(value);
    if (mode === 'e2ee') expect(typeof res).toBe('string');
  });

  it.each(['plain', 'e2ee'] as const)(
    'keeps private browser credential exchanges out of receipts and exception replies in %s', async mode => {
    for (const method of [RPC_METHODS.DAEMON_BROWSER_PROFILE_COOKIE_SOURCE_READ, RPC_METHODS.DAEMON_BROWSER_PROFILE_COOKIES_APPLY,
      RPC_METHODS.DAEMON_BROWSER_PROFILE_PASSKEYS_APPLY]) {
      const logs: unknown[] = [];
      const receipt = vi.fn(() => null);
      const key = new Uint8Array(32).fill(19);
      const rpc = new RpcHandlerManager({ scopePrefix: 'machine',
        ...(mode === 'plain' ? { encryptionMode: 'plain' as const } : { encryptionKey: key, encryptionVariant: 'dataKey' as const }),
        logger: (message, data) => logs.push({ message, data }), projectTransportAcknowledgement: receipt });
      rpc.registerHandler(method, () => { throw new Error('COOKIE_SENTINEL /native/path'); });
      const params = { value: 'COOKIE_SENTINEL' };
      const failureResponse = await rpc.handleRequest({ method: `machine:${method}`,
        params: mode === 'plain' ? params : await sealRpcRequest(key, `machine:${method}`, params) });
      const failure = mode === 'plain' ? failureResponse : await openRpcResponse(key, failureResponse);
      expect(failure).toEqual({ error: 'confidential_continuation_failed', errorCode: 'confidential_continuation_failed' });
      expect(JSON.stringify({ failure, logs })).not.toContain('COOKIE_SENTINEL');
      rpc.registerHandler(method, () => ({ status: 'ready', cookies: [{ value: 'COOKIE_SENTINEL' }] }));
      const response = await rpc.handleRequest({ method: `machine:${method}`,
        params: mode === 'plain' ? {} : await sealRpcRequest(key, `machine:${method}`, {}), transportResponseEnvelopeVersion: 1 });
      if (mode === 'e2ee') expect(JSON.stringify(response)).not.toContain('COOKIE_SENTINEL');
      expect(receipt).not.toHaveBeenCalled();
    }
    });

  it('passes a server-stamped permission actor to the transport handler but never fabricates one locally', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionMode: 'plain',
      logger: () => {},
    });
    const authorization = {
      kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.SESSION_PERMISSION_RESPOND,
      sessionId: 'sess_1',
      actor: {
        kind: 'accountUser' as const,
        accountId: 'account-owner',
        relationship: 'owner' as const,
      },
    };

    rpc.registerHandler('demo.permission', async (_params, context) => context?.authorization ?? null);

    await expect(rpc.handleRequest({
      method: 'sess_1:demo.permission',
      params: {},
      authorization,
    })).resolves.toEqual(authorization);
    await expect(rpc.invokeLocal('demo.permission', {})).resolves.toBeNull();
  });
});

describe('RpcHandlerManager.handleRequest (encrypted)', () => {
  it('projects only validated server input constraints and refuses malformed constraints before dispatch', async () => {
    const encryptionKey = new Uint8Array(32).fill(26);
    const rpc = new RpcHandlerManager({ scopePrefix: 'sess_1', encryptionKey, encryptionVariant: 'dataKey', logger: () => {} });
    let executed = false;
    rpc.registerHandler('demo.constraints', async (_params, context) => {
      executed = true;
      return { constraints: context && 'callerInputConstraints' in context ? context.callerInputConstraints : null };
    });
    const params = await sealRpcRequest(encryptionKey, 'sess_1:demo.constraints', { callerInputConstraints: { models: null, permissionModes: null } });
    const decode = (result: unknown) => openRpcResponse(encryptionKey, result);
    const constraints = { models: null, permissionModes: ['read-only'] } as const;
    expect(await decode(await rpc.handleRequest({ method: 'sess_1:demo.constraints', params,
      callerInputConstraints: { ...constraints, permissionModes: [...constraints.permissionModes] },
    }))).toEqual({ constraints });
    expect(await decode(await rpc.handleRequest({ method: 'sess_1:demo.constraints', params }))).toEqual({ constraints: null });
    executed = false;
    expect(await decode(await rpc.handleRequest({ method: 'sess_1:demo.constraints', params,
      callerInputConstraints: { models: null, permissionModes: ['invalid'] },
    } as unknown as Parameters<typeof rpc.handleRequest>[0]))).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(executed).toBe(false);
  });

  it('uses only the server authority stamp and defaults unstamped requests to automation', async () => {
    const encryptionKey = new Uint8Array(32).fill(27);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1', encryptionKey, encryptionVariant: 'dataKey', logger: () => {},
    });
    rpc.registerHandler('demo.authority', async (_params, context) => ({ authority: context?.callerAuthority }));
    const params = await sealRpcRequest(encryptionKey, 'sess_1:demo.authority', { callerAuthority: 'present_user' });
    for (const callerAuthority of [undefined, 'account_automation', 'present_user'] as const) {
      const result = await rpc.handleRequest({ method: 'sess_1:demo.authority', params,
        ...(callerAuthority ? { callerAuthority } : {}),
      });
      expect(await openRpcResponse(encryptionKey, result as string)).toEqual({
        authority: callerAuthority ?? 'account_automation',
      });
    }
  });

  it('passes the reserved Session server-start envelope through raw only for its stamped server origin', async () => {
    const encryptionKey = new Uint8Array(32).fill(29);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });
    const serverOrigin = {
      kind: 'session.serverStart.serverOrigin',
    } as const;
    const rawEnvelope = {
      v: 1,
      kind: 'session.serverStart.dispatch',
      target: { accountId: 'account-1', machineId: 'machine-1', machineInstallationId: 'installation-1' },
      start: {
        automationId: 'automation-1',
        runId: 'run-1',
        attempt: 3,
        claimedByMachineId: 'machine-source',
        cause: { kind: 'manual', invokedAt: 1 },
        accountCurrentness: { mode: 'plain', version: 7, contentKeyFingerprint: null },
        requestEnvelope: { t: 'plain', v: { opaque: true } },
      },
    };
    const rawResult = { type: 'error', code: 'target_unavailable', retryable: true };
    const handler = vi.fn(async (params: unknown, context) => {
      expect(params).toEqual(rawEnvelope);
      expect(context?.authorization).toEqual(serverOrigin);
      return rawResult;
    });
    rpc.registerHandler('daemon.sessions.serverStart.dispatch', handler);

    await expect(rpc.handleRequest({
      method: 'machine-1:daemon.sessions.serverStart.dispatch',
      params: rawEnvelope,
      authorization: serverOrigin,
    } as Parameters<typeof rpc.handleRequest>[0])).resolves.toEqual(rawResult);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('passes the reserved external Action envelope through raw only for its stamped server origin', async () => {
    const encryptionKey = new Uint8Array(32).fill(31);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });
    const serverOrigin = { kind: 'action.api.serverOrigin' } as const;
    const rawEnvelope = {
      actionId: 'session.get',
      envelope: { v: 1, target: { kind: 'machine', machineId: 'machine-1' }, input: {} },
      principal: {
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
        authority: 'account_automation',
      },
      placement: {
        machineId: 'machine-1',
        target: { kind: 'machine', machineId: 'machine-1' },
      },
    };
    const rawResult = {
      v: 1,
      actionId: 'session.get',
      execution: { ok: false, errorCode: 'target_not_local', error: 'target_not_local' },
    };
    const handler = vi.fn(async (params: unknown, context) => {
      expect(params).toEqual(rawEnvelope);
      expect(context?.authorization).toEqual(serverOrigin);
      return rawResult;
    });
    rpc.registerHandler('daemon.actions.external.dispatch', handler);

    await expect(rpc.handleRequest({
      method: 'machine-1:daemon.actions.external.dispatch',
      params: rawEnvelope,
      authorization: serverOrigin,
    } as Parameters<typeof rpc.handleRequest>[0])).resolves.toEqual(rawResult);

    const missingOrigin = await rpc.handleRequest({
      method: 'machine-1:daemon.actions.external.dispatch',
      params: rawEnvelope,
    } as Parameters<typeof rpc.handleRequest>[0]);
    expect(missingOrigin).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    // Typed admission refusals carry no-effect evidence and their admission phase (3d0ffa407d4).
    expect(await openRpcResponse(encryptionKey, missingOrigin as string)).toEqual({
      error: RPC_ERROR_MESSAGES.FORBIDDEN,
      errorCode: RPC_ERROR_CODES.FORBIDDEN,
      effectAttempted: false,
      failureCause: expect.objectContaining({ phase: 'rpc.admission.reserved_server_origin', errorCode: RPC_ERROR_CODES.FORBIDDEN }),
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('passes the reserved Automation reply-handoff envelope through raw only for the stamped server origin', async () => {
    const encryptionKey = new Uint8Array(32).fill(17);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });
    const serverOrigin = {
      kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.AUTOMATION_REPLY_HANDOFF_SERVER_ORIGIN,
    } as const;
    const rawEnvelope = {
      v: 1,
      kind: 'automation.replyHandoff.dispatch',
      handoffId: 'handoff-1',
    };
    const rawResult = { kind: 'settled', settlement: { kind: 'accepted' } };
    const handler = vi.fn(async (params: unknown, context) => {
      expect(params).toEqual(rawEnvelope);
      expect(context?.authorization).toEqual(serverOrigin);
      return rawResult;
    });
    rpc.registerHandler(AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1, handler);

    const response = await rpc.handleRequest({
      method: `machine-1:${AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1}`,
      params: rawEnvelope,
      authorization: serverOrigin,
    } as Parameters<typeof rpc.handleRequest>[0]);

    expect(response).toEqual(rawResult);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('fails closed before the reserved handler when the server-origin stamp is absent or malformed', async () => {
    const encryptionKey = new Uint8Array(32).fill(19);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });
    const handler = vi.fn(async () => ({ kind: 'settled' }));
    rpc.registerHandler(AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1, handler);

    for (const authorization of [
      undefined,
      {
        kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.AUTOMATION_REPLY_HANDOFF_SERVER_ORIGIN,
        forged: true,
      },
    ]) {
      const response = await rpc.handleRequest({
        method: `machine-1:${AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1}`,
        params: { v: 1, kind: 'automation.replyHandoff.dispatch' },
        ...(authorization ? { authorization } : {}),
      } as Parameters<typeof rpc.handleRequest>[0]);

      expect(response).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(await openRpcResponse(encryptionKey, response as string)).toEqual({
        error: RPC_ERROR_MESSAGES.FORBIDDEN,
        errorCode: RPC_ERROR_CODES.FORBIDDEN,
        effectAttempted: false,
        failureCause: expect.objectContaining({ phase: 'rpc.admission.reserved_server_origin', errorCode: RPC_ERROR_CODES.FORBIDDEN }),
      });
    }

    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps every other encrypted RPC encrypted even when it carries the Automation origin marker', async () => {
    const encryptionKey = new Uint8Array(32).fill(23);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });
    const handler = vi.fn(async () => ({ ok: true }));
    rpc.registerHandler('demo.other', handler);

    const response = await rpc.handleRequest({
      method: 'machine-1:demo.other',
      params: { raw: true },
      authorization: {
        kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.AUTOMATION_REPLY_HANDOFF_SERVER_ORIGIN,
      },
    } as Parameters<typeof rpc.handleRequest>[0]);

    expect(handler).not.toHaveBeenCalled();
    expect(response).toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
  });

  it('wraps an encrypted result with only the requested projected transport acknowledgement', async () => {
    const encryptionKey = new Uint8Array(32).fill(13);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine_1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
      projectTransportAcknowledgement: ({ method, result }) => (
        method === 'machine_1:demo.stop'
        && result
        && typeof result === 'object'
        && (result as { status?: unknown }).status === 'stopped'
          ? { kind: 'session.stop', status: 'stopped' }
          : null
      ),
    } as ConstructorParameters<typeof RpcHandlerManager>[0]);
    rpc.registerHandler('demo.stop', async () => ({ status: 'stopped' }));

    const response = await rpc.handleRequest({
      method: 'machine_1:demo.stop',
      params: await sealRpcRequest(encryptionKey, 'machine_1:demo.stop', { sessionId: 'sess_1' }),
      transportResponseEnvelopeVersion: 1,
    } as Parameters<typeof rpc.handleRequest>[0]);

    expect(response).toMatchObject({
      v: 1,
      acknowledgement: {
        kind: 'session.stop',
        status: 'stopped',
      },
    });
    const encryptedResult = (response as { result: unknown }).result;
    expect(typeof encryptedResult).toBe('string');
    expect(
      await openRpcResponse(encryptionKey, encryptedResult as string),
    ).toEqual({ status: 'stopped' });
  });

  it.each([
    [undefined, 'session_authorization'],
    [{ kind: 'session.write', sessionId: 'other-session' } as const, 'session_target'],
  ])('returns the daemon admission cause for rejected Stop with proof %j', async (authorization, predicate) => {
    const encryptionKey = new Uint8Array(32).fill(11);
    const method = `machine_1:${RPC_METHODS.STOP_SESSION}`;
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine_1', encryptionKey, encryptionVariant: 'dataKey',
      authorizeRequest: (request) => authorizeMachineRpcRequest(request), logger: () => {},
    });
    rpc.registerHandler(RPC_METHODS.STOP_SESSION, async () => ({ status: 'stopped' }));

    const response = await rpc.handleRequest({
      method,
      params: await sealRpcRequest(encryptionKey, method, { sessionId: 'sess_1' }),
      authorization,
      transportResponseEnvelopeVersion: 1,
    });

    expect(response).toMatchObject({ v: 1 });
    expect(await openRpcResponse(encryptionKey, (response as { result: string }).result)).toMatchObject({
      errorCode: RPC_ERROR_CODES.FORBIDDEN,
      effectAttempted: false,
      failureCause: { phase: `rpc.admission.${predicate}`, errorCode: RPC_ERROR_CODES.FORBIDDEN },
    });
  });

  it('rejects encrypted requests when the authorization hook rejects', async () => {
    const encryptionKey = new Uint8Array(32).fill(11);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine_1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      authorizeRequest: async ({ method, params, authorization, transportResponseEnvelopeVersion }) => {
        expect(method).toBe('machine_1:demo.secure');
        expect(params).toEqual({ sessionId: 'sess_1' });
        expect(authorization).toEqual({ kind: 'session.write', sessionId: 'sess_1' });
        expect(transportResponseEnvelopeVersion).toBe(1);
        return {
          ok: false,
          error: RPC_ERROR_MESSAGES.FORBIDDEN,
          errorCode: RPC_ERROR_CODES.FORBIDDEN,
        };
      },
      logger: () => {},
    });
    let handlerCalled = false;
    rpc.registerHandler('demo.secure', async () => {
      handlerCalled = true;
      return { ok: true };
    });

    const res = await rpc.handleRequest({
      method: 'machine_1:demo.secure',
      params: await sealRpcRequest(encryptionKey, 'machine_1:demo.secure', { sessionId: 'sess_1' }),
      authorization: { kind: 'session.write', sessionId: 'sess_1' },
      transportResponseEnvelopeVersion: 1,
    });

    expect(handlerCalled).toBe(false);
    expect(res).toMatchObject({ v: 1 });
    const encryptedResult = (res as { result: unknown }).result;
    expect(typeof encryptedResult).toBe('string');
    expect(await openRpcResponse(encryptionKey, encryptedResult as string)).toEqual({
      error: RPC_ERROR_MESSAGES.FORBIDDEN,
      errorCode: RPC_ERROR_CODES.FORBIDDEN,
      effectAttempted: false,
    });
  });

  it('passes encrypted undefined params through to the handler', async () => {
    const encryptionKey = new Uint8Array(32).fill(7);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });

    rpc.registerHandler('demo.method', async (params: unknown) => {
      return { ok: true, sawUndefined: params === undefined };
    });

    const res = await rpc.handleRequest({
      method: 'sess_1:demo.method',
      params: await sealRpcRequest(encryptionKey, 'sess_1:demo.method', undefined),
    });

    expect(typeof res).toBe('string');
    expect(
      await openRpcResponse(encryptionKey, res as string),
    ).toEqual({ ok: true, sawUndefined: true });
  });

  it('preserves undefined handler results through encrypted responses', async () => {
    const encryptionKey = new Uint8Array(32).fill(9);
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey,
      encryptionVariant: 'dataKey',
      logger: () => {},
    });

    rpc.registerHandler('demo.undefined', async () => undefined);

    const res = await rpc.handleRequest({
      method: 'sess_1:demo.undefined',
      params: await sealRpcRequest(encryptionKey, 'sess_1:demo.undefined', { ok: true }),
    });

    expect(typeof res).toBe('string');
    expect(
      await openRpcResponse(encryptionKey, res as string),
    ).toBeUndefined();
  });
});

describe('RpcHandlerManager in-flight request tracking', () => {
  it('exposes only safe method timing while the actual handler is executing', async () => {
    const authorizationStarted = createDeferredVoid();
    const handlerStarted = createDeferredVoid();
    let nowMs = 1_000;

    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-secret-scope',
      encryptionMode: 'plain',
      logger: () => {},
      nowMs: () => nowMs,
      authorizeRequest: async () => {
        await authorizationStarted.promise;
        return { ok: true };
      },
    });

    rpc.registerHandler('scm.status.snapshot', async () => {
      await handlerStarted.promise;
      return { secretPayload: 'must-not-appear-in-diagnostics' };
    });

    const requestPromise = rpc.handleRequest({
      method: 'machine-secret-scope:scm.status.snapshot',
      params: { secretInput: 'must-not-appear-in-diagnostics' },
    });
    await Promise.resolve();
    expect(rpc.getActiveHandlerExecutions()).toEqual([]);

    authorizationStarted.resolve();
    await vi.waitFor(() => expect(rpc.getActiveHandlerExecutions()).toHaveLength(1));
    nowMs = 2_250;
    expect(rpc.getActiveHandlerExecutions()).toEqual([
      {
        method: 'scm.status.snapshot',
        activeForMs: 1_250,
      },
    ]);

    handlerStarted.resolve();
    await requestPromise;
    expect(rpc.getActiveHandlerExecutions()).toEqual([]);
  });

  it('tracks local handler execution without changing the caller signal', async () => {
    const handlerStarted = createDeferredVoid();
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    let nowMs = 5_000;
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine-secret-scope',
      encryptionMode: 'plain',
      logger: () => {},
      nowMs: () => nowMs,
    });
    rpc.registerHandler('workspace.favicon.resolve', async (_params, context) => {
      observedSignal = context?.signal;
      await handlerStarted.promise;
      return null;
    });

    const requestPromise = rpc.invokeLocal('workspace.favicon.resolve', {}, {
      signal: controller.signal,
    });
    await Promise.resolve();
    nowMs = 5_400;

    expect(observedSignal).toBe(controller.signal);
    expect(rpc.getActiveHandlerExecutions()).toEqual([
      { method: 'workspace.favicon.resolve', activeForMs: 400 },
    ]);

    handlerStarted.resolve();
    await requestPromise;
    expect(rpc.getActiveHandlerExecutions()).toEqual([]);
  });

  it('waits for an active request to settle before reporting idle', async () => {
    const handlerStarted = createDeferredVoid();

    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey',
      encryptionMode: 'plain',
      logger: () => {},
    });

    rpc.registerHandler('demo.slow', async () => {
      await handlerStarted.promise;
      return { ok: true };
    });

    const requestPromise = rpc.handleRequest({ method: 'sess_1:demo.slow', params: {} });
    await Promise.resolve();

    let idleResolved = false;
    const idlePromise = rpc.waitForIdle().then(() => {
      idleResolved = true;
    });

    await Promise.resolve();
    expect(idleResolved).toBe(false);

    handlerStarted.resolve();
    await requestPromise;
    await idlePromise;

    expect(idleResolved).toBe(true);
  });

  it('waits for an active local invocation to settle before reporting idle', async () => {
    const handlerStarted = createDeferredVoid();

    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey',
      encryptionMode: 'plain',
      logger: () => {},
    });

    rpc.registerHandler('demo.slowLocal', async () => {
      await handlerStarted.promise;
      return { ok: true };
    });

    const requestPromise = rpc.invokeLocal('demo.slowLocal', {});
    await Promise.resolve();

    let idleResolved = false;
    const idlePromise = rpc.waitForIdle().then(() => {
      idleResolved = true;
    });

    await Promise.resolve();
    expect(idleResolved).toBe(false);

    handlerStarted.resolve();
    await requestPromise;
    await idlePromise;

    expect(idleResolved).toBe(true);
  });

  it('cancels only the idle observer while an admitted request keeps its custody', async () => {
    const handler = createDeferredVoid();
    const rpc = new RpcHandlerManager({ scopePrefix: 'session', encryptionMode: 'plain', logger: () => {} });
    rpc.registerHandler('demo.preparing', async () => { await handler.promise; return { ok: true }; });
    const request = rpc.invokeLocal('demo.preparing', {});
    const cancellation = new AbortController();
    const cancelled = rpc.waitForIdle(cancellation.signal);
    const retired = new Error('observer retired');
    const rejection = expect(cancelled).rejects.toBe(retired);
    const incumbent = rpc.waitForIdle();
    cancellation.abort(retired);
    try {
      await rejection;
      expect(rpc.getInFlightRequestCount()).toBe(1);
    } finally { handler.resolve(); await request; await incumbent; }
    await expect(rpc.waitForIdle(cancellation.signal)).rejects.toBe(cancellation.signal.reason);
  });

  it('observes selected Run admission custody without waiting for an unrelated long-lived reader', async () => {
    const reader = createDeferredVoid();
    const admission = createDeferredVoid();
    const rpc = new RpcHandlerManager({ scopePrefix: 'session', encryptionMode: 'plain', logger: () => {} });
    rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, async () => { await admission.promise; return { runId: 'run' }; });
    rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, async () => { await reader.promise; return {}; });
    const read = rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, {});
    const start = rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_START, {});
    let settled = false;
    const idle = rpc.waitForIdle(undefined, [SESSION_RPC_METHODS.EXECUTION_RUN_START]).then(() => { settled = true; });
    try {
      await Promise.resolve(); expect(settled).toBe(false);
      admission.resolve(); await start; await idle;
      expect(rpc.getInFlightRequestCount()).toBe(1);
      expect(settled).toBe(true);
    } finally { admission.resolve(); reader.resolve(); await start; await read; await idle; }
  });

  it('retains selected Run-start custody while receiving-host authorization is still pending', async () => {
    const authorization = createDeferredVoid();
    const entered = createDeferredVoid();
    const rpc = new RpcHandlerManager({ scopePrefix: 'session', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: async () => { entered.resolve(); await authorization.promise; return { ok: true }; } });
    const handler = vi.fn(async () => ({ runId: 'admitted-run' }));
    rpc.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, handler);
    const request = rpc.handleRequest({ method: `session:${SESSION_RPC_METHODS.EXECUTION_RUN_START}`, params: {} });
    await entered.promise;
    let settled = false;
    const idle = rpc.waitForIdle(undefined, [SESSION_RPC_METHODS.EXECUTION_RUN_START]).then(() => { settled = true; });
    try {
      await Promise.resolve();
      expect(handler).not.toHaveBeenCalled();
      expect(settled).toBe(false);
    } finally { authorization.resolve(); await request; await idle; }
    expect(handler).toHaveBeenCalledTimes(1);
    expect(settled).toBe(true);
  });
});

describe('RpcHandlerManager external Action cancellation', () => {
  it.each([
    { scenario: 'projects caller cancellation while signed Home verification is pending', outcome: 'cancelled' },
    { scenario: 'preserves a signed Home refusal determined before caller cancellation', outcome: 'credential_scope_denied' },
    { scenario: 'preserves an invalid encrypted envelope determined before caller cancellation', outcome: 'invalid_encrypted_envelope' },
    { scenario: 'opens a valid Action after signed Home verification', outcome: 'ok' },
  ])('$scenario', async ({ outcome }) => {
    const accountId = 'requester';
    const target = { kind: 'machine' as const, machineId: 'receiver' };
    const installationId = 'test-installation';
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(21));
    const material = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(19) };
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption: { ...material,
      publicKey: tweetnacl.box.keyPair.fromSecretKey(material.machineKey).publicKey } };
    const binding = { actionId: 'browser.diagnostics.snapshot', target, accountId,
      requestId: 'external-action-request', serverIdentityId: 'srv_requester',
      authentication: { kind: 'account' as const, tokenEpoch: 3 } };
    const envelope = sealExternalActionRequestV2({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), binding, projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
      material: outcome === 'invalid_encrypted_envelope' ? { ...material, machineKey: new Uint8Array(32).fill(20) } : material,
      input: { browserSessionId: 'browser-session', viewId: 'browser-view' }, randomBytes: tweetnacl.randomBytes });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'test-root', binding: { ...binding,
      custodianAccountId: accountId, machineId: target.machineId, installationId, accountEncryptionMode: 'e2ee',
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } });
    const completion = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: target.machineId, encryptionKey: material.machineKey,
      encryptionVariant: 'dataKey', logger: completion });
    const boundary = createSocketEventBoundary();
    rpc.onSocketConnect(boundary.socket);
    const requestId = '11111111-1111-4111-8111-111111111111';
    const cancel = vi.fn(() => boundary.trigger(SOCKET_RPC_EVENTS.CANCEL, { requestId }));
    const verifying = createDeferredVoid();
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, _body, options) => {
      expect(new URL(String(url)).pathname).toContain('/execution-authorization/verify');
      if (outcome === 'credential_scope_denied') {
        throw readSignedHomeAuthorizationHttpError(403, { error: 'credential_scope_denied' }, String(url));
      }
      if (outcome === 'cancelled') {
        const signal = options?.signal;
        if (!(signal instanceof AbortSignal)) throw new Error('Missing verification cancellation signal');
        const waiting = new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => reject(new CanceledError()), { once: true }));
        verifying.resolve();
        return await waiting;
      }
      return { status: 200, data: { ok: true } };
    });
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      switch (new URL(String(url)).pathname) {
        case '/v1/account/profile': return { status: 200, data: { id: accountId } };
        case '/v1/account/encryption/currentness': return { status: 200, data: { mode: 'e2ee', version: 1, settingsVersion: 1,
          signingKeyFingerprint: null,
          contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(credentials.encryption.publicKey), updatedAt: 1 } };
        case '/v2/account/settings': return { status: 200, data: { version: 1,
          content: prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials, raw: {}, envelopeKind: 'encrypted' }) } };
        default: throw new Error('Unexpected requester read');
      }
    });
    const diagnostic = vi.spyOn(fileLogger, 'warnLocalFile').mockImplementation((_message, data) => {
      // Strict open and the verifier report the refusal before projecting the reply.
      if (data && typeof data === 'object' && 'phase' in data &&
        ((outcome === 'invalid_encrypted_envelope' && 'refusalBranch' in data && data.refusalBranch === 'strict_open')
          || (outcome === 'credential_scope_denied' && data.phase === 'signed_root_http_status'))) cancel();
    });
    const serverHttpBaseUrl = 'https://requester-home.invalid';
    const verify = (request: Parameters<typeof verifyExternalActionExecutionAuthorizationCurrent>[0]['signal']) =>
      verifyExternalActionExecutionAuthorizationCurrent({ authorization, effectActionId: binding.actionId, target,
        installationId, privateKey: installation.secretKey, serverHttpBaseUrl, signal: request });
    const executor = createActionExecutor(createUnavailableActionTransportDeps());
    registerExternalActionRpcHandler(rpc, { machineId: target.machineId, currentServerId: 'home-profile',
      currentServerHttpBaseUrl: serverHttpBaseUrl, resolveAccountId: async () => accountId,
      resolveInstallationId: () => installationId, externalActionMachineRequestPrivateKey: installation.secretKey,
      verifyExecutionAuthorization: request => verify(request.signal), resolveTarget: async () => target, executor,
      prepareRequesterAccountContext: request => prepareRequesterAccountActionContext({ ...request,
        purpose: { kind: 'external_action' }, machineId: target.machineId, installationId,
        installationPrivateKey: installation.secretKey, serverId: 'home-profile', serverIdentityId: binding.serverIdentityId,
        serverHttpBaseUrl, ownCredentials: credentials, isCurrent: () => verify(request.signal),
        createExecutor: () => executor }),
    });
    const channel = await createRequesterCurrentnessSocketHarness();
    try {
      const pending: Promise<unknown> = rpc.handleRequest({ method: `${target.machineId}:${EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1}`,
        requestId, authorization: { kind: 'action.api.serverOrigin' }, params: {
          actionId: binding.actionId, envelope, principal: { accountId, authentication: binding.authentication, authority: 'present_user' },
          placement: { machineId: target.machineId, target }, executionAuthorization: authorization,
        } }, undefined, 'authenticated_home_socket');
      if (outcome === 'cancelled') {
        await Promise.race([verifying.promise, pending]);
        cancel();
      }
      const result = parseExternalActionDaemonDispatchResult(await pending);
      const phases = diagnostic.mock.calls.flatMap(([, data]) =>
        data && typeof data === 'object' && 'phase' in data && typeof data.phase === 'string' ? [data.phase] : []);
      if (outcome === 'ok') expect(result?.kind, phases.join(', ')).toBe('response');
      else {
        expect(cancel, phases.join(', ')).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ kind: 'invalid_request', errorCode: outcome, requestId: binding.requestId });
      }
      expect(completion).toHaveBeenCalledWith('[RPC] Request completed', expect.objectContaining({ outcomeCode: outcome,
        ...(outcome === 'cancelled' ? { effectAttempted: false } : {}) }));
    } finally {
      post.mockRestore();
      get.mockRestore();
      diagnostic.mockRestore();
      await channel.close();
    }
  });
});

describe('RpcHandlerManager request lifetime', () => {
  it.each([
    { when: 'during handler execution', outcome: 'success', succeeded: true },
    { when: 'during response encoding', outcome: 'success', succeeded: true },
    { when: 'during handler execution', outcome: 'failure', succeeded: false },
    { when: 'during response encoding', outcome: 'failure', succeeded: false },
  ])('preserves the settled $outcome RPC result after cancellation $when', async ({ when, succeeded }) => {
    const encryptionKey = new Uint8Array(32).fill(13);
    const logger = vi.fn();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-settlement', encryptionKey,
      encryptionVariant: 'dataKey', logger });
    const boundary = createSocketEventBoundary();
    const requestId = 'settled-action-request';
    const result = succeeded ? { ok: true, result: { environmentRemoved: true } }
      : { ok: false, errorCode: 'native_refused', error: 'native_refused' };
    const entered = createDeferredVoid();
    let cancelled = false;
    rpc.registerHandler('demo.settle', async (_input: unknown, context?: RpcHandlerContext) => {
      if (!context) throw new Error('Missing receiving context');
      const aborted = new Promise<void>(resolve => context.signal.addEventListener('abort', () => {
        cancelled = true;
        resolve();
      }, { once: true }));
      entered.resolve();
      if (when === 'during handler execution') await aborted;
      else {
        // Let the handler return before cancellation reaches the real async codec.
        queueMicrotask(() => queueMicrotask(() => boundary.trigger('rpc-cancel', { requestId })));
      }
      return result;
    });
    rpc.onSocketConnect(boundary.socket);
    const callback = vi.fn();
    const pending = rpc.handleRequest({ method: 'machine-settlement:demo.settle', requestId,
      params: await sealRpcRequest(encryptionKey, 'machine-settlement:demo.settle', {}) }, callback);
    await entered.promise;
    if (when === 'during handler execution') boundary.trigger('rpc-cancel', { requestId });
    const response: unknown = await pending;
    expect(cancelled).toBe(true);
    expect(callback).toHaveBeenCalledExactlyOnceWith(response);
    expect(typeof response).toBe('string');
    expect(await openRpcResponse(encryptionKey, response as string)).toEqual(result);
    expect(logger).toHaveBeenCalledWith('[RPC] Request completed', expect.objectContaining({
      outcomeCode: succeeded ? 'ok' : 'native_refused',
    }));
  });

  it.each(['demo.page', 'demo.unrelated'])('gives every handler the full receipt-anchored forwarded budget (%s)', async method => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-budget', encryptionMode: 'plain', logger: () => {} });
    const timeoutMs = 30_000;
    const receivedAtMs = Date.now();
    rpc.registerHandler(method, async (_request: unknown, context?: RpcHandlerContext) => {
      const deadlineAtMs = context?.deadlineAtMs;
      if (deadlineAtMs === undefined || !context) throw new Error('Missing receiving deadline');
      await new Promise<void>(resolve => setTimeout(resolve, 20_000));
      return { deadlineAtMs, cancelled: context.signal.aborted };
    });
    try {
      const waiting = rpc.handleRequest({ method: `machine-budget:${method}`, params: {}, timeoutMs });
      await vi.advanceTimersByTimeAsync(20_000);
      await expect(waiting).resolves.toEqual({ deadlineAtMs: receivedAtMs + timeoutMs, cancelled: false });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      rpc.onSocketDisconnect();
      vi.useRealTimers();
    }
  });

  it('allows useful work in a short valid budget and cancels at its receipt deadline', async () => {
    vi.useFakeTimers();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-budget', encryptionMode: 'plain', logger: () => {} });
    const receivedAtMs = Date.now();
    rpc.registerHandler('demo.short', async (_request: unknown, context?: RpcHandlerContext) => {
      if (!context) throw new Error('Missing receiving context');
      await new Promise<void>(resolve => setTimeout(resolve, 1));
      const worked = context.deadlineAtMs !== undefined && Date.now() < context.deadlineAtMs;
      await new Promise<void>(resolve => context.signal.addEventListener('abort', () => resolve(), { once: true }));
      return { worked, cancelledAtMs: Date.now() };
    });
    try {
      const waiting = rpc.handleRequest({ method: 'machine-budget:demo.short', params: {}, timeoutMs: 5 });
      await vi.advanceTimersByTimeAsync(5);
      await expect(waiting).resolves.toEqual({ worked: true, cancelledAtMs: receivedAtMs + 5 });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      rpc.onSocketDisconnect();
      vi.useRealTimers();
    }
  });

  it('does not replenish elapsed receiving validation time before assigning the deadline', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    // Model synchronous receiving validation consuming 1s between receipt and timer setup.
    const clock = vi.spyOn(Date, 'now').mockReturnValueOnce(10_000).mockReturnValue(11_000);
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-budget', encryptionMode: 'plain', logger: () => {} });
    rpc.registerHandler('demo.budget', async (_request: unknown, context?: RpcHandlerContext) => ({
      remainingMs: context?.deadlineAtMs === undefined ? null : context.deadlineAtMs - Date.now(),
    }));
    try {
      await expect(rpc.handleRequest({ method: 'machine-budget:demo.budget', params: {}, timeoutMs: 30_000 }))
        .resolves.toEqual({ remainingMs: 29_000 });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      clock.mockRestore();
      rpc.onSocketDisconnect();
      vi.useRealTimers();
    }
  });

  it.each([undefined, null])('keeps an unbounded forwarded lifetime without a cooperative deadline (%s)', async timeoutMs => {
    vi.useFakeTimers();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-budget', encryptionMode: 'plain', logger: () => {} });
    rpc.registerHandler('demo.unbounded', async (_request: unknown, context?: RpcHandlerContext) => {
      await new Promise<void>(resolve => setTimeout(resolve, 60_000));
      return { cancelled: context?.signal.aborted, hasDeadline: context?.deadlineAtMs !== undefined };
    });
    try {
      const waiting = rpc.handleRequest({ method: 'machine-budget:demo.unbounded', params: {}, timeoutMs });
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(waiting).resolves.toEqual({ cancelled: false, hasDeadline: false });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      rpc.onSocketDisconnect();
      vi.useRealTimers();
    }
  });

  it('aborts only the exact request correlated by a server-relayed cancellation', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1', encryptionKey: new Uint8Array(32), encryptionVariant: 'dataKey',
      encryptionMode: 'plain', logger: () => {},
    });
    const boundary = createSocketEventBoundary();
    let handlerStarts = 0;
    let secondSettled = false;
    rpc.registerHandler('demo.abort', (async (_request: unknown, context?: { signal: AbortSignal }) => {
      handlerStarts += 1;
      await new Promise<void>((resolve) => context?.signal.addEventListener('abort', () => resolve(), { once: true }));
      return { aborted: context?.signal.aborted === true };
    }) as Parameters<typeof rpc.registerHandler>[1]);
    rpc.onSocketConnect(boundary.socket);

    const first = rpc.handleRequest({
      method: 'sess_1:demo.abort', params: {}, requestId: 'relay-request-a',
    } as Parameters<typeof rpc.handleRequest>[0]);
    const second = rpc.handleRequest({
      method: 'sess_1:demo.abort', params: {}, requestId: 'relay-request-b',
    } as Parameters<typeof rpc.handleRequest>[0]).finally(() => {
      secondSettled = true;
    });
    await vi.waitFor(() => expect(handlerStarts).toBe(2));

    // This is emitted only by the authenticated server relay; the target owns
    // the mapping from its stamped request id to the active AbortController.
    boundary.trigger('rpc-cancel', { requestId: 'relay-request-a' });

    const firstSettled = await Promise.race([
      first.then(
        (value) => ({ status: 'resolved' as const, value }),
        (error: unknown) => ({ status: 'rejected' as const, error }),
      ),
      new Promise<{ status: 'pending' }>((resolve) => setTimeout(() => resolve({ status: 'pending' }), 50)),
    ]);
    expect(firstSettled).toEqual({ status: 'resolved', value: { aborted: true } });
    expect(secondSettled).toBe(false);

    boundary.trigger('rpc-cancel', { requestId: 'relay-request-b' });
    const secondSettledResult = await Promise.race([
      second.then(
        (value) => ({ status: 'resolved' as const, value }),
        (error: unknown) => ({ status: 'rejected' as const, error }),
      ),
      new Promise<{ status: 'pending' }>((resolve) => setTimeout(() => resolve({ status: 'pending' }), 50)),
    ]);
    expect(secondSettledResult).toEqual({ status: 'resolved', value: { aborted: true } });
  });

  it('aborts the central handler signal when the target transport disconnects', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1', encryptionKey: new Uint8Array(32), encryptionVariant: 'dataKey',
      encryptionMode: 'plain', logger: () => {},
    });
    let handlerStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => { handlerStarted = resolve; });
    rpc.registerHandler('demo.abort', (async (_request: unknown, context?: { signal: AbortSignal }) => {
      if (!context) return { aborted: false };
      const aborted = new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve(), { once: true }));
      handlerStarted();
      await aborted;
      return { aborted: context.signal.aborted };
    }) as Parameters<typeof rpc.registerHandler>[1]);

    const pending = rpc.handleRequest({ method: 'sess_1:demo.abort', params: {} });
    await started;
    rpc.onSocketDisconnect();

    await expect(pending).resolves.toEqual({ aborted: true });
  });

  it('aborts the central handler signal at the forwarded request timeout', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'sess_1', encryptionKey: new Uint8Array(32), encryptionVariant: 'dataKey',
      encryptionMode: 'plain', logger: () => {},
    });
    rpc.registerHandler('demo.timeout', (async (_request: unknown, context?: { signal: AbortSignal }) => {
      if (!context) return { aborted: false };
      await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve(), { once: true }));
      return { aborted: context.signal.aborted };
    }) as Parameters<typeof rpc.registerHandler>[1]);

    await expect(rpc.handleRequest({
      method: 'sess_1:demo.timeout', params: {}, timeoutMs: 5,
    } as Parameters<typeof rpc.handleRequest>[0])).resolves.toEqual({ aborted: true });
  });

  it('preserves a long forwarded handler lifetime across the Node timer boundary', async () => {
    vi.useFakeTimers();
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-long', encryptionMode: 'plain', logger: () => {} });
    const timeoutMs = 30 * 24 * 60 * 60_000;
    let settled = false;
    rpc.registerHandler('demo.long', async (_request: unknown, context?: RpcHandlerContext) => {
      if (!context) return { aborted: false };
      await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve(), { once: true }));
      return { aborted: context.signal.aborted };
    });
    try {
      const waiting = rpc.handleRequest({ method: 'machine-long:demo.long', params: {}, timeoutMs })
        .then((result) => { settled = true; return result; });
      await vi.advanceTimersByTimeAsync(2_147_483_647);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(timeoutMs - 2_147_483_647);
      await expect(waiting).resolves.toEqual({ aborted: true });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      rpc.onSocketDisconnect();
      vi.useRealTimers();
    }
  });
});

describe('RpcHandlerManager owned handler replacement', () => {
  it('replaces one owner atomically while preserving unrelated handlers', async () => {
    const rpc = new RpcHandlerManager({
      scopePrefix: 'machine_1',
      encryptionKey: new Uint8Array(32),
      encryptionVariant: 'dataKey',
      encryptionMode: 'plain',
      logger: () => {},
    });

    rpc.replaceOwnedHandlers('machine-surface', () => {
      rpc.registerHandler('owned.keep', async () => 'old');
      rpc.registerHandler('owned.stale', async () => 'stale');
    });
    rpc.registerHandler('external.keep', async () => 'external');

    const emit = vi.fn();
    (rpc as any).socket = { emit };
    rpc.replaceOwnedHandlers('machine-surface', () => {
      expect(rpc.hasHandler('owned.keep')).toBe(false);
      rpc.registerHandler('owned.keep', async () => 'new');
    });

    await expect(rpc.invokeLocal('owned.keep', {})).resolves.toBe('new');
    await expect(rpc.invokeLocal('owned.stale', {})).resolves.toMatchObject({
      errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND,
    });
    await expect(rpc.invokeLocal('external.keep', {})).resolves.toBe('external');
    expect(emit).toHaveBeenCalledWith(SOCKET_RPC_EVENTS.UNREGISTER, {
      method: 'machine_1:owned.stale',
    });
  });
});
