import { createPlainProjectAccountRowsSnapshotFixture } from '@/workspaces/projectAccountRowsFixture.testkit';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import * as fileSystem from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionMachineRpcExecutionV1Schema, ExternalActionRequestEnvelopeSchema,
  projectExternalActionManagedAdmissionV1, deriveWorkspaceSyncRelationshipId,
  type ExternalActionRequesterAccountProjectionV1, type ExternalActionRequesterHttpProjectionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { readProjectAccountRows, getActiveProjectAccountRowsSnapshot, withdrawActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createWorkspaceDestinationApprovalAuthorizer } from '@/daemon/startup/createProductionDaemonWorkspaceSyncRuntime';
import axios from 'axios';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import type { ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { ManagedListInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { composeBindChildSourcePhaseTestRuntime } from '@/daemon/startup/createProductionDaemonWorkspaceSyncRuntime.testkit';
import * as productionWorkspaceSync from '@/daemon/startup/createProductionDaemonWorkspaceSyncRuntime';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent } from '@/api/machine/machineRpcAuthorization';
import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { SocketRpcMachineAdmissionContextV1Schema, WorkspaceSyncSourceRoutingV1Schema,
  WorkspaceSyncSourceWriterTargetRoutingV1Schema } from '@happier-dev/protocol/socketRpc';
import { MachineInstallationProofV1Schema, MachineInstallationPublicIdentityV1Schema, verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import tweetnacl from 'tweetnacl';
import { ApiMachineClient } from '@/api/apiMachine';
import { buildActionExecutorContextForRpc } from '@/rpc/handlers/_actionDispatchAdapter';
import * as installationStore from '@/daemon/identity/store';
import { verifyExternalActionMachineRpcRequestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { SOCKET_RPC_EVENTS, WorkspaceSyncTargetRoutingV1Schema } from '@happier-dev/protocol/socketRpc';
import { assertActionOutputContract } from '@/testkit/actionOutputContract';
import { writeTransferPayloadSourceToFile } from '@/machines/transfer/transferPayloadFileSink';
import { resolvePublishedMachineEncryptionContext } from '@/api/machine/machineDataEncryptionKey';
import { createWorkspaceSyncSeedExport, materializeWorkspaceSyncSeedExport } from './workspaceSyncSeedTransfer';
import { materializeWorkspaceExportArtifactsWithScmWorkspace } from '@/scm/workspace/workspaceExportMaterialization';
import { createRegisteredScmBackendAdapter } from '@/scm/pluginBackends/registeredScmBackendAdapter';
import { runScmExecutable } from '@/testkit/scm/scmBackendContractFixtures';
import { createGitScmBackendRuntimeRegistration } from '../../../../../packages/plugins/scm-git/src/backend';

const socketIo = vi.hoisted(() => vi.fn());
// Genuine transport boundary; the exact-Machine codec and managed observation reader remain real.
vi.mock('socket.io-client', () => ({ io: socketIo }));

function opaquePresetRead(row: ManagedMachineV1) {
  const { launch, resource, observation, reviewedFacts: _reviewedFacts, ...structural } = row;
  if (!resource || !launch) throw new Error('workspace_sync_fixture_requires_resource');
  return {
    machine: { ...structural, preset: { id: `preset-${row.id}`, revision: 1, contentEncryptionMode: 'plain' as const } },
    presetContent: { content: { t: 'plain' as const, v: {
      v: 1 as const, name: launch.name, launch,
      reviewedFacts: { launch, ...(row.controller ? { controller: row.controller } : {}), optionStatus: 'current' as const,
        billing: { location: 'unknown' as const, stoppedBilling: 'unknown' as const }, prerequisites: [],
        retentionCapabilities: { supportedIntents: ['start', 'stop'] as const }, retention: row.retention,
        wakeOnAcceptedMessage: row.wakeOnAcceptedMessage, preset: { id: `preset-${row.id}`, revision: 1, name: launch.name } },
      nativeResult: { kind: 'bound' as const, resource }, ...(observation ? { observation } : {}),
    } }, recipientEnvelope: null },
  };
}

import {
  computeWorkspaceSyncPolicyDigest,
  deriveWorkspaceSyncConflictOperationId,
  HandoffTargetReplacementPreflightResultV1Schema,
  WorkspaceSyncTargetBootstrapPrepareV1Schema,
  type WorkspaceSyncTargetBootstrapPrepareV1,
} from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { projectWorkspaceSyncRpcError } from '@/api/machine/workspaceSyncRpcErrors';

import type { ActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { registerMachineWorkspaceSyncRpcHandlers, type MachineWorkspaceSyncRpcService } from '@/api/machine/rpcHandlers.workspaceSync';
import type { RpcHandler, RpcHandlerRegistrar, RpcHandlerContext } from '@/api/rpc/types';
import { createDaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createScmBackendRegistry } from '@/scm/registry';
import { createWorkspaceRootOwnershipManager, type WorkspaceRootOwnershipManager } from './workspaceSyncRootOwnership';
import { createWorkspaceSyncTargetAuthority, readWorkspaceSyncChildMachineFacts } from './workspaceSyncTargetAuthority';
import { prepareWorkspaceSyncBetween } from './workspaceSyncPreparation';
import {
  discoverNativeConfinedWorkspaceSyncRecovery,
  runNativeConfinedWorkspaceSyncApply,
  runNativeConfinedWorkspaceSyncRecover,
} from './workspaceSyncNativeConfinedFileSystem';
import { recoverWorkspaceSyncEntryReplacementAtRoot } from './workspaceSyncConflicts';
import { computeWorkspaceSyncRootFingerprint, prepareWorkspaceSyncGitTarget, workspaceSyncMaterializationReceiptPath, workspaceSyncTargetBootstrap } from './workspaceSyncTargetBootstrap';
import { inspectWorkspaceLocationWithScmWorkspace } from '@/scm/workspace/workspaceLocationInspection';
import { realizeWorkspaceCheckoutWithScmWorkspace } from '@/scm/workspace/workspaceCheckoutOperations';
import { materializeLocalWorkspaceSyncSeed } from './workspaceSyncSeedTransfer';
import { deriveWorkspaceSyncConflictAsidePaths } from '@happier-dev/protocol';
import {
  beginWorkspaceTargetMaterialization,
  inspectCommittedWorkspaceTargetMaterialization,
  rehydrateWorkspaceTargetMaterializationFromReceiptPath,
} from '@/scm/workspace/workspaceExportMaterialization';
import { requesterActionContext, type RequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';

// Prepare the real lazy transport during collection, before the held-response
// overlap assertion starts. Source-module linking is not endpoint HTTP work.
await import('@/api/api');

/**
 * A destructive replacement proof is stamped for the handoff operation, while
 * the relationship it bootstraps is named by the canonical derivation of that
 * operation. Fixtures must use the real rule, or they would prove only that a
 * caller can repeat one id back to the target.
 */
const handoffOperationId = 'handoff-op-1';
const relationshipId = deriveWorkspaceSyncRelationshipId(handoffOperationId);

describe('endpoint Machine read costs', () => {
  it('reads foreign SOURCE facts through admitted worker Status without physical Sync admission', async () => {
    const credentials = { token: 'worker-status-owner', encryption: null };
    // Home admission is the boundary: the read root holds requester custody,
    // not the physical source facts required by a mutating Sync root.
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'status-proof', binding: {
      accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home',
      machineId: 'target', custodianAccountId: 'owner', installationId: 'target-installation', actionId: 'projects.worker.status',
      requestId: 'worker-status', requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: 'target' }, accountEncryptionMode: 'plain',
    } });
    Object.defineProperty(authorization, 'requesterAccountProjection', { value: {
      accountId: 'owner', serverId: 'home', accountEncryptionMode: 'plain', isCurrent: async () => true,
      projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes: n => new Uint8Array(n) }),
      readArtifact: async () => null,
      resolveMachineContentEncryptionContext: async row => {
        const context = await resolvePublishedMachineEncryptionContext({
          credentials, machineId: row.id, expectedAccountMode: 'plain', publishedDataEncryptionKey: row.dataEncryptionKey });
        return context.encryptionMode === 'plain' ? { encryptionMode: 'plain' as const }
          : { ...context, encryptionMode: 'e2ee' as const };
      },
    } satisfies ExternalActionRequesterAccountProjectionV1 });
    Object.defineProperty(authorization, 'requesterHttpProjection', { value: {
      accountId: 'owner', serverId: 'home', serverIdentityId: 'home', accountEncryptionMode: 'plain',
      serverHttpBaseUrl: 'https://worker-home.test', isCurrent: async () => true,
      createRequestHeaders: async () => ({ 'x-requester-proof': 'owner' }),
    } satisfies ExternalActionRequesterHttpProjectionV1 });
    let sourceAvailable = true;
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      expect(config?.headers).not.toHaveProperty('Authorization');
      const id = url.slice(url.lastIndexOf('/') + 1);
      return { status: 200, data: { machine: { id, active: true, installationId: `${id}-installation`,
        ...(id === 'source' && !sourceAvailable ? { revokedAt: 1 } : {}),
        dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, metadataVersion: 1, daemonStateVersion: 0, daemonState: null,
        metadata: encodePlainMachineStoredContent({ host: id, platform: 'linux', homeDir: '/home/coder', username: 'coder',
          happyCliVersion: 'test', happyHomeDir: '/home/coder/.happier' }) } } };
    });
    onTestFinished(() => get.mockRestore());
    const read = () => readWorkspaceSyncChildMachineFacts({ serverId: 'home', serverHttpBaseUrl: 'https://worker-home.test',
      credentials, authorization, machineIds: ['source', 'target'] });
    expect(await read()).toEqual([]);
    sourceAvailable = false;
    await expect(read()).rejects.toMatchObject({ code: 'workspace_sync_child_unavailable' });
  });
  it('starts distinct endpoint reads before either response, preserving input-order refusal', async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const started: string[] = [];
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      const id = url.slice(url.lastIndexOf('/') + 1);
      started.push(id);
      await held;
      if (id === 'machine-b') throw new Error('second endpoint transport failure');
      return { status: 200, data: { machine: { id, active: true, revokedAt: 1, installationId: `${id}-installation`,
        dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, metadataVersion: 1, daemonStateVersion: 0, daemonState: null,
        metadata: encodePlainMachineStoredContent({ host: id, platform: 'linux', homeDir: '/home/test', username: 'test',
          happyCliVersion: 'test', happyHomeDir: '/home/test/.happier' }) } } };
    });
    onTestFinished(() => get.mockRestore());
    const result = readWorkspaceSyncChildMachineFacts({ serverId: 'home', serverHttpBaseUrl: 'https://home.example',
      credentials: { token: 'token', encryption: null }, machineIds: ['machine-a', 'machine-b', 'machine-a'] });
    const outcome = result.catch((error: unknown) => error);
    try {
      // Concurrent HTTP requests may arrive in either order; both must start
      // before responses are released. Refusal precedence follows input order.
      await vi.waitFor(() => expect([...started].sort()).toEqual(['machine-a', 'machine-b']));
    } finally { release(); }
    try {
      expect(await outcome).toMatchObject({ code: 'workspace_sync_child_unavailable' });
      expect([...started].sort()).toEqual(['machine-a', 'machine-b']);
    } finally { get.mockRestore(); }
  });
});

describe('bind-child replacement approval at the physical target owner', () => {
  it.each([false, true])('qualifies an independent installed Project target with one finite prepare admission (withdraw afterwards=%s)', async withdrawAfterAdmission => {
    const [project, actionHeaders, signing, execution, socketSchemas, installedContent] = await Promise.all([
      import('@happier-dev/protocol/projects/openProjectV1'), import('@happier-dev/protocol/actions/externalActionApi'),
      import('@happier-dev/protocol/actions/externalActionExecutionAuthorization'), import('@/api/externalActionExecutionAuthorization'),
      import('@happier-dev/protocol/socketRpc'),
      import('@/api/rpc/workspaceSyncTargetContent'),
    ]);
    const installed = tweetnacl.sign.keyPair();
    const installedWriter = tweetnacl.sign.keyPair();
    const targetCredentials = { token: ['header', Buffer.from(JSON.stringify({ sub: 'target-owner' })).toString('base64url'),
      'fixture-signature'].join('.'), encryption: null };
    let binding: Readonly<{ root: ReturnType<typeof ExternalActionExecutionAuthorizationV1Schema.parse>;
      routing: ReturnType<typeof WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse>;
      packet: ReturnType<typeof socketSchemas.WorkspaceSyncSourceExecutionV1Schema.parse>;
      admission: ReturnType<typeof SocketRpcMachineAdmissionContextV1Schema.parse>; machineId: string; installationId: string;
      method: string }> | undefined;
    let current = true;
    let prepareAdmissionReads = 0;
    const fixture = await composeBindChildSourcePhaseTestRuntime({ socketIo, separateTargetParent: true, targetCredentials,
      readAdditionalHttpPostResponse: async (url, raw) => {
        if (!url.endsWith('/admission/verify')) return undefined;
        if (!binding || !raw || typeof raw !== 'object' || !('proof' in raw)) throw new Error('Missing installed admission proof');
        const isWriter = url === `https://bind-child-home.invalid/v1/machines/${binding.routing.sourceWriter.machineId}/admission/verify`;
        const proofMachineId = isWriter ? binding.routing.sourceWriter.machineId : binding.machineId;
        const proofInstallationId = isWriter ? binding.routing.sourceWriter.installationId : binding.installationId;
        const proofAdmission = isWriter ? binding.routing.source.sourceContext.machineAdmission : binding.admission;
        expect(url).toBe(`https://bind-child-home.invalid/v1/machines/${proofMachineId}/admission/verify`);
        expect(raw).toMatchObject({ method: binding.method, context: proofAdmission, callerInputAuthorization: binding.root,
          workspaceSyncSourceWriterTargetRouting: binding.routing, workspaceSyncSourceExecution: binding.packet });
        expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
        expect(verifyMachineInstallationProof({ publicKey: isWriter ? installedWriter.publicKey : installed.publicKey,
          proof: MachineInstallationProofV1Schema.parse(raw.proof), payload: { version: 1,
            machineId: proofMachineId, installationId: proofInstallationId, accountId: isWriter ? 'owner' : 'target-owner',
            rpcAdmission: { context: proofAdmission, method: binding.method, callerInputAuthorization: binding.root,
              workspaceSyncSourceWriterTargetRouting: binding.routing, workspaceSyncSourceExecution: binding.packet } } })).toBe(true);
        const admitted = current;
        if (!isWriter && binding.method === `${binding.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE}`) {
          prepareAdmissionReads += 1;
          if (withdrawAfterAdmission) current = false;
        }
        return admitted ? { status: 200, data: { v: 1, ok: true, ...(isWriter ? { destinationInstallation: {
          machineId: binding.machineId, installationId: binding.installationId,
          installationPublicKey: Buffer.from(installed.publicKey).toString('base64url') } } : {}) } }
          : { status: 403, data: { error: 'access_denied' } };
      } });
    if (!fixture.targetParent) throw new Error('Independent target runtime was not composed');
    const machineId = fixture.targetRef.machineId;
    const nativeTargetController = fixture.managedTargetChild.controller;
    if (!nativeTargetController) throw new Error('The native fixture requires its installed controller.');
    const installationId = nativeTargetController.installationId;
    const operationId = 'independent-project-target-preflight';
    const input = project.OpenProjectInputV1Schema.parse({ serverId: fixture.serverId, machineId,
      source: { kind: 'workspace', workspaceId: fixture.childRef.id, checkout: { serverId: fixture.serverId,
        workspaceId: fixture.childRef.id, machineId: fixture.childRef.machineId, rootPath: fixture.childRef.rootPath } },
      materialization: { kind: 'sync', targetPath: fixture.targetPath, workspaceAction: fixture.prepareInput.action } });
    const envelope = actionHeaders.ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'original-independent-project',
      target: { kind: 'machine', machineId }, input });
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-verified-independent-project', binding: {
      accountId: 'borrower', principalId: 'borrower', credentialId: 'independent-project-pat', grant: API_TOKEN_FULL_GRANT_V1,
      custodianAccountId: 'target-owner', serverIdentityId: fixture.serverId, machineId, installationId,
      actionId: 'projects.open', requestId: envelope.requestId, target: envelope.target,
      workspaceSyncAdmission: { relationshipId: deriveWorkspaceSyncRelationshipId(envelope.requestId!),
        sourceWorkspaceRefId: fixture.childRef.id, source: { actorAccountId: 'borrower', custodianAccountId: 'owner',
          machineId: fixture.childRef.machineId, installationId: fixture.childInstallationId, role: 'use', encryptionMode: 'plain' } },
      requestEnvelopeDigest: signing.computeExternalActionRequestEnvelopeDigestV1(envelope) } });
    const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId,
      accountServerId: fixture.serverId, sourceMachineId: fixture.childRef.machineId, sourceRootPath: fixture.childRef.rootPath,
      originalActionEnvelope: envelope, sourceContext: { callerAuthority: 'account_automation', workspaceWrites: 'allow',
        callerInputConstraints: { models: API_TOKEN_FULL_GRANT_V1.models, permissionModes: API_TOKEN_FULL_GRANT_V1.permissionModes },
        machineAdmission: { actorAccountId: 'borrower', custodianAccountId: 'owner', machineId: fixture.childRef.machineId,
          installationId: fixture.childInstallationId, role: 'use', encryptionMode: 'plain' } } });
    const method = `${machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT}`;
    const packetMethod = `${fixture.sourceRef.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN}`;
    const content = installedContent.createWorkspaceSyncTargetContent({ destination: { machineId: fixture.sourceRef.machineId,
      installationId: fixture.controller.installationId,
      installationPublicKey: Buffer.from(installedWriter.publicKey).toString('base64url') }, method: packetMethod, routing: source });
    const packetParams = await socketRpcCodec.encodeParams(content, input, { method: packetMethod, callId: 'a'.repeat(32) });
    const packet = socketSchemas.WorkspaceSyncSourceExecutionV1Schema.parse({ method: packetMethod, requestId: 'independent-source-packet',
      params: packetParams, externalActionExecution: execution.createExternalActionMachineRpcExecution({ context: {
        externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target }, effectActionId: 'projects.open',
        installationId, method: packetMethod, requestId: 'independent-source-packet', params: packetParams,
        workspaceSyncSourceRouting: source, privateKey: installed.secretKey }) });
    const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1, sourceWriter: fixture.controller, source,
      target: { v: 1, phase: 'preflight', operationId, accountServerId: fixture.serverId,
        targetMachineId: machineId, targetRootPath: fixture.targetPath } });
    // A Manage borrower keeps native placement here; a Can use borrower needs its own
    // member capture first (owner ruling 2026-11-15, handoff capture suites).
    const admission = SocketRpcMachineAdmissionContextV1Schema.parse({ actorAccountId: 'borrower', custodianAccountId: 'target-owner',
      machineId, installationId, role: 'manage', encryptionMode: 'plain' });
    binding = { root, routing, packet, admission, machineId, installationId, method };
    const rpc = new RpcHandlerManager({ scopePrefix: machineId, localMachineId: machineId, encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId, resolveCustodianAccountId: async () => 'target-owner',
        resolveInstallationId: () => installationId, verifyMachineAdmission: admitted => verifyMachineRpcAdmissionCurrent({ ...admitted,
          workspaceSyncSourceWriterTargetReceiver: { machineId, installationId, accountId: 'target-owner' },
          privateKey: installed.secretKey, daemonToken: targetCredentials.token, serverHttpBaseUrl: 'https://bind-child-home.invalid' }) }) });
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: rpc, service: fixture.targetParent.workspaceSync });
    const request = { method, params: { v: 1, operationId, serverId: fixture.serverId, machineId,
      targetPath: fixture.targetPath, destinationIntent: 'materialize_from_source_workspace' }, machineAdmission: admission,
      callerInputAuthorization: root, callerAuthority: 'account_automation' as const,
      callerInputConstraints: source.sourceContext!.callerInputConstraints,
      workspaceSyncSourceWriterTargetRouting: routing, workspaceSyncSourceExecution: packet };
    // This signed Home-response boundary is not a claim that the issuer ran.
    const response = await rpc.handleRequest(request);
    expect(response).toMatchObject({ type: 'not_required', targetWorkspace: fixture.targetRef });
    const identity = (writer: boolean) => ({ version: 1 as const, createdAt: 1,
      installationId: writer ? fixture.controller.installationId : installationId,
      publicKey: Buffer.from((writer ? installedWriter : installed).publicKey).toString('base64url'),
      privateKey: Buffer.from((writer ? installedWriter : installed).secretKey).toString('base64url') });
    const osIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(identity(true));
    onTestFinished(() => osIdentity.mockRestore());
    const writer = runWithServerHttpBaseUrl('https://bind-child-home.invalid', () =>
      new ApiMachineClient(fixture.credentials.token, { id: fixture.sourceRef.machineId, encryptionMode: 'plain',
        metadata: null, metadataVersion: 0,
        daemonState: null, daemonStateVersion: 0 }));
    Reflect.set(writer, 'socket', createApiSessionSocketStub({ connected: true, emitWithAck: async (_event, raw) => {
      if (!raw || typeof raw !== 'object' || !('method' in raw) || typeof raw.method !== 'string'
        || !('requestId' in raw) || typeof raw.requestId !== 'string' || !('params' in raw) || !('externalActionExecution' in raw)) {
        throw new Error('The installed SOURCE writer did not sign the chosen target request');
      }
      const signed = ExternalActionMachineRpcExecutionV1Schema.parse(raw.externalActionExecution);
      expect(raw.method).toBe(method);
      expect(raw).toMatchObject({ workspaceSyncSourceWriterTargetRouting: routing, workspaceSyncSourceExecution: packet });
      expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
      expect(verifyExternalActionMachineRpcRequestV1({ authorizationToken: root.token, effectActionId: 'projects.open',
        target: root.binding.target, installationId: fixture.controller.installationId, event: SOCKET_RPC_EVENTS.CALL,
        method, requestId: raw.requestId, params: raw.params, workspaceSyncSourceWriterTargetRouting: routing,
        publicKey: installedWriter.publicKey, signature: signed.machineSignature })).toBe(true);
      osIdentity.mockReturnValue(identity(false));
      try { return { ok: true, result: await rpc.handleRequest({ ...raw, method: raw.method, requestId: raw.requestId, params: raw.params,
        externalActionExecution: signed,
        machineAdmission: admission, callerInputAuthorization: root,
        callerAuthority: 'account_automation', callerInputConstraints: source.sourceContext!.callerInputConstraints }) }; }
      finally { osIdentity.mockReturnValue(identity(true)); }
    } }));
    const throughWriter = await writer.callWorkspaceSyncTargetPhase({ machineId,
      method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT, request: request.params, routing: routing.target,
      credentials: fixture.credentials, context: buildActionExecutorContextForRpc({ callerInputAuthorization: root,
        callerAuthority: 'account_automation', callerInputConstraints: source.sourceContext!.callerInputConstraints,
        machineAdmission: source.sourceContext!.machineAdmission, workspaceSyncSourceRouting: source,
        workspaceSyncSourceExecution: packet, signal: new AbortController().signal, serverId: fixture.serverId,
        verifyMachineAdmissionCurrent: async () => await verifyMachineRpcAdmissionCurrent({ context: source.sourceContext!.machineAdmission,
          method, workspaceSyncSourceWriterTargetRouting: routing, workspaceSyncSourceExecution: packet, callerInputAuthorization: root,
          workspaceSyncSourceWriterTargetReceiver: { machineId: fixture.sourceRef.machineId,
            installationId: fixture.controller.installationId, accountId: 'owner', destinationMachineId: machineId },
          privateKey: installedWriter.secretKey, daemonToken: fixture.credentials.token, serverHttpBaseUrl: 'https://bind-child-home.invalid' }) }) });
    expect(throughWriter).toMatchObject({ type: 'not_required', targetWorkspace: fixture.targetRef, physicalEndpoint: {
      machineId, installationId, installationPublicKey: Buffer.from(installed.publicKey).toString('base64url') } });
    const loan = await fixture.probeTarget();
    expect(loan).not.toHaveProperty('kind');
    if (!('kind' in loan)) await loan.release();
    expect(await rpc.handleRequest({ ...request, params: { ...request.params, targetPath: `${fixture.targetPath}-other` } }))
      .toMatchObject({ error: expect.any(String) });
    current = false;
    expect(await rpc.handleRequest(request)).toMatchObject({ error: expect.any(String) });
    await expect(stat(fixture.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    current = true;
    const prepareRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...routing,
      target: { ...routing.target, phase: 'prepare' } });
    const prepareMethod = `${machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE}`;
    binding = { ...binding, routing: prepareRouting, method: prepareMethod };
    // A SOURCE writer cannot widen the signed one-way Open into a two-way relationship at this TARGET.
    // Named as the request binding at RPC admission derives it, so only the definition differs.
    const forgedRelationshipId = deriveWorkspaceSyncRelationshipId(operationId);
    const forged = await rpc.handleRequest({ ...request, method: prepareMethod,
      workspaceSyncSourceWriterTargetRouting: prepareRouting,
      params: { v: 1, bootstrapOperationId: forgedRelationshipId,
        owner: { kind: 'relationship', relationshipId: forgedRelationshipId },
        transientRelationship: { v: 1, relationshipId: forgedRelationshipId, controllerMachineId: fixture.sourceRef.machineId,
          alphaWorkspaceRefId: fixture.sourceRef.id, betaWorkspaceRefId: fixture.targetRef.id, mode: 'keep_both_in_sync',
          contentPolicy: fixture.prepareInput.action.contentPolicy, enabled: true, createdAtMs: 1, updatedAtMs: 1 },
        targetWorkspaceRefId: fixture.targetRef.id, endpointRole: 'beta',
        policyDigest: fixture.prepareInput.action.contentPolicy.policyDigest, createIfMissing: true,
        targetBootstrap: 'materialize_from_source_workspace' } });
    expect(forged).toMatchObject({ errorCode: 'RPC_FORBIDDEN',
      failureCause: { phase: 'rpc.admission.project_input_binding' } });
    await expect(stat(fixture.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    // Home admitted that call before the binding refused it; the honest prepare is counted alone.
    prepareAdmissionReads = 0;
    current = true;
    const prepared = await rpc.handleRequest({ ...request, method: prepareMethod,
      workspaceSyncSourceWriterTargetRouting: prepareRouting,
      params: { v: 1, bootstrapOperationId: operationId,
        owner: { kind: 'copy_once', operation: { v: 1, operationId,
          controllerMachineId: fixture.sourceRef.machineId, alphaWorkspaceRefId: fixture.sourceRef.id,
          betaWorkspaceRefId: fixture.targetRef.id, contentPolicy: fixture.prepareInput.action.contentPolicy } },
        targetWorkspaceRefId: fixture.targetRef.id, endpointRole: 'beta',
        policyDigest: fixture.prepareInput.action.contentPolicy.policyDigest, createIfMissing: true,
        targetBootstrap: 'materialize_from_source_workspace' } });
    expect(prepared).toMatchObject({ state: 'ready', targetWorkspaceRefId: fixture.targetRef.id,
      targetWorkspace: fixture.targetRef });
    expect(prepareAdmissionReads).toBe(1);
    expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
  });

  it.each([
    { title: 'prepares through the original chosen TARGET owner without reading its rows from the SOURCE writer', lostAcknowledgement: false },
    { title: 'releases cross-custodian target custody from the preflight endpoint after a completed prepare acknowledgement is lost', lostAcknowledgement: true },
  ])('$title', async ({ lostAcknowledgement }) => {
    const sourceKey = tweetnacl.sign.keyPair();
    const targetKey = tweetnacl.sign.keyPair();
    let binding: Readonly<{
      root: ReturnType<typeof ExternalActionExecutionAuthorizationV1Schema.parse>;
      routing: ReturnType<typeof WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse>;
    }> | undefined;
    let targetHomeVerified = false;
    let wrongDestination = false;
    let targetRetired = false;
    let releaseRouting: ReturnType<typeof WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse> | undefined;
    const writerCustody = { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'source-parent',
      installationId: 'parent-installation', role: 'manage' as const, encryptionMode: 'plain' as const };
    const targetCredentials = lostAcknowledgement ? { token: [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: 'target-owner' })).toString('base64url'),
      'fixture-signature',
    ].join('.'), encryption: null } : undefined;
    const targetCustodianAccountId = targetCredentials ? 'target-owner' : 'owner';
    const fixture = await composeBindChildSourcePhaseTestRuntime({ socketIo, separateTargetParent: true,
      ...(targetCredentials ? { targetCredentials } : {}),
      readAdditionalHttpPostResponse: async (url, raw) => {
        if (targetRetired && !url.endsWith('/admission/verify')) throw new Error('Cleanup reacquired retired target/native authority');
        if (url.endsWith('/v1/account/project-rows/list')) {
          const cipher = createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes: n => new Uint8Array(n) });
          // P1 owns its physical source and child namespace rows. The target's row
          // belongs to the receiving owner, never a borrower box at P1.
          return { status: 200, data: { status: 'listed', coverage: 'complete', rows:
            [fixture.sourceRef, fixture.childRef].map(value => {
              const key = { kind: 'workspace-ref' as const, serverId: value.serverId, id: value.id };
              return { key, revision: 0, content: cipher.seal({ key, value }) };
            }) } };
        }
        if (!url.endsWith('/admission/verify')) return undefined;
        const receivingMachineId = new URL(url).pathname.split('/')[3];
        if (releaseRouting && receivingMachineId === fixture.sourceRef.machineId) {
          throw new Error('Rootless cleanup must not invent a source key-discovery purpose');
        }
        if (releaseRouting && receivingMachineId === fixture.targetRef.machineId) {
          if (!raw || typeof raw !== 'object' || !('context' in raw) || !('proof' in raw) || !('method' in raw)
            || !('workspaceSyncSourceWriterTargetRouting' in raw)) throw new Error('Missing installed cleanup proof');
          expect(raw).not.toHaveProperty('callerInputAuthorization');
          expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
          expect(raw.context).toEqual(writerCustody);
          expect(raw.workspaceSyncSourceWriterTargetRouting).toEqual(releaseRouting);
          expect(raw.method).toBe(`target-parent:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE}`);
          expect(releaseRouting.sourceWriter).toEqual(fixture.controller);
          expect(verifyMachineInstallationProof({ publicKey: targetKey.publicKey,
            proof: MachineInstallationProofV1Schema.parse(raw.proof), payload: { version: 1, machineId: receivingMachineId,
              installationId: 'target-parent-installation', accountId: targetCustodianAccountId,
              rpcAdmission: { context: writerCustody, method: String(raw.method),
                workspaceSyncSourceWriterTargetRouting: releaseRouting } } })).toBe(true);
          return { status: 200, data: { v: 1, ok: true } };
        }
        if (receivingMachineId === fixture.sourceRef.machineId) {
          if (!binding || !raw || typeof raw !== 'object' || !('context' in raw) || !('method' in raw)
            || !('proof' in raw) || !('callerInputAuthorization' in raw)) {
            throw new Error('Missing original physical SOURCE admission proof');
          }
          expect(raw.context).toEqual(binding.routing.source.sourceContext.machineAdmission);
          expect(raw.callerInputAuthorization).toEqual(binding.root);
          expect(raw).toMatchObject({ workspaceSyncSourceWriterTargetRouting: binding.routing });
          expect(verifyMachineInstallationProof({ publicKey: sourceKey.publicKey,
            proof: MachineInstallationProofV1Schema.parse(raw.proof), payload: { version: 1,
              ...fixture.controller, accountId: 'owner', rpcAdmission: { context: binding.routing.source.sourceContext.machineAdmission,
                method: String(raw.method), callerInputAuthorization: binding.root,
                workspaceSyncSourceWriterTargetRouting: binding.routing } } })).toBe(true);
          return { status: 200, data: { v: 1, ok: true, destinationInstallation: {
            machineId: wrongDestination ? 'another-target-machine' : 'target-parent', installationId: 'target-parent-installation',
            installationPublicKey: Buffer.from(targetKey.publicKey).toString('base64url') } } };
        }
        if (!binding || !raw || typeof raw !== 'object' || !('context' in raw) || !('method' in raw)
          || !('proof' in raw) || !('callerInputAuthorization' in raw) || !('workspaceSyncSourceWriterTargetRouting' in raw)) {
          throw new Error('Missing original SOURCE target proof');
        }
        expect(receivingMachineId).toBe('target-parent');
        expect(ExternalActionExecutionAuthorizationV1Schema.parse(raw.callerInputAuthorization)).toEqual(binding.root);
        expect(WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(raw.workspaceSyncSourceWriterTargetRouting)).toEqual(binding.routing);
        expect(SocketRpcMachineAdmissionContextV1Schema.parse(raw.context)).toEqual(admission);
        expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
        const targetMethod = binding.routing.target.phase === 'prepare'
          ? RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE
          : RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT;
        expect(raw.method).toBe(`target-parent:${targetMethod}`);
        expect(verifyMachineInstallationProof({ publicKey: targetKey.publicKey,
          proof: MachineInstallationProofV1Schema.parse(raw.proof), payload: {
            version: 1, machineId: receivingMachineId, installationId: 'target-parent-installation', accountId: targetCustodianAccountId,
            rpcAdmission: { context: admission, method: String(raw.method),
              callerInputAuthorization: binding.root, workspaceSyncSourceWriterTargetRouting: binding.routing },
          } })).toBe(true);
        targetHomeVerified = true;
        return { status: 200, data: { v: 1, ok: true } };
      } });
    if (!fixture.targetParent) throw new Error('The chosen target Production owner was not composed');
    const operationId = 'chosen-target-original-source-preflight';
    const sourceAdmission = { actorAccountId: 'borrower', custodianAccountId: 'owner', machineId: fixture.childRef.machineId,
      installationId: fixture.childInstallationId, role: 'use' as const, encryptionMode: 'plain' as const };
    // A Manage borrower keeps native placement on the chosen target (owner ruling 2026-11-15).
    const admission = { ...sourceAdmission, custodianAccountId: targetCustodianAccountId, role: 'manage' as const,
      machineId: fixture.targetRef.machineId, installationId: 'target-parent-installation' };
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'original-source-chosen-target-preflight', binding: {
      accountId: 'borrower', principalId: 'borrower', credentialId: 'source-pat', grant: API_TOKEN_FULL_GRANT_V1,
      custodianAccountId: 'owner', serverIdentityId: fixture.serverId, machineId: sourceAdmission.machineId,
      installationId: sourceAdmission.installationId, actionId: 'session.handoff', requestId: operationId,
      requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: sourceAdmission.machineId },
      handoffAdmission: { sessionId: 'source-session', sourceMachineId: sourceAdmission.machineId,
        sourceInstallationId: sourceAdmission.installationId, targetMachineId: admission.machineId,
        targetInstallationId: admission.installationId },
    } });
    const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId, accountServerId: fixture.serverId,
      sourceMachineId: sourceAdmission.machineId, sourceRootPath: fixture.childRef.rootPath, sourceSessionId: 'source-session',
      sourceContext: { machineAdmission: sourceAdmission, callerAuthority: 'account_automation',
        callerInputConstraints: { models: null, permissionModes: null }, workspaceWrites: 'allow' } });
    const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1, source, sourceWriter: fixture.controller,
      target: { v: 1, phase: 'preflight', operationId, accountServerId: fixture.serverId,
        targetMachineId: admission.machineId, targetRootPath: fixture.targetRef.rootPath } });
    binding = { root, routing };
    const identity = { version: 1 as const, createdAt: 1, installationId: admission.installationId,
      publicKey: Buffer.from(targetKey.publicKey).toString('base64url'),
      privateKey: Buffer.from(targetKey.secretKey).toString('base64url') };
    const osIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(identity);
    const prepareDiagnostics: unknown[] = [];
    const chosen = new RpcHandlerManager({
      scopePrefix: admission.machineId, localMachineId: admission.machineId, encryptionMode: 'plain',
      logger: (message, data) => {
        if (message === '[RPC] Request completed' && data && typeof data === 'object'
          && 'method' in data && data.method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE) {
          prepareDiagnostics.push(data);
        }
      },
      authorizeRequest: request => authorizeMachineRpcRequest(request, {
        machineId: admission.machineId, resolveCustodianAccountId: async () => targetCustodianAccountId,
        resolveInstallationId: () => identity.installationId,
        verifyMachineAdmission: admitted => verifyMachineRpcAdmissionCurrent({ ...admitted,
          workspaceSyncSourceWriterTargetReceiver: { machineId: admission.machineId,
            installationId: identity.installationId, accountId: targetCustodianAccountId },
          privateKey: targetKey.secretKey, daemonToken: fixture.targetCredentials.token,
          serverHttpBaseUrl: 'https://bind-child-home.invalid' }),
      }) });
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: chosen, service: fixture.targetParent.workspaceSync });
    try {
      await runWithServerHttpBaseUrl('https://bind-child-home.invalid', () => readProjectAccountRows({
        credentials: fixture.credentials, serverId: fixture.serverId, publication: 'installed' }));
      expect(getActiveProjectAccountRowsSnapshot()?.workspaceRefs).toEqual([fixture.sourceRef, fixture.childRef]);
      const prepareRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...routing,
        target: { ...routing.target, phase: 'prepare' } });
      const sourceIdentity = { version: 1 as const, createdAt: 1, installationId: fixture.controller.installationId,
        publicKey: Buffer.from(sourceKey.publicKey).toString('base64url'), privateKey: Buffer.from(sourceKey.secretKey).toString('base64url') };
      const sourceClient = new ApiMachineClient(fixture.credentials.token, { id: fixture.sourceRef.machineId, encryptionMode: 'plain',
        metadata: null, metadataVersion: 0,
        daemonState: null, daemonStateVersion: 0 });
      let prepareReachedChosenOwner = false;
      let completedTargetPreparation = false;
      const workAbort = new AbortController();
      Reflect.set(sourceClient, 'socket', createApiSessionSocketStub({ connected: true, emitWithAck: async (_event, raw) => {
        if (targetRetired) {
          if (!releaseRouting || !raw || typeof raw !== 'object' || !('method' in raw) || typeof raw.method !== 'string' || !('requestId' in raw)
            || typeof raw.requestId !== 'string' || !('params' in raw)) throw new Error('Missing retained cleanup request');
          expect(raw.method).toBe(`target-parent:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE}`);
          expect(raw).toMatchObject({ workspaceSyncSourceWriterTargetRouting: releaseRouting });
          expect(raw).not.toHaveProperty('externalActionExecution');
          expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
          osIdentity.mockReturnValue(identity);
          try { return { ok: true, result: await chosen.handleRequest({ ...raw, method: raw.method, requestId: raw.requestId, params: raw.params,
            machineAdmission: writerCustody, callerAuthority: 'present_user' }) }; }
          finally { osIdentity.mockReturnValue(sourceIdentity); }
        }
        if (!raw || typeof raw !== 'object' || !('method' in raw) || typeof raw.method !== 'string' || !('params' in raw)
          || !('requestId' in raw) || typeof raw.requestId !== 'string' || !('externalActionExecution' in raw)) {
          throw new Error('The actual SOURCE writer did not send the chosen TARGET purpose');
        }
        if (!binding) throw new Error('The original target operation was not retained');
        const currentRouting = binding.routing;
        const currentMethod = currentRouting.target.phase === 'prepare' ? RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE
          : RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT;
        expect(raw.method).toBe(`${admission.machineId}:${currentMethod}`);
        expect(raw).toMatchObject({ workspaceSyncSourceWriterTargetRouting: currentRouting });
        const signed = ExternalActionMachineRpcExecutionV1Schema.parse(raw.externalActionExecution);
        expect(signed).toMatchObject({ authorization: root, installationId: fixture.controller.installationId });
        expect(verifyExternalActionMachineRpcRequestV1({ authorizationToken: root.token, effectActionId: signed.effectActionId,
          target: signed.target, installationId: signed.installationId, event: SOCKET_RPC_EVENTS.CALL,
          method: raw.method, requestId: raw.requestId, params: raw.params, workspaceSyncSourceWriterTargetRouting: currentRouting,
          publicKey: sourceKey.publicKey, signature: signed.machineSignature })).toBe(true);
        prepareReachedChosenOwner ||= currentRouting.target.phase === 'prepare';
        osIdentity.mockReturnValue(identity);
        try {
          // The receiver completes on its own RPC lifetime, never the sender's signal.
          const result = await chosen.handleRequest({ ...raw, method: raw.method, requestId: raw.requestId, params: raw.params, machineAdmission: admission,
            externalActionExecution: signed,
            callerInputAuthorization: root, callerAuthority: 'account_automation', callerInputConstraints: source.sourceContext!.callerInputConstraints });
          if (lostAcknowledgement && currentRouting.target.phase === 'prepare') {
            // The real Manager returns the installed-key encrypted response;
            // only P1's per-call reply key could open it. Custody and the actual
            // prepared root establish completion without bypassing that codec.
            expect(typeof result).toBe('string');
            expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
            expect(await readdir(fixture.targetPath)).toEqual([]);
            completedTargetPreparation = true;
            targetRetired = true;
            workAbort.abort();
            // The completed receiver has no live handler for the later CANCEL.
            return await new Promise<never>(() => {});
          }
          return { ok: true, result };
        } finally { osIdentity.mockReturnValue(sourceIdentity); }
      } }));
      const sourceAuthority = createWorkspaceSyncTargetAuthority({ localServerId: fixture.serverId, localMachineId: fixture.sourceRef.machineId,
        callMachineRpc: async () => { throw new Error('Original target preparation must not borrow a physical parent Account transport'); },
        callWorkspaceTargetPhase: async (descriptor, context) => await sourceClient.callWorkspaceSyncTargetPhase({ ...descriptor,
          credentials: fixture.credentials, context: buildActionExecutorContextForRpc({ ...context, serverId: fixture.serverId }) }),
        bootstrap: { materializationDirectory: join(fixture.sourcePath, 'target-materialization'),
          rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory: join(fixture.sourcePath, 'target-custody') }) } });
      onTestFinished(async () => { await sourceAuthority.releaseAllRetainedBootstraps(); withdrawActiveProjectAccountRowsSnapshot(); });
      const sourceContext: RpcHandlerContext = { signal: new AbortController().signal,
        machineAdmission: sourceAdmission, callerAuthority: source.sourceContext!.callerAuthority,
        callerInputAuthorization: root, callerInputConstraints: source.sourceContext!.callerInputConstraints,
        workspaceSyncSourceRouting: source,
        // The call that started this handoff was admitted at its own ingress; Home still decides each target phase below.
        verifyMachineAdmissionCurrent: async () => true };
      osIdentity.mockReturnValue(sourceIdentity);
      const preflight = () => sourceClient.callWorkspaceSyncTargetPhase({ machineId: admission.machineId,
        method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT,
        request: { v: 1, operationId, serverId: fixture.serverId, machineId: admission.machineId,
          targetPath: fixture.targetRef.rootPath }, routing: routing.target,
        credentials: fixture.credentials, context: buildActionExecutorContextForRpc({ ...sourceContext, serverId: fixture.serverId }) });
      wrongDestination = true;
      await expect(preflight()).rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(targetHomeVerified).toBe(false);
      wrongDestination = false;
      expect(await preflight()).toEqual({ type: 'not_required' });
      expect(targetHomeVerified).toBe(true);
      expect(await readFile(join(fixture.sourcePath, 'payload.txt'), 'utf8')).toBe('before quiesce');
      const loan = await fixture.probeTarget();
      expect(loan).not.toHaveProperty('kind');
      if (!('kind' in loan)) await loan.release();
      const physicalEndpoint = { machineId: admission.machineId, installationId: identity.installationId,
        installationPublicKey: identity.publicKey };
      binding = { root, routing: prepareRouting };
      const prepareTarget = () => sourceAuthority.prepareBootstrapAtTarget({ v: 1, bootstrapOperationId: operationId,
        owner: { kind: 'copy_once', operation: { v: 1, operationId, controllerMachineId: fixture.sourceRef.machineId,
          alphaWorkspaceRefId: fixture.sourceRef.id, betaWorkspaceRefId: fixture.targetRef.id, contentPolicy } },
        targetWorkspaceRefId: fixture.targetRef.id, targetMachineId: admission.machineId,
        admittedTarget: { machineId: admission.machineId, rootPath: fixture.targetRef.rootPath },
        endpointRole: 'beta', policyDigest: contentPolicy.policyDigest, createIfMissing: true,
        targetBootstrap: 'materialize_from_source_workspace',
        ...(lostAcknowledgement ? { signal: workAbort.signal } : {}) }, sourceContext);
      const preparation = prepareTarget();
      if (lostAcknowledgement) {
        await expect(preparation).rejects.toMatchObject({ name: 'AbortError' });
        expect(completedTargetPreparation).toBe(true);
        expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
        osIdentity.mockReturnValue(sourceIdentity);
        releaseRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
          target: { ...prepareRouting.target, phase: 'release' } });
        const cleanupContext = buildActionExecutorContextForRpc({ machineAdmission: writerCustody,
          callerAuthority: 'present_user', workspaceSyncSourceWriterTargetRouting: releaseRouting,
          serverId: fixture.serverId });
        const cleanup = { machineId: physicalEndpoint.machineId,
          method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE,
          request: { v: 1 as const, bootstrapOperationId: operationId, targetWorkspaceRefId: fixture.targetRef.id, reason: 'abort' as const },
          routing: releaseRouting.target, physicalEndpoint, credentials: fixture.credentials, context: cleanupContext,
          signal: new AbortController().signal } satisfies Parameters<ApiMachineClient['callWorkspaceSyncTargetPhase']>[0]
            & Readonly<{ physicalEndpoint: typeof physicalEndpoint }>;
        for (const request of [
          { ...cleanup.request, targetWorkspaceRefId: 'another-logical-target' },
          { ...cleanup.request, bootstrapOperationId: 'another-prepared-operation' },
        ]) {
          await expect(sourceClient.callWorkspaceSyncTargetPhase({ ...cleanup, request })).rejects.toBeInstanceOf(Error);
          expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
        }
        const retainedRouting = releaseRouting;
        for (const changed of [
          { ...retainedRouting, sourceWriter: { machineId: 'third-source-writer', installationId: 'third-installation' } },
          { ...retainedRouting, source: { ...retainedRouting.source,
            sourceContext: { ...retainedRouting.source.sourceContext,
              machineAdmission: { ...retainedRouting.source.sourceContext.machineAdmission, actorAccountId: 'another-borrower' } } } },
          { ...retainedRouting, source: { ...retainedRouting.source,
            sourceContext: { ...retainedRouting.source.sourceContext, workspaceWrites: 'deny' as const } } },
          { ...retainedRouting, target: { ...retainedRouting.target, targetRootPath: '/another/target' } },
        ]) {
          releaseRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(changed);
          await expect(sourceClient.callWorkspaceSyncTargetPhase({ ...cleanup, routing: releaseRouting.target,
            context: buildActionExecutorContextForRpc({ machineAdmission: writerCustody, callerAuthority: 'present_user',
              workspaceSyncSourceWriterTargetRouting: releaseRouting, serverId: fixture.serverId }) })).rejects.toBeInstanceOf(Error);
          expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
        }
        releaseRouting = retainedRouting;
        expect(await sourceClient.callWorkspaceSyncTargetPhase(cleanup)).toEqual({ ok: true, released: true });
        expect(await sourceClient.callWorkspaceSyncTargetPhase(cleanup)).toEqual({ ok: true, released: false });
        await expect(stat(fixture.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
        const releasedLoan = await fixture.probeTarget();
        expect(releasedLoan).not.toHaveProperty('kind');
        if (!('kind' in releasedLoan)) await releasedLoan.release();
        expect(await readFile(join(fixture.sourcePath, 'payload.txt'), 'utf8')).toBe('before quiesce');
        return;
      }
      const prepared = await preparation.catch(error => {
        throw new Error(`Registered target preparation failed: ${JSON.stringify(prepareDiagnostics)}; seed failures: ${JSON.stringify(fixture.seedExportFailures)}`, { cause: error });
      });
      expect(prepared).toMatchObject({ state: 'ready', targetWorkspaceRefId: fixture.targetRef.id });
      expect(prepareReachedChosenOwner).toBe(true);
      expect(await fixture.probeTarget()).toMatchObject({ kind: 'overlap' });
      expect(getActiveProjectAccountRowsSnapshot()?.workspaceRefs).toEqual([fixture.sourceRef, fixture.childRef]);
    } finally { osIdentity.mockRestore(); }
  });

  it('refuses to prepare a container folder through the computer that hosts it, even with an admitted original SOURCE carrier', async () => {
    const installedTarget = tweetnacl.sign.keyPair();
    let proofBinding: Readonly<{
      root: ReturnType<typeof ExternalActionExecutionAuthorizationV1Schema.parse>;
      routing: ReturnType<typeof WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse>;
      admission: ReturnType<typeof SocketRpcMachineAdmissionContextV1Schema.parse>;
      machineId: string;
      installationId: string;
      method: string;
    }> | undefined;
    let independentlyVerified = false;
    let homeAdmitted = true;
    const fixture = await composeBindChildSourcePhaseTestRuntime({ socketIo, separateTargetParent: true,
      readAdditionalHttpPostResponse: async (url, raw) => {
        if (!url.endsWith('/admission/verify')) return undefined;
        if (!proofBinding || !raw || typeof raw !== 'object' || !('context' in raw)
          || !('proof' in raw) || !('callerInputAuthorization' in raw)
          || !('workspaceSyncSourceWriterTargetRouting' in raw) || !('method' in raw)) {
          throw new Error('Missing original Root target admission proof');
        }
        expect(url).toBe(`https://bind-child-home.invalid/v1/machines/${proofBinding.machineId}/admission/verify`);
        expect(SocketRpcMachineAdmissionContextV1Schema.parse(raw.context)).toEqual(proofBinding.admission);
        expect(ExternalActionExecutionAuthorizationV1Schema.parse(raw.callerInputAuthorization)).toEqual(proofBinding.root);
        expect(WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(raw.workspaceSyncSourceWriterTargetRouting)).toEqual(proofBinding.routing);
        expect(raw.method).toBe(proofBinding.method);
        expect(raw).not.toHaveProperty('workspaceSyncTargetRouting');
        expect(verifyMachineInstallationProof({ publicKey: installedTarget.publicKey,
          proof: MachineInstallationProofV1Schema.parse(raw.proof), payload: {
            version: 1, machineId: proofBinding.machineId, installationId: proofBinding.installationId,
            accountId: 'owner', rpcAdmission: { context: proofBinding.admission, method: proofBinding.method,
              callerInputAuthorization: proofBinding.root, workspaceSyncSourceWriterTargetRouting: proofBinding.routing },
          } })).toBe(true);
        independentlyVerified = true;
        return homeAdmitted ? { status: 200, data: { v: 1, ok: true } }
          : { status: 403, data: { error: 'access_denied' } };
      } });
    if (!fixture.targetParent) throw new Error('Physical target Production owner was not composed');
    const operationId = 'original-source-physical-preflight';
    const sourceAdmission = { actorAccountId: 'borrower', custodianAccountId: 'owner', machineId: fixture.childRef.machineId,
      installationId: fixture.childInstallationId, role: 'use' as const, encryptionMode: 'plain' as const };
    // A Manage borrower keeps native placement on the physical target (owner ruling 2026-11-15).
    const targetAdmission = { ...sourceAdmission, role: 'manage' as const, machineId: fixture.targetChildRef.machineId,
      installationId: fixture.targetChildInstallationId };
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-issued-original-source-preflight', binding: {
      accountId: 'borrower', principalId: 'borrower', credentialId: 'original-source-pat', grant: API_TOKEN_FULL_GRANT_V1,
      custodianAccountId: 'owner', serverIdentityId: fixture.serverId, machineId: sourceAdmission.machineId,
      installationId: sourceAdmission.installationId, actionId: 'session.handoff', requestId: operationId,
      requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: sourceAdmission.machineId },
      handoffAdmission: { sessionId: 'original-source-session', sourceMachineId: sourceAdmission.machineId,
        sourceInstallationId: sourceAdmission.installationId, targetMachineId: targetAdmission.machineId,
        targetInstallationId: targetAdmission.installationId },
    } });
    const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId,
      accountServerId: fixture.serverId, sourceMachineId: sourceAdmission.machineId,
      sourceRootPath: fixture.childRef.rootPath, sourceSessionId: 'original-source-session',
      sourceContext: { machineAdmission: sourceAdmission, callerAuthority: 'account_automation',
        callerInputConstraints: { models: null, permissionModes: null }, workspaceWrites: 'allow' } });
    const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1, sourceWriter: fixture.controller, source,
      target: { v: 1, phase: 'preflight', operationId, accountServerId: fixture.serverId,
        targetMachineId: targetAdmission.machineId, targetRootPath: fixture.targetChildRef.rootPath } });
    const nativeTargetController = fixture.managedTargetChild.controller;
    if (!nativeTargetController) throw new Error('The native fixture requires its installed controller.');
    const installationId = nativeTargetController.installationId;
    const method = `${fixture.targetRef.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT}`;
    proofBinding = { root, routing, admission: targetAdmission, machineId: fixture.targetRef.machineId, installationId, method };
    const rpc = new RpcHandlerManager({ scopePrefix: fixture.targetRef.machineId, localMachineId: fixture.targetRef.machineId,
      encryptionMode: 'plain', logger: () => {}, authorizeRequest: request => authorizeMachineRpcRequest(request, {
        machineId: fixture.targetRef.machineId, resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => installationId,
        verifyMachineAdmission: admitted => verifyMachineRpcAdmissionCurrent({ ...admitted,
          workspaceSyncSourceWriterTargetReceiver: { machineId: fixture.targetRef.machineId, installationId, accountId: 'owner' },
          privateKey: installedTarget.secretKey, daemonToken: fixture.credentials.token,
          serverHttpBaseUrl: 'https://bind-child-home.invalid' }),
      }) });
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: rpc, service: fixture.targetParent.workspaceSync });
    const params = { v: 1, operationId, serverId: fixture.serverId,
      machineId: targetAdmission.machineId, targetPath: fixture.targetChildRef.rootPath };
    const incoming = { method, params, machineAdmission: targetAdmission, callerInputAuthorization: root,
      callerAuthority: 'account_automation' as const, callerInputConstraints: source.sourceContext!.callerInputConstraints,
      workspaceSyncSourceWriterTargetRouting: routing };
    // A container folder is its own storage: its host may release earlier custody, never admit new work for it.
    const response = await rpc.handleRequest(incoming);
    expect(independentlyVerified).toBe(true);
    expect(response).toMatchObject({ errorCode: 'workspace_sync_child_unavailable' });
    await expect(stat(fixture.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(fixture.sourcePath, 'payload.txt'), 'utf8')).toBe('before quiesce');
    const loan = await fixture.probeTarget();
    expect(loan).not.toHaveProperty('kind');
    if (!('kind' in loan)) await loan.release();
    expect(await rpc.handleRequest({ ...incoming, params: { ...params, targetPath: '/unrelated/target' } }))
      .toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
    homeAdmitted = false;
    independentlyVerified = false;
    expect(await rpc.handleRequest(incoming)).toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
    expect(independentlyVerified).toBe(true);
    await expect(stat(fixture.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(fixture.sourcePath, 'payload.txt'), 'utf8')).toBe('before quiesce');
    const deniedLoan = await fixture.probeTarget();
    expect(deniedLoan).not.toHaveProperty('kind');
    if (!('kind' in deniedLoan)) await deniedLoan.release();
  });
});

const contentPolicyInput = {
  v: 1 as const,
  selection: 'all_files' as const,
  extraIgnorePatterns: [],
  extraIncludePatterns: [],
};
const contentPolicy = {
  ...contentPolicyInput,
  policyDigest: computeWorkspaceSyncPolicyDigest(contentPolicyInput),
};

describe('private requester finite target bootstrap', () => {
  it('uses current requester rows for local READY custody without replacing the daemon snapshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-private-sync-target-'));
    const sourceRoot = join(root, 'source'); const targetRoot = join(root, 'target');
    await mkdir(sourceRoot); await mkdir(targetRoot);
    const cipher = createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes: n => new Uint8Array(n) });
    const ref = (id: string, rootPath: string) => ({ id, serverId: 'server-1', machineId: 'machine-b', rootPath, createdAtMs: 1 });
    const aliceRef = ref('alice-target', targetRoot);
    const sourceRef = ref('bob-source', sourceRoot); const targetRef = ref('bob-target', targetRoot);
    const rows = (refs: readonly ReturnType<typeof ref>[]) => refs.map(value => {
      const key = { kind: 'workspace-ref' as const, serverId: value.serverId, id: value.id };
      return { key, revision: 0, content: cipher.seal({ key, value }) };
    });
    const aliceToken = `header.${Buffer.from(JSON.stringify({ sub: 'alice' })).toString('base64url')}.signature`;
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data: { mode: 'plain', updatedAt: 1 } });
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, _body, config) => {
      expect(url).toBe('https://home.test/v1/account/project-rows/list');
      const isRequester = config?.headers?.['x-requester-proof'] === 'bob';
      if (isRequester) expect(config?.headers).not.toHaveProperty('Authorization');
      else expect(config?.headers).toMatchObject({ Authorization: `Bearer ${aliceToken}` });
      return { status: 200, data: { status: 'listed', coverage: 'complete', rows: rows(isRequester ? [sourceRef, targetRef] : [aliceRef]) } };
    });
    await runWithServerHttpBaseUrl('https://home.test', () => readProjectAccountRows({ credentials: { token: aliceToken, encryption: null }, serverId: 'server-1', publication: 'installed' }));
    let current = true;
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'original-project-proof', binding: {
      accountId: 'bob', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home-identity',
      machineId: 'machine-b', custodianAccountId: 'alice', installationId: 'target-installation', actionId: 'projects.open',
      requestId: 'private-target-open', requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: 'machine-b' }, accountEncryptionMode: 'plain',
    } });
    Object.defineProperty(authorization, 'requesterAccountProjection', { value: { accountId: 'bob', serverId: 'server-1', accountEncryptionMode: 'plain',
      projectAccountRowCipher: cipher, isCurrent: async () => current, readArtifact: async () => null } });
    Object.defineProperty(authorization, 'requesterHttpProjection', { value: { accountId: 'bob', serverId: 'server-1', serverIdentityId: 'home-identity',
      serverHttpBaseUrl: 'https://home.test', accountEncryptionMode: 'plain', isCurrent: async () => current,
      createRequestHeaders: async () => current ? { 'x-requester-proof': 'bob' } : null } });
    const context: RpcHandlerContext = { signal: new AbortController().signal, callerAuthority: 'account_automation', callerInputAuthorization: authorization,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice', machineId: 'machine-b', installationId: 'target-installation',
        role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: async () => true };
    const authority = createWorkspaceSyncTargetAuthority({ localServerId: 'server-1', localMachineId: 'machine-b',
      refreshProjectSnapshot: signal => readProjectAccountRows({ authorization, effectActionId: 'projects.open', serverId: 'server-1', signal,
        selection: { kinds: ['workspace-ref', 'relationship-graph'] } }),
      callMachineRpc: async () => { throw new Error('This local READY must not use another Machine'); },
      bootstrap: { materializationDirectory: join(root, 'materialization'), rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory: join(root, 'locks') }) } });
    onTestFinished(async () => { await authority.releaseAllRetainedBootstraps(); withdrawActiveProjectAccountRowsSnapshot();
      get.mockRestore(); post.mockRestore(); await rm(root, { recursive: true, force: true }); });
    const request = { v: 1 as const, bootstrapOperationId: 'private-target-open',
      owner: { kind: 'copy_once' as const, operation: { v: 1 as const, operationId: 'private-target-open', controllerMachineId: 'machine-b',
        alphaWorkspaceRefId: sourceRef.id, betaWorkspaceRefId: targetRef.id, contentPolicy } }, targetMachineId: 'machine-b',
      targetWorkspaceRefId: targetRef.id, endpointRole: 'beta' as const, policyDigest: contentPolicy.policyDigest,
      createIfMissing: true, targetBootstrap: 'use_existing' as const };
    const prepare: (request: Parameters<typeof authority.prepareBootstrapAtTarget>[0], context?: RpcHandlerContext)
      => ReturnType<typeof authority.prepareBootstrapAtTarget> = authority.prepareBootstrapAtTarget;
    expect(await prepare(request, context)).toMatchObject({ state: 'ready', targetWorkspaceRefId: targetRef.id });
    expect(getActiveProjectAccountRowsSnapshot()?.workspaceRefs).toEqual([aliceRef]);
    current = false;
    await expect(prepare({ ...request, bootstrapOperationId: 'retired-target-open' }, context)).rejects.toMatchObject({ code: 'project_requester_authority_unavailable' });
    expect(await authority.releaseBootstrapAtTarget({ v: 1, bootstrapOperationId: request.bootstrapOperationId,
      targetMachineId: 'machine-b', targetWorkspaceRefId: targetRef.id, reason: 'copy_committed' }, context))
      .toEqual({ ok: true, released: true });
  });
});
const gitContentPolicyInput = {
  ...contentPolicyInput,
  selection: 'git_worktree' as const,
};
const gitContentPolicy = {
  ...gitContentPolicyInput,
  policyDigest: computeWorkspaceSyncPolicyDigest(gitContentPolicyInput),
};

function snapshot(
  alphaRoot: string,
  betaRoot: string,
  options: Readonly<{
    relationshipEnabled?: boolean;
    includeRelationship?: boolean;
    mode?: 'keep_synced' | 'mirror_exactly' | 'keep_both_in_sync';
    betaServerId?: string;
    betaMachineId?: string;
    extraRefs?: ReadonlyArray<{ id: string; machineId: string; rootPath: string }>;
    contentPolicy?: typeof contentPolicy | typeof gitContentPolicy;
  }> = {},
): ActiveProjectAccountRowsSnapshot {
  const relationshipEnabled = options.relationshipEnabled ?? true;
  const includeRelationship = options.includeRelationship ?? true;
  return createPlainProjectAccountRowsSnapshotFixture({
    workspaceRefs: [
        { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
        { id: 'workspace-beta', serverId: options.betaServerId ?? 'server-1', machineId: options.betaMachineId ?? 'machine-b', rootPath: betaRoot, createdAtMs: 1 },
        ...(options.extraRefs ?? []).map((ref) => ({ serverId: 'server-1', createdAtMs: 1, ...ref })),
      ],
    relationships: includeRelationship ? [{
        v: 1,
        relationshipId,
        controllerMachineId: 'machine-a',
        alphaWorkspaceRefId: 'workspace-alpha',
        betaWorkspaceRefId: 'workspace-beta',
        mode: options.mode ?? 'keep_both_in_sync',
        contentPolicy: options.contentPolicy ?? contentPolicy,
        enabled: relationshipEnabled,
        createdAtMs: 1,
        updatedAtMs: 1,
      }] : [],
    graphRevision: 1,
    organizations: [],
    rows: [],
    loadedAtMs: 1,
    scopeKey: 'account-1',
  });
}

type AuthorityHarness = Readonly<{
  authority: ReturnType<typeof createWorkspaceSyncTargetAuthority>;
  rootOwnershipManager: WorkspaceRootOwnershipManager;
  materializationDirectory: string;
  resolutionDirectory: string;
  lockDirectory: string;
  cleanup(): Promise<void>;
}>;

let harnessCounter = 0;

describe('current child storage at the Sync authority', () => {
  it.each(['same', 'requester', 'controller'] as const)('admits a container folder as its own endpoint without asking its host or borrowing the host folder\'s link (%s)', async role => {
    const foreign = role !== 'same';
    const homeId = 'srv_sync_native_home';
    const child = { id: 'child-workspace', serverId: homeId, machineId: 'child', rootPath: '/child/project', createdAtMs: 1 };
    const observation = { nativeResourceId: 'native-current', user: 'coder', workspaceFolder: child.rootPath,
      storage: { kind: 'bind' as const, hostPath: '/parent/project', childPath: child.rootPath } };
    const projection = { relation: { managedMachineId: 'managed-child', managedMachineKind: 'devcontainer' as const, parentMachineId: 'machine-a' }, observation };
    const retained: ManagedMachineV1 & { controller: NonNullable<ManagedMachineV1['controller']> } = { id: 'managed-child', homeId, custodianAccountId: 'account',
      controller: { machineId: 'machine-a', installationId: 'parent-installation' },
      launch: { provider: { pluginId: 'happier.devcontainer', localId: 'devcontainer' }, schemaVersion: 1, name: 'Child', choices: {} },
      resource: { contributionRef: { pluginId: 'happier.devcontainer', localId: 'devcontainer' }, schemaVersion: 1, value: {}, devcontainerObservation: observation },
      allocation: 'bound', creationState: 'active', enrolledMachineId: 'child', desired: 'start', desiredWhen: 'now', intentRevision: 1,
      retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
    if (foreign) {
      retained.enrollmentAccountId = 'requester';
      if (role === 'requester') retained.controllerAccess = { custodian: { accountId: 'account' },
        installationPublicKey: Buffer.from(tweetnacl.sign.keyPair().publicKey).toString('base64url') };
    }
    let childCurrent = true;
    let ownedListReads = 0;
    let ownedListRows = 0;
    socketIo.mockImplementation(() => { throw new Error('A container endpoint must not call its host Machine'); });
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      const id = url.slice(url.lastIndexOf('/') + 1);
      if (role === 'requester' && id === 'machine-a') throw new Error('Requester has no parent Machine access');
      if (role === 'controller' && id === 'child') throw new Error('Controller has no requester child Machine access');
      return { status: 200, data: { machine: { id, active: true,
        devcontainerChild: id === 'child' ? projection : null,
        installationId: id === 'machine-a' ? 'parent-installation' : `${id}-installation`,
        dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, metadataVersion: 1, daemonStateVersion: 0, daemonState: null,
        metadata: encodePlainMachineStoredContent({ host: id, platform: 'linux', homeDir: '/home/coder', username: 'coder',
          happyCliVersion: 'test', happyHomeDir: '/home/coder/.happier', ...(id === 'child' ? { devcontainerChild: projection } : {}) }) } } };
    });
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, raw) => {
      if (url.endsWith('/machines/managed/actions/get')) return { status: 200, data: opaquePresetRead(retained) };
      if (url.endsWith('/machines/managed/actions/list')) {
        ownedListReads++;
        const query = ManagedListInputV1Schema.parse(raw);
        const accountOwnedCloud: ManagedMachineV1 = { ...retained, id: 'account-cloud', controller: undefined,
          enrolledMachineId: 'cloud-machine',
          resource: { contributionRef: { pluginId: 'happier.cloud', localId: 'cloud' }, schemaVersion: 1, value: { id: 'cloud-native' } },
          launch: { provider: { pluginId: 'happier.cloud', localId: 'cloud' }, schemaVersion: 1, name: 'Cloud', choices: {} } };
        const machines = [accountOwnedCloud, retained].filter(row => !query.enrolledMachineId || row.enrolledMachineId === query.enrolledMachineId);
        ownedListRows += machines.length;
        return { status: 200, data: { machines: machines.map(opaquePresetRead) } };
      }
      throw new Error(`Unexpected boundary: ${url}`);
    });
    const initial = snapshot('/parent/project', '/peer/project');
    const current = { ...initial, workspaceRefs: initial.workspaceRefs.map(ref => ({ ...ref, serverId: homeId })) };
    const homeObservation = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url !== 'https://home.example/v1/features') throw new Error(`Unexpected Home boundary: ${url}`);
      return new Response(JSON.stringify({ features: {}, capabilities: { serverIdentity: { serverIdentityId: homeId } } }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const flushed: string[] = [];
    const input = { serverId: homeId, sourceWorkspaceRefId: child.id, targetWorkspaceRefId: 'workspace-beta',
      readCurrent: async () => ({ workspaceRefs: [...current.workspaceRefs, child], relationships: current.relationships,
        childMachines: await readWorkspaceSyncChildMachineFacts({ serverId: homeId, serverHttpBaseUrl: 'https://home.example',
          localProfileId: 'native-test-profile',
          ...(role === 'controller' ? { controllerOwnedChild: { controllerMachineId: 'machine-a',
            admission: { machineId: 'child', installationId: 'child-installation', custodianAccountId: 'requester',
              actorAccountId: 'requester', role: 'manage' as const, encryptionMode: 'plain' as const },
              verifyCurrent: async () => childCurrent } } : {}),
          credentials: { token: foreign ? `e30.${Buffer.from(JSON.stringify({ sub: role === 'controller' ? 'account' : 'requester', tokenEpoch: 1,
            provenance: { v: 1, kind: 'account', authority: 'present_user' } })).toString('base64url')}.signature`
            : `fixture.${Buffer.from(JSON.stringify({ sub: 'account' })).toString('base64url')}.signature`,
            encryption: null }, machineIds: ['child', 'machine-b'] }) }),
      flush: async (id: string) => { flushed.push(id); return { relationshipId: id, controllerMachineId: 'machine-a', state: 'watching' as const,
        alphaPath: '/parent/project', betaPath: '/peer/project', mode: 'keep_both_in_sync' as const, conflictCount: 0, lastCycleObservedAtMs: null,
        endpointStates: { alpha: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 },
          beta: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 } } }; } };
    try {
      if (role === 'requester') expect((await input.readCurrent()).childMachines[0]?.managedMachine?.controllerAccess)
        .toEqual(retained.controllerAccess);
      // The host folder keeps its own link; the container folder inside that host does not inherit it.
      await expect(prepareWorkspaceSyncBetween(input)).resolves.toEqual({ ok: false, errorCode: 'route_not_found', completed: [] });
      expect(flushed).toEqual([]);
      const ownLink = current.relationships.map(relationship => ({ ...relationship, controllerMachineId: child.machineId, alphaWorkspaceRefId: child.id }));
      await expect(prepareWorkspaceSyncBetween({ ...input, readCurrent: async () => ({ ...await input.readCurrent(), relationships: ownLink }) }))
        .resolves.toMatchObject({ ok: true, traversed: [{ relationshipId }] });
      expect(flushed).toEqual([relationshipId]);
      if (role === 'controller') {
        const previousListReads = ownedListReads;
        const previousListRows = ownedListRows;
        const previousManagedGetReads = post.mock.calls.filter(([url]) => String(url).endsWith('/machines/managed/actions/get')).length;
        await input.readCurrent();
        expect(ownedListReads - previousListReads).toBe(1); // One existing Account list for the whole endpoint batch.
        expect(ownedListRows - previousListRows).toBe(1); // Only the admitted child is projected from this Account's inventory.
        expect(post.mock.calls.filter(([url]) => String(url).endsWith('/machines/managed/actions/get')).length)
          .toBe(previousManagedGetReads); // Open the exact selected list recipient projection, never a newer GET carrier.
        childCurrent = false;
        await expect(input.readCurrent()).rejects.toMatchObject({ code: 'workspace_sync_child_unavailable' });
        childCurrent = true;
        retained.enrollmentAccountId = 'other-account';
        await expect(input.readCurrent()).rejects.toMatchObject({ code: 'workspace_sync_child_unavailable' });
        retained.enrollmentAccountId = 'requester';
        retained.controller.machineId = 'other-parent';
        await expect(input.readCurrent()).rejects.toMatchObject({ code: 'workspace_sync_child_unavailable' });
        retained.controller.machineId = 'machine-a';
      }
      expect(socketIo).not.toHaveBeenCalled();
    } finally { get.mockRestore(); post.mockRestore(); homeObservation.mockRestore(); socketIo.mockReset(); }
  });
});

describe('committed-copy retirement at the target authority', () => {
  it.each(['initial', 'rehydrate'] as const)('does not abort or relabel an interrupted ordinary materialization when Home rows claim worker creation (%s)', async phase => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'interrupted-ordinary-worker-copy-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const ordinary = snapshot(source, target, { relationshipEnabled: phase === 'rehydrate' });
    const marked = { ...ordinary.relationships[0]!, provenance: {
      kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta',
    } };
    const current: ActiveProjectAccountRowsSnapshot = { ...ordinary, relationships: [marked] };
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => current, materializeRemoteSeed: false });
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const pending = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath });
      await mkdir(target);
      await writeFile(join(target, 'pending.txt'), 'ordinary pending bytes');
      await pending.custody.bindPromotedTarget();
      const receiptBytes = await readFile(receiptPath, 'utf8');
      const request = phase === 'initial'
        ? prepareRequest({ transientRelationship: { ...marked, enabled: true } })
        : prepareRequest({ transientRelationship: undefined, targetBootstrap: undefined });
      const failure = await receiver.authority.prepareBootstrapHere(request).catch((error: unknown) => error);
      expect(await readFile(join(target, 'pending.txt'), 'utf8')).toBe('ordinary pending bytes');
      expect(await readFile(receiptPath, 'utf8')).toBe(receiptBytes);
      if (phase === 'initial') expect(failure).toMatchObject({ code: 'workspace_copy_not_worker' });
      else expect(failure).toBeInstanceOf(Error);
    } finally {
      await receiver.authority.releaseAllRetainedBootstraps();
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each(['stored', 'transient'] as const)('records original worker-copy creation only from current Home rows and retains it on recovery (%s)', async markerOrigin => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'worker-copy-creation-receipt-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const ordinary = snapshot(source, target, { relationshipEnabled: false });
    const marked = { ...ordinary.relationships[0]!, provenance: {
      kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta',
    } };
    let current: ActiveProjectAccountRowsSnapshot = { ...ordinary,
      relationships: markerOrigin === 'stored' ? [marked] : ordinary.relationships };
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => current, materializeRemoteSeed: false });
    try {
      // A missing all-files target is physically created by the actual target custodian;
      // the OS write below stands for content arriving through the subsequent Sync flush.
      const prepared = await receiver.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: { ...marked, enabled: true },
      }));
      await writeFile(join(target, 'copy.txt'), 'created copy');
      // Controller commit enables the already-staged row, without adding provenance.
      current = { ...current, relationships: current.relationships.map(relationship => ({ ...relationship, enabled: true, updatedAtMs: 2 })) };
      await receiver.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: prepared.bootstrapOperationId,
        targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const receiptBytes = await readFile(receiptPath, 'utf8');
      const committed = await inspectCommittedWorkspaceTargetMaterialization({ targetPath: target, receiptPath });
      if (markerOrigin === 'stored') {
        expect(committed).toMatchObject({ workerCopyCreation: { serverId: 'server-1', relationshipId,
          sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta' } });
      } else {
        expect(committed).not.toHaveProperty('workerCopyCreation');
      }
      // Committed custody has no rollback closure to rehydrate, and recovery never enriches it.
      await expect(rehydrateWorkspaceTargetMaterializationFromReceiptPath({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath })).resolves.toBeNull();
      expect(await readFile(receiptPath, 'utf8')).toBe(receiptBytes);
      expect(await readFile(join(target, 'copy.txt'), 'utf8')).toBe('created copy');
    } finally {
      await receiver.authority.releaseAllRetainedBootstraps();
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refuses an ordinary committed copy after graph deletion despite a caller-forged worker marker', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'forged-worker-copy-removal-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const originalGraph = snapshot(source, target);
    const expectedRelationship = { ...originalGraph.relationships[0]!, provenance: {
      kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta',
    } };
    const authorize = productionWorkspaceSync.createWorkspaceCommittedCopyRemovalAuthorizer({ serverId: 'server-1' });
    const receiver = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(source, target, { includeRelationship: false }),
      assertCommittedCopyRemovalAuthorized: authorize,
    });
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath });
      await mkdir(target);
      await writeFile(join(target, 'ordinary.txt'), 'ordinary committed copy');
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const receiptBytes = await readFile(receiptPath, 'utf8');
      const actionInput = { workspace: { serverId: 'server-1', refId: 'workspace-alpha' }, machineId: 'machine-a', expectedRelationship,
        removeTargetCopy: { workspaceRefId: 'workspace-beta', rootFingerprint: await computeWorkspaceSyncRootFingerprint(target) } };
      await expect(receiver.authority.removeCommittedCopyHere({ actionReceiptId: 'executing-forged-review', actionInput }))
        .rejects.toMatchObject({ code: 'workspace_copy_not_worker' });
      expect(await readFile(join(target, 'ordinary.txt'), 'utf8')).toBe('ordinary committed copy');
      expect(await readFile(receiptPath, 'utf8')).toBe(receiptBytes);
    } finally {
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refuses removal of the proven worker source even when that source has a committed owned-copy receipt', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'worker-source-removal-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'target');
    await mkdir(target);
    const graph = snapshot(source, target);
    const expectedRelationship = { ...graph.relationships[0]!, provenance: {
      kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta',
    } };
    // The retired Home graph and approved Artifact are persistent boundaries.
    // A source can itself be another retained owned copy, without becoming this worker target.
    const receiver = createAuthorityHarness({ localMachineId: 'machine-a',
      getProjectSnapshot: () => ({ ...graph, relationships: [] }),
      assertCommittedCopyRemovalAuthorized: async () => undefined,
    });
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: source,
        backupDirectoryPrefix: '.happier-sync-backup',
        receiptPath: workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'alpha') });
      await mkdir(source);
      await writeFile(join(source, 'source.txt'), 'retained source copy');
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const request = { actionReceiptId: 'executing-retirement', actionInput: {
        workspace: { serverId: 'server-1', refId: 'workspace-alpha' }, machineId: 'machine-a', expectedRelationship,
        removeTargetCopy: { workspaceRefId: 'workspace-alpha', rootFingerprint: await computeWorkspaceSyncRootFingerprint(source) },
      } };
      await expect(receiver.authority.removeCommittedCopyHere(request)).rejects.toMatchObject({ code: 'workspace_unavailable' });
      expect(await readFile(join(source, 'source.txt'), 'utf8')).toBe('retained source copy');
    } finally {
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not treat a committed ordinary Sync receipt as worker-copy removal authority', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'ordinary-sync-removal-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    let current = snapshot(source, target);
    const expectedRelationship = current.relationships[0]!;
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => current,
      // Artifact persistence may still hold an executing receipt from before this guard.
      assertCommittedCopyRemovalAuthorized: async () => undefined,
    });
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup',
        receiptPath: workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta') });
      await mkdir(target);
      await writeFile(join(target, 'ordinary.txt'), 'ordinary Sync bytes');
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const request = { actionReceiptId: 'older-executing-retirement', actionInput: {
        workspace: { serverId: 'server-1', refId: 'workspace-beta' }, machineId: 'machine-a', expectedRelationship,
        removeTargetCopy: { workspaceRefId: 'workspace-beta', rootFingerprint: await computeWorkspaceSyncRootFingerprint(target) },
      } };
      await expect(receiver.authority.inspectCommittedCopyHere(request)).rejects.toMatchObject({ code: 'workspace_copy_not_worker' });
      current = snapshot(source, target, { includeRelationship: false });
      await expect(receiver.authority.removeCommittedCopyHere(request)).rejects.toMatchObject({ code: 'workspace_copy_not_worker' });
      expect(await readFile(join(target, 'ordinary.txt'), 'utf8')).toBe('ordinary Sync bytes');
    } finally {
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('admits a preview on one fresh Home read instead of trusting an unchanged cached relationship', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-copy-preview-rows-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const cached = snapshot(source, target);
    const changed = { ...cached, relationships: [{ ...cached.relationships[0]!, updatedAtMs: 2 }] };
    // The Home row-read boundary and the daemon's cached snapshot are deliberately
    // independent: a retired relationship must not remain readable from old cache.
    let homeAnswers: ActiveProjectAccountRowsSnapshot[] = [changed];
    let homeReads = 0;
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => cached,
      refreshProjectSnapshot: async () => { homeReads += 1; return homeAnswers.shift() ?? changed; },
    });
    const request = { kind: 'preview' as const, workspace: { serverId: 'server-1', refId: 'workspace-alpha' },
      machineId: 'machine-a', expectedRelationship: cached.relationships[0]!,
      targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta' };
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath });
      await mkdir(target);
      await writeFile(join(target, 'copy.txt'), 'owned copy');
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const receiptBytes = await readFile(receiptPath, 'utf8');
      // Changed before admission: refused before the filesystem read.
      await expect(receiver.authority.previewCommittedCopyHere(request))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      // Changed after admission: the admitted read finishes on its one Home read;
      // a later destructive request re-checks its reviewed fingerprint.
      homeAnswers = [cached, changed];
      homeReads = 0;
      await expect(receiver.authority.previewCommittedCopyHere(request))
        .resolves.toMatchObject({ ok: true, preview: { targetMachineId: 'machine-b', workspaceRefId: 'workspace-beta' } });
      expect(homeReads).toBe(1);
      expect(await readFile(receiptPath, 'utf8')).toBe(receiptBytes);
      expect(await readFile(join(target, 'copy.txt'), 'utf8')).toBe('owned copy');
    } finally {
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it.each(['owned copy', '世界🚀'.repeat(500)])('emits the registered copy-inspect contract from the real filesystem/receipt owner (payload %#)', async copyBytes => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-copy-output-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const current = snapshot(source, target);
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => current });
    const request = { kind: 'preview' as const, workspace: { serverId: 'server-1', refId: 'workspace-alpha' },
      machineId: 'machine-a', expectedRelationship: current.relationships[0]!,
      targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta' };
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath });
      await mkdir(target);
      await writeFile(join(target, '世界.txt'), copyBytes);
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const output = await receiver.authority.previewCommittedCopyAtTarget(request);
      assertActionOutputContract('projects.worker.copy.inspect', output);
      expect(output).toMatchObject({ ok: true, preview: { sizeBytes: Buffer.byteLength(copyBytes),
        targetMachineId: request.targetMachineId, workspaceRefId: request.targetWorkspaceRefId } });
      await rename(receiptPath, join(receiver.materializationDirectory, 'retained-receipt.json'));
      const unowned = await receiver.authority.previewCommittedCopyAtTarget(request);
      assertActionOutputContract('projects.worker.copy.inspect', unowned);
      expect(unowned).toEqual({ ok: false, errorCode: 'workspace_copy_not_owned' });
    } finally { await receiver.cleanup(); await rm(fixture, { recursive: true, force: true }); }
  });

  it('discovers the owned-copy review fingerprint through current personal ingress without an approval or filesystem writes', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-copy-preview-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    let current = snapshot(source, target);
    let credentialCurrent = true;
    let retireDuringRead = false;
    const homeReads = { receiver: 0, controller: 0 };
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => {
      // The Project row persistence boundary may settle after this runtime's credential retires.
      if (retireDuringRead) credentialCurrent = false;
      return current;
    }, refreshProjectSnapshot: async () => {
      homeReads.receiver += 1;
      if (retireDuringRead) credentialCurrent = false;
      return current;
    } });
    const credentials = { token: [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url'),
      'fixture-signature',
    ].join('.'), encryption: null };
    const machineAdmission = { actorAccountId: 'account-1', custodianAccountId: 'account-1', machineId: 'machine-b',
      installationId: 'target-installation', role: 'manage' as const, encryptionMode: 'plain' as const };
    let ingressCurrent = true;
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine-b', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, {
        machineId: 'machine-b', resolveCustodianAccountId: async () => 'account-1',
        resolveInstallationId: () => 'target-installation',
        // Current Home access verification is the genuine external boundary.
        verifyMachineAdmission: async () => ingressCurrent,
      }),
    });
    const service = {
      inspectCommittedCopyHere: async (request, signal, context) => {
        if (!('kind' in request)) throw new Error('Preview fixture never executes an approved removal');
        const assertCurrent = async () => await productionWorkspaceSync.assertCurrentWorkspaceCopyPreview({
          request, context, serverId: 'server-1', machineId: 'machine-b', credentials,
          isCurrent: async () => credentialCurrent,
        });
        await assertCurrent();
        return await receiver.authority.previewCommittedCopyAtTarget({ ...request, ...(signal ? { signal } : {}) });
      },
    } satisfies Pick<MachineWorkspaceSyncRpcService, 'inspectCommittedCopyHere'>;
    // Only transport and persistent rows are fixtures: manager, authorization, registration,
    // runtime guard, target resolution, receipt verification and filesystem identity are real.
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: rpc, service: service as MachineWorkspaceSyncRpcService });
    const request = { kind: 'preview' as const, workspace: { serverId: 'server-1', refId: 'workspace-alpha' },
      machineId: 'machine-a', expectedRelationship: current.relationships[0]!,
      targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta' };
    const inspect = (params: unknown = request, admission: NonNullable<RpcHandlerContext['machineAdmission']> = machineAdmission) => rpc.handleRequest({
      method: `machine-b:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_INSPECT}`, params, machineAdmission: admission,
    });
    const controller = createAuthorityHarness({ localMachineId: 'machine-a', getProjectSnapshot: () => current,
      refreshProjectSnapshot: async () => { homeReads.controller += 1; return current; },
      callMachineRpc: async ({ machineId, method, request: forwarded }) => rpc.handleRequest({
        method: `${machineId}:${method}`, params: forwarded, machineAdmission,
      }),
    });
    const controllerRpc = new RpcHandlerManager({ scopePrefix: 'machine-a', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: incoming => authorizeMachineRpcRequest(incoming, {
        machineId: 'machine-a', resolveCustodianAccountId: async () => 'account-1',
        resolveInstallationId: () => 'controller-installation', verifyMachineAdmission: async () => ingressCurrent,
      }),
    });
    const controllerService = { inspectCommittedCopyHere: async (preview, signal, context) => {
      if (!('kind' in preview)) throw new Error('Preview fixture never executes an approved removal');
      await productionWorkspaceSync.assertCurrentWorkspaceCopyPreview({ request: preview, context,
        serverId: 'server-1', machineId: 'machine-a', credentials, isCurrent: async () => credentialCurrent });
      return await controller.authority.previewCommittedCopyAtTarget({ ...preview, ...(signal ? { signal } : {}) });
    } } satisfies Pick<MachineWorkspaceSyncRpcService, 'inspectCommittedCopyHere'>;
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: controllerRpc, service: controllerService as MachineWorkspaceSyncRpcService });
    try {
      await mkdir(receiver.materializationDirectory, { recursive: true });
      const receiptPath = workspaceSyncMaterializationReceiptPath(receiver.materializationDirectory, relationshipId, 'beta');
      const materialization = await beginWorkspaceTargetMaterialization({ targetPath: target,
        backupDirectoryPrefix: '.happier-sync-backup', receiptPath });
      await mkdir(target);
      await writeFile(join(target, 'copy.txt'), 'owned copy');
      await materialization.custody.bindPromotedTarget();
      await materialization.custody.commit();
      const receiptBytes = await readFile(receiptPath, 'utf8');
      const fingerprint = await computeWorkspaceSyncRootFingerprint(target);
      await mkdir(join(target, '.cache', 'compiler'), { recursive: true });
      await writeFile(join(target, '.cache', 'compiler', 'warm.bin'), Buffer.alloc(17));
      const outside = join(fixture, 'outside');
      await mkdir(outside);
      await writeFile(join(outside, 'private.bin'), Buffer.alloc(4096));
      await symlink(outside, join(target, 'outside-directory'), process.platform === 'win32' ? 'junction' : 'dir');
      await expect(inspect()).resolves.toEqual({ ok: true, preview: {
        targetMachineId: 'machine-b', workspaceRefId: 'workspace-beta', rootFingerprint: fingerprint, sizeBytes: 27,
      } });
      // One admitted topology read per preview boundary: local preview 1, two-daemon preview 2.
      expect(homeReads).toEqual({ receiver: 1, controller: 0 });
      homeReads.receiver = 0;
      await expect(controllerRpc.handleRequest({
        method: `machine-a:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_INSPECT}`, params: request,
        machineAdmission: { ...machineAdmission, machineId: 'machine-a', installationId: 'controller-installation' },
      })).resolves.toEqual({ ok: true, preview: {
        targetMachineId: 'machine-b', workspaceRefId: 'workspace-beta', rootFingerprint: fingerprint, sizeBytes: 27,
      } });
      expect(homeReads).toEqual({ receiver: 1, controller: 1 });
      for (const malformed of [
        { ...request, expectedRelationship: undefined },
        { ...request, rootPath: target },
      ]) await expect(inspect(malformed)).resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
      await expect(inspect(request, { ...machineAdmission, installationId: 'replaced-installation' }))
        .resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
      await expect(inspect(request, { ...machineAdmission, custodianAccountId: 'foreign-account' }))
        .resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
      const refusedPreview = await inspect(request, { ...machineAdmission, actorAccountId: 'foreign-account' });
      // The RPC registrar serializes domain refusals; the Action entry owns
      // projection into an Action failure rather than the preview success DTO.
      expect(refusedPreview).toMatchObject({ errorCode: 'forbidden' });
      await expect(inspect(request, { ...machineAdmission, role: 'use' }))
        .resolves.toMatchObject({ errorCode: 'forbidden' });
      await expect(rpc.handleRequest({ method: `machine-b:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_INSPECT}`, params: request }))
        .resolves.toMatchObject({ errorCode: 'forbidden' });
      ingressCurrent = false;
      await expect(inspect()).resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
      ingressCurrent = true;
      // Retirement during an admitted read takes effect at the next request.
      retireDuringRead = true;
      await expect(inspect()).resolves.toMatchObject({ ok: true, preview: { rootFingerprint: fingerprint } });
      retireDuringRead = false;
      await expect(inspect()).resolves.toMatchObject({ errorCode: 'forbidden' });
      credentialCurrent = true;
      await expect(inspect({ ...request, workspace: { ...request.workspace, serverId: 'other-home' } }))
        .resolves.toMatchObject({ errorCode: 'forbidden' });
      await expect(inspect({ ...request, targetMachineId: 'other-machine' })).resolves.toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
      await expect(inspect({ ...request, machineId: 'other-controller' })).resolves.toMatchObject({ errorCode: 'root_mismatch' });
      await expect(inspect({ ...request, targetWorkspaceRefId: 'workspace-alpha' })).resolves.toMatchObject({ errorCode: 'root_mismatch' });
      current = { ...current, relationships: [{ ...request.expectedRelationship, updatedAtMs: 2 }] };
      await expect(inspect()).resolves.toMatchObject({ errorCode: 'bootstrap_definition_conflict' });
      current = snapshot(source, target);
      // A directory alone is not owned evidence; removing the fixture receipt must not
      // cause the read to mint another receipt or compute an unowned fingerprint.
      const retainedReceiptPath = join(receiver.materializationDirectory, 'retained-receipt.json');
      await rename(receiptPath, retainedReceiptPath);
      await expect(inspect()).resolves.toEqual({ ok: false, errorCode: 'workspace_copy_not_owned' });
      await expect(stat(receiptPath)).rejects.toMatchObject({ code: 'ENOENT' });
      await rename(retainedReceiptPath, receiptPath);
      await expect(readFile(receiptPath, 'utf8')).resolves.toBe(receiptBytes);
      await expect(readFile(join(target, 'copy.txt'), 'utf8')).resolves.toBe('owned copy');
      await rename(target, join(fixture, 'retained-copy'));
      await mkdir(target);
      await writeFile(join(target, 'user.txt'), 'replacement user root');
      await expect(inspect()).resolves.toMatchObject({ errorCode: 'workspace_target_materialization_manual_recovery' });
      await expect(readFile(join(target, 'user.txt'), 'utf8')).resolves.toBe('replacement user root');
      await expect(readFile(join(fixture, 'retained-copy', 'copy.txt'), 'utf8')).resolves.toBe('owned copy');
      await expect(readFile(receiptPath, 'utf8')).resolves.toBe(receiptBytes);
      expect(await readdir(receiver.lockDirectory).catch(() => [])).toEqual([]);
    } finally {
      await controller.cleanup();
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('routes reviewed removal to the physical target and refuses an unapproved receipt before changing bytes', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-target-authority-route-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const initialRows = snapshot(source, target, { relationshipEnabled: false });
    let current: ActiveProjectAccountRowsSnapshot = { ...initialRows, relationships: initialRows.relationships.map(relationship => ({
      ...relationship, provenance: { kind: 'worker_clean_copy', sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta' },
    })) };
    const expectedRelationship = { ...current.relationships[0]!, enabled: true };
    const admission = createProjectWorkerAdmission({ machineId: 'machine-b', admissionDrain: createDaemonAdmissionDrain(),
      readPolicy: async () => ({ status: 'ready', policy: { accepting: true, runAtMost: 1 }, source: 'default', metadataVersion: 1 }),
    });
    let finishWork!: () => void;
    const processBoundary = new Promise<void>((resolve) => { finishWork = resolve; });
    let reserved!: () => void;
    const reservation = new Promise<void>((resolve) => { reserved = resolve; });
    const work = admission.execute({ operationId: 'dependent-copy', workspaceRefId: 'workspace-beta', relationshipId,
      signal: new AbortController().signal, accept: () => {}, onReserved: reserved,
      run: async () => { await processBoundary; return { kind: 'no_launch', result: { ok: true, result: null } }; },
    });
    const receiver = createAuthorityHarness({ getProjectSnapshot: () => current,
      materializeRemoteSeed: false,
      readCommittedCopyDependencies: async (input) => admission.dependencies({ workspaceRefId: input.removeTargetCopy?.workspaceRefId }),
      assertCommittedCopyRemovalAuthorized: async (receiptId) => {
        if (receiptId !== 'approved-retirement') throw Object.assign(new Error('Not approved'), { code: 'approval_required' });
      },
    });
    const handlers = new Map<string, (request: unknown, context?: RpcHandlerContext) => Promise<unknown>>();
    const rpcHandlerManager = { registerHandler: <TRequest, TResponse>(method: string, handler: RpcHandler<TRequest, TResponse>) => {
      // Machine transport is the external boundary; every registered handler and target owner stays real.
      handlers.set(method, async (request, context) => await handler(request as TRequest, context));
    } } satisfies RpcHandlerRegistrar;
    const receiverService = {
      inspectCommittedCopyHere: async (request, signal) => {
        if ('kind' in request) throw new Error('This fixture only exercises approved removal');
        await receiver.authority.inspectCommittedCopyHere({ ...request, ...(signal ? { signal } : {}) });
        return { ok: true as const };
      },
      removeCommittedCopyHere: async (request, signal) => {
        await receiver.authority.removeCommittedCopyHere({ ...request, ...(signal ? { signal } : {}) });
        return { ok: true as const };
      },
    } satisfies Pick<MachineWorkspaceSyncRpcService, 'inspectCommittedCopyHere' | 'removeCommittedCopyHere'>;
    // This ingress fixture binds only real target adapters; unrelated controller handlers are never invoked.
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager, service: receiverService as MachineWorkspaceSyncRpcService });
    const controller = createAuthorityHarness({ localMachineId: 'machine-a', getProjectSnapshot: () => current,
      callMachineRpc: async ({ machineId, method, request, signal }) => {
        expect(machineId).toBe('machine-b');
        const handler = handlers.get(method);
        if (!handler) throw new Error('Receiver method not registered');
        return await handler(request, signal ? { signal } : undefined);
      },
    });
    try {
      const prepared = await receiver.authority.prepareBootstrapHere(prepareRequest({ transientRelationship: expectedRelationship }));
      await writeFile(join(target, 'copy.txt'), 'copy');
      current = { ...current, relationships: [expectedRelationship] };
      await receiver.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: prepared.bootstrapOperationId,
        targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' });
      const actionInput = { workspace: { serverId: 'server-1', refId: 'workspace-alpha' }, machineId: 'machine-a',
        expectedRelationship, removeTargetCopy: { workspaceRefId: 'workspace-beta', rootFingerprint: await computeWorkspaceSyncRootFingerprint(target) } };
      await reservation;
      await expect(controller.authority.inspectCommittedCopyAtTarget({ actionReceiptId: 'approved-retirement', actionInput }))
        .rejects.toMatchObject({ code: 'workspace_sync_relationship_in_use', dependencies: admission.dependencies() });
      await expect(readFile(join(target, 'copy.txt'), 'utf8')).resolves.toBe('copy');
      finishWork();
      await work;
      await controller.authority.inspectCommittedCopyAtTarget({ actionReceiptId: 'approved-retirement', actionInput });
      current = snapshot(source, target, { includeRelationship: false });
      const forgedEnvelope = { actionReceiptId: 'approved-retirement', actionInput, workspaceRefId: 'workspace-alpha' };
      await expect(receiver.authority.removeCommittedCopyHere(forgedEnvelope))
        .rejects.toMatchObject({ issues: [{ code: 'unrecognized_keys', keys: ['workspaceRefId'], path: [] }] });
      await expect(controller.authority.removeCommittedCopyAtTarget({ actionReceiptId: 'forged', actionInput })).rejects.toMatchObject({ code: 'approval_required' });
      await expect(readFile(join(target, 'copy.txt'), 'utf8')).resolves.toBe('copy');
      await controller.authority.removeCommittedCopyAtTarget({ actionReceiptId: 'approved-retirement', actionInput });
      await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(stat(source)).resolves.toBeDefined();
    } finally {
      finishWork();
      await work;
      await controller.cleanup();
      await receiver.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('requires definition termination first and then removes the exact materialized copy through root custody', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-target-authority-retirement-')));
    const source = join(fixture, 'source');
    const target = join(fixture, 'copy');
    await mkdir(source);
    const initialRows = snapshot(source, target, { relationshipEnabled: false });
    let current: ActiveProjectAccountRowsSnapshot = { ...initialRows, relationships: initialRows.relationships.map(relationship => ({
      ...relationship, provenance: { kind: 'worker_clean_copy', sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta' },
    })) };
    const expectedRelationship = { ...current.relationships[0]!, enabled: true };
    const trackedSessionDirectories = new Set([join(fixture, 'copy-neighbour')]);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current,
      readTrackedSessionDirectories: () => trackedSessionDirectories,
      materializeRemoteSeed: false,
      assertCommittedCopyRemovalAuthorized: async (receiptId) => {
        // Persisted Action-Artifact authorization is the genuine external boundary here.
        if (receiptId !== 'approved-retirement') throw Object.assign(new Error('Not approved'), { code: 'approval_required' });
      },
    });
    try {
      const prepared = await harness.authority.prepareBootstrapHere(prepareRequest({ transientRelationship: expectedRelationship }));
      await writeFile(join(target, 'copy.txt'), 'copy');
      current = { ...current, relationships: [expectedRelationship] };
      await harness.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: prepared.bootstrapOperationId,
        targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' });
      const request = { actionReceiptId: 'approved-retirement', actionInput: {
        workspace: { serverId: 'server-1', refId: 'workspace-alpha' }, machineId: 'machine-a', expectedRelationship,
        removeTargetCopy: { workspaceRefId: 'workspace-beta', rootFingerprint: await computeWorkspaceSyncRootFingerprint(target) },
      } };
      await harness.authority.inspectCommittedCopyHere(request);
      await expect(harness.authority.removeCommittedCopyHere(request)).rejects.toMatchObject({ code: 'workspace_root_in_use' });
      await expect(readFile(join(target, 'copy.txt'), 'utf8')).resolves.toBe('copy');
      const sessionDirectory = join(target, 'nested');
      await mkdir(sessionDirectory);
      trackedSessionDirectories.add(sessionDirectory);
      await expect(harness.authority.inspectCommittedCopyHere(request))
        .rejects.toMatchObject({ code: 'workspace_sync_relationship_in_use', dependencies: [] });
      current = snapshot(source, target, { includeRelationship: false });
      await expect(harness.authority.removeCommittedCopyHere(request))
        .rejects.toMatchObject({ code: 'workspace_sync_relationship_in_use', dependencies: [] });
      await expect(readFile(join(target, 'copy.txt'), 'utf8')).resolves.toBe('copy');
      trackedSessionDirectories.delete(sessionDirectory);
      await harness.authority.removeCommittedCopyHere(request);
      await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(stat(source)).resolves.toBeDefined();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
});

function ownedRootedAgent(stream = new PassThrough()) {
  return {
    stream,
    stop: vi.fn(async () => { stream.destroy(); }),
  };
}

function createAuthorityHarness(options: Readonly<{
  localMachineId?: string;
  localAccountId?: string;
  getProjectSnapshot: () => ActiveProjectAccountRowsSnapshot | null;
  refreshProjectSnapshot?: (signal?: AbortSignal, context?: RpcHandlerContext) => Promise<ActiveProjectAccountRowsSnapshot>;
  callMachineRpc?: (input: Readonly<{ machineId: string; method: string; request: unknown; signal?: AbortSignal }>) => Promise<unknown>;
  callWorkspaceTargetPhase?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['callWorkspaceTargetPhase']>;
  openRootedAgent?: (input: Readonly<{ operationId: string; role: 'alpha' | 'beta'; workspaceRefId: string; canonicalRoot: string; signal?: AbortSignal }>) => Promise<ReturnType<typeof ownedRootedAgent>>;
  materializeRemoteSeed?: false | NonNullable<NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['bootstrap']>['materializeRemoteSeed']>;
  materializeLocalSeed?: NonNullable<NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['bootstrap']>['materializeLocalSeed']>;
  writeReadyFact?: NonNullable<NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['bootstrap']>['writeReadyFact']>;
  rehydrateMaterializationFromReceiptPath?: NonNullable<NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['bootstrap']>['rehydrateMaterializationFromReceiptPath']>;
  prepareGitTarget?: NonNullable<NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['bootstrap']>['prepareGitTarget']>;
  assertConflictResolutionAuthorized?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['assertConflictResolutionAuthorized']>;
  assertTargetReplacementAuthorized?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['assertTargetReplacementAuthorized']>;
  assertCommittedCopyRemovalAuthorized?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['assertCommittedCopyRemovalAuthorized']>;
  readCommittedCopyDependencies?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['readCommittedCopyDependencies']>;
  readTrackedSessionDirectories?: () => Iterable<string>;
  discoverConflictRecovery?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['discoverConflictRecovery']>;
  recoverConflictEntry?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['recoverConflictEntry']>;
  resolveLocalResolutionEndpoint?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['resolveLocalResolutionEndpoint']>;
  requestResolutionExport?: NonNullable<Parameters<typeof createWorkspaceSyncTargetAuthority>[0]['requestResolutionExport']>;
}>): AuthorityHarness {
  const suffix = `${process.pid}-${++harnessCounter}-${Math.random().toString(36).slice(2)}`;
  const materializationDirectory = join(tmpdir(), `workspace-sync-authority-staging-${suffix}`);
  const resolutionDirectory = join(tmpdir(), `workspace-sync-authority-resolution-${suffix}`);
  const lockDirectory = join(tmpdir(), `workspace-sync-authority-locks-${suffix}`);
  const rootOwnershipManager = createWorkspaceRootOwnershipManager({ lockDirectory });
  const admission = createProjectWorkerAdmission({ machineId: options.localMachineId ?? 'machine-b', admissionDrain: createDaemonAdmissionDrain(),
    readPolicy: async () => ({ status: 'ready', policy: { accepting: true, runAtMost: null }, source: 'default', metadataVersion: 1 }),
  });
  const authority = createWorkspaceSyncTargetAuthority({
    localServerId: 'server-1',
    localMachineId: options.localMachineId ?? 'machine-b',
    ...(options.localAccountId ? { localAccountId: options.localAccountId } : {}),
    getProjectSnapshot: options.getProjectSnapshot,
    refreshProjectSnapshot: options.refreshProjectSnapshot ?? (async () => {
      const current = options.getProjectSnapshot();
      if (!current) throw new Error('Fixture Home rows are unavailable');
      return current;
    }),
    callMachineRpc: options.callMachineRpc ?? (async () => { throw new Error('unexpected machine RPC'); }),
    ...(options.callWorkspaceTargetPhase ? { callWorkspaceTargetPhase: options.callWorkspaceTargetPhase } : {}),
    assertConflictResolutionAuthorized: options.assertConflictResolutionAuthorized ?? (async () => undefined),
    assertTargetReplacementAuthorized: options.assertTargetReplacementAuthorized ?? (async () => undefined),
    ...(options.assertCommittedCopyRemovalAuthorized ? { assertCommittedCopyRemovalAuthorized: options.assertCommittedCopyRemovalAuthorized } : {}),
    readCommittedCopyDependencies: options.readCommittedCopyDependencies ?? (async (input) => admission.dependencies({ workspaceRefId: input.removeTargetCopy?.workspaceRefId })),
    ...(options.readTrackedSessionDirectories ? { readTrackedSessionDirectories: options.readTrackedSessionDirectories } : {}),
    resolutionMaterialDirectory: resolutionDirectory,
    ...(options.discoverConflictRecovery ? { discoverConflictRecovery: options.discoverConflictRecovery } : {}),
    ...(options.recoverConflictEntry ? { recoverConflictEntry: options.recoverConflictEntry } : {}),
    ...(options.resolveLocalResolutionEndpoint ? { resolveLocalResolutionEndpoint: options.resolveLocalResolutionEndpoint } : {}),
    ...(options.requestResolutionExport ? { requestResolutionExport: options.requestResolutionExport } : {}),
    ...(options.openRootedAgent ? { openRootedAgent: options.openRootedAgent } : {}),
    bootstrap: {
      materializationDirectory,
      rootOwnershipManager,
      ...(options.materializeRemoteSeed === false
        ? {}
        : {
            materializeRemoteSeed: options.materializeRemoteSeed ?? (async () => ({
              receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
              bindPromotedTarget: async () => undefined,
              commit: async () => undefined,
              abort: async () => undefined,
            })),
          }),
      ...(options.materializeLocalSeed ? { materializeLocalSeed: options.materializeLocalSeed } : {}),
      ...(options.writeReadyFact ? { writeReadyFact: options.writeReadyFact } : {}),
      ...(options.rehydrateMaterializationFromReceiptPath
        ? { rehydrateMaterializationFromReceiptPath: options.rehydrateMaterializationFromReceiptPath }
        : {}),
      ...(options.prepareGitTarget ? { prepareGitTarget: options.prepareGitTarget } : {}),
    },
  });
  return {
    authority,
    rootOwnershipManager,
    materializationDirectory,
    resolutionDirectory,
    lockDirectory,
    cleanup: async () => {
      await rm(materializationDirectory, { recursive: true, force: true });
      await rm(resolutionDirectory, { recursive: true, force: true });
      await rm(lockDirectory, { recursive: true, force: true });
    },
  };
}

function prepareRequest(overrides: Record<string, unknown> = {}) {
  return {
    v: 1 as const,
    bootstrapOperationId: relationshipId,
    owner: { kind: 'relationship' as const, relationshipId },
    transientRelationship: {
      v: 1 as const, relationshipId, controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta',
      mode: 'keep_both_in_sync' as const, contentPolicy, enabled: true,
      createdAtMs: 1, updatedAtMs: 1,
    },
    targetWorkspaceRefId: 'workspace-beta',
    endpointRole: 'beta' as const,
    policyDigest: contentPolicy.policyDigest,
    createIfMissing: true,
    targetBootstrap: 'materialize_from_source_workspace' as const,
    ...overrides,
  };
}

function copyOncePrepareRequest(overrides: Record<string, unknown> = {}) {
  return prepareRequest({
    bootstrapOperationId: 'bootstrap-op-1',
    transientRelationship: undefined,
    owner: {
      kind: 'copy_once' as const,
      operation: {
        v: 1,
        operationId: 'copy-op-1',
        controllerMachineId: 'machine-a',
        alphaWorkspaceRefId: 'workspace-alpha',
        betaWorkspaceRefId: 'workspace-beta',
        contentPolicy,
      },
    },
    targetBootstrap: 'materialize_from_source_workspace',
    ...overrides,
  });
}

it.each([{ contentOnly: true, git: false }, { contentOnly: false, git: true }, { contentOnly: false, git: false }])('retains the remote copied base and includes portable Git only for a forward copy (%j)', async ({ contentOnly, git }) => {
  const root = await mkdtemp(join(tmpdir(), 'content-only-target-base-'));
  const sourcePath = join(root, 'source'); const targetPath = join(root, 'target');
  await mkdir(sourcePath); await writeFile(join(sourcePath, 'work.bin'), Buffer.from([0, 255, 4]));
  if (git) {
    runScmExecutable(sourcePath, 'git', ['init', '-q']);
    runScmExecutable(sourcePath, 'git', ['add', 'work.bin']);
    runScmExecutable(sourcePath, 'git', ['-c', 'user.name=Happier Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Original source']);
  }
  const registration = createGitScmBackendRuntimeRegistration();
  const registry = createScmBackendRegistry([createRegisteredScmBackendAdapter({ definition: { id: 'git', kind: 'git' },
    qualifiedId: 'happier.scm.git/git', executableDefinition: registration.runtime!, registration })]);
  const policyInput = { ...gitContentPolicyInput, ...(contentOnly ? { contentOnly: true as const } : {}) };
  const policy = { ...policyInput, policyDigest: computeWorkspaceSyncPolicyDigest(policyInput) };
  const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(sourcePath, targetPath, { includeRelationship: false }),
    prepareGitTarget: input => prepareWorkspaceSyncGitTarget(input, {
      inspectWorkspaceLocation: request => inspectWorkspaceLocationWithScmWorkspace({ ...request, registry }),
      realizeWorkspaceCheckout: request => realizeWorkspaceCheckoutWithScmWorkspace({ ...request, registry }),
    }),
    // The finite Machine transport carries the real export and blob payloads below.
    materializeRemoteSeed: async input => {
      const exported = await createWorkspaceSyncSeedExport({ operationId: input.operationId, sourcePath, activeServerDir: root,
        workspaceTransfer: { includeIgnoredMode: 'exclude', ignoredIncludeGlobs: [], ...(contentOnly ? { contentOnly: true as const } : {}) }, registry });
      return await materializeWorkspaceSyncSeedExport({ operationId: input.operationId, targetPath: input.canonicalRoot,
        materializationReceiptPath: input.materializationReceiptPath, originalTargetExists: input.originalTargetExists,
        targetFence: input.targetFence,
        requestPayload: async request => {
          const payload = request.transferId === input.operationId ? exported.payloadSource
            : await exported.onDemandScope.resolvePayloadSourceOnOpen({ transferId: request.transferId, requestBody: {} });
          try { await writeTransferPayloadSourceToFile({ source: payload, destinationPath: request.destinationPath }); }
          // The published manifest owns the export's private files until the transfer is released.
          finally { if (payload !== exported.payloadSource) await payload.dispose?.(); }
        }, materializeWorkspaceExportArtifacts: request => materializeWorkspaceExportArtifactsWithScmWorkspace({ ...request, registry }),
      }).finally(() => exported.payloadSource.dispose?.());
    },
  });
  try {
    const result = await harness.authority.prepareBootstrapHere(copyOncePrepareRequest({ policyDigest: policy.policyDigest,
      owner: { kind: 'copy_once', operation: { v: 1, operationId: 'copy-op-1', controllerMachineId: 'machine-a',
        alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta', contentPolicy: policy } } }));
    expect(result).toMatchObject({ state: 'ready', copyOnceBaseline: { entries: expect.arrayContaining([expect.objectContaining({ relativePath: 'work.bin' })]) } });
    expect(await readFile(join(targetPath, 'work.bin'))).toEqual(Buffer.from([0, 255, 4]));
    if (!git || contentOnly) await expect(stat(join(targetPath, '.git'))).rejects.toMatchObject({ code: 'ENOENT' });
    else expect(runScmExecutable(targetPath, 'git', ['rev-parse', 'HEAD'])).toBe(runScmExecutable(sourcePath, 'git', ['rev-parse', 'HEAD']));
  } finally { await harness.authority.releaseAllRetainedBootstraps(); await harness.cleanup(); await rm(root, { recursive: true, force: true }); }
});

function existingRelationshipPrepareRequest(overrides: Record<string, unknown> = {}) {
  return prepareRequest({
    bootstrapOperationId: 'existing-handoff',
    transientRelationship: undefined,
    targetBootstrap: undefined,
    ...overrides,
  });
}

async function approvedPrepareRequest(
  harness: AuthorityHarness,
  targetPath: string,
  overrides: Record<string, unknown> = {},
) {
  const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
    v: 1,
    serverId: 'server-1',
    machineId: 'machine-b',
    operationId: handoffOperationId,
    targetPath,
  });
  if (preflight.type !== 'approval_required') throw new Error('expected target replacement approval');
  return prepareRequest({
    ...approvalBinding(preflight.approval),
    ...overrides,
  });
}

function approvalBinding(approval: import('@happier-dev/protocol').HandoffTargetReplacementApprovalV1) {
  return {
    targetReplacementApproval: approval,
    targetReplacementApprovalReceiptId: 'handoff-target-approval-1',
    targetReplacementApprovalActionInput: {
      sessionId: 'session-1',
      targetMachineId: approval.machineId,
      targetPath: approval.canonicalRoot,
    },
  };
}

async function waitForCondition(predicate: () => boolean | Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error('condition was not reached in time');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('workspace sync target authority', () => {
  it('refuses a signed relationship reconnect without exact READY custody', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'ws-ready-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'preserved');
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({ targetBootstrap: undefined })))
        .rejects.toMatchObject({ code: 'target_bootstrap_required' });
      expect(await readFile(join(betaRoot, 'existing.txt'), 'utf8')).toBe('preserved');
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each(['stage', 'apply', 'discard', 'recover'] as const)('keeps cancellation local while validating the %s conflict wire request', async phase => {
    const cancellation = new AbortController();
    const actionInput = {
      controllerMachineId: 'machine-a', hubWorkspaceRefId: 'workspace-alpha', path: 'reviewed.txt',
      source: { workspaceRefId: 'workspace-alpha', expected: { kind: 'missing' as const } },
      targets: [{ workspaceRefId: 'workspace-beta', expected: { kind: 'missing' as const } }],
      relationshipIds: [relationshipId], strategy: 'use_source' as const,
    };
    const effect = {
      actionReceiptId: 'local-cancellation', actionInput, alternativeIndex: null,
      operationId: deriveWorkspaceSyncConflictOperationId({ actionReceiptId: 'local-cancellation', kind: 'selected',
        workspaceRefId: 'workspace-beta', path: 'reviewed.txt' }),
      relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta', path: 'reviewed.txt',
    };
    const request = phase === 'recover'
      ? { relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta' }
      : phase === 'stage'
        ? { ...effect, sourceRelationshipId: relationshipId, sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha',
          sourceExpected: actionInput.source.expected, targetExpected: actionInput.targets[0]!.expected }
        : effect;
    const authority = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1', localMachineId: 'machine-a', getProjectSnapshot: () => snapshot('/alpha', '/beta'),
      // Machine transport is the boundary. Schema admission and endpoint resolution remain real.
      callMachineRpc: async input => {
        expect(input.machineId).toBe('machine-b');
        expect(input.request).toEqual(request);
        expect(input.request).not.toHaveProperty('signal');
        expect(input.signal).toBe(cancellation.signal);
        input.signal?.throwIfAborted();
        return phase === 'apply' ? { status: 'installed' } : phase === 'recover' ? { status: 'settled' } : { ok: true };
      },
    });
    const invoke = () => {
      const input = { ...request, signal: cancellation.signal };
      if (phase === 'stage') return authority.stageConflictResolutionAtTarget({ ...effect,
        sourceRelationshipId: relationshipId, sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha',
        sourceExpected: actionInput.source.expected, targetExpected: actionInput.targets[0]!.expected, signal: cancellation.signal });
      if (phase === 'apply') return authority.applyStagedConflictResolutionAtTarget({ ...effect, signal: cancellation.signal });
      if (phase === 'discard') return authority.discardStagedConflictResolutionAtTarget({ ...effect, signal: cancellation.signal });
      return authority.recoverConflictResolutionAtTarget(input);
    };
    await expect(invoke()).resolves.toEqual(phase === 'apply' ? { status: 'installed' } : phase === 'recover' ? { status: 'settled' } : undefined);
    cancellation.abort(new Error('Stopped at transport'));
    await expect(invoke()).rejects.toThrow('Stopped at transport');
  });

  it('refuses unavailable Project rows before reading or contacting a target', async () => {
    const callMachineRpc = vi.fn(async () => { throw new Error('Unexpected target RPC'); });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => null, callMachineRpc });
    try {
      await expect(harness.authority.readFileAtTarget({
        relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta',
        path: 'file.txt', maxBytes: 10,
      })).rejects.toMatchObject({ code: 'project_account_rows_unavailable' });
      expect(callMachineRpc).not.toHaveBeenCalled();
    } finally {
      await harness.cleanup();
    }
  });

  it('stages an approved alternative from its original path and discards the exact aside effect', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-aside-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(alphaRoot, 'reviewed.txt'), 'old-hub');
    await writeFile(join(betaRoot, 'reviewed.txt'), 'new-beta');
    const original = { kind: 'file' as const, digest: createHash('sha1').update('old-hub').digest('hex'), executable: false, size: 7 };
    const selected = { kind: 'file' as const, digest: createHash('sha1').update('new-beta').digest('hex'), executable: false, size: 8 };
    const asidePath = deriveWorkspaceSyncConflictAsidePaths('reviewed.txt', original)[0];
    let authority: ReturnType<typeof createWorkspaceSyncTargetAuthority>;
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' }),
      resolveLocalResolutionEndpoint: async (_relationshipId, workspaceRefId) => ({
        canonicalRoot: workspaceRefId === 'workspace-alpha' ? alphaRoot : betaRoot,
        assertCurrentAuthority: async () => undefined,
      }),
      requestResolutionExport: async (request) => {
        const exported = await authority.prepareConflictResolutionExport(request);
        return {
          requestPayload: async ({ transferId, destinationPath }) => {
            const payload = transferId === request.operationId
              ? exported.payloadSource
              : await exported.onDemandScope.resolvePayloadSourceOnOpen({ transferId, requestBody: {} });
            await writeTransferPayloadSourceToFile({ source: payload, destinationPath });
          },
          release: async () => await exported.payloadSource.dispose?.(),
        };
      },
    });
    authority = harness.authority;
    const actionInput = {
      controllerMachineId: 'machine-a', hubWorkspaceRefId: 'workspace-alpha', path: 'reviewed.txt',
      source: { workspaceRefId: 'workspace-beta', expected: selected },
      targets: [{ workspaceRefId: 'workspace-alpha', expected: original }],
      relationshipIds: [relationshipId], strategy: 'keep_both' as const,
      alternatives: [{
        source: { workspaceRefId: 'workspace-alpha', expected: original },
        destination: { workspaceRefId: 'workspace-alpha', path: asidePath, expected: { kind: 'missing' as const } },
        consequence: { propagatingToWorkspaceRefIds: ['workspace-beta'] },
      }],
    };
    const request = {
      actionReceiptId: 'approved-aside', actionInput,
      operationId: deriveWorkspaceSyncConflictOperationId({
        actionReceiptId: 'approved-aside', kind: 'alternative', workspaceRefId: 'workspace-alpha',
        path: asidePath, alternativeIndex: 0,
      }),
      alternativeIndex: 0, relationshipId, sourceRelationshipId: relationshipId,
      sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha', sourceExpected: original,
      targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-alpha', targetExpected: { kind: 'missing' as const },
      path: asidePath,
    };
    try {
      await authority.stageConflictResolutionHere(request);
      const [stagingName] = (await readdir(harness.resolutionDirectory)).filter((name) => name.startsWith('stage-'));
      expect(stagingName).toBeDefined();
      await expect(readFile(join(harness.resolutionDirectory, stagingName!, 'entry'), 'utf8')).resolves.toBe('old-hub');
      const applyRequest = {
        actionReceiptId: request.actionReceiptId, actionInput: request.actionInput,
        operationId: request.operationId, alternativeIndex: request.alternativeIndex,
        relationshipId: request.relationshipId, targetMachineId: request.targetMachineId,
        targetWorkspaceRefId: request.targetWorkspaceRefId, path: request.path,
      };
      await authority.discardStagedConflictResolutionHere(applyRequest);
      expect((await readdir(harness.resolutionDirectory)).filter((name) => name.startsWith('stage-'))).toEqual([]);
      await expect(readFile(join(alphaRoot, 'reviewed.txt'), 'utf8')).resolves.toBe('old-hub');
      await authority.releaseConflictResolutionCaptureHere({
        actionReceiptId: request.actionReceiptId, actionInput,
        operationId: request.actionReceiptId, sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha',
      });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('settles an untyped Stage failure as a typed code naming its step, without its message reaching the person', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-stage-typed-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(alphaRoot, 'reviewed.bin'), 'chosen');
    await writeFile(join(betaRoot, 'reviewed.bin'), 'original');
    const selected = { kind: 'file' as const, digest: createHash('sha1').update('chosen').digest('hex'), executable: false, size: 6 };
    const original = { kind: 'file' as const, digest: createHash('sha1').update('original').digest('hex'), executable: false, size: 8 };
    const secret = 'Bearer hpr_live_0123456789abcdefghijklmnopqrstuv';
    let failure: 'blob' | 'prepare' | 'typed' = 'blob';
    let authority: ReturnType<typeof createWorkspaceSyncTargetAuthority>;
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' }),
      resolveLocalResolutionEndpoint: async (_relationshipId, workspaceRefId) => ({
        canonicalRoot: workspaceRefId === 'workspace-alpha' ? alphaRoot : betaRoot,
        assertCurrentAuthority: async () => undefined,
      }),
      requestResolutionExport: async (request) => {
        if (failure === 'prepare') throw new TypeError(`fetch failed for ${secret}`);
        if (failure === 'typed') throw Object.assign(new Error('Source Machine is offline'), { code: 'peer_unavailable' });
        const exported = await authority.prepareConflictResolutionExport(request);
        return {
          requestPayload: async ({ transferId, destinationPath }) => {
            if (transferId !== request.operationId) throw new Error(`carrier refused ${secret}`);
            await writeTransferPayloadSourceToFile({ source: exported.payloadSource, destinationPath });
          },
          release: async () => await exported.payloadSource.dispose?.(),
        };
      },
    });
    authority = harness.authority;
    const actionInput = {
      controllerMachineId: 'machine-a', hubWorkspaceRefId: 'workspace-alpha', path: 'reviewed.bin',
      source: { workspaceRefId: 'workspace-alpha', expected: selected },
      targets: [{ workspaceRefId: 'workspace-beta', expected: original }],
      relationshipIds: [relationshipId], strategy: 'use_source' as const,
    };
    const actionReceiptId = 'approved-stage-typed';
    const request = {
      actionReceiptId, actionInput,
      operationId: deriveWorkspaceSyncConflictOperationId({ actionReceiptId, kind: 'selected', workspaceRefId: 'workspace-beta', path: 'reviewed.bin' }),
      alternativeIndex: null, relationshipId, sourceRelationshipId: relationshipId,
      sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha', sourceExpected: selected,
      targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-beta', targetExpected: original,
      path: 'reviewed.bin',
    };
    const stageAcrossRpc = async () => {
      const error = await authority.stageConflictResolutionHere(request).then(() => null, (thrown: unknown) => thrown);
      return { error, projected: projectWorkspaceSyncRpcError(error, RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_CONFLICT_STAGE) };
    };
    try {
      const blob = await stageAcrossRpc();
      expect(blob.error).toMatchObject({ code: 'conflict_stage_blob_failed',
        failureCause: { phase: 'workspace_sync.target.conflict_stage.blob', errorCode: 'conflict_stage_blob_failed' } });
      expect(readRpcErrorCode(blob.projected)).toBe('conflict_stage_blob_failed');
      expect(JSON.stringify({ message: (blob.projected as Error).message, cause: (blob.projected as { failureCause?: unknown }).failureCause }))
        .not.toContain('hpr_live_');
      expect((await readdir(harness.resolutionDirectory)).filter((name) => name.startsWith('stage-'))).toEqual([]);

      failure = 'prepare';
      const prepare = await stageAcrossRpc();
      expect(readRpcErrorCode(prepare.projected)).toBe('conflict_stage_prepare_failed');
      expect((prepare.projected as Error).message).not.toContain('hpr_live_');

      failure = 'typed';
      const typed = await stageAcrossRpc();
      expect(typed.error).toMatchObject({ code: 'peer_unavailable', message: 'Source Machine is offline' });
      expect(readRpcErrorCode(typed.projected)).toBe('peer_unavailable');
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('removes an orphaned successful stage on fresh authority initialization without touching roots or native recovery material', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-stage-restart-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(alphaRoot, 'reviewed.bin'), 'chosen');
    await writeFile(join(betaRoot, 'reviewed.bin'), 'original');
    const selected = { kind: 'file' as const, digest: createHash('sha1').update('chosen').digest('hex'), executable: false, size: 6 };
    const original = { kind: 'file' as const, digest: createHash('sha1').update('original').digest('hex'), executable: false, size: 8 };
    let authority: ReturnType<typeof createWorkspaceSyncTargetAuthority>;
    const getProjectSnapshot = () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' });
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a', getProjectSnapshot,
      resolveLocalResolutionEndpoint: async (_relationshipId, workspaceRefId) => ({
        canonicalRoot: workspaceRefId === 'workspace-alpha' ? alphaRoot : betaRoot,
        assertCurrentAuthority: async () => undefined,
      }),
      requestResolutionExport: async (request) => {
        const exported = await authority.prepareConflictResolutionExport(request);
        return {
          requestPayload: async ({ transferId, destinationPath }) => {
            const payload = transferId === request.operationId
              ? exported.payloadSource
              : await exported.onDemandScope.resolvePayloadSourceOnOpen({ transferId, requestBody: {} });
            await writeTransferPayloadSourceToFile({ source: payload, destinationPath });
          },
          release: async () => await exported.payloadSource.dispose?.(),
        };
      },
    });
    authority = harness.authority;
    const actionInput = {
      controllerMachineId: 'machine-a', hubWorkspaceRefId: 'workspace-alpha', path: 'reviewed.bin',
      source: { workspaceRefId: 'workspace-alpha', expected: selected },
      targets: [{ workspaceRefId: 'workspace-beta', expected: original }],
      relationshipIds: [relationshipId], strategy: 'use_source' as const,
    };
    const actionReceiptId = 'approved-stage-restart';
    const request = {
      actionReceiptId, actionInput,
      operationId: deriveWorkspaceSyncConflictOperationId({ actionReceiptId, kind: 'selected', workspaceRefId: 'workspace-beta', path: 'reviewed.bin' }),
      alternativeIndex: null, relationshipId, sourceRelationshipId: relationshipId,
      sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha', sourceExpected: selected,
      targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-beta', targetExpected: original,
      path: 'reviewed.bin',
    };
    try {
      await authority.stageConflictResolutionHere(request);
      const stagedBefore = (await readdir(harness.resolutionDirectory)).filter((name) => name.startsWith('stage-'));
      expect(stagedBefore).toHaveLength(1);
      await expect(readFile(join(harness.resolutionDirectory, stagedBefore[0]!, 'entry'), 'utf8')).resolves.toBe('chosen');
      await writeFile(join(harness.resolutionDirectory, 'workspace-recovery-sentinel.json'), 'record');
      await writeFile(join(harness.resolutionDirectory, 'stage-regular-file'), 'unowned file');
      await mkdir(join(harness.resolutionDirectory, 'native-candidate-sentinel'));
      await writeFile(join(harness.resolutionDirectory, 'native-candidate-sentinel', 'entry'), 'candidate');
      // The old daemon has ended; its process-local staged map cannot be adopted.
      await authority.releaseAllRetainedBootstraps();
      const fresh = createWorkspaceSyncTargetAuthority({
        localServerId: 'server-1', localMachineId: 'machine-a', getProjectSnapshot,
        callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
        resolutionMaterialDirectory: harness.resolutionDirectory,
        discoverConflictRecovery: async () => [],
      });
      await expect(fresh.recoverConflictResolutionHere({
        relationshipId, targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-beta',
      })).resolves.toEqual({ status: 'settled' });
      const remaining = await readdir(harness.resolutionDirectory);
      expect(remaining.some((name) => name.startsWith('stage-') && name !== 'stage-regular-file')).toBe(false);
      expect(remaining.some((name) => name.startsWith('capture-'))).toBe(false);
      await expect(readFile(join(harness.resolutionDirectory, 'workspace-recovery-sentinel.json'), 'utf8')).resolves.toBe('record');
      await expect(readFile(join(harness.resolutionDirectory, 'stage-regular-file'), 'utf8')).resolves.toBe('unowned file');
      await expect(readFile(join(harness.resolutionDirectory, 'native-candidate-sentinel', 'entry'), 'utf8')).resolves.toBe('candidate');
      await expect(readFile(join(alphaRoot, 'reviewed.bin'), 'utf8')).resolves.toBe('chosen');
      await expect(readFile(join(betaRoot, 'reviewed.bin'), 'utf8')).resolves.toBe('original');
      await fresh.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it.runIf(process.platform === 'linux' && Boolean(process.env.HAPPIER_PROCESS_CUSTODY_LIVE_BIN))(
    'retains native recovery across orphan-stage cleanup and settles the public entry after restart',
    async () => {
      const executable = process.env.HAPPIER_PROCESS_CUSTODY_LIVE_BIN!;
      const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-native-restart-'));
      const alphaRoot = join(fixture, 'alpha');
      const betaRoot = join(fixture, 'beta');
      const recoveryDirectory = await mkdtemp(join(fixture, 'resolution-'));
      await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
      await writeFile(join(betaRoot, 'reviewed.bin'), 'original');
      const stagedDirectory = await mkdtemp(join(recoveryDirectory, 'stage-'));
      const materialPath = join(stagedDirectory, 'entry');
      await writeFile(materialPath, 'selected');
      const expectedDestination = { kind: 'file' as const, digest: createHash('sha1').update('original').digest('hex'), executable: false, size: 8 };
      const selectedExpectation = { kind: 'file' as const, digest: createHash('sha1').update('selected').digest('hex'), executable: false, size: 8 };
      const operationId = deriveWorkspaceSyncConflictOperationId({
        actionReceiptId: 'native-stage-restart', kind: 'selected', workspaceRefId: 'workspace-beta', path: 'reviewed.bin',
      });
      try {
        const outcome = await runNativeConfinedWorkspaceSyncApply({
          rootPath: betaRoot, relativePath: 'reviewed.bin', expectedDestination,
          selectedExpectation, materialPath, recoveryDirectory, operationId,
          // Prepared native handles remain valid, but candidate creation fails
          // after its recovery record is durable while this root is read-only.
          assertCurrentAuthority: async () => await chmod(betaRoot, 0o500),
        }, { resolveExecutable: () => executable });
        await chmod(betaRoot, 0o700);
        expect(outcome.status).toBe('recovery_needed');
        await expect(readFile(join(betaRoot, 'reviewed.bin'), 'utf8')).resolves.toBe('original');
        expect(await readdir(recoveryDirectory)).toContain(`workspace-recovery-${operationId}.json`);

        const fresh = createWorkspaceSyncTargetAuthority({
          localServerId: 'server-1', localMachineId: 'machine-a',
          getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' }),
          callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
          resolutionMaterialDirectory: recoveryDirectory,
          resolveLocalResolutionEndpoint: async () => ({ canonicalRoot: betaRoot, assertCurrentAuthority: async () => undefined }),
          discoverConflictRecovery: async (input) => await discoverNativeConfinedWorkspaceSyncRecovery(input, { resolveExecutable: () => executable }),
          recoverConflictEntry: async (input) => await recoverWorkspaceSyncEntryReplacementAtRoot(input, {
            runNativeConfinedRecover: async (nativeInput) => await runNativeConfinedWorkspaceSyncRecover(nativeInput, { resolveExecutable: () => executable }),
          }),
        });
        await expect(fresh.recoverConflictResolutionHere({
          relationshipId, targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-beta',
        })).resolves.toEqual({ status: 'settled' });
        await expect(fresh.recoverConflictResolutionHere({
          relationshipId, targetMachineId: 'machine-a', targetWorkspaceRefId: 'workspace-beta',
        })).resolves.toEqual({ status: 'settled' });
        expect((await readdir(recoveryDirectory)).some((name) => name.startsWith('stage-') || name.startsWith('workspace-recovery-'))).toBe(false);
        await expect(readFile(join(betaRoot, 'reviewed.bin'), 'utf8')).resolves.toBe('original');
        await fresh.releaseAllRetainedBootstraps();
      } finally {
        await chmod(betaRoot, 0o700).catch(() => undefined);
        await rm(fixture, { recursive: true, force: true });
      }
    },
  );
  it('exports one captured source for two reviewed linked destinations even after a source edit', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-capture-once-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const gammaRoot = join(fixture, 'gamma');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot), mkdir(gammaRoot)]);
    await writeFile(join(alphaRoot, 'selected.bin'), 'chosen');
    const secondRelationshipId = 'linked-gamma';
    const getProjectSnapshot = () => {
      const original = snapshot(alphaRoot, betaRoot, {
        extraRefs: [{ id: 'workspace-gamma', machineId: 'machine-c', rootPath: gammaRoot }],
      });
      return {
        ...original,
        relationships: [
          ...original.relationships,
          { ...original.relationships[0]!, relationshipId: secondRelationshipId,
            betaWorkspaceRefId: 'workspace-gamma' },
        ],
      };
    };
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a', getProjectSnapshot,
      resolveLocalResolutionEndpoint: async () => ({ canonicalRoot: alphaRoot, assertCurrentAuthority: async () => undefined }),
    });
    const selected = { kind: 'file' as const, digest: createHash('sha1').update('chosen').digest('hex'), executable: false, size: 6 };
    const actionInput = {
      controllerMachineId: 'machine-a', hubWorkspaceRefId: 'workspace-alpha', path: 'selected.bin',
      source: { workspaceRefId: 'workspace-alpha', expected: selected },
      targets: [{ workspaceRefId: 'workspace-beta', expected: { kind: 'missing' as const } },
        { workspaceRefId: 'workspace-gamma', expected: { kind: 'missing' as const } }],
      relationshipIds: [relationshipId, secondRelationshipId], strategy: 'use_source' as const,
    };
    const base = {
      actionReceiptId: 'approved-capture-once', actionInput,
      alternativeIndex: null,
      sourceRelationshipId: relationshipId, sourceMachineId: 'machine-a', sourceWorkspaceRefId: 'workspace-alpha',
      sourceExpected: selected, targetExpected: { kind: 'missing' as const }, path: 'selected.bin',
    };
    try {
      const first = await harness.authority.prepareConflictResolutionExport({
        ...base,
        operationId: deriveWorkspaceSyncConflictOperationId({ actionReceiptId: base.actionReceiptId, kind: 'selected', workspaceRefId: 'workspace-beta', path: base.path }),
        relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta',
      });
      await first.payloadSource.dispose?.();
      await writeFile(join(alphaRoot, 'selected.bin'), 'edited');
      const second = await harness.authority.prepareConflictResolutionExport({
        ...base,
        operationId: deriveWorkspaceSyncConflictOperationId({ actionReceiptId: base.actionReceiptId, kind: 'selected', workspaceRefId: 'workspace-gamma', path: base.path }),
        relationshipId: secondRelationshipId, targetMachineId: 'machine-c', targetWorkspaceRefId: 'workspace-gamma',
      });
      expect(second.payloadSource).toMatchObject({ kind: 'buffer' });
      const transferId = `${deriveWorkspaceSyncConflictOperationId({ actionReceiptId: base.actionReceiptId, kind: 'selected', workspaceRefId: 'workspace-gamma', path: base.path })}:entry-blob:${createHash('sha256').update(selected.digest).digest('hex')}`;
      const blob = await second.onDemandScope.resolvePayloadSourceOnOpen({ transferId, requestBody: {} });
      if (!blob || blob.kind !== 'file') throw new Error('expected captured file transfer');
      await expect(readFile(blob.filePath, 'utf8')).resolves.toBe('chosen');
      await second.payloadSource.dispose?.();
      await harness.authority.releaseConflictResolutionCaptureHere({
        actionReceiptId: base.actionReceiptId,
        actionInput,
        operationId: base.actionReceiptId,
        sourceMachineId: base.sourceMachineId,
        sourceWorkspaceRefId: base.sourceWorkspaceRefId,
      });
      await expect(readFile(blob.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('keeps a reviewed target blocked until its confined replacement record settles', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-recovery-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    let pending = true;
    const recoverConflictEntry = vi.fn(async () => pending
      ? { status: 'recovery_needed' as const, recoveryPath: join(fixture, 'displaced') }
      : { status: 'settled' as const });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      discoverConflictRecovery: async () => pending ? [{
        operationId: 'reviewed', rootPath: betaRoot, recoveryPath: join(fixture, 'record.json'),
      }] : [],
      recoverConflictEntry,
    });
    const request = {
      relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta',
    };
    try {
      await expect(harness.authority.recoverConflictResolutionHere(request)).resolves.toEqual({
        status: 'recovery_needed', recoveryPath: join(fixture, 'displaced'),
      });
      expect(recoverConflictEntry).toHaveBeenCalledWith(expect.objectContaining({
        rootPath: betaRoot, operationId: 'reviewed', recoveryDirectory: harness.resolutionDirectory,
      }));
      pending = false;
      await expect(harness.authority.recoverConflictResolutionHere(request)).resolves.toEqual({ status: 'settled' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('settles every retained bootstrap during shutdown and preserves failed custody for retry', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-sweep-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const gammaRoot = join(fixture, 'gamma');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot), mkdir(gammaRoot)]);
    await Promise.all([
      writeFile(join(betaRoot, 'existing.txt'), 'beta'),
      writeFile(join(gammaRoot, 'existing.txt'), 'gamma'),
    ]);
    const firstFailure = new Error('first materialization abort failed');
    const firstAbort = vi.fn()
      .mockRejectedValueOnce(firstFailure)
      .mockResolvedValueOnce(undefined);
    const secondAbort = vi.fn(async () => undefined);
    let materializationIndex = 0;
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, {
        includeRelationship: false,
        extraRefs: [{ id: 'workspace-gamma', machineId: 'machine-b', rootPath: gammaRoot }],
      }),
      materializeRemoteSeed: async () => ({
        receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
        bindPromotedTarget: async () => undefined,
        commit: async () => undefined,
        abort: materializationIndex++ === 0 ? firstAbort : secondAbort,
      }),
    });
    try {
      const betaPreflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-1', targetPath: betaRoot,
      });
      if (betaPreflight.type !== 'approval_required') throw new Error('expected beta approval');
      const gammaPreflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-2', targetPath: gammaRoot,
      });
      if (gammaPreflight.type !== 'approval_required') throw new Error('expected gamma approval');
      await harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        ...approvalBinding(betaPreflight.approval),
      }));
      await harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        bootstrapOperationId: 'bootstrap-op-2',
        owner: {
          kind: 'copy_once',
          operation: {
            v: 1,
            operationId: 'copy-op-2',
            controllerMachineId: 'machine-a',
            alphaWorkspaceRefId: 'workspace-alpha',
            betaWorkspaceRefId: 'workspace-gamma',
            contentPolicy,
          },
        },
        targetWorkspaceRefId: 'workspace-gamma',
        ...approvalBinding(gammaPreflight.approval),
      }));

      await expect(harness.authority.releaseAllRetainedBootstraps()).rejects.toBe(firstFailure);
      expect(firstAbort).toHaveBeenCalledOnce();
      expect(secondAbort).toHaveBeenCalledOnce();
      const betaOwnership = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'post-sweep-beta', canonicalRoot: await realpath(betaRoot), operation: 'handoff',
      });
      expect('kind' in betaOwnership).toBe(false);
      if (!('kind' in betaOwnership)) await betaOwnership.release();
      const gammaOwnership = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'post-sweep-gamma', canonicalRoot: await realpath(gammaRoot), operation: 'handoff',
      });
      expect('kind' in gammaOwnership).toBe(false);
      if (!('kind' in gammaOwnership)) await gammaOwnership.release();

      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      expect(firstAbort).toHaveBeenCalledTimes(2);
      expect(secondAbort).toHaveBeenCalledOnce();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('externalizes manual materialization recovery instead of retrying destructive cleanup', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-manual-recovery-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'beta');
    const recoveryError = Object.assign(new Error('manual recovery required'), {
      code: 'workspace_target_materialization_manual_recovery',
    });
    const abort = vi.fn(async () => { throw recoveryError; });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { includeRelationship: false }),
      materializeRemoteSeed: async () => ({
        receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
        bindPromotedTarget: async () => undefined,
        commit: async () => undefined,
        abort,
      }),
    });
    try {
      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-1', targetPath: betaRoot,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected approval');
      await harness.authority.prepareBootstrapHere(copyOncePrepareRequest(approvalBinding(preflight.approval)));

      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      expect(abort).toHaveBeenCalledOnce();
      const ownership = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'post-externalization', canonicalRoot: await realpath(betaRoot), operation: 'handoff',
      });
      expect('kind' in ownership).toBe(false);
      if (!('kind' in ownership)) await ownership.release();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('stamps a non-empty handoff target proof under arbitration and releases before returning', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-target-preflight-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'preserve');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
    });
    try {
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'genuinely-different-home', machineId: 'machine-b',
        operationId: 'handoff-action-1', targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'target_unavailable' });

      const result = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: 'handoff-action-1',
        targetPath: betaRoot,
      });
      expect(result).toMatchObject({
        type: 'approval_required',
        approval: {
          consequences: ['replace_nonempty_workspace_target'],
          serverId: 'server-1',
          machineId: 'machine-b',
          canonicalRoot: await realpath(betaRoot),
          operationId: 'handoff-action-1',
        },
      });
      const reacquired = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe-after-human-wait',
        canonicalRoot: await realpath(betaRoot),
        operation: 'handoff',
      });
      expect('kind' in reacquired).toBe(false);
      if (!('kind' in reacquired)) await reacquired.release();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('asks exactly once for every destructive consequence the handoff target decision carries', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-target-consequences-'));
    const alphaRoot = join(fixture, 'alpha');
    const emptyRoot = join(fixture, 'empty');
    const missingRoot = join(fixture, 'missing');
    const filledRoot = join(fixture, 'filled');
    await Promise.all([mkdir(alphaRoot), mkdir(emptyRoot), mkdir(filledRoot)]);
    await writeFile(join(filledRoot, 'existing.txt'), 'preserve');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, filledRoot),
    });
    const preflight = async (targetPath: string, activatesExactMirror: boolean) => (
      await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: 'handoff-action-1',
        targetPath,
        ...(activatesExactMirror ? { activatesExactMirror: true } : {}),
      })
    );
    try {
      // Nothing to lose and no deletion semantics: no approval at all.
      expect(await preflight(missingRoot, false)).toEqual({ type: 'not_required' });
      expect(await preflight(emptyRoot, false)).toEqual({ type: 'not_required' });

      // Exact mirroring authorizes future target-only deletion even when the
      // destination is missing or empty today.
      expect(await preflight(missingRoot, true)).toMatchObject({
        type: 'approval_required',
        approval: { consequences: ['delete_target_only_files_during_exact_mirror'] },
      });
      expect(await preflight(emptyRoot, true)).toMatchObject({
        type: 'approval_required',
        approval: {
          consequences: ['delete_target_only_files_during_exact_mirror'],
          canonicalRoot: await realpath(emptyRoot),
        },
      });

      // Both consequences apply to one destination decision, so they are bound
      // to one proof rather than two prompts.
      expect(await preflight(filledRoot, true)).toMatchObject({
        type: 'approval_required',
        approval: {
          consequences: [
            'replace_nonempty_workspace_target',
            'delete_target_only_files_during_exact_mirror',
          ],
          canonicalRoot: await realpath(filledRoot),
        },
      });
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not call attaching an existing folder a replacement, and still asks before exact mirroring it', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-target-attach-'));
    const alphaRoot = join(fixture, 'alpha');
    const filledRoot = join(fixture, 'filled');
    await Promise.all([mkdir(alphaRoot), mkdir(filledRoot)]);
    await writeFile(join(filledRoot, 'existing.txt'), 'preserve');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, filledRoot),
    });
    const preflight = async (overrides: Record<string, unknown>) => (
      await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: 'handoff-action-1',
        targetPath: filledRoot,
        ...overrides,
      })
    );
    try {
      // `use_existing` preserves what is already there, so a non-empty
      // destination is not a replacement and needs no destructive approval.
      expect(await preflight({ destinationIntent: 'use_existing' })).toEqual({ type: 'not_required' });

      // The same folder with the materializing intent still does replace it.
      expect(await preflight({ destinationIntent: 'materialize_from_source_workspace' })).toMatchObject({
        type: 'approval_required',
        approval: { consequences: ['replace_nonempty_workspace_target'] },
      });

      // Attaching is non-destructive today, but exact mirroring will delete the
      // folder's target-only files on the next reconciliation.
      expect(await preflight({ destinationIntent: 'use_existing', activatesExactMirror: true })).toMatchObject({
        type: 'approval_required',
        approval: { consequences: ['delete_target_only_files_during_exact_mirror'] },
      });
      await expect(readFile(join(filledRoot, 'existing.txt'), 'utf8')).resolves.toBe('preserve');
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('requires the exact-mirror consequence when an existing folder is attached as an exact replica', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-attach-mirror-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'preserve');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { mode: 'mirror_exactly' }),
      materializeRemoteSeed: async () => { throw new Error('must not materialize an attached folder'); },
    });
    const mirrorRelationship = {
      v: 1 as const, relationshipId, controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta',
      mode: 'mirror_exactly' as const, contentPolicy, enabled: true,
      createdAtMs: 1, updatedAtMs: 1,
    };
    try {
      // Attaching alone cannot activate an unapproved exact replica.
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: mirrorRelationship,
        targetBootstrap: 'use_existing' as const,
      }))).rejects.toMatchObject({ code: 'approval_stale' });

      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId,
        targetPath: betaRoot, activatesExactMirror: true, destinationIntent: 'use_existing',
      });
      if (preflight.type !== 'approval_required') throw new Error('expected mirror approval');
      expect(preflight.approval.consequences).toEqual(['delete_target_only_files_during_exact_mirror']);

      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: mirrorRelationship,
        targetBootstrap: 'use_existing' as const,
        ...approvalBinding(preflight.approval),
      }))).resolves.toMatchObject({ state: 'ready' });
      // The approved consequence is future deletion, not deletion now.
      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('preserve');
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('keeps destructive materialization custody until the release outcome is known', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-custody-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(alphaRoot, 'from-source.txt'), 'new');
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    let materialization: Awaited<ReturnType<typeof materializeLocalWorkspaceSyncSeed>> | null = null;
    const commit = vi.fn(async () => await materialization?.commit());
    const abort = vi.fn(async () => await materialization?.abort());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { relationshipEnabled: false }),
      materializeRemoteSeed: async ({ operationId, canonicalRoot }) => {
        materialization = await materializeLocalWorkspaceSyncSeed({
          operationId,
          activeServerDir: fixture,
          sourcePath: alphaRoot,
          targetPath: canonicalRoot,
          workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
          registry: createScmBackendRegistry([]),
        });
        return {
          receipt: materialization.receipt,
          bindPromotedTarget: async () => await materialization?.bindPromotedTarget(),
          commit,
          abort,
        };
      },
    });
    try {
      await harness.authority.prepareBootstrapHere(await approvedPrepareRequest(harness, betaRoot));
      expect(commit).not.toHaveBeenCalled();
      expect(abort).not.toHaveBeenCalled();

      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'abort',
      })).resolves.toEqual({ ok: true, released: true });
      expect(abort).toHaveBeenCalledOnce();
      expect(commit).not.toHaveBeenCalled();
      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing');
      await expect(readFile(join(betaRoot, 'from-source.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not delete rollback custody when READY publication fails', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ready-failure-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const commit = vi.fn(async () => undefined);
    const abort = vi.fn(async () => undefined);
    const readyFailure = new Error('injected READY publication failure');
    const writeReadyFact = vi.fn().mockRejectedValueOnce(readyFailure).mockResolvedValue(undefined);
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { includeRelationship: false }),
      writeReadyFact,
      materializeRemoteSeed: async () => ({
        receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
        bindPromotedTarget: async () => undefined,
        commit,
        abort,
      }),
    });
    try {
      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-1', targetPath: betaRoot,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected approval');
      await harness.authority.prepareBootstrapHere(copyOncePrepareRequest(approvalBinding(preflight.approval)));

      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: 'bootstrap-op-1',
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'copy_committed',
      })).rejects.toBe(readyFailure);
      expect(writeReadyFact).toHaveBeenCalledOnce();
      expect(commit).not.toHaveBeenCalled();
      expect(abort).not.toHaveBeenCalled();
      const overlap = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'ready-failure-probe', canonicalRoot: await realpath(betaRoot), operation: 'handoff',
      });
      expect(overlap).toMatchObject({ kind: 'overlap' });
      if (!('kind' in overlap)) await overlap.release();

      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: 'bootstrap-op-1',
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'copy_committed',
      })).resolves.toEqual({ ok: true, released: true });
      expect(writeReadyFact).toHaveBeenCalledTimes(2);
      expect(commit).toHaveBeenCalledOnce();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('keeps committed READY custody fenced and retries cleanup instead of aborting it', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ready-cleanup-retry-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const cleanupFailure = new Error('injected committed custody cleanup failure');
    const commit = vi.fn().mockRejectedValueOnce(cleanupFailure).mockResolvedValue(undefined);
    const abort = vi.fn(async () => undefined);
    const writeReadyFact = vi.fn(async () => undefined);
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { includeRelationship: false }),
      writeReadyFact,
      materializeRemoteSeed: async () => ({
        receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
        bindPromotedTarget: async () => undefined,
        commit,
        abort,
      }),
    });
    try {
      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-1', targetPath: betaRoot,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected approval');
      await harness.authority.prepareBootstrapHere(copyOncePrepareRequest(approvalBinding(preflight.approval)));

      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: 'bootstrap-op-1',
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'copy_committed',
      })).rejects.toBe(cleanupFailure);
      expect(writeReadyFact).toHaveBeenCalledOnce();
      expect(commit).toHaveBeenCalledOnce();
      expect(abort).not.toHaveBeenCalled();
      const overlap = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'ready-cleanup-failure-probe', canonicalRoot: await realpath(betaRoot), operation: 'handoff',
      });
      expect(overlap).toMatchObject({ kind: 'overlap' });
      if (!('kind' in overlap)) await overlap.release();

      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      expect(writeReadyFact).toHaveBeenCalledOnce();
      expect(commit).toHaveBeenCalledTimes(2);
      expect(abort).not.toHaveBeenCalled();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('commits destructive materialization custody while retaining the enabled relationship fence', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-custody-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const commit = vi.fn(async () => undefined);
    const abort = vi.fn(async () => undefined);
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { relationshipEnabled: true }),
      materializeRemoteSeed: async () => ({ receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null }, bindPromotedTarget: async () => undefined, commit, abort }),
    });
    try {
      await harness.authority.prepareBootstrapHere(await approvedPrepareRequest(harness, betaRoot));
      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      })).resolves.toEqual({ ok: true, released: false });
      expect(commit).toHaveBeenCalledOnce();
      expect(abort).not.toHaveBeenCalled();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });



  it('rejects a conflict preview when the retained target root object changed', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-preview-root-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await mkdir(betaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({
        createIfMissing: false,
        targetBootstrap: 'use_existing',
      }));
      await rm(betaRoot, { recursive: true, force: true });
      await mkdir(betaRoot, { recursive: true });
      await writeFile(join(betaRoot, 'secret.txt'), 'unrelated replacement bytes');

      // Disclosure must be bound to the same retained root object as deletion:
      // a replacement tree at the granted pathname is not the granted root.
      await expect(harness.authority.readFileHere({
        relationshipId,
        workspaceRefId: 'workspace-beta',
        path: 'secret.txt',
        maxBytes: 1024,
      })).rejects.toMatchObject({ code: 'root_changed' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('observes one target entry under current retained relationship custody', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-observe-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await mkdir(betaRoot, { recursive: true });
    await writeFile(join(betaRoot, 'file.txt'), 'target bytes');
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({
        createIfMissing: false,
        targetBootstrap: 'use_existing',
      }));
      await expect(harness.authority.observeEntryHere({
        relationshipId, workspaceRefId: 'workspace-beta', path: 'file.txt',
      })).resolves.toEqual({
        kind: 'file', digest: createHash('sha1').update('target bytes').digest('hex'),
        executable: false, size: 12,
      });
      await expect(harness.authority.observeEntryHere({
        relationshipId, workspaceRefId: 'workspace-other', path: 'file.txt',
      })).rejects.toMatchObject({ code: 'relationship_not_ready' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('routes target entry observation by current WorkspaceRef placement without accepting roots', async () => {
    const callMachineRpc = vi.fn(async () => ({ kind: 'missing' as const }));
    const authority = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1', localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot('/alpha', '/beta'), callMachineRpc,
    });
    await expect(authority.observeEntryAtTarget({
      relationshipId, targetMachineId: 'machine-b', targetWorkspaceRefId: 'workspace-beta', path: 'src/index.ts',
    })).resolves.toEqual({ kind: 'missing' });
    expect(callMachineRpc).toHaveBeenCalledWith({
      machineId: 'machine-b', method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_ENTRY_OBSERVE,
      request: { relationshipId, workspaceRefId: 'workspace-beta', path: 'src/index.ts' },
    });
  });

  it('forwards a bounded preview to the selected machine without a caller root', async () => {
    const callMachineRpc = vi.fn(async () => ({
      status: 'text', text: 'hello', digest: 'a'.repeat(40), size: 5,
    }));
    const authority = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot('/alpha', '/beta'),
      callMachineRpc,
    });

    await expect(authority.readFileAtTarget({
      relationshipId,
      targetMachineId: 'machine-b',
      targetWorkspaceRefId: 'workspace-beta',
      path: 'src/index.ts',
      maxBytes: 1024,
    })).resolves.toMatchObject({ status: 'text', text: 'hello' });
    expect(callMachineRpc).toHaveBeenCalledWith({
      machineId: 'machine-b',
      method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_FILE_READ,
      request: {
        relationshipId, workspaceRefId: 'workspace-beta',
        path: 'src/index.ts', maxBytes: 1024,
      },
    });
  });

  it('rejects a workspace ref outside the relationship and a mismatched target machine', async () => {
    const authority = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot('/alpha', '/beta'),
      callMachineRpc: vi.fn(),
    });
    await expect(authority.readFileHere({
      relationshipId, workspaceRefId: 'workspace-other', path: 'file.txt', maxBytes: 10,
    })).rejects.toMatchObject({ code: 'relationship_not_ready' });
    await expect(authority.readFileAtTarget({
      relationshipId, targetMachineId: 'machine-c', targetWorkspaceRefId: 'workspace-beta',
      path: 'file.txt', maxBytes: 10,
    })).rejects.toMatchObject({ code: 'peer_unavailable' });
  });

});

describe('workspace sync target bootstrap authority', () => {
  it('completes an admitted finite source copy after its Sync relationship stops', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-stop-finite-source-copy-'));
    const alphaRoot = join(fixture, 'alpha');
    const sourceRoot = join(fixture, 'spoke');
    const targetRoot = join(fixture, 'copy');
    await Promise.all([mkdir(alphaRoot), mkdir(sourceRoot), mkdir(targetRoot)]);
    await writeFile(join(sourceRoot, 'source.txt'), 'source bytes');
    await writeFile(join(targetRoot, 'existing.txt'), 'existing bytes');
    const canonicalSourceRoot = await realpath(sourceRoot);
    let current = snapshot(alphaRoot, sourceRoot);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current });
    let loan: Awaited<ReturnType<typeof harness.authority.borrowSourceRootForCopy>> = null;
    let custody: Awaited<ReturnType<typeof materializeLocalWorkspaceSyncSeed>> | undefined;
    let stoppedDuringCopy = false;
    // Hold the real OS copy boundary while stopping the source relationship;
    // the export, staging, promotion and rollback owners all remain real.
    const performCopy = fileSystem.copyFile;
    const copy = vi.spyOn(fileSystem, 'copyFile').mockImplementation(async (...args) => {
      if (args[0] === join(canonicalSourceRoot, 'source.txt') && !stoppedDuringCopy) {
        current = snapshot(alphaRoot, sourceRoot, { includeRelationship: false });
        await harness.authority.reconcileRetainedBootstraps();
        stoppedDuringCopy = true;
      }
      await performCopy(...args);
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({ targetBootstrap: 'use_existing' }));
      await harness.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' });
      loan = await harness.authority.borrowSourceRootForCopy({ operationId: 'finite-copy', workspaceRefId: 'workspace-beta' });
      if (!loan) throw new Error('Expected a committed source spoke');
      const copying = materializeLocalWorkspaceSyncSeed({ operationId: 'finite-copy', activeServerDir: fixture,
        sourcePath: loan.handle.owner.canonicalRoot, targetPath: targetRoot,
        workspaceTransfer: { includeIgnoredMode: 'exclude', ignoredIncludeGlobs: [] }, registry: createScmBackendRegistry([]),
      }).then(result => { custody = result; return result; });
      const completed = await copying;
      expect(stoppedDuringCopy).toBe(true);
      await expect(readFile(join(targetRoot, 'source.txt'), 'utf8')).resolves.toBe('source bytes');
      await expect(readFile(join(targetRoot, 'existing.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      await completed.abort();
      custody = undefined;
      await expect(readFile(join(targetRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing bytes');
      await expect(readFile(join(targetRoot, 'source.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      await loan.release();
      loan = null;
      custody = await materializeLocalWorkspaceSyncSeed({ operationId: 'finite-copy-retry', activeServerDir: fixture,
        sourcePath: sourceRoot, targetPath: targetRoot,
        workspaceTransfer: { includeIgnoredMode: 'exclude', ignoredIncludeGlobs: [] }, registry: createScmBackendRegistry([]),
      });
      await custody.commit();
      custody = undefined;
      await expect(readFile(join(targetRoot, 'source.txt'), 'utf8')).resolves.toBe('source bytes');
      await expect(readFile(join(targetRoot, 'existing.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      copy.mockRestore();
      await custody?.abort();
      await loan?.release();
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('keeps a linked spoke fence alive for a source-only copy loan after its relationship stops', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-spoke-source-loan-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    let current = snapshot(alphaRoot, betaRoot);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({ targetBootstrap: 'use_existing' }));
      expect(harness.authority.activity.read()).toMatchObject({ coverage: 'complete', items: [
        { category: 'sync', state: 'active' },
      ] });
      await harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      });
      const loan = await harness.authority.borrowSourceRootForCopy({
        operationId: 'copy-from-spoke',
        workspaceRefId: 'workspace-beta',
      });
      expect(loan).not.toBeNull();
      expect(harness.authority.activity.read()).toMatchObject({ coverage: 'complete', items: [
        { category: 'sync', state: 'active' },
      ] });
      expect(loan?.handle.owner.canonicalRoot).toBe(await realpath(betaRoot));

      current = snapshot(alphaRoot, betaRoot, { includeRelationship: false });
      await harness.authority.reconcileRetainedBootstraps();
      const held = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'unrelated-target', canonicalRoot: betaRoot, operation: 'handoff',
      });
      expect(held).toMatchObject({ kind: 'overlap' });

      await loan?.release();
      expect(harness.authority.activity.read()).toEqual({ coverage: 'complete', items: [] });
      const available = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'unrelated-target', canonicalRoot: betaRoot, operation: 'handoff',
      });
      expect(available).not.toHaveProperty('kind');
      if (!('kind' in available)) await available.release();
      let closingEdges = 0;
      const unsubscribe = harness.authority.activity.subscribe(() => { closingEdges += 1; });
      try {
        await harness.authority.releaseAllRetainedBootstraps();
        expect(harness.authority.activity.read()).toEqual({ coverage: 'unknown', items: [] });
        expect(closingEdges).toBeGreaterThan(0);
      } finally { unsubscribe(); }
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('rejects target preparation when the selected workspace belongs to another Home', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-home-placement-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const materializeRemoteSeed = vi.fn();
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaServerId: 'server-2' }),
      materializeRemoteSeed,
    });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest()))
        .rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(materializeRemoteSeed).not.toHaveBeenCalled();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('prepares a relationship-owned target locally without accepting a caller path', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-bootstrap-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      const result = await harness.authority.prepareBootstrapHere(prepareRequest());
      expect(result).toEqual({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        state: 'ready',
        created: true,
        rootFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
        policyDigest: contentPolicy.policyDigest,
        targetWorkspace: snapshot(alphaRoot, betaRoot).workspaceRefs.find(ref => ref.id === 'workspace-beta'),
      });
      expect(Object.keys(result).sort()).toEqual([
        'bootstrapOperationId', 'created', 'policyDigest', 'rootFingerprint', 'state', 'targetWorkspace', 'targetWorkspaceRefId', 'v',
      ]);
      await expect(stat(betaRoot)).resolves.toMatchObject({ isDirectory: expect.any(Function) });
      expect(await readdir(betaRoot)).toEqual([]);
      // A caller-supplied path is not part of the wire contract and never reaches the local root owner.
      const missingRoot = join(fixture, 'never-created');
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: 'bootstrap-op-poison',
        rootPath: missingRoot,
      }))).rejects.toThrow();
      await expect(stat(missingRoot)).rejects.toMatchObject({ code: 'ENOENT' });
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('restores a missing all-files use-existing target to absence on authority abort', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-missing-use-existing-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { relationshipEnabled: false }),
    });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        targetBootstrap: 'use_existing',
      }))).resolves.toMatchObject({ created: true, state: 'ready' });
      await expect(stat(betaRoot)).resolves.toMatchObject({ isDirectory: expect.any(Function) });
      await writeFile(join(betaRoot, 'partially-synced.txt'), 'transient');

      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'abort',
      })).resolves.toEqual({ ok: true, released: true });
      await expect(stat(betaRoot)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('treats an exact duplicate prepare as idempotent and a differing one as a definition conflict', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-dup-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      const first = await harness.authority.prepareBootstrapHere(prepareRequest());
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toEqual(first);
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        targetBootstrap: 'use_existing',
      })))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await expect(harness.authority.prepareBootstrapHere(existingRelationshipPrepareRequest({ createIfMissing: false })))
        .resolves.toMatchObject({ bootstrapOperationId: 'existing-handoff', created: false });
      await expect(harness.authority.prepareBootstrapHere(existingRelationshipPrepareRequest({ policyDigest: 'b'.repeat(64) })))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: 'existing-handoff',
        transientRelationship: undefined,
        owner: { kind: 'copy_once', operation: {
          v: 1, operationId: 'copy-op-1', controllerMachineId: 'machine-a',
          alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta', contentPolicy,
        } },
      }))).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('adopts the exact retained transient relationship when settings publication re-enters with the same operation', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-persisted-reentry-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    let currentSnapshot = snapshot(alphaRoot, betaRoot, { includeRelationship: false });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => currentSnapshot,
    });
    try {
      const prepared = await harness.authority.prepareBootstrapHere(prepareRequest());
      currentSnapshot = snapshot(alphaRoot, betaRoot);

      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: undefined,
        targetBootstrap: undefined,
        targetReplacementApproval: undefined,
      }))).resolves.toEqual(prepared);

      currentSnapshot = {
        ...currentSnapshot,
        relationships: currentSnapshot.relationships.map((relationship) => ({
          ...relationship,
          mode: 'keep_synced' as const,
        })),
      };
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: undefined,
        targetBootstrap: undefined,
        targetReplacementApproval: undefined,
      }))).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });

      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each([
    { requester: 'owner', title: 'lets the SOURCE prepare its own published link again after the person created it through a signed request' },
    { requester: 'guest', title: 'keeps a link prepared for another Account closed to the SOURCE\'s own preparation' },
  ])('$title', async ({ requester }) => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-authority-writer-reentry-')));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const operationId = 'person-opened-link';
    const openedId = deriveWorkspaceSyncRelationshipId(operationId);
    const relationship = { ...prepareRequest().transientRelationship, relationshipId: openedId };
    const published = snapshot(alphaRoot, betaRoot);
    const harness = createAuthorityHarness({
      localMachineId: 'machine-b', localAccountId: 'owner',
      getProjectSnapshot: () => rows,
    });
    let rows = { ...published, relationships: [relationship] };
    const context = (phase: 'prepare' | 'release'): RpcHandlerContext => {
      const requesterAdmission = { actorAccountId: requester, custodianAccountId: 'owner', machineId: 'machine-a',
        installationId: 'source-installation', role: 'manage' as const, encryptionMode: 'plain' as const };
      return {
        signal: new AbortController().signal,
        callerAuthority: 'present_user',
        ...(phase === 'prepare' ? { callerInputAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({
          v: 1, token: 'signed-create', binding: {
            accountId: requester, custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 0 },
            accountEncryptionMode: 'plain', serverIdentityId: 'server-1', machineId: 'machine-a',
            installationId: 'source-installation', actionId: 'workspace.sync.relationship.create', requestId: operationId,
            requestEnvelopeDigest: 'A'.repeat(43), admittedMachineRole: 'manage',
            target: { kind: 'machine', machineId: 'machine-a' },
          } }) } : {}),
        workspaceSyncSourceWriterTargetRouting: WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({
          v: 1, sourceWriter: { machineId: 'machine-a', installationId: 'source-installation' },
          source: { v: 1, phase: 'prepare', operationId, accountServerId: 'server-1', sourceMachineId: 'machine-a',
            sourceRootPath: alphaRoot, sourceContext: { callerAuthority: 'present_user', machineAdmission: requesterAdmission } },
          target: { v: 1, phase, operationId: openedId, accountServerId: 'server-1', targetMachineId: 'machine-b',
            targetRootPath: betaRoot },
        }),
        machineAdmission: phase === 'prepare'
          ? { ...requesterAdmission, machineId: 'machine-b', installationId: 'target-installation' }
          : { ...requesterAdmission, actorAccountId: 'owner' },
        verifyMachineAdmissionCurrent: async () => true,
      };
    };
    const request = prepareRequest({ bootstrapOperationId: openedId,
      owner: { kind: 'relationship', relationshipId: openedId }, transientRelationship: relationship });
    try {
      const prepared = await harness.authority.prepareBootstrapHere(request, undefined, context('prepare'));
      await harness.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: openedId,
        targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' }, undefined, context('release'));

      // Resume, a reconnect and a restarted SOURCE all prepare again without the person's signed request.
      const again = harness.authority.prepareBootstrapHere({ ...request, targetBootstrap: undefined });
      if (requester === 'owner') await expect(again).resolves.toMatchObject({ state: 'ready', rootFingerprint: prepared.rootFingerprint });
      else await expect(again).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });

      // Another person's link is in their rows, not in this computer's owner's. The folder is lent to that person's own copy only.
      rows = { ...published, workspaceRefs: [], relationships: [] };
      const borrow = (accountId: string, rootPath: string) => harness.authority.borrowSourceRootForCopy({
        operationId: 'copy-back', workspaceRefId: 'workspace-beta', requester: { accountId, rootPath } });
      expect(await borrow('somebody-else', betaRoot)).toBeNull();
      expect(await borrow(requester, alphaRoot)).toBeNull();
      const loan = await borrow(requester, betaRoot);
      expect(loan?.handle.owner.canonicalRoot).toBe(betaRoot);
      await loan?.release();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refuses a destructive approval stamped for another operation without touching the target', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-approval-operation-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await mkdir(betaRoot, { recursive: true });
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { includeRelationship: false }),
      materializeRemoteSeed: async () => { throw new Error('must not materialize'); },
    });
    try {
      // A proof this target minted for a different handoff operation is replayed
      // against the still-unchanged target of the requesting operation.
      const otherOperation = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-other', targetPath: betaRoot,
      });
      if (otherOperation.type !== 'approval_required') throw new Error('expected approval');

      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        ...approvalBinding(otherOperation.approval),
      }))).rejects.toMatchObject({ code: 'approval_stale' });

      // The same replay against a relationship endpoint: this relationship is
      // named by `handoffOperationId`, so a proof minted for any other handoff
      // operation cannot authorize its destructive bootstrap either.
      const relationshipHarness = createAuthorityHarness({
        getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
        materializeRemoteSeed: async () => { throw new Error('must not materialize'); },
      });
      try {
        const otherHandoff = await relationshipHarness.authority.preflightHandoffTargetReplacementHere({
          v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'handoff-op-other', targetPath: betaRoot,
        });
        if (otherHandoff.type !== 'approval_required') throw new Error('expected approval');
        await expect(relationshipHarness.authority.prepareBootstrapHere(prepareRequest({
          ...approvalBinding(otherHandoff.approval),
        }))).rejects.toMatchObject({ code: 'approval_stale' });
        await expect(readdir(relationshipHarness.materializationDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
      } finally {
        await relationshipHarness.authority.releaseAllRetainedBootstraps();
        await relationshipHarness.cleanup();
      }

      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing');
      await expect(readdir(harness.materializationDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
      const free = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'post-refusal', canonicalRoot: await realpath(betaRoot), operation: 'handoff',
      });
      expect('kind' in free).toBe(false);
      if (!('kind' in free)) await free.release();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each(['persisted approval', 'same-Account confirmation'])('accepts a replacement proof with %s', async mode => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-action-receipt-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const assertTargetReplacementAuthorized = vi.fn(createWorkspaceDestinationApprovalAuthorizer());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { includeRelationship: false }),
      assertTargetReplacementAuthorized,
    });
    try {
      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: 'copy-op-1', targetPath: betaRoot,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected approval');

      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        targetReplacementApproval: preflight.approval,
      }))).rejects.toThrow();
      expect(assertTargetReplacementAuthorized).not.toHaveBeenCalled();
      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing');

      const binding = approvalBinding(preflight.approval);
      const request: WorkspaceSyncTargetBootstrapPrepareV1 = copyOncePrepareRequest({
        ...binding,
        targetReplacementApprovalActionInput: {
          ...binding.targetReplacementApprovalActionInput,
          workspaceAction: { kind: 'copy_once', contentPolicy },
        },
        ...(mode === 'same-Account confirmation' ? { targetReplacementApprovalReceiptId: undefined } : {}),
      });
      const admission = SocketRpcMachineAdmissionContextV1Schema.parse({ actorAccountId: 'owner', custodianAccountId: 'owner',
        machineId: 'machine-b', installationId: 'installation-b', role: 'manage', encryptionMode: 'plain' });
      const signal = new AbortController().signal;
      if (mode === 'same-Account confirmation') {
        await expect(harness.authority.prepareBootstrapHere(request, signal, {
          signal, machineAdmission: { ...admission, actorAccountId: 'different-account' },
        })).rejects.toMatchObject({ code: 'approval_stale' });
        await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing');
      }
      await expect(harness.authority.prepareBootstrapHere(request, signal, { signal, machineAdmission: admission }))
        .resolves.toMatchObject({ state: 'ready' });
      expect(assertTargetReplacementAuthorized).toHaveBeenCalledWith(
        request.targetReplacementApprovalReceiptId,
        request.targetReplacementApprovalActionInput,
        preflight.approval,
      );
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('requires exactly the mirror-deletion consequence when exact mirroring activates on an empty target', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-mirror-consequence-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await mkdir(betaRoot, { recursive: true });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { mode: 'mirror_exactly' }),
    });
    try {
      // Nothing is replaced today, but activating exact mirroring authorizes
      // deleting target-only files for the life of the relationship.
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: {
          v: 1 as const, relationshipId, controllerMachineId: 'machine-a',
          alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta',
          mode: 'mirror_exactly' as const, contentPolicy, enabled: true,
          createdAtMs: 1, updatedAtMs: 1,
        },
      }))).rejects.toMatchObject({ code: 'approval_stale' });

      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId,
        targetPath: betaRoot, activatesExactMirror: true,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected mirror approval');
      expect(preflight.approval.consequences).toEqual(['delete_target_only_files_during_exact_mirror']);

      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: {
          v: 1 as const, relationshipId, controllerMachineId: 'machine-a',
          alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta',
          mode: 'mirror_exactly' as const, contentPolicy, enabled: true,
          createdAtMs: 1, updatedAtMs: 1,
        },
        ...approvalBinding(preflight.approval),
      }))).resolves.toMatchObject({ state: 'ready' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refuses an approval carrying a consequence this relationship mode does not authorize', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-extra-consequence-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await mkdir(betaRoot, { recursive: true });
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      materializeRemoteSeed: async () => { throw new Error('must not materialize'); },
    });
    try {
      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId,
        targetPath: betaRoot, activatesExactMirror: true,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected approval');
      expect(preflight.approval.consequences).toEqual([
        'replace_nonempty_workspace_target',
        'delete_target_only_files_during_exact_mirror',
      ]);

      // The retained relationship is not mirroring, so the mirror consequence is
      // an extra proof the target must not honour.
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        ...approvalBinding(preflight.approval),
      }))).rejects.toMatchObject({ code: 'approval_stale' });
      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).resolves.toBe('existing');
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rejects wrong machine, unknown ref, role/ref drift, wrong policy and stale relationships without touching the root', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-reject-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      const missingRoot = join(fixture, 'never-created');
      const rejectsAndLeavesRoot = async (request: WorkspaceSyncTargetBootstrapPrepareV1, code: string, localMachineId?: string) => {
        const target = createAuthorityHarness({
          localMachineId,
          getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
        });
        try {
          await expect(target.authority.prepareBootstrapHere(request)).rejects.toMatchObject({ code });
          await expect(stat(missingRoot)).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
          await target.cleanup();
        }
      };
      await rejectsAndLeavesRoot(existingRelationshipPrepareRequest(), 'workspace_machine_not_enrolled', 'machine-c');
      await rejectsAndLeavesRoot(existingRelationshipPrepareRequest({ targetWorkspaceRefId: 'workspace-missing' }), 'peer_unavailable');
      // The refusal is about the folder, not about reaching this computer; the person's App reads that reason.
      await expect(harness.authority.prepareBootstrapHere(existingRelationshipPrepareRequest({ targetWorkspaceRefId: 'workspace-missing' })))
        .rejects.toMatchObject({ failureCause: { errorCode: 'peer_unavailable', nativeErrorReason: 'endpoint_unavailable' } });
      await rejectsAndLeavesRoot(existingRelationshipPrepareRequest({ targetWorkspaceRefId: 'workspace-alpha' }), 'relationship_not_ready');
      await rejectsAndLeavesRoot(existingRelationshipPrepareRequest({ policyDigest: 'b'.repeat(64) }), 'bootstrap_definition_conflict');
      const stale = createAuthorityHarness({
        getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { relationshipEnabled: false }),
      });
      try {
        await expect(stale.authority.prepareBootstrapHere(existingRelationshipPrepareRequest())).rejects.toMatchObject({ code: 'relationship_not_ready' });
        await expect(stat(missingRoot)).rejects.toMatchObject({ code: 'ENOENT' });
      } finally {
        await stale.cleanup();
      }
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('admits an established two-way reverse direction before recovery but rejects the same one-way direction', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-reverse-direction-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(betaRoot, { recursive: true });
    const reverseRequest = existingRelationshipPrepareRequest({
      targetWorkspaceRefId: 'workspace-alpha',
      endpointRole: 'alpha',
    });
    const twoWay = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
    });
    try {
      await expect(twoWay.authority.prepareBootstrapHere(reverseRequest))
        .rejects.toMatchObject({ code: 'root_changed' });
    } finally {
      await twoWay.cleanup();
    }

    const oneWay = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { mode: 'keep_synced' }),
    });
    try {
      await expect(oneWay.authority.prepareBootstrapHere(reverseRequest))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
    } finally {
      await oneWay.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('prepares and releases a copy_once target and refuses target, role, policy and source drift', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-copy-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      const result = await harness.authority.prepareBootstrapHere(copyOncePrepareRequest());
      expect(result).toMatchObject({ state: 'ready', targetWorkspaceRefId: 'workspace-beta', bootstrapOperationId: 'bootstrap-op-1' });
      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({ targetWorkspaceRefId: 'workspace-alpha' })))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        owner: {
          kind: 'copy_once',
          operation: {
            v: 1, operationId: 'copy-op-2', controllerMachineId: 'machine-a',
            alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta',
            contentPolicy: {
              v: 1,
              selection: 'git_worktree' as const,
              extraIgnorePatterns: [],
              extraIncludePatterns: [],
              policyDigest: computeWorkspaceSyncPolicyDigest({
                v: 1, selection: 'git_worktree', extraIgnorePatterns: [], extraIncludePatterns: [],
              }),
            },
          },
        },
      }))).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        bootstrapOperationId: 'bootstrap-op-3',
        owner: {
          kind: 'copy_once',
          operation: {
            v: 1, operationId: 'copy-op-3', controllerMachineId: 'machine-a',
            alphaWorkspaceRefId: 'workspace-missing', betaWorkspaceRefId: 'workspace-beta', contentPolicy,
          },
        },
      }))).rejects.toMatchObject({ code: 'peer_unavailable' });
      await expect(harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: 'bootstrap-op-1', targetWorkspaceRefId: 'workspace-other', reason: 'abort',
      })).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      await expect(harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: 'bootstrap-op-1', targetWorkspaceRefId: 'workspace-beta', reason: 'abort',
      })).resolves.toEqual({ ok: true, released: true });
      await expect(harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: 'bootstrap-op-1', targetWorkspaceRefId: 'workspace-beta', reason: 'abort',
      })).resolves.toEqual({ ok: true, released: false });
      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        bootstrapOperationId: 'bootstrap-op-controller-drift',
        owner: {
          kind: 'copy_once',
          operation: {
            v: 1, operationId: 'copy-op-controller-drift', controllerMachineId: 'machine-c',
            alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-beta', contentPolicy,
          },
        },
      }))).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      // The fence is really gone: the same root can be re-acquired by a fresh operation.
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: betaRoot, operation: 'bootstrap', deferRootIdentityBinding: true,
      });
      if ('kind' in probe) throw new Error('copy_once release did not free the root ownership fence');
      await probe.release();
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rehydrates an exact copy_once target from persisted intent and the canonical materialization owner after restart', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-copy-restart-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const materializationDirectory = join(fixture, 'staging');
    const lockDirectory = join(fixture, 'locks');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const currentSnapshot = () => snapshot(alphaRoot, betaRoot, { includeRelationship: false });
    const create = () => createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      getProjectSnapshot: currentSnapshot,
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      bootstrap: {
        materializationDirectory,
        rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory }),
        materializeRemoteSeed: async () => ({ receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null }, bindPromotedTarget: async () => undefined, commit: async () => undefined, abort: async () => undefined }),
      },
    });
    const first = create();
    try {
      await first.prepareBootstrapHere(copyOncePrepareRequest());
      await first.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: 'bootstrap-op-1',
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'copy_committed',
      });
      await first.releaseAllRetainedBootstraps();

      const restarted = create();
      await expect(restarted.prepareBootstrapHere(copyOncePrepareRequest({
        bootstrapOperationId: 'copy-op-1',
        createIfMissing: false,
        targetBootstrap: undefined,
      }))).resolves.toMatchObject({
        bootstrapOperationId: 'copy-op-1',
        targetWorkspaceRefId: 'workspace-beta',
        state: 'ready',
        created: false,
        policyDigest: contentPolicy.policyDigest,
      });
      await restarted.releaseAllRetainedBootstraps();
    } finally {
      await first.releaseAllRetainedBootstraps();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not compare identical path strings that belong to different machines', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-cross-machine-path-'));
    const sharedPathText = join(fixture, 'workspace');
    await mkdir(sharedPathText, { recursive: true });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(sharedPathText, sharedPathText),
    });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({
        state: 'ready',
        targetWorkspaceRefId: 'workspace-beta',
      });
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('leaves an empty remote all-files relationship target for the initial Mutagen cycle', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-remote-seed-'));
    const alphaRoot = join(fixture, 'source');
    const betaRoot = join(fixture, 'target');
    await mkdir(alphaRoot, { recursive: true });
    const materializeRemoteSeed = vi.fn(async ({ canonicalRoot }: { canonicalRoot: string }) => {
      await writeFile(join(canonicalRoot, 'from-source.txt'), 'seeded');
      return {
        receipt: { v: 1 as const, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
        bindPromotedTarget: async () => undefined,
        commit: async () => undefined,
        abort: async () => undefined,
      };
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      materializeRemoteSeed,
    });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({
        state: 'ready',
        created: true,
      });
      expect(materializeRemoteSeed).not.toHaveBeenCalled();
      expect(await readdir(betaRoot)).toEqual([]);
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('materializes an all-files seed when both endpoints belong to this daemon', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-local-seed-'));
    const alphaRoot = join(fixture, 'source');
    const betaRoot = join(fixture, 'target');
    await Promise.all([mkdir(alphaRoot), mkdir(betaRoot)]);
    await writeFile(join(alphaRoot, 'from-local-source.txt'), 'seeded');
    await writeFile(join(betaRoot, 'old-target.txt'), 'old');
    const current = snapshot(alphaRoot, betaRoot);
    const localSnapshot: ActiveProjectAccountRowsSnapshot = {
      ...current,
      workspaceRefs: current.workspaceRefs.map((ref) => ({ ...ref, machineId: 'machine-b' })),
      relationships: current.relationships.map((relationship) => ({
        ...relationship,
        controllerMachineId: 'machine-b',
      })),
    };
    const materializeLocalSeed = vi.fn(async ({ operationId, sourcePath, canonicalRoot }: {
      operationId: string;
      sourcePath: string;
      canonicalRoot: string;
    }) => await materializeLocalWorkspaceSyncSeed({
      operationId,
      activeServerDir: fixture,
      sourcePath,
      targetPath: canonicalRoot,
      workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
      registry: createScmBackendRegistry([]),
    }));
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => localSnapshot,
      materializeRemoteSeed: false,
      materializeLocalSeed,
    });
    try {
      await harness.authority.prepareBootstrapHere(await approvedPrepareRequest(harness, betaRoot, {
        transientRelationship: {
          ...current.relationships[0]!,
          controllerMachineId: 'machine-b',
        },
      }));
      expect(materializeLocalSeed).toHaveBeenCalledWith(expect.objectContaining({
        operationId: relationshipId,
        sourcePath: alphaRoot,
        canonicalRoot: await realpath(betaRoot),
        // The authority hands the seed the complete bounded policy plus the
        // receipt facts it needs, not a reduced selection hint.
        contentPolicy,
        materializationReceiptPath: expect.any(String),
        originalTargetExists: true,
      }));
      await harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      });
      await harness.authority.releaseAllRetainedBootstraps();
      await expect(readFile(join(betaRoot, 'from-local-source.txt'), 'utf8')).resolves.toBe('seeded');
      await expect(readFile(join(betaRoot, 'old-target.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await readdir(fixture)).some((name) => name.startsWith('.happier-sync-backup.'))).toBe(false);
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('retains a relationship fence on abort while the enabled relationship still owns the endpoint', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-retain-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    let current = snapshot(alphaRoot, betaRoot);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({ state: 'ready' });
      await expect(harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: relationshipId, targetWorkspaceRefId: 'workspace-beta', reason: 'abort',
      })).resolves.toEqual({ ok: true, released: false });
      // The persistent relationship still owns the endpoint: the fence must survive the abort.
      const overlap = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: betaRoot, operation: 'bootstrap',
      });
      expect(overlap).toMatchObject({ kind: 'overlap' });
      if (!('kind' in overlap)) await overlap.release();
      // Once the relationship is disabled the same abort release is free to release.
      current = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });
      await expect(harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: relationshipId, targetWorkspaceRefId: 'workspace-beta', reason: 'abort',
      })).resolves.toEqual({ ok: true, released: true });
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: betaRoot, operation: 'bootstrap', deferRootIdentityBinding: true,
      });
      if ('kind' in probe) throw new Error('disabled relationship abort did not release the fence');
      await probe.release();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('lets the exact admitted handoff operation re-enter an enabled relationship target without competing with its retained fence', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-handoff-replay-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const otherRoot = join(fixture, 'other');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(otherRoot, { recursive: true })]);
    await writeFile(join(alphaRoot, 'source.txt'), 'source');
    await writeFile(join(otherRoot, 'existing.txt'), 'preserve');
    let current = snapshot(alphaRoot, betaRoot);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({ state: 'ready' });

      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: handoffOperationId,
        targetPath: betaRoot,
      })).resolves.toEqual({ type: 'not_required' });

      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: 'different-handoff-operation',
        targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'workspace_root_in_use' });

      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: handoffOperationId,
        targetPath: otherRoot,
      })).resolves.toMatchObject({
        type: 'approval_required',
        approval: { consequences: ['replace_nonempty_workspace_target'] },
      });

      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: handoffOperationId,
        targetPath: alphaRoot,
      })).resolves.toMatchObject({
        type: 'approval_required',
        approval: { consequences: ['replace_nonempty_workspace_target'] },
      });

      current = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId, targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'workspace_root_in_use' });

      current = snapshot(alphaRoot, betaRoot, { includeRelationship: false });
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId, targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'workspace_root_in_use' });

      const duplicatedRef = snapshot(alphaRoot, betaRoot);
      const betaRef = duplicatedRef.workspaceRefs.find((workspace) => workspace.id === 'workspace-beta')!;
      current = {
        ...duplicatedRef,
        workspaceRefs: [...duplicatedRef.workspaceRefs, { ...betaRef }],
      };
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId, targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'workspace_root_in_use' });

      current = snapshot(alphaRoot, betaRoot, {
        extraRefs: [{ id: 'workspace-other', machineId: 'machine-b', rootPath: otherRoot }],
      });
      current = {
        ...current,
        relationships: current.relationships.map((relationship) => ({
          ...relationship,
          betaWorkspaceRefId: 'workspace-other',
        })),
      };
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId, targetPath: betaRoot,
      })).rejects.toMatchObject({ code: 'workspace_root_in_use' });

      current = snapshot(alphaRoot, betaRoot, { mode: 'mirror_exactly' });
      await expect(harness.authority.preflightHandoffTargetReplacementHere({
        v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: handoffOperationId, targetPath: betaRoot,
      })).resolves.toEqual({ type: 'not_required' });
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: undefined,
        targetBootstrap: undefined,
        targetReplacementApproval: undefined,
      }))).rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('lets the signed Sync writer Replace its own live link at that link\'s root, never another link\'s', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-writer-replace-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    await writeFile(join(alphaRoot, 'source.txt'), 'source');
    const daemonRows = snapshot(alphaRoot, betaRoot);
    let requesterRows = daemonRows;
    const harness = createAuthorityHarness({ getProjectSnapshot: () => daemonRows, refreshProjectSnapshot: async () => requesterRows });
    const replacementOperationId = 'replacement-op';
    const sourceAdmission = { actorAccountId: 'account-1', custodianAccountId: 'account-1', machineId: 'machine-a',
      installationId: 'machine-a-installation', role: 'manage' as const, encryptionMode: 'plain' as const };
    const admission = { ...sourceAdmission, machineId: 'machine-b', installationId: 'machine-b-installation' };
    const source = WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare', operationId: replacementOperationId,
      accountServerId: 'server-1', sourceMachineId: 'machine-a', sourceRootPath: alphaRoot,
      sourceContext: { machineAdmission: sourceAdmission, callerAuthority: 'present_user', workspaceWrites: 'allow',
        callerInputConstraints: { models: null, permissionModes: null } } });
    const writerRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1, source,
      sourceWriter: { machineId: 'machine-a', installationId: 'machine-a-installation' },
      target: { v: 1, phase: 'preflight', operationId: replacementOperationId, accountServerId: 'server-1',
        targetMachineId: 'machine-b', targetRootPath: betaRoot } });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'replace-proof', binding: {
      accountId: 'account-1', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home-identity',
      machineId: 'machine-a', custodianAccountId: 'account-1', installationId: 'machine-a-installation',
      actionId: 'workspace.sync.relationship.replace', requestId: replacementOperationId, requestEnvelopeDigest: 'A'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a' }, accountEncryptionMode: 'plain',
    } });
    // The requester's own Account custody is open on this daemon: the host-local
    // carrier the installed ingress attaches (the rows it reads are refreshProjectSnapshot's).
    const openCustody = { savedSecretOperationContext: {} } as unknown as RequesterAccountActionContext;
    const withRequesterCustody = { ...authorization, requesterAccountProjection: { [requesterActionContext]: openCustody } } as unknown as typeof authorization;
    const writerContext: RpcHandlerContext = { signal: new AbortController().signal, callerAuthority: 'present_user', callerInputAuthorization: withRequesterCustody,
      machineAdmission: admission, verifyMachineAdmissionCurrent: async () => true,
      workspaceSyncSourceWriterTargetRouting: writerRouting };
    const replace = (replaceRelationshipId: string, context = writerContext) => harness.authority.preflightHandoffTargetReplacementHere({
      v: 1, serverId: 'server-1', machineId: 'machine-b', operationId: replacementOperationId, targetPath: betaRoot,
      replaceRelationshipId, destinationIntent: 'use_existing',
    }, undefined, context);
    try {
      // The live link holds its target root under the receiving daemon's retained custody.
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({ state: 'ready' });

      // Replace of the person's own link inspects under that link's own loan and reaches destination approval.
      await expect(replace(relationshipId)).resolves.toEqual({ type: 'not_required' });
      // Another link id never lends this root.
      await expect(replace('another-link')).rejects.toMatchObject({ code: 'workspace_root_in_use' });
      // A requester whose own rows do not hold the live link cannot borrow it from this daemon's catalog.
      requesterRows = snapshot(alphaRoot, betaRoot, { includeRelationship: false });
      await expect(replace(relationshipId)).rejects.toMatchObject({ code: 'workspace_root_in_use' });
      // Without that custody here (another person's Machine) only a loan made under this
      // writer's own signed admission is lent; this daemon's installed link is not one.
      requesterRows = daemonRows;
      await expect(replace(relationshipId, { ...writerContext, callerInputAuthorization: authorization }))
        .rejects.toMatchObject({ code: 'workspace_root_in_use' });
      // The selected link keeps its root: no refusal released or stole the retained claim.
      expect(await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: await realpath(betaRoot), operation: 'handoff', deferRootIdentityBinding: true,
      })).toMatchObject({ kind: 'overlap' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('drops retained ownership when reconciliation detects root identity loss', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-bind-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({ state: 'ready' });
      const canonical = await realpath(betaRoot);
      await rm(betaRoot, { recursive: true, force: true });
      await mkdir(betaRoot, { recursive: true });
      await expect(harness.authority.reconcileRetainedBootstraps()).resolves.toBeUndefined();
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: canonical, operation: 'bootstrap',
      });
      expect('kind' in probe).toBe(false);
      if (!('kind' in probe)) await probe.release();
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not rebuild bootstrap custody for an endpoint the relationship sync already owns', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-sync-owned-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const harness = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, betaRoot) });
    try {
      const syncOwnership = await harness.rootOwnershipManager.tryAcquire({
        ownerId: relationshipId, canonicalRoot: await realpath(betaRoot), operation: 'sync',
      });
      expect('kind' in syncOwnership).toBe(false);
      if ('kind' in syncOwnership) return;
      await expect(harness.authority.reconcileRetainedBootstraps()).resolves.toBeUndefined();
      const foreign = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'foreign', canonicalRoot: await realpath(betaRoot), operation: 'bootstrap',
      });
      expect(foreign).toMatchObject({ kind: 'overlap', existing: { ownerId: relationshipId, operation: 'sync' } });
      await syncOwnership.release();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not rebuild bootstrap custody for a source endpoint held by its shared hub participation', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-hub-owned-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    // Both endpoints live on this Machine (a same-Machine link): the controller holds the source root as
    // the hub workspace (ownerId = the hub workspace ref), not under the relationship id.
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' }),
    });
    try {
      const hubOwnership = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'workspace-alpha', canonicalRoot: await realpath(alphaRoot), operation: 'sync',
      });
      expect('kind' in hubOwnership).toBe(false);
      if ('kind' in hubOwnership) return;
      await expect(harness.authority.reconcileRetainedBootstraps()).resolves.toBeUndefined();
      const foreign = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'foreign', canonicalRoot: await realpath(alphaRoot), operation: 'bootstrap',
      });
      expect(foreign).toMatchObject({ kind: 'overlap', existing: { ownerId: 'workspace-alpha', operation: 'sync' } });
      await hubOwnership.release();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('reconciles disabled relationships and releases every retained handle on shutdown', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-reconcile-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const gammaRoot = join(fixture, 'gamma');
    await mkdir(alphaRoot, { recursive: true });
    let current = snapshot(alphaRoot, betaRoot, {
      extraRefs: [{ id: 'workspace-gamma', machineId: 'machine-b', rootPath: gammaRoot }],
    });
    const harness = createAuthorityHarness({ getProjectSnapshot: () => current });
    const probeRoot = async (rootPath: string): Promise<boolean> => {
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'probe', canonicalRoot: rootPath, operation: 'bootstrap', deferRootIdentityBinding: true,
      });
      if ('kind' in probe) return false;
      await probe.release();
      return true;
    };
    try {
      await expect(harness.authority.prepareBootstrapHere(prepareRequest())).resolves.toMatchObject({ state: 'ready' });
      await expect(harness.authority.prepareBootstrapHere(copyOncePrepareRequest({
        bootstrapOperationId: 'bootstrap-op-gamma',
        owner: {
          kind: 'copy_once',
          operation: {
            v: 1, operationId: 'copy-op-gamma', controllerMachineId: 'machine-a',
            alphaWorkspaceRefId: 'workspace-alpha', betaWorkspaceRefId: 'workspace-gamma', contentPolicy,
          },
        },
        targetWorkspaceRefId: 'workspace-gamma',
      }))).resolves.toMatchObject({ state: 'ready' });
      await expect(probeRoot(betaRoot)).resolves.toBe(false);
      await expect(probeRoot(gammaRoot)).resolves.toBe(false);
      current = snapshot(alphaRoot, betaRoot, {
        relationshipEnabled: false,
        extraRefs: [{ id: 'workspace-gamma', machineId: 'machine-b', rootPath: gammaRoot }],
      });
      await harness.authority.reconcileRetainedBootstraps();
      await expect(probeRoot(betaRoot)).resolves.toBe(true);
      await expect(probeRoot(gammaRoot)).resolves.toBe(false);
      await harness.authority.releaseAllRetainedBootstraps();
      await expect(probeRoot(gammaRoot)).resolves.toBe(true);
      await harness.authority.releaseAllRetainedBootstraps();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('acquires one loopback ingress only for the retained target owner and moves raw bytes to its rooted agent', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const rootedAgents: PassThrough[] = [];
    const rootedAgentStops: Array<ReturnType<typeof vi.fn>> = [];
    const openRootedAgent = vi.fn(async () => {
      const agent = new PassThrough();
      rootedAgents.push(agent);
      const owned = ownedRootedAgent(agent);
      rootedAgentStops.push(owned.stop);
      return owned;
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      const ingress = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      expect(ingress).toMatchObject({
        port: expect.any(Number),
        localCapability: expect.stringMatching(/^[0-9a-f]{64}$/),
        close: expect.any(Function),
      });
      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(openRootedAgent).toHaveBeenCalledTimes(1);

      const scanner = connect({ host: '127.0.0.1', port: ingress.port });
      await once(scanner, 'connect');
      scanner.end('unauthorized-local-process');
      await once(scanner, 'close');
      expect(openRootedAgent).toHaveBeenCalledTimes(1);

      await waitForCondition(() => rootedAgents[0]?.destroyed === true);
      expect(rootedAgentStops[0]).toHaveBeenCalledOnce();
      const rejectedAfterFirstAttach = connect({ host: '127.0.0.1', port: ingress.port });
      await expect(once(rejectedAfterFirstAttach, 'error')).resolves.toBeDefined();
      rejectedAfterFirstAttach.destroy();

      const retryIngress = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });

      const client = connect({ host: '127.0.0.1', port: retryIngress.port });
      await once(client, 'connect');
      const response = once(client, 'data') as Promise<[Buffer]>;
      client.write(retryIngress.localCapability);
      client.write(Buffer.from('native-machine-carrier-bytes'));
      await expect(response).resolves.toEqual([Buffer.from('native-machine-carrier-bytes')]);
      expect(openRootedAgent).toHaveBeenCalledWith({
        operationId: relationshipId, role: 'beta', workspaceRefId: 'workspace-beta',
        canonicalRoot: await realpath(betaRoot), signal: expect.any(AbortSignal),
      });
      client.destroy();

      const duplicate = connect({ host: '127.0.0.1', port: retryIngress.port });
      const duplicateOutcome = await new Promise<'connected' | 'refused'>((resolve) => {
        duplicate.once('connect', () => resolve('connected'));
        duplicate.once('error', () => resolve('refused'));
      });
      if (duplicateOutcome === 'connected') {
        duplicate.end(retryIngress.localCapability);
        await once(duplicate, 'close');
      }
      expect(openRootedAgent).toHaveBeenCalledTimes(2);
      await retryIngress.close();
      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-c',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'peer_unavailable' });

      const pendingIngress = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      const partialCapabilityClient = connect({ host: '127.0.0.1', port: pendingIngress.port });
      await once(partialCapabilityClient, 'connect');
      const partialCapabilityClosed = new Promise<void>((resolve) => {
        partialCapabilityClient.once('close', () => resolve());
      });
      partialCapabilityClient.on('error', () => undefined);
      partialCapabilityClient.write('0');
      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      await expect(partialCapabilityClosed).resolves.toBeUndefined();
      expect(rootedAgents[1]?.destroyed).toBe(true);
      const rejectedClient = connect({ host: '127.0.0.1', port: pendingIngress.port });
      await expect(once(rejectedClient, 'error')).resolves.toBeDefined();
      rejectedClient.destroy();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('cancels rooted-agent acquisition and permits an immediate ingress retry', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-cancel-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let attempts = 0;
    const openRootedAgent = vi.fn(async (input: Readonly<{ signal?: AbortSignal }>) => {
      attempts += 1;
      if (attempts > 1) return ownedRootedAgent();
      return await new Promise<ReturnType<typeof ownedRootedAgent>>((_resolve, reject) => {
        input.signal?.addEventListener('abort', () => reject(input.signal?.reason), { once: true });
      });
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      const abort = new AbortController();
      const cancelled = harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
        signal: abort.signal,
      });
      await vi.waitFor(() => expect(openRootedAgent).toHaveBeenCalledOnce());
      abort.abort(Object.assign(new Error('request disconnected'), { code: 'cancelled' }));
      await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });

      const retry = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      expect(openRootedAgent).toHaveBeenCalledTimes(2);
      await retry.close();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('retains the target root fence until rooted-agent shutdown succeeds', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-fence-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const cleanupFailure = new Error('rooted agent stop failed');
    let failStop = true;
    const stop = vi.fn(async () => {
      if (failStop) throw cleanupFailure;
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent: async () => ({ stream: new PassThrough(), stop }),
    });
    const canAcquireTargetRoot = async (): Promise<boolean> => {
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'fence-probe',
        canonicalRoot: betaRoot,
        operation: 'handoff',
      });
      if ('kind' in probe) return false;
      await probe.release();
      return true;
    };
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });

      await expect(harness.authority.releaseAllRetainedBootstraps()).rejects.toBe(cleanupFailure);
      await expect(canAcquireTargetRoot()).resolves.toBe(false);

      failStop = false;
      await expect(harness.authority.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      expect(stop).toHaveBeenCalledTimes(2);
      await expect(canAcquireTargetRoot()).resolves.toBe(true);
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('consumes an event-driven ingress close rejection while the explicit closer stays retryable', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-close-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const agentStreams: PassThrough[] = [];
    let failAgentStop = true;
    const stop = vi.fn(async () => {
      if (failAgentStop) throw new Error('rooted agent stop failed');
      for (const agentStream of agentStreams) agentStream.destroy();
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent: async () => {
        const stream = new PassThrough();
        agentStreams.push(stream);
        return { stream, stop };
      },
    });
    const unhandled: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      const ingress = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });

      const client = connect({ host: '127.0.0.1', port: ingress.port });
      await once(client, 'connect');
      const response = once(client, 'data') as Promise<[Buffer]>;
      client.write(ingress.localCapability);
      client.write(Buffer.from('carrier-bytes'));
      await expect(response).resolves.toEqual([Buffer.from('carrier-bytes')]);

      // The peer disappears: the socket close event drives cleanup, and the
      // rooted agent stop fails. A daemon must not die of an unhandled
      // rejection because an ingress could not be stopped.
      client.destroy();
      await vi.waitFor(() => expect(stop).toHaveBeenCalled());
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);

      // Custody stayed with the explicit closer: it still reports the failure
      // and still retries it.
      await expect(ingress.close()).rejects.toThrow('rooted agent stop failed');
      failAgentStop = false;
      await expect(ingress.close()).resolves.toBeUndefined();
      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).resolves.toMatchObject({ port: expect.any(Number) });
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('owns the machine attach deadline and cancels it after authenticated attachment', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-attach-expiry-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const agents: ReturnType<typeof ownedRootedAgent>[] = [];
    let firstAgentStopped!: () => void;
    const firstStop = new Promise<void>(resolve => { firstAgentStopped = resolve; });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent: async () => {
        const agent = ownedRootedAgent();
        const first = agents.length === 0;
        agent.stop.mockImplementation(async () => {
          agent.stream.destroy();
          if (first) firstAgentStopped();
        });
        agents.push(agent);
        return agent;
      },
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      // Only the clock is controlled; listening sockets, capability authentication
      // and the rooted-agent stream remain the real ingress path.
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const expired = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
        expiresAtMs: Date.now() + 50,
      });
      await vi.advanceTimersByTimeAsync(49);
      expect(agents[0]?.stop).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await firstStop;
      expect(agents[0]?.stop).toHaveBeenCalledOnce();
      const afterExpiry = connect({ host: '127.0.0.1', port: expired.port });
      await expect(once(afterExpiry, 'error')).resolves.toBeDefined();
      afterExpiry.destroy();

      const attached = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
        expiresAtMs: Date.now() + 100,
      });
      const client = connect({ host: '127.0.0.1', port: attached.port });
      const connectionError = vi.fn();
      client.on('error', connectionError);
      await once(client, 'connect');
      const authenticatedBytes = once(agents[1]!.stream, 'data');
      client.write(Buffer.concat([Buffer.from(attached.localCapability), Buffer.from('authenticated')]));
      await expect(authenticatedBytes).resolves.toEqual([Buffer.from('authenticated')]);
      await vi.advanceTimersByTimeAsync(175);
      expect(agents[1]?.stop).not.toHaveBeenCalled();
      expect(connectionError).not.toHaveBeenCalled();

      client.destroy();
      await attached.close();
    } finally {
      vi.useRealTimers();
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('closes ingress admission and joins an in-flight acquisition before shutdown releases custody', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-shutdown-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const openRootedAgent = vi.fn(async (input: Readonly<{ signal?: AbortSignal }>) => (
      await new Promise<ReturnType<typeof ownedRootedAgent>>((_resolve, reject) => {
        const signal = input.signal;
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      })
    ));
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      const acquisition = harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      await vi.waitFor(() => expect(openRootedAgent).toHaveBeenCalledOnce());
      const release = harness.authority.releaseAllRetainedBootstraps();
      await expect(acquisition).rejects.toBeDefined();
      await expect(release).resolves.toBeUndefined();
      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(openRootedAgent).toHaveBeenCalledOnce();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('does not launch retained relationship ingress after the relationship is disabled', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-disabled-before-launch-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let current = snapshot(alphaRoot, betaRoot);
    const openRootedAgent = vi.fn(async () => ownedRootedAgent());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => current,
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      current = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });

      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'relationship_not_ready' });
      expect(openRootedAgent).not.toHaveBeenCalled();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('closes a late rooted agent instead of publishing ingress after the relationship is disabled', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-disabled-after-agent-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let current = snapshot(alphaRoot, betaRoot);
    const lateAgent = ownedRootedAgent();
    let resolveAgent!: (value: ReturnType<typeof ownedRootedAgent>) => void;
    const openRootedAgent = vi.fn(async () => await new Promise<ReturnType<typeof ownedRootedAgent>>((resolve) => {
      resolveAgent = resolve;
    }));
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => current,
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      const acquisition = harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      await vi.waitFor(() => expect(openRootedAgent).toHaveBeenCalledOnce());
      current = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });
      resolveAgent(lateAgent);

      await expect(acquisition).rejects.toMatchObject({ code: 'relationship_not_ready' });
      expect(lateAgent.stop).toHaveBeenCalledOnce();
      expect(lateAgent.stream.destroyed).toBe(true);
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('retains root custody while reconciliation waits for an aborted opener and closes its late agent', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-reconcile-pending-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let current = snapshot(alphaRoot, betaRoot);
    const lateAgent = ownedRootedAgent();
    let openerSignal: AbortSignal | undefined;
    let resolveAgent!: (value: ReturnType<typeof ownedRootedAgent>) => void;
    const openRootedAgent = vi.fn(async (input: Readonly<{ signal?: AbortSignal }>) => {
      openerSignal = input.signal;
      return await new Promise<ReturnType<typeof ownedRootedAgent>>((resolve) => {
        resolveAgent = resolve;
      });
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => current,
      openRootedAgent,
    });
    let acquisition: ReturnType<typeof harness.authority.acquireWorkspaceSyncMachineIngress> | null = null;
    const canAcquireTargetRoot = async (): Promise<boolean> => {
      const probe = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'reconciliation-fence-probe',
        canonicalRoot: betaRoot,
        operation: 'handoff',
      });
      if ('kind' in probe) return false;
      await probe.release();
      return true;
    };
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      acquisition = harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      await vi.waitFor(() => expect(openRootedAgent).toHaveBeenCalledOnce());
      current = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });
      let reconciliationSettled = false;
      const reconciliation = harness.authority.reconcileRetainedBootstraps()
        .finally(() => { reconciliationSettled = true; });

      await vi.waitFor(() => expect(openerSignal?.aborted).toBe(true));
      const earlyReconciliationOutcome = await Promise.race([
        reconciliation.then(() => 'settled' as const),
        new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 250)),
      ]);
      expect(earlyReconciliationOutcome).toBe('pending');
      expect(reconciliationSettled).toBe(false);
      await expect(canAcquireTargetRoot()).resolves.toBe(false);

      resolveAgent(lateAgent);
      await expect(acquisition).rejects.toMatchObject({ code: 'peer_unavailable' });
      await expect(reconciliation).resolves.toBeUndefined();
      expect(lateAgent.stream.destroyed).toBe(true);
      expect(lateAgent.stop).toHaveBeenCalledOnce();
      await expect(canAcquireTargetRoot()).resolves.toBe(true);
    } finally {
      if (typeof resolveAgent === 'function') resolveAgent(lateAgent);
      await acquisition?.catch(() => undefined);
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('gives a paused link its folder back, and rebuilds it on resume, while another link is still copied here', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-busy-neighbour-'));
    const [alphaRoot, betaRoot, busyRoot] = ['alpha', 'beta', 'busy'].map(name => join(fixture, name)) as [string, string, string];
    await Promise.all([alphaRoot, betaRoot].map(path => mkdir(path, { recursive: true })));
    const busyId = 'relationship-still-copied';
    const rowsWith = (relationshipEnabled: boolean) => {
      const base = snapshot(alphaRoot, betaRoot, { relationshipEnabled,
        extraRefs: [{ id: 'workspace-busy', machineId: 'machine-b', rootPath: busyRoot }] });
      const busy = { ...base.relationships[0]!, relationshipId: busyId, betaWorkspaceRefId: 'workspace-busy', enabled: true, contentPolicy: gitContentPolicy };
      return { ...base, relationships: [busy, ...base.relationships] };
    };
    let current = rowsWith(true);
    let copying = false;
    let finishCopy!: () => void;
    const copied = new Promise<void>(resolve => { finishCopy = resolve; });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => current,
      materializeRemoteSeed: async () => {
        copying = true;
        await copied;
        return { receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
          bindPromotedTarget: async () => undefined, commit: async () => undefined, abort: async () => undefined };
      },
    });
    const isFree = async (): Promise<boolean> => {
      const probe = await harness.rootOwnershipManager.tryAcquire({ ownerId: 'busy-neighbour-probe', canonicalRoot: betaRoot, operation: 'handoff' });
      if ('kind' in probe) return false;
      await probe.release();
      return true;
    };
    let busyPrepare: Promise<unknown> | undefined;
    let pass: Promise<unknown> | undefined;
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({ targetBootstrap: 'use_existing' }));
      await harness.authority.releaseBootstrapHere({ v: 1, bootstrapOperationId: relationshipId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed' });
      await harness.authority.reconcileRetainedBootstraps(relationshipId);
      busyPrepare = harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: busyId, owner: { kind: 'relationship', relationshipId: busyId }, targetWorkspaceRefId: 'workspace-busy',
        policyDigest: gitContentPolicy.policyDigest,
        transientRelationship: { ...prepareRequest().transientRelationship, relationshipId: busyId, betaWorkspaceRefId: 'workspace-busy', contentPolicy: gitContentPolicy },
      }));
      await Promise.race([busyPrepare, vi.waitFor(() => expect(copying).toBe(true))]);

      current = rowsWith(false);
      await Promise.race([
        harness.authority.reconcileRetainedBootstraps(relationshipId),
        new Promise((_, reject) => setTimeout(() => reject(new Error('The pause waits for the other link')), 2_000)),
      ]);
      await expect(isFree()).resolves.toBe(true);

      current = rowsWith(true);
      pass = harness.authority.reconcileRetainedBootstraps();
      // Looks once: a probe that takes the free folder would itself refuse the rebuild.
      await new Promise(resolve => setTimeout(resolve, 1_000));
      await expect(isFree()).resolves.toBe(false);
    } finally {
      finishCopy();
      await busyPrepare?.catch(() => undefined);
      await pass?.catch(() => undefined);
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('keeps the folder of a link that is still being created when the rows are read again meanwhile', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-staged-link-'));
    const [alphaRoot, betaRoot] = ['alpha', 'beta'].map(name => join(fixture, name)) as [string, string];
    await mkdir(alphaRoot, { recursive: true });
    // A new link stays switched off in the rows until its first copy is done.
    const base = snapshot(alphaRoot, betaRoot, { relationshipEnabled: false });
    const staged = { ...base, relationships: [{ ...base.relationships[0]!, contentPolicy: gitContentPolicy }] };
    let copying = false;
    let finishCopy!: () => void;
    const copied = new Promise<void>(resolve => { finishCopy = resolve; });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => staged,
      materializeRemoteSeed: async () => {
        copying = true;
        await copied;
        await mkdir(betaRoot, { recursive: true });
        return { receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null },
          bindPromotedTarget: async () => undefined, commit: async () => undefined, abort: async () => undefined };
      },
    });
    let prepare: Promise<unknown> | undefined;
    try {
      prepare = harness.authority.prepareBootstrapHere(prepareRequest({ policyDigest: gitContentPolicy.policyDigest,
        transientRelationship: { ...prepareRequest().transientRelationship, contentPolicy: gitContentPolicy } }));
      await Promise.race([prepare, vi.waitFor(() => expect(copying).toBe(true))]);
      const pass = harness.authority.reconcileRetainedBootstraps();
      finishCopy();
      await prepare;
      await pass;
      const probe = await harness.rootOwnershipManager.tryAcquire({ ownerId: 'staged-link-probe', canonicalRoot: betaRoot, operation: 'handoff' });
      if (!('kind' in probe)) await probe.release();
      expect(probe).toMatchObject({ kind: 'overlap' });
    } finally {
      finishCopy();
      await prepare?.catch(() => undefined);
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rebinds repeated handoffs to one retained relationship endpoint authority', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-rebind-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const openRootedAgent = vi.fn(async () => ownedRootedAgent());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      await harness.authority.prepareBootstrapHere(prepareRequest({ bootstrapOperationId: 'handoff-1', transientRelationship: undefined, targetBootstrap: undefined }));
      await harness.authority.prepareBootstrapHere(prepareRequest({ bootstrapOperationId: 'handoff-2', transientRelationship: undefined, targetBootstrap: undefined }));

      const ingress = await harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      });
      expect(openRootedAgent).toHaveBeenCalledTimes(1);
      await ingress.close();
      await expect(harness.authority.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: 'handoff-1',
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'abort',
      })).resolves.toEqual({ ok: true, released: false });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rehydrates retained relationship ingress from settings and the exact final READY fact after restart', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-restart-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const materializationDirectory = join(fixture, 'staging');
    const lockDirectory = join(fixture, 'locks');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const currentSnapshot = () => snapshot(alphaRoot, betaRoot);
    const first = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      getProjectSnapshot: currentSnapshot,
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      openRootedAgent: async () => ownedRootedAgent(),
      bootstrap: {
        materializationDirectory,
        rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory }),
        materializeRemoteSeed: async () => ({ receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null }, bindPromotedTarget: async () => undefined, commit: async () => undefined, abort: async () => undefined }),
      },
    });
    try {
      await first.prepareBootstrapHere(prepareRequest());
      await first.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      });
      await first.releaseAllRetainedBootstraps();

      const openRootedAgent = vi.fn(async () => ownedRootedAgent());
      const restartedRootOwnershipManager = createWorkspaceRootOwnershipManager({ lockDirectory });
      const restarted = createWorkspaceSyncTargetAuthority({
        localServerId: 'server-1',
        localMachineId: 'machine-b',
        localAccountId: 'installed-account-b',
        getProjectSnapshot: currentSnapshot,
        assertConflictResolutionAuthorized: async () => undefined,
        callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
        openRootedAgent,
        bootstrap: {
          materializationDirectory,
          rootOwnershipManager: restartedRootOwnershipManager,
        },
      });
      try {
        const unrelatedActor = await restarted.acquireWorkspaceSyncMachineIngress({
          actorAccountId: 'unrelated-account', operationId: relationshipId,
          sourceMachineId: 'machine-a', targetMachineId: 'machine-b',
        }).then(async ingress => {
          await ingress.close();
          return { kind: 'admitted' };
        }, (error: unknown) => ({ kind: 'refused', code: (error as { code?: string }).code }));
        expect(unrelatedActor).toEqual({ kind: 'refused', code: 'peer_unavailable' });
        const rootProbe = await restartedRootOwnershipManager.tryAcquire({
          ownerId: 'independent-root-owner', operation: 'sync', canonicalRoot: await realpath(betaRoot),
        });
        const rootRemainedAvailable = !('kind' in rootProbe);
        if (!('kind' in rootProbe)) await rootProbe.release();
        expect(rootRemainedAvailable).toBe(true);
        await restarted.reconcileRetainedBootstraps();
        const ingress = await restarted.acquireWorkspaceSyncMachineIngress({
          actorAccountId: 'installed-account-b',
          operationId: relationshipId,
          sourceMachineId: 'machine-a',
          targetMachineId: 'machine-b',
        });
        expect(openRootedAgent).toHaveBeenCalledWith({
          operationId: relationshipId,
          role: 'beta',
          workspaceRefId: 'workspace-beta',
          canonicalRoot: await realpath(betaRoot),
          signal: expect.any(AbortSignal),
        });
        await ingress.close();
      } finally {
        await restarted.releaseAllRetainedBootstraps();
      }
    } finally {
      await first.releaseAllRetainedBootstraps();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('retains the restart fence when READY cleanup fails and retries commit without aborting', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-restart-cleanup-retry-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const materializationDirectory = join(fixture, 'staging');
    const lockDirectory = join(fixture, 'locks');
    await mkdir(alphaRoot, { recursive: true });
    const rootOwnershipManager = createWorkspaceRootOwnershipManager({ lockDirectory });
    const prepared = await workspaceSyncTargetBootstrap({
      rootPath: betaRoot,
      relationshipId,
      endpointRole: 'beta',
      targetWorkspaceRefId: 'workspace-beta',
      policyDigest: contentPolicy.policyDigest,
      contentSelection: 'all_files',
      materializationDirectory,
      rootOwnershipManager,
      createIfMissing: true,
      targetBootstrap: 'materialize_from_source_workspace',
      materializeSeed: async () => undefined,
    });
    await prepared.publishReady();
    await prepared.release();

    const cleanupFailure = new Error('injected restart cleanup failure');
    const commit = vi.fn();
    const abort = vi.fn();
    const restarted = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      openRootedAgent: async () => ownedRootedAgent(),
      bootstrap: {
        materializationDirectory,
        rootOwnershipManager,
        rehydrateMaterializationFromReceiptPath: async (input) => {
          const custody = await rehydrateWorkspaceTargetMaterializationFromReceiptPath(input);
          if (!custody) return null;
          return {
            receipt: custody.receipt,
            bindPromotedTarget: custody.bindPromotedTarget,
            commit: async () => {
              commit();
              if (commit.mock.calls.length === 1) throw cleanupFailure;
              await custody.commit();
            },
            abort: async () => {
              abort();
              await custody.abort();
            },
          };
        },
      },
    });
    try {
      await expect(restarted.reconcileRetainedBootstraps()).rejects.toBe(cleanupFailure);
      expect(commit).toHaveBeenCalledOnce();
      expect(abort).not.toHaveBeenCalled();

      const overlap = await rootOwnershipManager.tryAcquire({
        ownerId: 'restart-cleanup-overlap-probe',
        canonicalRoot: await realpath(betaRoot),
        operation: 'handoff',
      });
      expect(overlap).toMatchObject({ kind: 'overlap' });
      if (!('kind' in overlap)) await overlap.release();

      await expect(restarted.reconcileRetainedBootstraps()).resolves.toBeUndefined();
      expect(commit).toHaveBeenCalledTimes(2);
      expect(abort).not.toHaveBeenCalled();
      await expect(readdir(materializationDirectory)).resolves.toEqual([
        expect.stringMatching(/^[a-f0-9]{64}\.json$/u),
        expect.stringMatching(/\.ready\.json$/u),
      ]);
      await expect(restarted.releaseAllRetainedBootstraps()).resolves.toBeUndefined();
      expect(abort).not.toHaveBeenCalled();
    } finally {
      await restarted.releaseAllRetainedBootstraps().catch(() => undefined);
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('uses nested use_existing for an exact READY Git retry instead of rematerializing from an unavailable source', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ready-git-retry-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    await writeFile(join(betaRoot, 'existing.txt'), 'existing');
    const prepareGitTarget = vi.fn(async ({ targetBootstrap }: { targetBootstrap: 'use_existing' | 'materialize_from_source_workspace' }) => {
      expect(targetBootstrap).toBe('use_existing');
    });
    const materializeRemoteSeed = vi.fn(async () => {
      throw Object.assign(new Error('source is unavailable'), { code: 'target_bootstrap_offline' });
    });
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { contentPolicy: gitContentPolicy }),
      prepareGitTarget,
      materializeRemoteSeed,
    });
    try {
      const prepared = await workspaceSyncTargetBootstrap({
        rootPath: betaRoot,
        relationshipId,
        endpointRole: 'beta',
        targetWorkspaceRefId: 'workspace-beta',
        policyDigest: gitContentPolicy.policyDigest,
        contentSelection: 'all_files',
        materializationDirectory: harness.materializationDirectory,
        rootOwnershipManager: harness.rootOwnershipManager,
        targetBootstrap: 'materialize_from_source_workspace',
        targetReplacementApproval: {
          v: 1,
          consequences: ['replace_nonempty_workspace_target'],
          serverId: 'server-1',
          machineId: 'machine-b',
          canonicalRoot: await realpath(betaRoot),
          rootFingerprint: await computeWorkspaceSyncRootFingerprint(await realpath(betaRoot)),
          operationId: handoffOperationId,
        },
        materializeSeed: async ({ canonicalRoot, materializationReceiptPath, originalTargetExists }) => {
          const materialization = await beginWorkspaceTargetMaterialization({
            targetPath: canonicalRoot,
            backupDirectoryPrefix: '.happier-sync-backup',
            receiptPath: materializationReceiptPath,
            originalTargetExists,
          });
          await mkdir(canonicalRoot);
          await writeFile(join(canonicalRoot, 'ready.txt'), 'committed');
          await materialization.custody.bindPromotedTarget();
          return materialization.custody;
        },
      });
      await prepared.publishReady();
      await prepared.release();

      const preflight = await harness.authority.preflightHandoffTargetReplacementHere({
        v: 1,
        serverId: 'server-1',
        machineId: 'machine-b',
        operationId: handoffOperationId,
        targetPath: betaRoot,
      });
      if (preflight.type !== 'approval_required') throw new Error('expected target replacement approval');
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        transientRelationship: {
          v: 1,
          relationshipId,
          controllerMachineId: 'machine-a',
          alphaWorkspaceRefId: 'workspace-alpha',
          betaWorkspaceRefId: 'workspace-beta',
          mode: 'keep_both_in_sync',
          contentPolicy: gitContentPolicy,
          enabled: true,
          createdAtMs: 1,
          updatedAtMs: 1,
        },
        policyDigest: gitContentPolicy.policyDigest,
        ...approvalBinding(preflight.approval),
      }))).resolves.toMatchObject({ state: 'ready' });

      expect(prepareGitTarget).toHaveBeenCalledOnce();
      expect(materializeRemoteSeed).not.toHaveBeenCalled();
      await expect(readFile(join(betaRoot, 'ready.txt'), 'utf8')).resolves.toBe('committed');
      await expect(readFile(join(betaRoot, 'existing.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readdir(harness.materializationDirectory)).resolves.toEqual([
        expect.stringMatching(/^[a-f0-9]{64}\.json$/u),
        expect.stringMatching(/\.ready\.json$/u),
      ]);
    } finally {
      await harness.authority.releaseAllRetainedBootstraps().catch(() => undefined);
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rolls back rehydrated materialization custody that has no exact final READY fact', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-restart-custody-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const materializationDirectory = join(fixture, 'staging');
    const lockDirectory = join(fixture, 'locks');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    await writeFile(join(betaRoot, 'original.txt'), 'original');
    const operationKey = createHash('sha256')
      .update('workspace-sync-bootstrap-v1\0')
      .update(relationshipId)
      .update('\0beta')
      .digest('hex');
    const materialization = await beginWorkspaceTargetMaterialization({
      targetPath: betaRoot,
      backupDirectoryPrefix: '.happier-sync-backup',
      receiptPath: join(materializationDirectory, `${operationKey}.json`),
      originalTargetExists: true,
    });
    await mkdir(betaRoot);
    await writeFile(join(betaRoot, 'promoted.txt'), 'promoted');
    await materialization.custody.bindPromotedTarget();

    const restarted = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      bootstrap: {
        materializationDirectory,
        rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory }),
      },
    });
    try {
      await restarted.reconcileRetainedBootstraps();
      await expect(restarted.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: `rehydrated:${relationshipId}:beta`,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      })).resolves.toEqual({ ok: true, released: false });
      await expect(readFile(join(betaRoot, 'promoted.txt'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(betaRoot, 'original.txt'), 'utf8')).resolves.toBe('original');
      await expect(readFile(join(materializationDirectory, `${operationKey}.json`), 'utf8'))
        .rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await restarted.releaseAllRetainedBootstraps().catch(() => undefined);
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rejects marker-based ingress rehydration when the workspace is no longer enrolled in this Home', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-restart-home-placement-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const materializationDirectory = join(fixture, 'staging');
    const lockDirectory = join(fixture, 'locks');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let betaServerId = 'server-1';
    const currentSnapshot = () => snapshot(alphaRoot, betaRoot, { betaServerId });
    const create = (openRootedAgent = vi.fn(async () => ownedRootedAgent())) => createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      getProjectSnapshot: currentSnapshot,
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      openRootedAgent,
      bootstrap: {
        materializationDirectory,
        rootOwnershipManager: createWorkspaceRootOwnershipManager({ lockDirectory }),
        materializeRemoteSeed: async () => ({ receipt: { v: 1, previousTargetName: null, originalTargetIdentity: null, promotedTargetIdentity: null }, bindPromotedTarget: async () => undefined, commit: async () => undefined, abort: async () => undefined }),
      },
    });
    const first = create();
    try {
      await first.prepareBootstrapHere(prepareRequest());
      await first.releaseBootstrapHere({
        v: 1,
        bootstrapOperationId: relationshipId,
        targetWorkspaceRefId: 'workspace-beta',
        reason: 'relationship_committed',
      });
      await first.releaseAllRetainedBootstraps();
      betaServerId = 'server-2';
      const openRootedAgent = vi.fn(async () => ownedRootedAgent());
      const restarted = create(openRootedAgent);

      await expect(restarted.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(openRootedAgent).not.toHaveBeenCalled();
      await restarted.releaseAllRetainedBootstraps();
    } finally {
      await first.releaseAllRetainedBootstraps();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rejects retained ingress when the workspace enrollment moves to another Home', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-ingress-home-placement-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    let betaServerId = 'server-1';
    const openRootedAgent = vi.fn(async () => ownedRootedAgent());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaServerId }),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      betaServerId = 'server-2';

      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(openRootedAgent).not.toHaveBeenCalled();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('rejects ingress when the target root was replaced at the same path after bootstrap', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-root-replaced-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const openRootedAgent = vi.fn(async () => ownedRootedAgent());
    const harness = createAuthorityHarness({
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      openRootedAgent,
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest());
      await rm(betaRoot, { recursive: true, force: true });
      await mkdir(betaRoot, { recursive: true });

      await expect(harness.authority.acquireWorkspaceSyncMachineIngress({
        operationId: relationshipId,
        sourceMachineId: 'machine-a',
        targetMachineId: 'machine-b',
      })).rejects.toMatchObject({ code: 'root_changed' });
      expect(openRootedAgent).not.toHaveBeenCalled();
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('dispatches remote prepare/release through the machine RPC boundary and parses strict responses', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-remote-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot, { recursive: true });
    const readyResult = {
      v: 1,
      bootstrapOperationId: 'bootstrap-op-1',
      targetWorkspaceRefId: 'workspace-beta',
      state: 'ready',
      created: true,
      rootFingerprint: 'b'.repeat(64),
      policyDigest: contentPolicy.policyDigest,
    };
    const callMachineRpc = vi.fn(async (input: Readonly<{ method: string }>) => (
      input.method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE
        ? { ok: true, released: true }
        : readyResult
    ));
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot),
      callMachineRpc,
    });
    try {
      const prepare = prepareRequest();
      await expect(harness.authority.prepareBootstrapAtTarget({ ...prepare, targetMachineId: 'machine-b' }))
        .resolves.toEqual(readyResult);
      expect(callMachineRpc).toHaveBeenCalledWith({
        machineId: 'machine-b',
        method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE,
        request: prepare,
      });
      await expect(harness.authority.releaseBootstrapAtTarget({
        v: 1, bootstrapOperationId: 'bootstrap-op-1', targetWorkspaceRefId: 'workspace-beta', reason: 'copy_committed',
        targetMachineId: 'machine-b',
      })).resolves.toEqual({ ok: true, released: true });
      expect(callMachineRpc).toHaveBeenCalledWith({
        machineId: 'machine-b',
        method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE,
        request: { v: 1, bootstrapOperationId: 'bootstrap-op-1', targetWorkspaceRefId: 'workspace-beta', reason: 'copy_committed' },
      });
      // A leaked path in a remote response is rejected by the strict result contract.
      callMachineRpc.mockImplementationOnce(async () => ({ ...readyResult, rootPath: '/leaked' }));
      await expect(harness.authority.prepareBootstrapAtTarget({ ...prepare, targetMachineId: 'machine-b' }))
        .rejects.toThrow();
      // A target machine that does not own the ref never reaches the transport.
      await expect(harness.authority.prepareBootstrapAtTarget({ ...prepare, targetMachineId: 'machine-c' }))
        .rejects.toMatchObject({ code: 'peer_unavailable' });
      expect(callMachineRpc).toHaveBeenCalledTimes(3);
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each(['unchanged', 'changed', 'missing proof'] as const)('binds an admitted remote root to TARGET physical custody (%s)', async change => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-admitted-remote-root-'));
    const alphaRoot = join(fixture, 'alpha');
    const oldBetaRoot = join(fixture, 'old-beta');
    const admittedBetaRoot = change === 'changed' ? join(fixture, 'new-beta') : oldBetaRoot;
    await Promise.all([mkdir(alphaRoot), mkdir(oldBetaRoot)]);
    const target = createAuthorityHarness({ getProjectSnapshot: () => snapshot(alphaRoot, oldBetaRoot) });
    const source = createAuthorityHarness({ localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, admittedBetaRoot),
      // The network boundary joins two real authorities with independent Account projections.
      callMachineRpc: async request => {
        const result = await target.authority.prepareBootstrapHere(WorkspaceSyncTargetBootstrapPrepareV1Schema.parse(request.request));
        if (change !== 'missing proof') return result;
        const { targetWorkspace: _targetWorkspace, ...legacy } = result;
        return legacy;
      },
    });
    try {
      await target.authority.prepareBootstrapHere(prepareRequest());
      const prepared = source.authority.prepareBootstrapAtTarget({
        ...prepareRequest(), targetMachineId: 'machine-b',
        admittedTarget: { machineId: 'machine-b', rootPath: admittedBetaRoot },
      });
      if (change === 'unchanged') await expect(prepared).resolves.toMatchObject({ state: 'ready' });
      else await expect(prepared).rejects.toMatchObject({ code: change === 'changed'
        ? 'relationship_definition_conflict' : 'workspace_sync_update_required' });
    } finally {
      await target.authority.releaseAllRetainedBootstraps();
      await source.cleanup(); await target.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  // Design A: a stored admission names exactly one relationship, the one its admitted operation derives.
  it.each(['admitted relationship', 'another relationship', 'renamed bootstrap', 'another operation'] as const)(
    'sends a signed relationship prepare only for the relationship its admitted operation derives (%s)', async variant => {
    const operationId = 'admitted-member-open';
    const admitted = deriveWorkspaceSyncRelationshipId(operationId);
    const named = variant === 'another relationship' ? deriveWorkspaceSyncRelationshipId('another-open') : admitted;
    const reached = Object.assign(new Error('The signed TARGET path was reached'), { code: 'reached' });
    const sent: unknown[] = [];
    const harness = createAuthorityHarness({ localMachineId: 'machine-a', getProjectSnapshot: () => null,
      callMachineRpc: async () => { throw new Error('An admitted requester never takes the raw path'); },
      callWorkspaceTargetPhase: async descriptor => { sent.push(descriptor.routing); throw reached; } });
    const envelope = ExternalActionRequestEnvelopeSchema.parse({ v: 1, requestId: operationId,
      target: { kind: 'machine', machineId: 'machine-b' }, input: {} });
    const machineAdmission = { actorAccountId: 'member', custodianAccountId: 'member', machineId: 'machine-a',
      installationId: 'installation-a', role: 'manage' as const, encryptionMode: 'plain' as const };
    const context: RpcHandlerContext = { signal: new AbortController().signal, callerAuthority: 'present_user', machineAdmission,
      callerInputAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'admitted-root', binding: {
        accountId: 'member', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'server-1',
        accountEncryptionMode: 'plain', actionId: 'projects.open', machineId: 'machine-b', installationId: 'installation-b',
        custodianAccountId: 'owner', requestId: operationId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
        target: envelope.target } }),
      workspaceSyncSourceRouting: WorkspaceSyncSourceRoutingV1Schema.parse({ v: 1, phase: 'prepare',
        operationId: variant === 'another operation' ? 'another-open' : operationId, accountServerId: 'server-1',
        sourceMachineId: 'machine-a', sourceRootPath: '/source',
        sourceContext: { machineAdmission, callerAuthority: 'present_user', workspaceWrites: 'allow' } }),
      verifyMachineAdmissionCurrent: async () => true };
    const request = { ...prepareRequest({ bootstrapOperationId: named,
      owner: { kind: 'relationship', relationshipId: variant === 'renamed bootstrap' ? deriveWorkspaceSyncRelationshipId('renamed') : named },
      transientRelationship: { ...prepareRequest().transientRelationship, relationshipId: named } }),
      targetMachineId: 'machine-b', admittedTarget: { machineId: 'machine-b', rootPath: '/target' } };
    try {
      // The wire schema already ties a relationship owner to its bootstrap id; the renamed one never parses.
      if (variant === 'renamed bootstrap') await expect(harness.authority.prepareBootstrapAtTarget(request, context)).rejects.toThrow();
      else await expect(harness.authority.prepareBootstrapAtTarget(request, context)).rejects.toMatchObject({
        code: variant === 'admitted relationship' ? 'reached' : 'workspace_sync_update_required' });
      expect(sent).toHaveLength(variant === 'admitted relationship' ? 1 : 0);
    } finally { await harness.cleanup(); }
  });

  it('serves a same-machine bootstrap prepare through the local authority', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'workspace-sync-authority-same-'));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await Promise.all([mkdir(alphaRoot, { recursive: true }), mkdir(betaRoot, { recursive: true })]);
    const callMachineRpc = vi.fn(async () => {
      throw new Error('same-machine bootstrap must not use the machine RPC boundary');
    });
    const harness = createAuthorityHarness({
      localMachineId: 'machine-a',
      getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { betaMachineId: 'machine-a' }),
      callMachineRpc,
    });
    try {
      const prepared = await harness.authority.prepareBootstrapAtTarget({
        ...prepareRequest({ targetWorkspaceRefId: 'workspace-beta', endpointRole: 'beta', targetBootstrap: 'use_existing' }),
        targetMachineId: 'machine-a',
      });
      expect(prepared).toMatchObject({
        state: 'ready',
        targetWorkspaceRefId: 'workspace-beta',
        ownershipHandles: [expect.objectContaining({
          owner: expect.objectContaining({ ownerId: relationshipId, operation: 'bootstrap' }),
        })],
      });
      await expect(harness.rootOwnershipManager.tryAcquire({
        ownerId: relationshipId, canonicalRoot: betaRoot, operation: 'sync',
      })).resolves.toMatchObject({ kind: 'overlap', existing: { ownerId: relationshipId } });
      await expect(stat(betaRoot)).resolves.toMatchObject({ isDirectory: expect.any(Function) });
      expect(callMachineRpc).not.toHaveBeenCalled();
      await harness.authority.releaseAllRetainedBootstraps();
      const replacement = await harness.rootOwnershipManager.tryAcquire({
        ownerId: 'replacement', canonicalRoot: betaRoot, operation: 'sync',
      });
      expect('kind' in replacement).toBe(false);
      if (!('kind' in replacement)) await replacement.release();
    } finally {
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });
});
// Same-Account source composition: only receipt persistence and finite transport
// are boundaries; the executor, target preflight, bootstrap and filesystem are real.
describe('Add a machine reviewed target diagnosis', () => {
  it.each(['unchanged', 'directory timestamp', 'replaced root', 'absent review', 'product bootstrap creates root'] as const)(
    'confirms an own-Machine exact replica with %s', async change => {
      const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
      const { projectWorkspaceSyncRpcError } = await import('@/api/machine/workspaceSyncRpcErrors');
      const { utimes } = await import('node:fs/promises');
      const fixture = await mkdtemp(join(tmpdir(), 'add-machine-reviewed-target-'));
      const alphaRoot = join(fixture, 'alpha');
      const betaRoot = join(fixture, 'beta');
      await mkdir(alphaRoot);
      const absentAtReview = change === 'absent review' || change === 'product bootstrap creates root';
      if (!absentAtReview) await mkdir(betaRoot);
      await writeFile(join(alphaRoot, 'payload.txt'), 'source bytes');
      if (!absentAtReview) await writeFile(join(betaRoot, 'old.txt'), 'reviewed target');
      const harness = createAuthorityHarness({
        getProjectSnapshot: () => snapshot(alphaRoot, betaRoot, { mode: 'mirror_exactly' }),
        materializeRemoteSeed: async ({ operationId, canonicalRoot }) =>
          await materializeLocalWorkspaceSyncSeed({ operationId, activeServerDir: fixture,
            sourcePath: alphaRoot, targetPath: canonicalRoot,
            workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
            registry: createScmBackendRegistry([]) }),
      });
      let reviewed = false;
      const executor = createActionExecutor({
        sessionHandoffTargetReplacementApprovalPreflight: async args =>
          await harness.authority.preflightHandoffTargetReplacementHere({ v: 1,
            serverId: 'server-1', machineId: args.targetMachineId,
            operationId: args.operationId, targetPath: betaRoot,
            destinationIntent: args.destinationIntent, activatesExactMirror: args.activatesExactMirror }),
        presentUserActionConfirmation: async request => {
          expect(request.preview).toMatchObject({ handoffTargetReplacementApproval: {
            canonicalRoot: betaRoot,
            consequences: [...(absentAtReview ? [] : ['replace_nonempty_workspace_target']), 'delete_target_only_files_during_exact_mirror'],
          } });
          reviewed = true;
          if (absentAtReview) {
            // The real review preflight must leave the selected path absent.
            await expect(fileSystem.lstat(betaRoot)).rejects.toMatchObject({ code: 'ENOENT' });
          }
          if (change === 'product bootstrap creates root') {
            // Constructed interleaving: run the actual product bootstrap creation
            // step before confirmation. This does not assert Add a machine calls it here.
            const preparation = await workspaceSyncTargetBootstrap({
              rootPath: betaRoot, relationshipId: 'preparation', endpointRole: 'beta',
              targetWorkspaceRefId: 'workspace-beta', policyDigest: contentPolicy.policyDigest,
              contentSelection: 'all_files', createIfMissing: true, targetBootstrap: 'use_existing',
              materializationDirectory: harness.materializationDirectory, rootOwnershipManager: harness.rootOwnershipManager,
            });
            await preparation.release();
          }
          if (change === 'directory timestamp') await utimes(betaRoot, new Date(1), new Date(2));
          if (change === 'replaced root') {
            await rename(betaRoot, join(fixture, 'original-beta'));
            await mkdir(betaRoot);
            await writeFile(join(betaRoot, 'old.txt'), 'replacement target');
          }
          return true;
        },
        workspaceSyncRelationshipCreate: async args => {
          const prepared = await harness.authority.prepareBootstrapHere(prepareRequest({
            transientRelationship: snapshot(alphaRoot, betaRoot, { mode: 'mirror_exactly' }).relationships[0],
            ...approvalBinding(args.targetReplacementApproval!),
          })).catch((error: unknown) => {
            // Captured Phase D cleanup envelope: primary is this real bootstrap
            // refusal; cleanup's unavailable peer must not replace its identity.
            const aggregate = Object.assign(new AggregateError([error,
              Object.assign(new Error('Workspace source authority is unavailable'), { code: 'peer_unavailable' }),
            ], error instanceof Error ? error.message : 'Workspace Sync preparation failed', { cause: error }),
            { code: 'approval_stale' });
            throw projectWorkspaceSyncRpcError(aggregate, RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE);
          });
          expect(prepared.state).toBe('ready');
          return { v: 1, relationshipId, created: true, controllerMachineId: 'machine-a',
            sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta',
            status: { relationshipId, controllerMachineId: 'machine-a', state: 'conflicted',
              alphaPath: alphaRoot, betaPath: betaRoot, mode: 'mirror_exactly',
              endpointStates: { alpha: null, beta: null }, conflictCount: 0, lastCycleObservedAtMs: null } };
        },
      });
      try {
        const outcome = await executor.execute('workspace.sync.relationship.create', {
          v: 1, sourceWorkspaceRefId: 'workspace-alpha', targetMachineId: 'machine-b', targetPath: betaRoot,
          mode: 'mirror_exactly', destinationIntent: 'materialize_from_source_workspace', contentPolicy,
        }, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
          serverId: 'server-1', runtimeAccountId: 'owner', actionRequestId: handoffOperationId });
        expect(reviewed).toBe(true);
        if (change === 'replaced root' || change === 'product bootstrap creates root') {
          expect(outcome).toMatchObject({ ok: false, errorCode: 'approval_stale', failureCause: {
            phase: 'workspace_sync.target_bootstrap.approval', errorCode: 'approval_stale',
            nativeErrorReason: change === 'replaced root' ? 'root_fingerprint.component_unavailable' : 'root_fingerprint.absence_vs_presence',
          } });
          if (change === 'replaced root') await expect(readFile(join(betaRoot, 'old.txt'), 'utf8')).resolves.toBe('replacement target');
        } else {
          expect(outcome, JSON.stringify(outcome)).toMatchObject({ ok: true });
          if (!absentAtReview) await expect(readFile(join(betaRoot, 'payload.txt'), 'utf8')).resolves.toBe('source bytes');
          else await expect(fileSystem.lstat(betaRoot)).resolves.toMatchObject({});
        }
      } finally {
        await harness.authority.releaseAllRetainedBootstraps();
        await harness.cleanup();
        await rm(fixture, { recursive: true, force: true });
      }
    });
});

describe('replaceRelationshipId custody security, target snapshot refresh, and removeCommittedCopyHere refresh', () => {
  it('refuses cross-Account replaceRelationshipId custody hijack and active-predecessor rebind while permitting matching requester custody', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-replace-custody-security-')));
    const alphaRoot = join(fixture, 'alpha');
    const ownerBetaRoot = join(fixture, 'owner-beta');
    const guestBetaRoot = join(fixture, 'guest-beta');
    await mkdir(alphaRoot);
    await writeFile(join(alphaRoot, 'payload.txt'), 'owned source bytes');
    const installation = {
      version: 1 as const,
      createdAt: 1,
      installationId: 'target-installation-1',
      publicKey: Buffer.from(tweetnacl.sign.keyPair().publicKey).toString('base64url'),
      privateKey: Buffer.from(tweetnacl.sign.keyPair().secretKey).toString('base64url'),
    };
    const osIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(installation);
    onTestFinished(() => osIdentity.mockRestore());

    const ownerRelId = deriveWorkspaceSyncRelationshipId('owner-orig-op');
    const guestHijackOpId = 'guest-hijack-op';
    const guestHijackRelId = deriveWorkspaceSyncRelationshipId(guestHijackOpId);
    const guestOrigOpId = 'guest-orig-op';
    const guestOrigRelId = deriveWorkspaceSyncRelationshipId(guestOrigOpId);
    const guestReplaceOpId = 'guest-replace-op';
    const guestReplaceRelId = deriveWorkspaceSyncRelationshipId(guestReplaceOpId);
    const ownerHijackGuestRelId = deriveWorkspaceSyncRelationshipId('owner-hijack-guest-op');

    const makeWorkerRel = (id: string, targetRefId: string, enabled = true) => ({
      v: 1 as const,
      relationshipId: id,
      controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha',
      betaWorkspaceRefId: targetRefId,
      mode: 'keep_both_in_sync' as const,
      contentPolicy,
      enabled,
      createdAtMs: 1,
      updatedAtMs: 1,
      committedAtMs: enabled ? 1 : null,
      provenance: { kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: targetRefId },
    });
    const ownerRel = makeWorkerRel(ownerRelId, 'workspace-beta-owner', false);
    const ownerHijackRel = makeWorkerRel(ownerHijackGuestRelId, 'workspace-beta-guest', false);
    let currentSnapshot: ActiveProjectAccountRowsSnapshot = {
      source: 'network',
      accountMode: 'plain',
      workspaceRefs: [
        { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
        { id: 'workspace-beta-owner', serverId: 'server-1', machineId: 'machine-b', rootPath: ownerBetaRoot, createdAtMs: 1 },
        { id: 'workspace-beta-guest', serverId: 'server-1', machineId: 'machine-b', rootPath: guestBetaRoot, createdAtMs: 1 },
      ],
      relationships: [ownerRel],
      graphRevision: 1,
      organizations: [],
      rows: [],
      loadedAtMs: 1,
      scopeKey: 'owner',
    };
    const harness = createAuthorityHarness({
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      getProjectSnapshot: () => currentSnapshot,
      materializeRemoteSeed: async ({ operationId, canonicalRoot, materializationReceiptPath, targetFence }) => {
        const result = await materializeLocalWorkspaceSyncSeed({
          operationId, activeServerDir: fixture,
          sourcePath: alphaRoot, targetPath: canonicalRoot,
          materializationReceiptPath, targetFence,
          workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
          registry: createScmBackendRegistry([]),
        });
        return result;
      },
    });
    const makeGuestSourceWriterContext = (
      opId: string,
      targetRootPath: string,
      phase: 'prepare' | 'release',
      actionId: 'workspace.sync.relationship.create' | 'workspace.sync.relationship.replace',
      replaceId?: string,
    ): RpcHandlerContext => {
      const actionInput = {
        v: 1 as const,
        sourceWorkspaceRefId: 'workspace-alpha',
        targetMachineId: 'machine-b',
        targetPath: targetRootPath,
        mode: 'keep_both_in_sync' as const,
        destinationIntent: replaceId ? 'use_existing' as const : 'materialize_from_source_workspace' as const,
        contentPolicy,
        purpose: 'worker_clean_copy' as const,
        ...(replaceId ? { replaceRelationshipId: replaceId } : {}),
      };
      const envelope = ExternalActionRequestEnvelopeSchema.parse({
        v: 1, requestId: opId, target: { kind: 'machine', machineId: 'machine-a' }, input: actionInput,
      });
      const auth = ExternalActionExecutionAuthorizationV1Schema.parse({
        v: 1,
        token: `guest-auth-${opId}`,
        binding: {
          accountId: 'guest',
          custodianAccountId: 'owner',
          authentication: { kind: 'account', tokenEpoch: 0 },
          accountEncryptionMode: 'plain',
          serverIdentityId: 'server-1',
          machineId: 'machine-a',
          installationId: 'source-installation-1',
          actionId,
          requestId: opId,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
          admittedMachineRole: 'manage',
          target: { kind: 'machine', machineId: 'machine-a' },
        },
      });
      const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({
        v: 1,
        sourceWriter: { machineId: 'machine-a', installationId: 'source-installation-1' },
        source: {
          v: 1, phase: 'prepare', operationId: opId, accountServerId: 'server-1',
          sourceMachineId: 'machine-a', sourceRootPath: alphaRoot,
          sourceContext: {
            callerAuthority: 'present_user',
            machineAdmission: {
              actorAccountId: 'guest', custodianAccountId: 'owner',
              machineId: 'machine-a', installationId: 'source-installation-1',
              role: 'manage', encryptionMode: 'plain',
            },
          },
        },
        target: {
          v: 1, phase, operationId: deriveWorkspaceSyncRelationshipId(opId), accountServerId: 'server-1',
          targetMachineId: 'machine-b', targetRootPath,
        },
      });
      if (phase === 'release') {
        return {
          signal: new AbortController().signal,
          callerAuthority: 'present_user',
          workspaceSyncSourceWriterTargetRouting: routing,
          machineAdmission: {
            actorAccountId: 'owner', custodianAccountId: 'owner',
            machineId: 'machine-a', installationId: 'source-installation-1',
            role: 'manage', encryptionMode: 'plain',
          },
          verifyMachineAdmissionCurrent: async () => true,
        };
      }
      return {
        signal: new AbortController().signal,
        callerAuthority: 'present_user',
        callerInputAuthorization: auth,
        workspaceSyncSourceWriterTargetRouting: routing,
        machineAdmission: {
          actorAccountId: 'guest', custodianAccountId: 'owner',
          machineId: 'machine-b', installationId: installation.installationId,
          role: 'manage', encryptionMode: 'plain',
        },
        verifyMachineAdmissionCurrent: async () => true,
      };
    };

    try {
      // 1. Account A (installed custodian) materializes and commits ownerRel on TARGET.
      await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: ownerRelId,
        owner: { kind: 'relationship', relationshipId: ownerRelId },
        transientRelationship: { ...ownerRel, enabled: true },
        targetWorkspaceRefId: 'workspace-beta-owner',
        targetBootstrap: 'materialize_from_source_workspace',
      }));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: ownerRelId, targetWorkspaceRefId: 'workspace-beta-owner', reason: 'relationship_committed',
      });
      currentSnapshot = { ...currentSnapshot, relationships: [{ ...ownerRel, enabled: true, committedAtMs: 1 }] };

      // 2. While ownerRel is STILL active in physicalRetained, cross-Account replaceRelationshipId MUST fail with bootstrap_definition_conflict.
      const guestHijackRel = makeWorkerRel(guestHijackRelId, 'workspace-beta-owner', true);
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestHijackRelId,
        owner: { kind: 'relationship', relationshipId: guestHijackRelId },
        transientRelationship: guestHijackRel,
        targetWorkspaceRefId: 'workspace-beta-owner',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: ownerRelId,
      }), undefined, makeGuestSourceWriterContext(guestHijackOpId, ownerBetaRoot, 'prepare', 'workspace.sync.relationship.replace', ownerRelId)))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });

      // 3. Account A pauses/terminates ownerRel (keep files — removed from physicalRetained, receipt & v1 READY remain).
      currentSnapshot = { ...currentSnapshot, relationships: [] };
      await harness.authority.reconcileRetainedBootstraps();

      // Account B (guest) attempting replace with replaceRelationshipId: ownerRelId MUST fail closed with forbidden!
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestHijackRelId,
        owner: { kind: 'relationship', relationshipId: guestHijackRelId },
        transientRelationship: guestHijackRel,
        targetWorkspaceRefId: 'workspace-beta-owner',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: ownerRelId,
      }), undefined, makeGuestSourceWriterContext(guestHijackOpId, ownerBetaRoot, 'prepare', 'workspace.sync.relationship.replace', ownerRelId)))
        .rejects.toMatchObject({ code: 'forbidden' });

      // Guest never received a committed receipt for owner's directory, and owner's receipt & files stay intact.
      await expect(stat(workspaceSyncMaterializationReceiptPath(harness.materializationDirectory, guestHijackRelId, 'beta')))
        .rejects.toMatchObject({ code: 'ENOENT' });
      await expect(inspectCommittedWorkspaceTargetMaterialization({
        targetPath: ownerBetaRoot,
        receiptPath: workspaceSyncMaterializationReceiptPath(harness.materializationDirectory, ownerRelId, 'beta'),
      })).resolves.toMatchObject({ workerCopyCreation: { relationshipId: ownerRelId } });

      // 4. Account B (guest) creates and commits guest's OWN worker copy (v2 READY fact with guest requesterCopyCustody), then releases it.
      const guestOrigRel = makeWorkerRel(guestOrigRelId, 'workspace-beta-guest', true);
      await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestOrigRelId,
        owner: { kind: 'relationship', relationshipId: guestOrigRelId },
        transientRelationship: guestOrigRel,
        targetWorkspaceRefId: 'workspace-beta-guest',
        targetBootstrap: 'materialize_from_source_workspace',
      }), undefined, makeGuestSourceWriterContext(guestOrigOpId, guestBetaRoot, 'prepare', 'workspace.sync.relationship.create'));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: guestOrigRelId, targetWorkspaceRefId: 'workspace-beta-guest', reason: 'relationship_committed',
      }, undefined, makeGuestSourceWriterContext(guestOrigOpId, guestBetaRoot, 'release', 'workspace.sync.relationship.create'));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: guestOrigRelId, targetWorkspaceRefId: 'workspace-beta-guest', reason: 'abort',
      }, undefined, makeGuestSourceWriterContext(guestOrigOpId, guestBetaRoot, 'release', 'workspace.sync.relationship.create'));

      // 5. Installed custodian ('owner') MUST NOT rebind guest's v2 worker copy into installed custody!
      currentSnapshot = { ...currentSnapshot, relationships: [ownerHijackRel] };
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: ownerHijackGuestRelId,
        owner: { kind: 'relationship', relationshipId: ownerHijackGuestRelId },
        transientRelationship: { ...ownerHijackRel, enabled: true },
        targetWorkspaceRefId: 'workspace-beta-guest',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: guestOrigRelId,
      }))).rejects.toMatchObject({ code: 'forbidden' });

      // 6. Account B (guest) replacing guest's OWN v2 worker copy from the same sourceWriter SUCCEEDS and rebinds custody!
      const guestReplaceRel = makeWorkerRel(guestReplaceRelId, 'workspace-beta-guest', true);
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestReplaceRelId,
        owner: { kind: 'relationship', relationshipId: guestReplaceRelId },
        transientRelationship: guestReplaceRel,
        targetWorkspaceRefId: 'workspace-beta-guest',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: guestOrigRelId,
      }), undefined, makeGuestSourceWriterContext(guestReplaceOpId, guestBetaRoot, 'prepare', 'workspace.sync.relationship.replace', guestOrigRelId)))
        .resolves.toMatchObject({ state: 'ready', targetWorkspaceRefId: 'workspace-beta-guest' });
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: guestReplaceRelId, targetWorkspaceRefId: 'workspace-beta-guest', reason: 'relationship_committed',
      }, undefined, makeGuestSourceWriterContext(guestReplaceOpId, guestBetaRoot, 'release', 'workspace.sync.relationship.replace', guestOrigRelId));
      await expect(inspectCommittedWorkspaceTargetMaterialization({
        targetPath: guestBetaRoot,
        receiptPath: workspaceSyncMaterializationReceiptPath(harness.materializationDirectory, guestReplaceRelId, 'beta'),
      })).resolves.toMatchObject({ workerCopyCreation: { relationshipId: guestReplaceRelId } });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refreshes lagged installed target snapshot on cross-machine same-Account replaceRelationshipId before rebinding custody', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-replace-lag-refresh-')));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot);
    await writeFile(join(alphaRoot, 'payload.txt'), 'cross-machine source');

    const oldRelId = deriveWorkspaceSyncRelationshipId('lag-orig-op');
    const newRelId = deriveWorkspaceSyncRelationshipId('lag-next-op');
    const makeRel = (id: string, enabled: boolean) => ({
      v: 1 as const,
      relationshipId: id,
      controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha',
      betaWorkspaceRefId: 'workspace-beta',
      mode: 'keep_both_in_sync' as const,
      contentPolicy,
      enabled,
      createdAtMs: 1,
      updatedAtMs: 1,
      committedAtMs: enabled ? 1 : null,
      provenance: { kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta' },
    });
    const oldRel = makeRel(oldRelId, true);
    const stagedNewRel = makeRel(newRelId, false);
    const baseRefs = [
      { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
      { id: 'workspace-beta', serverId: 'server-1', machineId: 'machine-b', rootPath: betaRoot, createdAtMs: 1 },
    ];
    let cachedSnapshot: ActiveProjectAccountRowsSnapshot = {
      source: 'network',
      accountMode: 'plain',
      workspaceRefs: baseRefs,
      relationships: [oldRel],
      graphRevision: 1,
      organizations: [],
      rows: [],
      loadedAtMs: 1,
      scopeKey: 'owner',
    };
    const refreshedSnapshot: ActiveProjectAccountRowsSnapshot = {
      ...cachedSnapshot,
      relationships: [stagedNewRel],
      graphRevision: 2,
    };
    const refreshProjectSnapshot = vi.fn(async () => {
      cachedSnapshot = refreshedSnapshot;
      return cachedSnapshot;
    });
    const harness = createAuthorityHarness({
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      getProjectSnapshot: () => cachedSnapshot,
      refreshProjectSnapshot,
      materializeRemoteSeed: async ({ operationId, canonicalRoot, materializationReceiptPath, targetFence }) =>
        await materializeLocalWorkspaceSyncSeed({
          operationId, activeServerDir: fixture,
          sourcePath: alphaRoot, targetPath: canonicalRoot,
          materializationReceiptPath, targetFence,
          workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
          registry: createScmBackendRegistry([]),
        }),
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: oldRelId,
        owner: { kind: 'relationship', relationshipId: oldRelId },
        transientRelationship: oldRel,
        targetBootstrap: 'materialize_from_source_workspace',
      }));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: oldRelId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed',
      });
      // Target's cached snapshot is STILL lagged (contains oldRel, lacks stagedNewRel) when replace arrives!
      expect(cachedSnapshot.relationships.map(r => r.relationshipId)).toEqual([oldRelId]);

      const prepared = await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: newRelId,
        owner: { kind: 'relationship', relationshipId: newRelId },
        transientRelationship: { ...stagedNewRel, enabled: true },
        targetBootstrap: 'use_existing',
        replaceRelationshipId: oldRelId,
      }));
      expect(prepared.state).toBe('ready');
      expect(refreshProjectSnapshot).toHaveBeenCalledTimes(1);

      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: newRelId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed',
      });
      await expect(inspectCommittedWorkspaceTargetMaterialization({
        targetPath: betaRoot,
        receiptPath: workspaceSyncMaterializationReceiptPath(harness.materializationDirectory, newRelId, 'beta'),
      })).resolves.toMatchObject({ workerCopyCreation: { relationshipId: newRelId } });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('refreshes installed snapshot in removeCommittedCopyHere without forwarding caller context', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-remove-refresh-no-ctx-')));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    await mkdir(alphaRoot);
    await writeFile(join(alphaRoot, 'payload.txt'), 'remove test');

    const relId = deriveWorkspaceSyncRelationshipId('remove-refresh-op');
    const rel = {
      v: 1 as const,
      relationshipId: relId,
      controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha',
      betaWorkspaceRefId: 'workspace-beta',
      mode: 'keep_both_in_sync' as const,
      contentPolicy,
      enabled: true,
      createdAtMs: 1,
      updatedAtMs: 1,
      committedAtMs: 1,
      provenance: { kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: 'workspace-beta' },
    };
    let currentSnapshot: ActiveProjectAccountRowsSnapshot = {
      source: 'network',
      accountMode: 'plain',
      workspaceRefs: [
        { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
        { id: 'workspace-beta', serverId: 'server-1', machineId: 'machine-b', rootPath: betaRoot, createdAtMs: 1 },
      ],
      relationships: [rel],
      graphRevision: 1,
      organizations: [],
      rows: [],
      loadedAtMs: 1,
      scopeKey: 'owner',
    };
    const callOrder: string[] = [];
    const refreshProjectSnapshot = vi.fn(async (...args: [AbortSignal?, RpcHandlerContext?]) => {
      callOrder.push(`refresh:${args.length}`);
      expect(args[1]).toBeUndefined();
      return currentSnapshot;
    });
    const harness = createAuthorityHarness({
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      getProjectSnapshot: () => currentSnapshot,
      refreshProjectSnapshot,
      assertCommittedCopyRemovalAuthorized: async () => undefined,
      materializeRemoteSeed: async ({ operationId, canonicalRoot, materializationReceiptPath, targetFence }) =>
        await materializeLocalWorkspaceSyncSeed({
          operationId, activeServerDir: fixture,
          sourcePath: alphaRoot, targetPath: canonicalRoot,
          materializationReceiptPath, targetFence,
          workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
          registry: createScmBackendRegistry([]),
        }),
    });
    try {
      await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: relId,
        owner: { kind: 'relationship', relationshipId: relId },
        transientRelationship: rel,
        targetBootstrap: 'materialize_from_source_workspace',
      }));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: relId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed',
      });
      const rootFingerprint = await computeWorkspaceSyncRootFingerprint(betaRoot);
      const signal = new AbortController().signal;
      const context: RpcHandlerContext = {
        signal,
        callerAuthority: 'present_user',
        callerInputAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({
          v: 1, token: 'retire-token',
          binding: {
            accountId: 'owner', custodianAccountId: 'owner',
            authentication: { kind: 'account', tokenEpoch: 0 },
            accountEncryptionMode: 'plain', serverIdentityId: 'server-1',
            machineId: 'machine-b', installationId: 'inst-b',
            actionId: 'projects.worker.copy.retire', requestId: 'req-retire',
            requestEnvelopeDigest: 'A'.repeat(43), admittedMachineRole: 'manage',
            target: { kind: 'machine', machineId: 'machine-b' },
          },
        }),
        localActionContext: {
          actionRequestId: 'req-retire',
          retirePreparedWorkspaceCopy: async () => {
            callOrder.push('retire');
            currentSnapshot = { ...currentSnapshot, relationships: [] };
          },
        },
      };
      await harness.authority.removeCommittedCopyHere({
        actionReceiptId: 'receipt-1',
        actionInput: {
          workspace: { serverId: 'server-1', refId: 'workspace-alpha' },
          machineId: 'machine-a',
          expectedRelationship: rel,
          removeTargetCopy: { workspaceRefId: 'workspace-beta', rootFingerprint },
        },
        signal,
      }, context);
      expect(refreshProjectSnapshot).toHaveBeenCalledTimes(1);
      expect(refreshProjectSnapshot).toHaveBeenCalledWith(signal);
      expect(callOrder).toEqual(['retire', 'refresh:1']);
      await expect(stat(betaRoot)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('permits same-Account custodian replace of a v1 direct-RPC worker copy via signed External Action while failing closed for guests and mismatched targets', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-replace-mixed-custodian-')));
    const alphaRoot = join(fixture, 'alpha');
    const betaRoot = join(fixture, 'beta');
    const otherBetaRoot = join(fixture, 'other-beta');
    await mkdir(alphaRoot);
    await writeFile(join(alphaRoot, 'payload.txt'), 'custodian legacy copy');
    const installation = {
      version: 1 as const,
      createdAt: 1,
      installationId: 'target-installation-mixed',
      publicKey: Buffer.from(tweetnacl.sign.keyPair().publicKey).toString('base64url'),
      privateKey: Buffer.from(tweetnacl.sign.keyPair().secretKey).toString('base64url'),
    };
    const osIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(installation);
    onTestFinished(() => osIdentity.mockRestore());

    const legacyRelId = deriveWorkspaceSyncRelationshipId('custodian-legacy-op');
    const guestReplaceOpId = 'guest-replace-legacy-op';
    const guestReplaceRelId = deriveWorkspaceSyncRelationshipId(guestReplaceOpId);
    const wrongTargetOpId = 'custodian-wrong-target-op';
    const wrongTargetRelId = deriveWorkspaceSyncRelationshipId(wrongTargetOpId);
    const custodianReplaceOpId = 'custodian-replace-legacy-op';
    const custodianReplaceRelId = deriveWorkspaceSyncRelationshipId(custodianReplaceOpId);

    const makeWorkerRel = (id: string, targetRefId: string, enabled = true) => ({
      v: 1 as const,
      relationshipId: id,
      controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha',
      betaWorkspaceRefId: targetRefId,
      mode: 'keep_both_in_sync' as const,
      contentPolicy,
      enabled,
      createdAtMs: 1,
      updatedAtMs: 1,
      committedAtMs: enabled ? 1 : null,
      provenance: { kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: targetRefId },
    });
    const legacyRel = makeWorkerRel(legacyRelId, 'workspace-beta', false);
    let currentSnapshot: ActiveProjectAccountRowsSnapshot = {
      source: 'network',
      accountMode: 'plain',
      workspaceRefs: [
        { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
        { id: 'workspace-beta', serverId: 'server-1', machineId: 'machine-b', rootPath: betaRoot, createdAtMs: 1 },
        { id: 'workspace-beta-other', serverId: 'server-1', machineId: 'machine-b', rootPath: otherBetaRoot, createdAtMs: 1 },
      ],
      relationships: [legacyRel],
      graphRevision: 1,
      organizations: [],
      rows: [],
      loadedAtMs: 1,
      scopeKey: 'owner',
    };
    const harness = createAuthorityHarness({
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      getProjectSnapshot: () => currentSnapshot,
      materializeRemoteSeed: async ({ operationId, canonicalRoot, materializationReceiptPath, targetFence }) =>
        await materializeLocalWorkspaceSyncSeed({
          operationId, activeServerDir: fixture,
          sourcePath: alphaRoot, targetPath: canonicalRoot,
          materializationReceiptPath, targetFence,
          workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
          registry: createScmBackendRegistry([]),
        }),
    });
    const makeSignedReplaceContext = (
      actorAccountId: string,
      opId: string,
      targetRootPath: string,
      phase: 'prepare' | 'release',
      replaceId: string,
    ): RpcHandlerContext => {
      const actionInput = {
        v: 1 as const,
        sourceWorkspaceRefId: 'workspace-alpha',
        targetMachineId: 'machine-b',
        targetPath: targetRootPath,
        mode: 'keep_both_in_sync' as const,
        destinationIntent: 'use_existing' as const,
        contentPolicy,
        purpose: 'worker_clean_copy' as const,
        replaceRelationshipId: replaceId,
      };
      const envelope = ExternalActionRequestEnvelopeSchema.parse({
        v: 1, requestId: opId, target: { kind: 'machine', machineId: 'machine-a' }, input: actionInput,
      });
      const auth = ExternalActionExecutionAuthorizationV1Schema.parse({
        v: 1,
        token: `signed-${actorAccountId}-${opId}`,
        binding: {
          accountId: actorAccountId,
          custodianAccountId: 'owner',
          authentication: { kind: 'account', tokenEpoch: 0 },
          accountEncryptionMode: 'plain',
          serverIdentityId: 'server-1',
          machineId: 'machine-a',
          installationId: 'source-installation-1',
          actionId: 'workspace.sync.relationship.replace',
          requestId: opId,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
          admittedMachineRole: 'manage',
          target: { kind: 'machine', machineId: 'machine-a' },
        },
      });
      const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({
        v: 1,
        sourceWriter: { machineId: 'machine-a', installationId: 'source-installation-1' },
        source: {
          v: 1, phase: 'prepare', operationId: opId, accountServerId: 'server-1',
          sourceMachineId: 'machine-a', sourceRootPath: alphaRoot,
          sourceContext: {
            callerAuthority: 'present_user',
            machineAdmission: {
              actorAccountId, custodianAccountId: 'owner',
              machineId: 'machine-a', installationId: 'source-installation-1',
              role: 'manage', encryptionMode: 'plain',
            },
          },
        },
        target: {
          v: 1, phase, operationId: deriveWorkspaceSyncRelationshipId(opId), accountServerId: 'server-1',
          targetMachineId: 'machine-b', targetRootPath,
        },
      });
      return {
        signal: new AbortController().signal,
        callerAuthority: 'present_user',
        ...(phase === 'prepare' ? { callerInputAuthorization: auth } : {}),
        workspaceSyncSourceWriterTargetRouting: routing,
        machineAdmission: {
          actorAccountId: phase === 'release' ? 'owner' : actorAccountId,
          custodianAccountId: 'owner',
          machineId: phase === 'release' ? 'machine-a' : 'machine-b',
          installationId: phase === 'release' ? 'source-installation-1' : installation.installationId,
          role: 'manage',
          encryptionMode: 'plain',
        },
        verifyMachineAdmissionCurrent: async () => true,
      };
    };

    try {
      // 1. Installed custodian creates a direct-RPC worker copy (writes v: 1 READY fact) and commits it.
      await harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: legacyRelId,
        owner: { kind: 'relationship', relationshipId: legacyRelId },
        transientRelationship: { ...legacyRel, enabled: true },
        targetWorkspaceRefId: 'workspace-beta',
        targetBootstrap: 'materialize_from_source_workspace',
      }));
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: legacyRelId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed',
      });
      // Retire from active graph so replace is permitted against the retained v: 1 READY fact.
      currentSnapshot = { ...currentSnapshot, relationships: [] };
      await harness.authority.reconcileRetainedBootstraps();

      // 2. Cross-Account guest attempting signed External Action replace of owner's v: 1 copy MUST fail closed.
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestReplaceRelId,
        owner: { kind: 'relationship', relationshipId: guestReplaceRelId },
        transientRelationship: makeWorkerRel(guestReplaceRelId, 'workspace-beta', true),
        targetWorkspaceRefId: 'workspace-beta',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: legacyRelId,
      }), undefined, makeSignedReplaceContext('guest', guestReplaceOpId, betaRoot, 'prepare', legacyRelId)))
        .rejects.toMatchObject({ code: 'forbidden' });

      // 3. Same installed custodian targeting a mismatched endpoint ref MUST fail closed.
      await mkdir(otherBetaRoot);
      const wrongTargetStaged = makeWorkerRel(wrongTargetRelId, 'workspace-beta-other', false);
      currentSnapshot = { ...currentSnapshot, relationships: [wrongTargetStaged] };
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: wrongTargetRelId,
        owner: { kind: 'relationship', relationshipId: wrongTargetRelId },
        transientRelationship: makeWorkerRel(wrongTargetRelId, 'workspace-beta-other', true),
        targetWorkspaceRefId: 'workspace-beta-other',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: legacyRelId,
      }), undefined, makeSignedReplaceContext('owner', wrongTargetOpId, otherBetaRoot, 'prepare', legacyRelId)))
        .rejects.toMatchObject({ code: 'forbidden' });

      // 4. Same installed custodian replacing the v: 1 copy via signed External Action MUST succeed and rebind custody!
      const custodianReplaceStaged = makeWorkerRel(custodianReplaceRelId, 'workspace-beta', false);
      currentSnapshot = { ...currentSnapshot, relationships: [custodianReplaceStaged] };
      await expect(harness.authority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: custodianReplaceRelId,
        owner: { kind: 'relationship', relationshipId: custodianReplaceRelId },
        transientRelationship: makeWorkerRel(custodianReplaceRelId, 'workspace-beta', true),
        targetWorkspaceRefId: 'workspace-beta',
        targetBootstrap: 'use_existing',
        replaceRelationshipId: legacyRelId,
      }), undefined, makeSignedReplaceContext('owner', custodianReplaceOpId, betaRoot, 'prepare', legacyRelId)))
        .resolves.toMatchObject({ state: 'ready', targetWorkspaceRefId: 'workspace-beta' });
      await harness.authority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: custodianReplaceRelId, targetWorkspaceRefId: 'workspace-beta', reason: 'relationship_committed',
      }, undefined, makeSignedReplaceContext('owner', custodianReplaceOpId, betaRoot, 'release', legacyRelId));
      await expect(inspectCommittedWorkspaceTargetMaterialization({
        targetPath: betaRoot,
        receiptPath: workspaceSyncMaterializationReceiptPath(harness.materializationDirectory, custodianReplaceRelId, 'beta'),
      })).resolves.toMatchObject({ workerCopyCreation: { relationshipId: custodianReplaceRelId } });
    } finally {
      await harness.authority.releaseAllRetainedBootstraps();
      await harness.cleanup();
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('delegates managed-target replaceRelationshipId READY-fact custody to native child while keeping parent active-predecessor checks', async () => {
    const fixture = await realpath(await mkdtemp(join(tmpdir(), 'workspace-sync-replace-managed-native-')));
    const alphaRoot = join(fixture, 'alpha');
    const managedBetaRoot = join(fixture, 'managed-beta');
    await mkdir(alphaRoot);
    await writeFile(join(alphaRoot, 'payload.txt'), 'managed native copy');
    const installation = {
      version: 1 as const,
      createdAt: 1,
      installationId: 'managed-controller-inst-1',
      publicKey: Buffer.from(tweetnacl.sign.keyPair().publicKey).toString('base64url'),
      privateKey: Buffer.from(tweetnacl.sign.keyPair().secretKey).toString('base64url'),
    };
    const osIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(installation);
    onTestFinished(() => osIdentity.mockRestore());

    const origOpId = 'managed-orig-op';
    const origRelId = deriveWorkspaceSyncRelationshipId(origOpId);
    const replaceOpId = 'managed-replace-op';
    const replaceRelId = deriveWorkspaceSyncRelationshipId(replaceOpId);
    const guestReplaceOpId = 'managed-guest-replace-op';
    const guestReplaceRelId = deriveWorkspaceSyncRelationshipId(guestReplaceOpId);

    const managedBetaWorkspace = {
      id: 'workspace-beta-managed',
      serverId: 'server-1',
      v: 2 as const,
      kind: 'managed' as const,
      managedId: 'managed-target-1',
      controller: { machineId: 'machine-b', installationId: installation.installationId },
      rootPath: managedBetaRoot,
      createdAtMs: 1,
    };
    const makeWorkerRel = (id: string, enabled = true) => ({
      v: 1 as const,
      relationshipId: id,
      controllerMachineId: 'machine-a',
      alphaWorkspaceRefId: 'workspace-alpha',
      betaWorkspaceRefId: managedBetaWorkspace.id,
      mode: 'keep_both_in_sync' as const,
      contentPolicy,
      enabled,
      createdAtMs: 1,
      updatedAtMs: 1,
      committedAtMs: enabled ? 1 : null,
      provenance: { kind: 'worker_clean_copy' as const, sourceWorkspaceRefId: 'workspace-alpha', targetWorkspaceRefId: managedBetaWorkspace.id },
    });
    const origRel = makeWorkerRel(origRelId, true);
    let currentSnapshot: ActiveProjectAccountRowsSnapshot = {
      source: 'network',
      accountMode: 'plain',
      workspaceRefs: [
        { id: 'workspace-alpha', serverId: 'server-1', machineId: 'machine-a', rootPath: alphaRoot, createdAtMs: 1 },
        managedBetaWorkspace,
      ],
      relationships: [origRel],
      graphRevision: 1,
      organizations: [],
      rows: [],
      loadedAtMs: 1,
      scopeKey: 'owner',
    };
    let childSnapshot: ActiveProjectAccountRowsSnapshot | null = currentSnapshot;
    const childMaterializationDirectory = join(fixture, 'child-materialization');
    const childRootOwnership = createWorkspaceRootOwnershipManager({ lockDirectory: join(fixture, 'child-locks') });
    const nativeChild = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      localManagedTarget: { managedId: managedBetaWorkspace.managedId, controller: managedBetaWorkspace.controller },
      getProjectSnapshot: () => childSnapshot,
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      bootstrap: {
        materializationDirectory: childMaterializationDirectory,
        rootOwnershipManager: childRootOwnership,
        materializeRemoteSeed: async ({ operationId, canonicalRoot, materializationReceiptPath, targetFence }) =>
          await materializeLocalWorkspaceSyncSeed({
            operationId, activeServerDir: fixture,
            sourcePath: alphaRoot, targetPath: canonicalRoot,
            materializationReceiptPath, targetFence,
            workspaceTransfer: { includeIgnoredMode: 'include_selected', ignoredIncludeGlobs: [] },
            registry: createScmBackendRegistry([]),
          }),
      },
    });
    const nativePrepareSpy = vi.fn(nativeChild.prepareBootstrapHere);
    const parentMaterializationDirectory = join(fixture, 'parent-materialization');
    const parentRootOwnership = createWorkspaceRootOwnershipManager({ lockDirectory: join(fixture, 'parent-locks') });
    const parentAuthority = createWorkspaceSyncTargetAuthority({
      localServerId: 'server-1',
      localMachineId: 'machine-b',
      localAccountId: 'owner',
      getProjectSnapshot: () => currentSnapshot,
      callMachineRpc: async () => { throw new Error('unexpected machine RPC'); },
      resolveNativeTargetExecution: async () => ({
        ...nativeChild,
        replaceSnapshot: async next => { childSnapshot = next; },
        prepareBootstrapHere: nativePrepareSpy,
      }),
      bootstrap: {
        materializationDirectory: parentMaterializationDirectory,
        rootOwnershipManager: parentRootOwnership,
      },
    });
    const makeManagedContext = (
      actorAccountId: string,
      opId: string,
      phase: 'prepare' | 'release',
      actionId: 'workspace.sync.relationship.create' | 'workspace.sync.relationship.replace',
      replaceId?: string,
    ): RpcHandlerContext => {
      const actionInput = {
        v: 1 as const,
        sourceWorkspaceRefId: 'workspace-alpha',
        targetMachineId: 'machine-b',
        targetPath: managedBetaRoot,
        mode: 'keep_both_in_sync' as const,
        destinationIntent: replaceId ? 'use_existing' as const : 'materialize_from_source_workspace' as const,
        contentPolicy,
        purpose: 'worker_clean_copy' as const,
        ...(replaceId ? { replaceRelationshipId: replaceId } : {}),
      };
      const envelope = ExternalActionRequestEnvelopeSchema.parse({
        v: 1, requestId: opId, target: { kind: 'machine', machineId: 'machine-a' }, input: actionInput,
      });
      const auth = ExternalActionExecutionAuthorizationV1Schema.parse({
        v: 1,
        token: `managed-${actorAccountId}-${opId}`,
        binding: {
          accountId: actorAccountId,
          custodianAccountId: 'owner',
          authentication: { kind: 'account', tokenEpoch: 0 },
          accountEncryptionMode: 'plain',
          serverIdentityId: 'server-1',
          machineId: 'machine-a',
          installationId: 'source-installation-1',
          actionId,
          requestId: opId,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
          admittedMachineRole: 'manage',
          target: { kind: 'machine', machineId: 'machine-a' },
        },
      });
      const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({
        v: 1,
        sourceWriter: { machineId: 'machine-a', installationId: 'source-installation-1' },
        source: {
          v: 1, phase: 'prepare', operationId: opId, accountServerId: 'server-1',
          sourceMachineId: 'machine-a', sourceRootPath: alphaRoot,
          sourceContext: {
            callerAuthority: 'present_user',
            machineAdmission: {
              actorAccountId, custodianAccountId: 'owner',
              machineId: 'machine-a', installationId: 'source-installation-1',
              role: 'manage', encryptionMode: 'plain',
            },
          },
        },
        target: {
          v: 1, phase, operationId: deriveWorkspaceSyncRelationshipId(opId), accountServerId: 'server-1',
          targetMachineId: 'machine-b', targetRootPath: managedBetaRoot,
          targetManaged: { managedId: managedBetaWorkspace.managedId, controller: managedBetaWorkspace.controller },
        },
      });
      return {
        signal: new AbortController().signal,
        callerAuthority: 'present_user',
        ...(phase === 'prepare' ? { callerInputAuthorization: auth } : {}),
        workspaceSyncSourceWriterTargetRouting: routing,
        machineAdmission: {
          actorAccountId: phase === 'release' ? 'owner' : actorAccountId,
          custodianAccountId: 'owner',
          machineId: phase === 'release' ? 'machine-a' : 'machine-b',
          installationId: phase === 'release' ? 'source-installation-1' : installation.installationId,
          role: 'manage',
          encryptionMode: 'plain',
        },
        verifyMachineAdmissionCurrent: async () => true,
      };
    };

    try {
      // 1. Materialize & commit original managed worker copy: READY fact is written ONLY to childMaterializationDirectory, NOT parent!
      await parentAuthority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: origRelId,
        owner: { kind: 'relationship', relationshipId: origRelId },
        transientRelationship: origRel,
        targetWorkspaceRefId: managedBetaWorkspace.id,
        targetBootstrap: 'materialize_from_source_workspace',
      }), undefined, makeManagedContext('owner', origOpId, 'prepare', 'workspace.sync.relationship.create'));
      await parentAuthority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: origRelId, targetWorkspaceRefId: managedBetaWorkspace.id, reason: 'relationship_committed',
      }, undefined, makeManagedContext('owner', origOpId, 'release', 'workspace.sync.relationship.create'));

      // 2. While origRel is STILL active on the parent, replace MUST fail with bootstrap_definition_conflict BEFORE calling native child.
      nativePrepareSpy.mockClear();
      currentSnapshot = { ...currentSnapshot, relationships: [origRel, makeWorkerRel(replaceRelId, false)] };
      await expect(parentAuthority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: replaceRelId,
        owner: { kind: 'relationship', relationshipId: replaceRelId },
        transientRelationship: makeWorkerRel(replaceRelId, true),
        targetWorkspaceRefId: managedBetaWorkspace.id,
        targetBootstrap: 'use_existing',
        replaceRelationshipId: origRelId,
      }), undefined, makeManagedContext('owner', replaceOpId, 'prepare', 'workspace.sync.relationship.replace', origRelId)))
        .rejects.toMatchObject({ code: 'bootstrap_definition_conflict' });
      expect(nativePrepareSpy).not.toHaveBeenCalled();

      // 3. Retire origRel from active snapshot and release it on parent + native child.
      currentSnapshot = { ...currentSnapshot, relationships: [] };
      childSnapshot = currentSnapshot;
      await parentAuthority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: origRelId, targetWorkspaceRefId: managedBetaWorkspace.id, reason: 'abort',
      }, undefined, makeManagedContext('owner', origOpId, 'release', 'workspace.sync.relationship.create'));

      // 4. Cross-Account guest replace MUST still fail closed with forbidden (enforced by native child against childMaterializationDirectory!).
      await expect(parentAuthority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: guestReplaceRelId,
        owner: { kind: 'relationship', relationshipId: guestReplaceRelId },
        transientRelationship: makeWorkerRel(guestReplaceRelId, true),
        targetWorkspaceRefId: managedBetaWorkspace.id,
        targetBootstrap: 'use_existing',
        replaceRelationshipId: origRelId,
      }), undefined, makeManagedContext('guest', guestReplaceOpId, 'prepare', 'workspace.sync.relationship.replace', origRelId)))
        .rejects.toMatchObject({ code: 'forbidden' });
      expect(nativePrepareSpy).toHaveBeenCalledTimes(1);

      // 5. Owning Account replace MUST bypass parent-side READY-fact lookup and succeed via native child!
      const stagedReplace = makeWorkerRel(replaceRelId, false);
      currentSnapshot = { ...currentSnapshot, relationships: [stagedReplace] };
      await expect(parentAuthority.prepareBootstrapHere(prepareRequest({
        bootstrapOperationId: replaceRelId,
        owner: { kind: 'relationship', relationshipId: replaceRelId },
        transientRelationship: makeWorkerRel(replaceRelId, true),
        targetWorkspaceRefId: managedBetaWorkspace.id,
        targetBootstrap: 'use_existing',
        replaceRelationshipId: origRelId,
      }), undefined, makeManagedContext('owner', replaceOpId, 'prepare', 'workspace.sync.relationship.replace', origRelId)))
        .resolves.toMatchObject({ state: 'ready', targetWorkspaceRefId: managedBetaWorkspace.id });
      await parentAuthority.releaseBootstrapHere({
        v: 1, bootstrapOperationId: replaceRelId, targetWorkspaceRefId: managedBetaWorkspace.id, reason: 'relationship_committed',
      }, undefined, makeManagedContext('owner', replaceOpId, 'release', 'workspace.sync.relationship.replace', origRelId));
      await expect(inspectCommittedWorkspaceTargetMaterialization({
        targetPath: managedBetaRoot,
        receiptPath: workspaceSyncMaterializationReceiptPath(childMaterializationDirectory, replaceRelId, 'beta'),
      })).resolves.toMatchObject({ workerCopyCreation: { relationshipId: replaceRelId } });
    } finally {
      await parentAuthority.releaseAllRetainedBootstraps();
      await nativeChild.releaseAllRetainedBootstraps();
      await rm(fixture, { recursive: true, force: true });
    }
  });
});
