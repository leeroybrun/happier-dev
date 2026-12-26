import { readOwnInstallationRecipient } from '@/daemon/externalActions/openInstalledControllerCodec';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import axios from 'axios';
import { readAgentIsolationMemberBindingForAccount } from '@/daemon/agentIsolation/memberBindings';
import { join } from 'node:path';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { Duplex } from 'node:stream';
import { resolveSessionHolderExecutablePath } from '@happier-dev/iroh-native/node';
import { resolveProcessCustodySupportExecutable } from '@/subprocess/supervision/processCustody';
import { spawnSessionHolderChild } from '@/subprocess/supervision/sessionHolder';
import { registerSessionTargetWorkspace } from '@/daemon/sessions/sessionTargetWorkspaces';
import { scanWorkspaceManifest } from '@/scm/workspace/workspaceExportPackaging/scanWorkspaceManifest';
import { runScmExecutable } from '@/testkit/scm/scmBackendContractFixtures';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import tweetnacl from 'tweetnacl';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { createApiSessionSocketStub, resolveApiSessionSocketDefaultAck } from '@/testkit/backends/apiSessionSocketHarness';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, MachineUpdateOperationProtocolCapabilitiesResponseV1Schema } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent, createDirectRouteGrantSigningInputV2 } from '@happier-dev/protocol';
import { ProjectAccountRelationshipGraphV1Schema, ProjectAccountRowV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { createPlainProjectAccountRefRow } from '@/workspaces/projectAccountRows.testkit';
import { readProjectAccountRows } from '@/workspaces/projectAccountRows';
import { sealExternalActionRequesterAccountContextV1, sealSessionRequesterHandoffWorkspaceCaptureRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { readMachineActionRpcResult } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { readRequesterAccountActionContext, requesterActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createRequesterHopAccount } from '@/testkit/auth/requesterHop';
import { encodeRequesterCredentials, writeStoredCredentialsForServerId } from '@/persistence';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { dispatchOriginalAccountAction, prepareExternalActionHandoffPreflightAuthorization } from '@/api/externalActionExecutionAuthorization';
import { createWorkspaceSyncRelationshipCredentialCustody } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { recoverPrivateWorkspaceSyncExecutions } from './recoverPrivateWorkspaceSyncExecutions';
import { workspaceCheckoutNativeBoundary as native } from '@/workspaces/activation/workspaceCheckoutNative.testkit';
import { createRequesterWorkspaceSyncFixture } from './createRequesterWorkspaceSyncFixture.testkit';
import { prepareProjectServiceMoveChildren } from '@/daemon/local/services/actions/projectServiceMoveChildren';
import { ProjectServiceRelocateInputV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { deriveWorkspaceSyncRelationshipId } from '@happier-dev/protocol/workspaces/workspaceSyncAdmissionV1';
import { registerMachineWorkspaceSyncRpcHandlers, resolvePrivateWorkspaceSyncTargetExecution } from '@/api/machine/rpcHandlers.workspaceSync';
import { authorizeMachineRpcRequest } from '@/api/machine/machineRpcAuthorization';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { WorkspaceSyncSourceWriterTargetRoutingV1Schema, SessionActionRpcOriginV1Schema } from '@happier-dev/protocol/socketRpc';
import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
import { WorkspaceSyncRelationshipCreateResultV1Schema, WorkspaceSyncRelationshipFlushActionOutputV1Schema, WorkspaceSyncRelationshipsListRpcResultV1Schema, SessionHandoffWorkspaceCaptureResultV3Schema, WorkspaceSyncTargetBootstrapPrepareV1Schema, WorkspaceSyncTargetBootstrapPrepareResultV1Schema, WorkspaceSyncTargetBootstrapReleaseV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { WorkspaceSyncController } from '@/workspaces/sync/workspaceSyncController';
import { deriveWorkspaceSyncEndpointId } from '@/workspaces/sync/transport/workspaceSyncBrokerProtocol';
import { computeWorkspaceSyncRootFingerprint } from '@/workspaces/sync/workspaceSyncTargetBootstrap';

const socketIo = vi.hoisted(() => vi.fn());
const executionBoundary = vi.hoisted(() => ({ member: true, denyWorkspacePromotion: false,
  recovery: undefined as undefined | { pending: boolean; root: string; calls: number } }));
vi.mock('socket.io-client', () => ({ io: socketIo }));
vi.mock('node:fs', async original => {
  const actual = await original<typeof import('node:fs')>();
  const { requesterWorkspaceSyncInstallationFilesystemBoundary } = await import('./requesterWorkspaceSyncFilesystem.testkit');
  return { ...requesterWorkspaceSyncInstallationFilesystemBoundary(actual),
    existsSync: (path: Parameters<typeof actual.existsSync>[0]) => executionBoundary.recovery
      && String(path).endsWith('/happier-process-custody') ? true : actual.existsSync(path) };
});
// Only OS accounts, filesystem traversal and fork/exec are substituted. The
// installed receiver, requester Account admission, common native preparation,
// framed worker, controller and Account-row transaction all remain real.
vi.mock('node:fs/promises', async original => {
  const actual = await original<typeof import('node:fs/promises')>();
  const { workspaceCheckoutFilesystemBoundary, workspaceCheckoutNativeBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  const { readRequesterWorkspaceSyncAccountFile } = await import('./requesterWorkspaceSyncFilesystem.testkit');
  const filesystem = workspaceCheckoutFilesystemBoundary(actual);
  return { ...filesystem, readFile: (path: unknown, ...args: unknown[]) =>
    readRequesterWorkspaceSyncAccountFile(workspaceCheckoutNativeBoundary.accountLookups, path, args[0])
      ?? filesystem.readFile(path, ...args) };
});
vi.mock('../../../../../packages/cli-common/src/process/execFileWithDeadline', async original => {
  const actual = await original<typeof import('../../../../../packages/cli-common/src/process/execFileWithDeadline')>();
  const { requesterWorkspaceSyncExecBoundary } = await import('./requesterWorkspaceSyncProcess.testkit');
  return { ...actual, execFileWithDeadline: (...args: Parameters<typeof actual.execFileWithDeadline>) =>
    requesterWorkspaceSyncExecBoundary(actual, args) };
});
vi.mock('node:child_process', async original => {
  const actual = await original<typeof import('node:child_process')>();
  const { spawnRequesterWorkspaceSyncProcessBoundary } = await import('./requesterWorkspaceSyncProcess.testkit');
  return { ...actual, spawn: (command: string, args: readonly string[], options: import('node:child_process').SpawnOptions) => {
    if (executionBoundary.recovery && (args[0] === 'workspace-confined-inspect' || args[0] === 'workspace-confined-recover')) {
      const recovery = executionBoundary.recovery;
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(),
        stderr: new PassThrough(), kill: () => true });
      let input: { operationId: string; recoveryDirectory: string } | undefined;
      child.stdin.on('data', (bytes: Buffer) => {
        if (!input) {
          input = JSON.parse(bytes.toString()) as typeof input;
          child.stdout.write(JSON.stringify({ v: 1, t: 'workspace-confined-prepared' }) + '\n');
        } else {
          const request = input;
          void (async () => {
            const result = args[0] === 'workspace-confined-inspect'
              ? { status: 'recovery_record', operationId: request.operationId, rootPath: recovery.root }
              : recovery.pending ? { status: 'recovery_needed', recoveryPath: join(recovery.root, 'displaced') }
                : { status: 'settled' };
            if (args[0] === 'workspace-confined-recover') {
              recovery.calls++;
              if (!recovery.pending) await rm(join(request.recoveryDirectory, `workspace-recovery-${request.operationId}.json`));
            }
            child.stdout.end(JSON.stringify({ v: 1, t: 'workspace-confined-result', ...result }) + '\n');
            child.stderr.end(); child.emit('close', 0, null);
          })().catch(error => child.emit('error', error));
        }
      });
      // The native process/pipe ABI is the substituted OS boundary.
      return child as unknown as ReturnType<typeof actual.spawn>;
    }
    return spawnRequesterWorkspaceSyncProcessBoundary(actual, command, args, options, executionBoundary.member);
  } };
});
async function startRetainedReturnGuest(setup: Awaited<ReturnType<typeof createRequesterWorkspaceSyncFixture>>) {
  const directory = await mkdtemp(join(tmpdir(), 'native-return-capture-'));
  const guestRoot = join(directory, 'guest');
  await mkdir(guestRoot);
  runScmExecutable(guestRoot, 'git', ['init', '-q']);
  await writeFile(join(guestRoot, '.gitignore'), 'ignored.txt\n');
  await writeFile(join(guestRoot, 'ignored.txt'), 'sandbox-only ignored bytes');
  await writeFile(join(guestRoot, 'returned.txt'), 'sandbox bytes');
  runScmExecutable(guestRoot, 'git', ['add', 'returned.txt']);
  runScmExecutable(guestRoot, 'git', ['-c', 'user.name=Return fixture', '-c', 'user.email=return-fixture@example.test', 'commit', '-qm', 'base']);
  const baseline = await scanWorkspaceManifest({ workspaceRoot: guestRoot, safeFilterPolicy: { excludeAdministrativePaths: true } });
  const holderPath = resolveSessionHolderExecutablePath()!;
  const helperPath = resolveProcessCustodySupportExecutable('linux')!;
  const lifetime = new AbortController();
  const sessionId = 'native-return-session';
  const target = { id: sessionId, holderPath, helperPath, socketDirectory: directory,
    exec: (command: string) => new Promise<{ status: number; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn('sh', ['-c', command], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = ''; let stderr = '';
      child.stdout.on('data', bytes => { stdout += bytes.toString(); });
      child.stderr.on('data', bytes => { stderr += bytes.toString(); });
      child.once('error', reject); child.once('close', status => resolve({ status: status ?? 1, stdout, stderr }));
    }),
    openChannel: (argv: readonly string[]) => {
      const child = spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] });
      const channel = Duplex.from({ readable: child.stdout, writable: child.stdin });
      child.once('close', () => channel.destroy()); return channel;
    },
  };
  const primarySocketPath = join(directory, 'holder.sock');
  const agent = spawnSessionHolderChild({ executablePath: holderPath, socketPath: primarySocketPath,
    command: 'sleep', args: ['600'], cwd: guestRoot, target });
  await new Promise<void>((resolve, reject) => { agent.once('spawn', resolve); agent.once('error', reject); });
  registerSessionTargetWorkspace({ sessionId, lifetime: lifetime.signal, primarySocketPath, target,
    workspace: { hostRoot: setup.sourcePath, targetRoot: guestRoot }, baseline });
  onTestFinished(async () => { lifetime.abort(); await agent.terminateGroup({ graceMs: 100 }); await rm(directory, { recursive: true, force: true }); });
  const context: RpcHandlerContext = { signal: lifetime.signal, callerAuthority: 'present_user',
    callerInputAuthorization: setup.account.authorization, verifyMachineAdmissionCurrent: async () => true,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'use', encryptionMode: 'plain' } };
  return { sessionId, agent, context, baseline };
}

// Native and HTTP boundaries stay installed until every fixture's onTestFinished cleanup settles.
beforeEach(() => { native.reset(); vi.restoreAllMocks(); executionBoundary.recovery = undefined; executionBoundary.denyWorkspacePromotion = false; });

it.skipIf(process.platform !== 'linux')('captures only a retained Session into the requester member and releases SOURCE custody after failed TARGET preparation', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', socketIo,
    realMemberProcess: { denyWorkspacePromotion: () => executionBoundary.denyWorkspacePromotion } });
  const { sessionId, agent, context, baseline } = await startRetainedReturnGuest(setup);
  const captured = await setup.fixture.parent.workspaceSync.captureSessionWorkspaceReturn!({ sessionId }, context);
  expect(captured.workspace.rootPath.startsWith(setup.member.workspaceRoot + '/')).toBe(true);
  expect(captured.baseline).toEqual(baseline);
  expect(captured.excludedPaths).toContain('ignored.txt');
  expect(await native.identity.run('member', () => readFile(join(captured.workspace.rootPath, 'returned.txt'), 'utf8'))).toBe('sandbox bytes');
  await expect(native.identity.run('member', () => readFile(join(captured.workspace.rootPath, 'ignored.txt'))))
    .rejects.toMatchObject({ code: 'ENOENT' });
  await expect(setup.fixture.parent.workspaceSync.captureSessionWorkspaceReturn!({ sessionId: 'unretained' }, context))
    .rejects.toMatchObject({ code: 'workspace_source_operation_unavailable' });
  expect(await agent.request({ op: 'status' })).toMatchObject({ ok: true, exit: null });
  const retained = setup.fixture.parent.handoffAdapter.listPrivateExecutions?.().find(value => value.input.sourceWorkspaceRefId === captured.workspace.workspaceId);
  expect(retained).toBeDefined();
  // An independently selected destination cannot borrow this capture's native
  // checkout. The ordinary SOURCE failure path must settle its native loan
  // before closing the temporary source worker and rolling back its stage.
  await expect(setup.fixture.parent.handoffAdapter.prepare({ ...retained!.input,
    targetWorkspaceRefId: setup.targetRef.id, targetRootPath: setup.targetPath }))
    .rejects.toMatchObject({ code: 'workspace_private_checkout_required' });
  expect(setup.fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: retained!.input.operationId })).toBeNull();
  await expect(native.identity.run('member', () => readFile(join(captured.workspace.rootPath, 'returned.txt'))))
    .rejects.toMatchObject({ code: 'ENOENT' });
  expect((await readProjectAccountRows({ credentials: setup.credentials, serverId: setup.installed.homeServerIdentityId,
    selection: { kinds: ['workspace-ref'] } })).workspaceRefs.some(ref => ref.id === captured.workspace.workspaceId)).toBe(false);
  // A real member filesystem refusal after bytes arrived must roll back the
  // materializer's stage and release the existing capture, before publication.
  const rootsBeforeFailure = await native.identity.run('member', () => readdir(setup.member.workspaceRoot));
  executionBoundary.denyWorkspacePromotion = true;
  await expect(setup.fixture.parent.workspaceSync.captureSessionWorkspaceReturn!({ sessionId }, context))
    .rejects.toMatchObject({ code: 'EACCES' });
  executionBoundary.denyWorkspacePromotion = false;
  expect(setup.fixture.parent.handoffAdapter.listPrivateExecutions?.().filter(value => value.execution.onSourceRootReleased)).toEqual([]);
  expect(await native.identity.run('member', () => readdir(setup.member.workspaceRoot))).toEqual(rootsBeforeFailure);
}, 240_000); // The existing native composition lane's budget covers two worker preparations.

it.skipIf(process.platform !== 'linux')('copies on a retained Project after returning the Session', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', socketIo, realMemberProcess: {},
    remoteTarget: true, targetCustodianAccountId: 'member-a', workerCleanCopy: true, originalActionHomeHttp: true });
  const { sessionId, context } = await startRetainedReturnGuest(setup);
  const captured = await setup.fixture.parent.workspaceSync.captureSessionWorkspaceReturn!({ sessionId }, context);
  const adapter = setup.fixture.parent.handoffAdapter;
  const retained = adapter.listPrivateExecutions?.().find(value => value.input.sourceWorkspaceRefId === captured.workspace.workspaceId);
  if (!retained) throw new Error('Session return did not acquire SOURCE custody');

  const { operationId } = retained.input;
  const prepared = await adapter.prepare(retained.input);
  await adapter.finalize({ operationId, prepared });
  await adapter.commit({ operationId, prepared });
  expect(adapter.resolvePrivateExecution?.({ operationId })).toBeNull();

  const invocation = await setup.prepareInvocation({ ...setup.request, operationId: 'member-sync-after-return' });
  const result = await setup.executeNativeRelationshipAction(invocation);
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { created: true } });
  const persisted = await readProjectAccountRows({ credentials: setup.credentials,
    serverId: setup.installed.homeServerIdentityId, selection: { kinds: ['workspace-ref', 'relationship-graph'] } });
  expect(persisted.relationships).toEqual([expect.objectContaining({
    alphaWorkspaceRefId: setup.sourceRef.id, betaWorkspaceRefId: setup.targetRef.id, committedAtMs: expect.any(Number),
  })]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
}, 240_000);

it.skipIf(process.platform !== 'linux').each(['requester', 'installed', 'deleted folder'] as const)('settles the normal SOURCE list after %s lifecycle Actions through two daemon compositions', async origin => {
  const owner = origin === 'requester' ? origin : 'installed';
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget: true, socketIo });
  const created = WorkspaceSyncRelationshipCreateResultV1Schema.parse(owner === 'installed'
    ? await setup.fixture.parent.workspaceSync.relationshipOwner.create(setup.request)
    : await setup.rpc.handleRequest({
    method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: setup.request, callerAuthority: 'present_user', callerInputAuthorization: setup.authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'member-a', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'manage', encryptionMode: 'plain' },
  }));
  // The installed Account has consumed the creation push before the next
  // requester Action, as on the loaded controller in REPLAY84.
  await readProjectAccountRows({ credentials: setup.installed.bootstrap.credentials,
    serverId: setup.installed.serverId, publication: 'installed' });
  // Both daemon compositions participate: SOURCE owns the installed/native
  // list and retained requester graph; TARGET receives the physical phases.
  expect(setup.fixture.targetParent).toBeDefined();
  const admission = { actorAccountId: 'member-a', custodianAccountId: 'member-a', machineId: setup.installed.machineId,
    installationId: setup.installed.installation.installationId, role: 'manage' as const, encryptionMode: 'plain' as const };
  const list = async () => WorkspaceSyncRelationshipsListRpcResultV1Schema.parse(await setup.rpc.handleRequest({
    method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIPS_LIST}`,
    params: { workspaceRefId: setup.sourceRef.id }, callerAuthority: 'present_user', machineAdmission: admission,
  }, undefined, 'authenticated_home_socket'));
  const invoke = async (method: string, params: { relationshipId: string }) => {
    if (owner === 'installed') {
      if (origin === 'deleted folder' && method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE) {
        return setup.fixture.parent.workspaceSync.stopLinksOfFolder!(setup.sourceRef.rootPath, { signal: new AbortController().signal,
          callerAuthority: 'present_user', machineAdmission: admission, verifyMachineAdmissionCurrent: async () => true });
      }
      if (method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE) return setup.fixture.parent.workspaceSync.relationshipOwner.stop(params.relationshipId);
      return setup.fixture.parent.workspaceSync.relationshipOwner.setEnabled(params.relationshipId, method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_RESUME);
    }
    const actionId = method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE ? 'workspace.sync.relationship.terminate'
      : method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_PAUSE ? 'workspace.sync.relationship.disable' : 'workspace.sync.relationship.enable';
    const envelope = { v: 1 as const, requestId: `lifecycle-${actionId}`, target: setup.wire.binding.target,
      input: { controllerMachineId: setup.installed.machineId, relationshipId: params.relationshipId } };
    const wire = setup.adoptHomeAuthorization({ ...setup.wire, token: `root-${actionId}`, binding: { ...setup.wire.binding,
      actionId, requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } });
    // The UI seals each Action's own root for its RPC. Reusing the creation
    // authorization or invoking a bare handler exercises a different owner.
    const authorization = sealExternalActionRequesterAccountContextV1({ authorization: wire,
      purpose: { kind: 'machine_rpc', method, params }, credentials: await encodeRequesterCredentials(setup.credentials), accountProofKeys: resolveAccountProofKeys(setup.credentials),
      ...await readOwnInstallationRecipient(setup.installed.installation), randomBytes: tweetnacl.randomBytes });
    return setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${method}`, params,
      callerAuthority: 'present_user', callerInputAuthorization: authorization, machineAdmission: admission });
  };
  const lifecycle = async (method: string) => {
    const before = setup.requesterRowRequests.length;
    const result = await invoke(method, { relationshipId: created.relationshipId });
    if (owner === 'requester') expect(result).toEqual({ ok: true });
    if (owner !== 'installed') return;
    const requests = setup.requesterRowRequests.slice(before);
    const mutationIndex = requests.findIndex(event => event.path.endsWith('/mutate'));
    expect(mutationIndex).toBeGreaterThanOrEqual(0);
    const postWriteReads = requests.slice(mutationIndex + 1).filter(event =>
      event.path.endsWith('/list') || event.path.endsWith('/read'));
    expect(postWriteReads, `${owner} lifecycle must reconcile its acknowledged rows`).toHaveLength(0);
  };
  expect((await list()).relationships).toEqual([expect.objectContaining({ definition: expect.objectContaining({
    relationshipId: created.relationshipId, enabled: true }) })]);
  await lifecycle(RPC_METHODS.DAEMON_WORKSPACE_SYNC_PAUSE);
  const paused = await list();
  await lifecycle(RPC_METHODS.DAEMON_WORKSPACE_SYNC_RESUME);
  const resumed = await list();
  await lifecycle(RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE);
  expect(setup.rows.find(row => row.key.kind === 'relationship-graph')?.content).toMatchObject({
    t: 'plain', v: { value: { relationships: [] } },
  });
  expect((await list()).relationships).toEqual([]);
  expect(paused.relationships).toEqual([expect.objectContaining({ definition: expect.objectContaining({ enabled: false }) })]);
  expect(resumed.relationships).toEqual([expect.objectContaining({ definition: expect.objectContaining({ enabled: true }) })]);
  expect(await setup.fixture.parentManagedWorkspaceSync!.list()).toEqual([]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')('lists the requester Account graph before native capture with one ingress projection and no idle reads', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', socketIo });
  const { rows, request, installed, account } = setup;
  const remoteSource = { ...setup.sourceRef, id: 'requester-remote-source', machineId: 'own-remote-controller', rootPath: '/accepted/remote-source' };
  rows.push(createPlainProjectAccountRefRow(remoteSource), ProjectAccountRowV1Schema.parse({
    key: { kind: 'relationship-graph' }, revision: 1, content: { t: 'plain', v: {
      key: { kind: 'relationship-graph' }, value: { relationships: [{ v: 1, relationshipId: 'requester-remote-link',
        controllerMachineId: remoteSource.machineId, alphaWorkspaceRefId: remoteSource.id,
        betaWorkspaceRefId: setup.sourceRef.id, mode: 'keep_both_in_sync', contentPolicy: request.actionInput.contentPolicy,
        enabled: true, createdAtMs: 1, updatedAtMs: 1 }] },
    } },
  }));
  const before = setup.requesterProjectionReads();
  const scoped = await setup.fixture.parent.workspaceSync.forRequester?.({ signal: new AbortController().signal,
    callerAuthority: 'present_user', callerInputAuthorization: account.authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: installed.machineId,
      installationId: installed.installation.installationId, role: 'use', encryptionMode: 'plain' } });
  if (!scoped) throw new Error('Requester Sync owner is unavailable');
  const inventory = await scoped.controller.listRelationships({ workspaceRefId: setup.sourceRef.id });
  expect(inventory.discoveryAvailable).toBe(true);
  expect(inventory.remoteRelationships.map(value => value.definition.relationshipId)).toEqual(['requester-remote-link']);
  expect(setup.requesterProjectionReads() - before).toBe(1);
  await Promise.resolve();
  expect(setup.requesterProjectionReads() - before).toBe(1);
  expect(setup.requesterRowRequests.filter(event => event.path.endsWith('/mutate'))).toEqual([]);
  expect(native.phases).toEqual([]);
});

it.skipIf(process.platform !== 'linux')('offers cold member Sync roots without preparing before Add Machine admission', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', cold: true, socketIo });
  const read = () => setup.rpc.handleRequest({
    method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIPS_LIST}`,
    params: { requesterAvailability: true }, callerAuthority: 'present_user',
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'use', encryptionMode: 'plain' },
  }, undefined, 'authenticated_home_socket');
  const raw = await read();
  expect(raw).toMatchObject({ requesterAvailability: { kind: 'available' } });
  const result = WorkspaceSyncRelationshipsListRpcResultV1Schema.parse(raw);
  expect(result).toMatchObject({ requesterAvailability: { kind: 'available', preparation: 'member_not_prepared',
    homeDir: setup.member.home, workspaceRoot: setup.member.workspaceRoot } });
  expect(await readAgentIsolationMemberBindingForAccount({ activeServerDir: configuration.activeServerDir,
      homeServerIdentityId: setup.member.homeServerIdentityId, ...setup.member.requester }, 'member-a')).toBeNull();
  // The sibling warm journey asserts completed linking. This regression owns
  // cold admission: native preparation must run even if a later target phase refuses.
  await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: setup.request, callerAuthority: 'present_user', callerInputAuthorization: setup.authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'use', encryptionMode: 'plain' } });
  expect(await readAgentIsolationMemberBindingForAccount({ activeServerDir: configuration.activeServerDir,
      homeServerIdentityId: setup.member.homeServerIdentityId, ...setup.member.requester }, 'member-a')).toMatchObject({ uid: 2401 });
  const warm = WorkspaceSyncRelationshipsListRpcResultV1Schema.parse(await read());
  expect(warm.requesterAvailability).toEqual({ kind: 'available', homeDir: setup.member.home,
    workspaceRoot: setup.member.workspaceRoot });
  const ownerRaw = await setup.rpc.handleRequest({
    method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIPS_LIST}`,
    params: { requesterAvailability: true }, callerAuthority: 'present_user',
    machineAdmission: { actorAccountId: 'requester', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'manage', encryptionMode: 'plain' },
  }, undefined, 'authenticated_home_socket');
  expect(ownerRaw).toMatchObject({ requesterAvailability: { kind: 'available' } });
  const owner = WorkspaceSyncRelationshipsListRpcResultV1Schema.parse(ownerRaw);
  expect(owner.requesterAvailability?.kind).toBe('available');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
  setup.installed.retire();
  expect(await setup.rpc.handleRequest({
    method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIPS_LIST}`,
    params: { requesterAvailability: true }, callerAuthority: 'present_user',
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'use', encryptionMode: 'plain' },
  })).toMatchObject({ errorCode: 'RPC_FORBIDDEN', effectAttempted: false });
});

it.skipIf(process.platform !== 'linux').each([
  ['manage', 'existing'], ['manage', 'missing'], ['use', 'existing'], ['use', 'missing'],
] as const)('creates a Git Replica from an isolation-off %s source into an own %s folder', async (role, gitReplica) => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role, isolationOff: true, gitReplica,
    remoteTarget: true, remoteSeed: true, originalActionHomeHttp: true, socketIo, allowRelationshipAction: true });
  if (gitReplica === 'existing') runScmExecutable(setup.sourcePath, 'git', ['clone', '-q', '.', setup.targetPath]);
  const result = await setup.executeNativeRelationshipAction();
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(await readdir(join(setup.targetPath, '.git'))).toContain('HEAD');
});

it.skipIf(process.platform !== 'linux').each(['use', 'manage'] as const)(
  'flushes an existing %s Git Replica from the CLI', async role => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role, isolationOff: true, gitReplica: 'existing',
    remoteTarget: true, remoteSeed: true, originalActionHomeHttp: true, socketIo, allowRelationshipAction: true, allowRelationshipControls: true });
  runScmExecutable(setup.sourcePath, 'git', ['clone', '-q', '.', setup.targetPath]);
  const created = await setup.executeNativeRelationshipAction();
  expect(created, JSON.stringify({ result: created, refusals: setup.homeActionRefusals })).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Git Replica was not created');
  const result = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const executor = createCliActionExecutorFromCredentials({
    credentials: { ...setup.credentials, credentialProvenance: 'stored_session' }, externalActionClient: true,
    serverId: setup.installed.serverId, serverIdentityId: setup.installed.homeServerIdentityId,
    serverApiUrl: setup.installed.serverHttpBaseUrl,
    actionsSettingsProvider: createActionSettingsProvider({ allowEnvironmentOverride: false, accountSettings: accountSettingsParse({
      actionsSettingsV1: { v: 1, approvalWaivedSurfaces: { 'workspace.sync.relationship.flush': ['cli'] } },
    }) }) });
  const control = await executor.execute('workspace.sync.relationship.flush', { relationshipId: result.relationshipId,
    controllerMachineId: setup.installed.machineId }, { surface: 'cli', authority: 'present_user' });
  expect(control, JSON.stringify({ result: control, routes: setup.homeActionRoutes, refusals: setup.homeActionRefusals })).toMatchObject({ ok: true });
  if (!control.ok) throw new Error('The Git Replica flush was refused');
  expect(WorkspaceSyncRelationshipFlushActionOutputV1Schema.parse(control.result)).toMatchObject({
    relationshipId: result.relationshipId,
  });
  expect(setup.homeActionRequests.at(-1)?.placement.machineId).toBe(setup.installed.machineId);
});

it.skipIf(process.platform !== 'linux').each([
  ['custodian', 'local'], ['custodian', 'shared'], ['manage', 'local'], ['manage', 'shared'],
] as const)('keeps %s %s Git Replica admitted on an isolation-off Machine', async (caller, targetKind) => {
  executionBoundary.member = false;
  const remoteTarget = targetKind === 'shared';
  const setup = await createRequesterWorkspaceSyncFixture({
    role: 'manage', isolationOff: true, gitReplica: 'existing',
    sourceCustodianAccountId: caller === 'custodian' ? 'member-a' : 'requester',
    remoteTarget, remoteSeed: remoteTarget,
    ...(remoteTarget ? { targetCustodianAccountId: 'other-owner' } : {}),
    originalActionHomeHttp: true, socketIo, allowRelationshipAction: true,
  });
  runScmExecutable(setup.sourcePath, 'git', ['clone', '-q', '.', setup.targetPath]);
  const asked = caller === 'custodian' ? await setup.askAsSessionAgent(setup.request)
    : await setup.executeNativeRelationshipAction();
  const settled = asked.ok && asked.result && typeof asked.result === 'object'
    && 'kind' in asked.result && asked.result.kind === 'approval_request_created'
    && 'artifactId' in asked.result && typeof asked.result.artifactId === 'string'
    ? await (async () => {
      const decision = await setup.executeApprovalDecision(asked.result.artifactId as string, {
        request: setup.request, envelope: setup.envelope, authorization: setup.authorization });
      return decision.ok && decision.result && typeof decision.result === 'object' && 'execution' in decision.result
        ? decision.result.execution : decision;
    })()
    : asked;
  expect(settled, JSON.stringify({ asked, settled, diagnostics: setup.rpcDiagnostics, target: setup.targetRpcDiagnostics }))
    .toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux').each(['foreign destination', 'foreign Project'] as const)(
  'refuses a native Use Replica with a %s before materialization', async scenario => {
    executionBoundary.member = false;
    const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', isolationOff: true, gitReplica: 'missing',
      remoteTarget: true, remoteSeed: true, originalActionHomeHttp: true, socketIo, allowRelationshipAction: true,
      ...(scenario === 'foreign destination' ? { targetCustodianAccountId: 'other-owner' } : {}) });
    const request = scenario === 'foreign Project'
      ? await setup.prepareInvocation({ ...setup.request, actionInput: {
        ...setup.request.actionInput, sourceWorkspaceRefId: setup.custodianRef.id,
      } })
      : undefined;
    const result = await setup.executeNativeRelationshipAction(request);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: scenario === 'foreign destination'
      ? 'target_unavailable' : 'workspace_ref_not_ready' });
    await expect(readdir(setup.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(setup.custodianRows).toEqual(setup.custodianBefore);
  },
);

it.skipIf(process.platform !== 'linux').each(['use', 'manage'] as const)('enforces %s Sync admission through requester Account rows and filesystem authority', async role => {
  executionBoundary.member = role === 'use';
  const setup = await createRequesterWorkspaceSyncFixture({ role, socketIo });

  const { installed, fixture, member, rows, custodianRows, custodianRef, custodianBefore,
    sourcePath, targetPath, request, account, authorization, rpc } = setup;
  // The owner seam keeps the genuine admitted Account carrier. Public relay
  // route admission is exercised separately once its declaration is enabled.
  const readsBeforeAvailability = setup.memberReads();
  const requesterContext = { signal: new AbortController().signal,
    callerAuthority: 'present_user' as const, callerInputAuthorization: account.authorization,
    verifyMachineAdmissionCurrent: async () => installed.isHomeCurrent(),
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester',
      machineId: installed.machineId, installationId: installed.installation.installationId, role, encryptionMode: 'plain' as const } };
  const scoped = await fixture.parent.workspaceSync.forRequester?.(requesterContext, { includeAvailability: true });
  if (!scoped) throw new Error('Requester Sync owner is unavailable');
  expect(setup.memberReads() - readsBeforeAvailability).toBe(role === 'use' ? 1 : 0);
  const readsAfterAvailability = setup.requesterProjectionReads();
  await Promise.resolve();
  expect(setup.memberReads() - readsBeforeAvailability).toBe(role === 'use' ? 1 : 0);
  expect(setup.requesterProjectionReads()).toBe(readsAfterAvailability);
  expect(scoped.requesterAvailability).toEqual(role === 'use'
    ? { kind: 'available', homeDir: member.home, workspaceRoot: member.workspaceRoot }
    : { kind: 'available', homeDir: expect.any(String), workspaceRoot: null });
  const invoke = async (input: typeof request.actionInput) => {
    const fresh = await setup.prepareInvocation({ ...request, actionInput: input });
    return rpc.handleRequest({ method: `${installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
      params: fresh.request, callerAuthority: 'present_user', callerInputAuthorization: fresh.authorization,
      originalActionEnvelope: fresh.envelope, machineAdmission: requesterContext.machineAdmission });
  };
  expect(await invoke({ ...request.actionInput, sourceWorkspaceRefId: custodianRef.id }))
    .toMatchObject({ errorCode: 'workspace_ref_not_ready' });
  if (role === 'use') {
    const refused = await invoke({ ...request.actionInput, targetPath: custodianRef.rootPath });
    expect(refused).toMatchObject({ code: 'workspace_private_checkout_review_required' });
  }
  expect(await native.identity.run('member', () => readdir(targetPath))).toEqual([]);
  const readsBeforeCreate = setup.requesterProjectionReads();
  const rowRequestsBeforeCreate = setup.requesterRowRequests.length;
  const authorityReadsBeforeCreate = setup.requesterMachineAuthorityReads.length;
  const created = await rpc.handleRequest({ method: `${installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: request, callerAuthority: 'present_user', callerInputAuthorization: authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: installed.machineId,
      installationId: installed.installation.installationId, role, encryptionMode: 'plain' } });
  if (role === 'use') {
    // Can-use materializes through Project Open; direct relationship creation
    // retains the destination's Manage requirement (OWNER-RULINGS 2026-11-14).
    expect(created).toMatchObject({ errorCode: 'machine_manage_required',
      failureCause: { errorCode: 'machine_manage_required' } });
    expect(await native.identity.run('member', () => readdir(targetPath))).toEqual([]);
    expect((await scoped.controller.listRelationships({})).relationships).toEqual([]);
    expect(custodianRows).toEqual(custodianBefore);
    await expect(realpath(sourcePath)).rejects.toMatchObject({ code: 'EACCES' });
    await expect(realpath(targetPath)).rejects.toMatchObject({ code: 'EACCES' });
    return;
  }
  expect(created).toMatchObject({ v: 1, created: true, sourceWorkspaceRefId: fixture.sourceRef.id, targetWorkspaceRefId: fixture.targetRef.id });
  const createRowRequests = setup.requesterRowRequests.slice(rowRequestsBeforeCreate);
  const writeAttempts = createRowRequests.filter(event => event.path.endsWith('/mutate')).length;
  // One ingress projection plus the canonical writer's current snapshot for
  // each CAS attempt; subsequent phases use the admitted native capture.
  expect(writeAttempts).toBeGreaterThan(0);
  expect(setup.requesterProjectionReads() - readsBeforeCreate).toBe(writeAttempts + 1);
  expect(setup.requesterMachineAuthorityReads.slice(authorityReadsBeforeCreate)).toEqual([]);
  expect(rows.some(row => row.key.kind === 'relationship-graph')).toBe(true);
  expect(custodianRows).toEqual(custodianBefore);
  expect(await native.identity.run('member', () => readFile(join(sourcePath, 'payload.txt'), 'utf8'))).toBe('before quiesce');
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'payload.txt'), 'utf8'))).toBe('before quiesce');
  expect(authorization.binding.accountId).toBe('member-a');
  const readsBeforeNextCreate = setup.requesterProjectionReads();
  const next = await fixture.parent.workspaceSync.forRequester?.(requesterContext);
  if (!next) throw new Error('Requester Sync owner is unavailable');
  await expect(next.relationshipOwner.create({ ...request, operationId: 'next-foreign-source', actionInput: {
    ...request.actionInput, sourceWorkspaceRefId: custodianRef.id } })).rejects.toMatchObject({ code: 'workspace_ref_not_ready' });
  expect(setup.requesterProjectionReads() - readsBeforeNextCreate).toBe(1);
});

it.skipIf(process.platform !== 'linux')('recovers a native source whose accepted target is on another Machine', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', socketIo });
  const { installed, fixture, identity, rows, credentials, sourceRef, targetRef } = setup;
  const relationshipId = 'native-source-recovery';
  const remoteTarget = { ...targetRef, machineId: 'remote-target', rootPath: '/accepted/remote-target' };
  rows.splice(1, 1, createPlainProjectAccountRefRow(remoteTarget));
  rows.push(ProjectAccountRowV1Schema.parse({ key: { kind: 'relationship-graph' }, revision: 1,
    content: { t: 'plain', v: { key: { kind: 'relationship-graph' }, value: { relationships: [{
      v: 1, relationshipId, controllerMachineId: installed.machineId,
      alphaWorkspaceRefId: sourceRef.id, betaWorkspaceRefId: remoteTarget.id, mode: 'keep_both_in_sync',
      contentPolicy: setup.request.actionInput.contentPolicy, enabled: true, createdAtMs: 1, updatedAtMs: 1,
    }] } } } }));
  const happyHomeDir = join(installed.directory, 'recovery-custody');
  const { homeServerIdentityId: _homeServerIdentityId, ...executionIdentity } = identity;
  await createWorkspaceSyncRelationshipCredentialCustody({ happyHomeDir, relationshipId,
    attribution: identity.requester, executionIdentity, credentials,
    homeServerIdentityId: installed.homeServerIdentityId,
    machineAdmission: { custodianAccountId: 'requester', role: 'use' } });
  expect(await recoverPrivateWorkspaceSyncExecutions({ happyHomeDir, relationshipId,
    localProfileId: installed.serverId, serverId: installed.homeServerIdentityId,
    serverHttpBaseUrl: installed.serverHttpBaseUrl,
    boundary: { machineId: installed.machineId, daemonToken: installed.bootstrap.credentials.token,
      isHomeCurrent: installed.isHomeCurrent, readInstallation: () => installed.installation },
    adapter: fixture.parent.handoffAdapter, readProjectRows: readProjectAccountRows,
    privateCheckout: { prepareNativeOperation: input => installed.machine.prepareNativeOperation(input) },
  })).toBe(true);
  const recovered = fixture.parent.handoffAdapter.resolvePrivateExecution?.({ relationshipId });
  expect(recovered?.execution.nativeSync).toBeDefined();
  expect(recovered?.input).toMatchObject({ sourceMachineId: installed.machineId,
    sourceWorkspaceRefId: sourceRef.id, sourceRootPath: sourceRef.rootPath,
    targetMachineId: remoteTarget.machineId, targetRootPath: remoteTarget.rootPath });
});

it.skipIf(process.platform !== 'linux').each(['manage', 'use'] as const)('materializes an accepted destination on another Machine from the shared %s source controller', async role => {
  executionBoundary.member = role === 'use';
  const setup = await createRequesterWorkspaceSyncFixture({ role, socketIo, remoteTarget: true });

  expect(await readdir(setup.targetPath)).toEqual([]);
  const result = await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: setup.request, callerAuthority: 'present_user', callerInputAuthorization: setup.authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role, encryptionMode: 'plain' } });
  expect(result).toMatchObject({ v: 1, created: true, sourceWorkspaceRefId: setup.sourceRef.id, targetWorkspaceRefId: setup.targetRef.id });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux')('preserves the primary Sync refusal when prepared target cleanup also refuses', async () => {
  const relationshipWarning = vi.spyOn(logger, 'warnLocalFile').mockImplementation(() => undefined);
  onTestFinished(() => { relationshipWarning.mockRestore(); });
  executionBoundary.member = false;
  const refusals: string[] = [];
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    afterTargetRpcResponse: ({ method }) => {
      if (method.endsWith(`:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE}`)) {
        refusals.push('primary');
        throw Object.assign(new Error('The prepared target acknowledgement was lost'), { code: 'relationship_not_ready' });
      }
    },
    readTargetRpcResponse: ({ method }) => {
      if (method.endsWith(`:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE}`) && !refusals.includes('cleanup')) {
        refusals.push('cleanup');
        return { error: 'The target cleanup transport is unavailable', errorCode: 'target_unavailable', effectAttempted: false };
      }
    } });

  const result = await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: setup.request, callerAuthority: 'present_user', callerInputAuthorization: setup.authorization,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'manage', encryptionMode: 'plain' } });
  expect(refusals).toContain('primary');
  expect(refusals).toContain('cleanup');
  expect(result).toMatchObject({ errorCode: 'relationship_not_ready' });
  expect(relationshipWarning).toHaveBeenCalledWith('[Workspace Sync] Relationship create failed', expect.objectContaining({
    method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE,
    errors: expect.arrayContaining([expect.objectContaining({ code: 'target_unavailable' })]),
  }));
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux')('preserves the encrypted original Action envelope for normal requester Sync creation', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, accountMode: 'e2ee' });

  const result = await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: setup.request, callerAuthority: 'present_user', callerInputAuthorization: setup.authorization,
    originalActionEnvelope: setup.envelope,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'manage', encryptionMode: 'e2ee' } });
  expect(result).toMatchObject({ v: 1, created: true, sourceWorkspaceRefId: setup.sourceRef.id, targetWorkspaceRefId: setup.targetRef.id });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.rows.every(row => row.content?.t === 'encrypted')).toBe(true);
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});


/** Model Home's real exclusion of the originating daemon socket (forwardRpcCall self-call). */
function rejectSelfCalls(setup: Awaited<ReturnType<typeof createRequesterWorkspaceSyncFixture>>): string[] {
  const rejected: string[] = [];
  Reflect.set(setup.installed.machine, 'socket', createApiSessionSocketStub({ connected: true,
    emitWithAck: async (event, payload) => {
      if (event === MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1) {
        return MachineUpdateOperationProtocolCapabilitiesResponseV1Schema.parse({ v: 1, result: 'success', revision: 1 });
      }
      if (event === 'rpc-call' && payload && typeof payload === 'object' && 'method' in payload
        && typeof payload.method === 'string' && payload.method.startsWith(`${setup.installed.machineId}:`)
        && payload.method !== `${setup.installed.machineId}:${RPC_METHODS.CAPABILITIES_DESCRIBE}`) {
        rejected.push(payload.method);
        return { ok: false, error: 'Cannot call RPC on the same socket' };
      }
      return resolveApiSessionSocketDefaultAck(event, payload);
    } }));
  return rejected;
}

// Owner ruling 2026-11-14: Can use reaches only its own member folder through Project
// Open; a same-Machine worker copy through relationship.create needs Manage.
it.skipIf(process.platform !== 'linux')('refuses a Can use same-Machine worker copy through relationship.create with the typed Manage cause', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'use', socketIo, remoteTarget: false,
    targetCustodianAccountId: 'member-a', workerCleanCopy: true, originalActionHomeHttp: true });
  await setup.prepareActionIngress();
  const target = setup.envelope.target;
  if (!target) throw new Error('Native relationship envelope has no target');
  const result = await dispatchOriginalAccountAction({ actionId: 'workspace.sync.relationship.create',
    input: setup.request.actionInput, requestId: setup.request.operationId, target, credentials: setup.credentials,
    serverHttpBaseUrl: setup.installed.serverHttpBaseUrl, serverIdentityId: setup.installed.homeServerIdentityId,
    authority: 'present_user', invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' } },
    });
  expect(result, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics }))
    .toMatchObject({ ok: false, errorCode: 'machine_manage_required' });
  expect(setup.approvalArtifacts.size).toBe(0);
  expect(await readdir(setup.targetPath).catch(() => [])).not.toContain('payload.txt');
});

it.skipIf(process.platform !== 'linux').each([
  { role: 'manage' as const, remoteTarget: false },
  { role: 'manage' as const, remoteTarget: true },
  { role: 'use' as const, remoteTarget: true },
])('executes native exact-copy review through SOURCE and TARGET without creating an approval Artifact ($role, remote $remoteTarget)', async ({ role, remoteTarget }) => {
  executionBoundary.member = role === 'use';
  const setup = await createRequesterWorkspaceSyncFixture({ role, socketIo,
    remoteTarget, targetCustodianAccountId: role === 'manage' ? 'requester' : 'member-a',
    workerCleanCopy: true, originalActionHomeHttp: true });
  const rejectedSelfCalls = remoteTarget ? [] : rejectSelfCalls(setup);
  const result = await setup.executeNativeRelationshipAction();
  expect(result, JSON.stringify({ result, rejectedSelfCalls, diagnostics: setup.rpcDiagnostics, target: setup.targetRpcDiagnostics }))
    .toMatchObject({ ok: true, result: { created: true } });
  expect(setup.approvalArtifacts.size).toBe(0);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux').each([
  ['worker copy', 'plain', 'own'], ['exact replica', 'plain', 'own'], ['exact replica', 'e2ee', 'own'],
  ['exact replica', 'e2ee', 'shared Manage'],
] as const)(
  'adds a machine to a separate folder on a second Machine through native review and confirm (%s, %s, %s)', async (kind, accountMode, machines) => {
  executionBoundary.member = false;
  const custodian = machines === 'own' ? 'member-a' : 'requester';
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: custodian, targetCustodianAccountId: custodian,
    workerCleanCopy: true, originalActionHomeHttp: true, accountMode, targetResourceMode: accountMode });
  // A separate destination folder the person names; it does not exist yet.
  await rm(setup.targetPath, { recursive: true });
  const { purpose: _purpose, ...replica } = setup.request.actionInput;
  const invocation = kind === 'worker copy' ? undefined
    : await setup.prepareInvocation({ ...setup.request, actionInput: replica });
  const result = await setup.executeNativeRelationshipAction(invocation);
  expect(result, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics, target: setup.targetRpcDiagnostics }))
    .toMatchObject({ ok: true, result: { created: true } });
  expect(setup.approvalArtifacts.size).toBe(0);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')('executes local exact-copy native review under Allow without creating an approval Artifact', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo,
    workerCleanCopy: true, allowRelationshipAction: true, originalActionHomeHttp: true });
  const rejectedSelfCalls = rejectSelfCalls(setup);

  const preflight = vi.spyOn(setup.installed.machine, 'preflightWorkspaceSyncRelationshipTarget');
  const result = await setup.executeNativeRelationshipAction();
  const preflightResults = await Promise.all(preflight.mock.results.map(async call => {
    try { return await call.value; }
    catch (error) { return error instanceof Error ? { message: error.message, stack: error.stack } : String(error); }
  }));
  expect(result, JSON.stringify({ result, rejectedSelfCalls, preflightResults, diagnostics: setup.rpcDiagnostics,
    approvalArtifactIds: [...setup.approvalArtifacts.keys()] })).toMatchObject({ ok: true, result: { created: true } });
  expect(setup.homeActionRequests).toHaveLength(2);
  expect(setup.approvalArtifacts.size).toBe(0);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux')('retains and executes an exact-copy approval Artifact for the Home-signed API host', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo,
    workerCleanCopy: true, originalActionHomeHttp: true });
  await setup.prepareActionIngress();
  const result = await dispatchOriginalAccountAction({ actionId: 'workspace.sync.relationship.create',
    input: setup.request.actionInput, requestId: setup.request.operationId, target: setup.envelope.target,
    credentials: setup.credentials, serverHttpBaseUrl: setup.installed.serverHttpBaseUrl,
    serverIdentityId: setup.installed.homeServerIdentityId, authority: 'present_user',
    invocation: { surface: 'api', authority: 'present_user', caller: { kind: 'host' } },
    });
  expect(result, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics }))
    .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: expect.any(String) } });
  expect(setup.approvalArtifacts.size).toBe(1);
  expect([...setup.approvalArtifacts.values()]).toEqual([expect.objectContaining({ ownerAccountId: 'member-a' })]);
  expect(await readdir(setup.targetPath)).toEqual([]);
  const decision = await setup.executeApprovalDecision([...setup.approvalArtifacts.keys()][0]!, {
    request: setup.request, envelope: setup.envelope, authorization: setup.authorization });
  expect(decision, JSON.stringify({ decision, diagnostics: setup.rpcDiagnostics }))
    .toMatchObject({ ok: true, result: { execution: { ok: true, result: { created: true } } } });
  expect(setup.approvalArtifacts.size).toBe(1);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux').each([undefined, 'not-an-approved-artifact'])(
  'refuses an unadmitted requester proof before dispatching to a shared Manage destination (receipt %s)', async receiptId => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true });

  const machineAdmission = { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: setup.installed.machineId,
    installationId: setup.installed.installation.installationId, role: 'manage' as const, encryptionMode: setup.sourceResourceMode };
  const fresh = await setup.prepareInvocation({ ...setup.request,
    targetReplacementApproval: { v: 1, consequences: ['delete_target_only_files_during_exact_mirror'],
      serverId: setup.installed.homeServerIdentityId, machineId: setup.targetRef.machineId,
      canonicalRoot: setup.targetPath, rootFingerprint: '0'.repeat(64), operationId: setup.request.operationId },
    ...(receiptId ? { targetReplacementApprovalReceiptId: receiptId } : {}) });
  const result = await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: fresh.request, callerAuthority: 'present_user', callerInputAuthorization: fresh.authorization,
    originalActionEnvelope: fresh.envelope, machineAdmission });
  expect(result).toMatchObject({ errorCode: 'approval_stale' });
  expect(await readdir(setup.targetPath)).toEqual([]);
  expect(setup.rows.some(row => row.key.kind === 'relationship-graph')).toBe(false);
  expect(setup.requesterRowRequests.filter(event => event.path.endsWith('/mutate'))).toEqual([]);
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux')('refuses another Account executing receipt before staging or dispatching requester Sync', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true });

  const approval = { v: 1 as const, consequences: ['delete_target_only_files_during_exact_mirror'] as const,
    serverId: setup.installed.homeServerIdentityId, machineId: setup.targetRef.machineId,
    canonicalRoot: setup.targetPath, rootFingerprint: '0'.repeat(64), operationId: setup.request.operationId };
  const receiptId = 'c41e1eac-3c99-4b12-8e83-31aecf8bb013';
  const fresh = await setup.prepareInvocation({ ...setup.request, targetReplacementApproval: approval,
    targetReplacementApprovalReceiptId: receiptId });
  const receipt = ApprovalRequestV2Schema.parse({ v: 2, status: 'executing', actionId: 'workspace.sync.relationship.create',
    actionArgs: fresh.request.actionInput, summary: 'Approved exact copy', createdAtMs: 1, updatedAtMs: 2,
    createdBy: { surface: 'cli' }, decision: { kind: 'approve', decidedAtMs: 2, authority: 'present_user' },
    handoffTargetReplacementApproval: approval, executionOriginV1: { v: 1, authority: 'present_user', surface: 'ui',
      caller: { kind: 'host' }, accountId: 'requester', serverId: setup.installed.serverId,
      serverIdentityId: setup.installed.homeServerIdentityId, machineId: setup.installed.machineId,
      actionId: 'workspace.sync.relationship.create', requestId: setup.request.operationId } });
  // HTTP persistence boundary: B can read a granted A Artifact. Read access
  // cannot turn A's executing consent into B's Action receipt.
  setup.approvalArtifacts.set(receiptId, { id: receiptId, ownerAccountId: 'requester', access: 'view',
    encryptionMode: 'plain', publicAudience: 'none', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
    header: encodePlainArtifactStoredContent(buildApprovalRequestArtifactHeaderV1(receipt)),
    body: encodePlainArtifactStoredContent({ body: JSON.stringify(receipt) }),
    headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 2 });
  const result = await setup.rpc.handleRequest({ method: `${setup.installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE}`,
    params: fresh.request, callerAuthority: 'present_user', callerInputAuthorization: fresh.authorization,
    originalActionEnvelope: fresh.envelope, machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'requester',
      machineId: setup.installed.machineId, installationId: setup.installed.installation.installationId,
      role: 'manage', encryptionMode: 'plain' } });
  expect(result).toMatchObject({ errorCode: 'approval_stale' });
  expect(setup.requesterRowRequests.filter(event => event.path.endsWith('/mutate'))).toEqual([]);
  expect(setup.targetRpcDiagnostics).toEqual([]);
  expect(await readdir(setup.targetPath)).toEqual([]);
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});

it.skipIf(process.platform !== 'linux').each([false, true])(
  'settles a Worker copy with committed custody or clean refusal (commit refused=%s)', async refuseCommit => {
  executionBoundary.member = false;
  let commitRefused = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true,
  });
  const callTargetPhase = setup.installed.machine.callWorkspaceSyncTargetPhase.bind(setup.installed.machine);
  vi.spyOn(setup.installed.machine, 'callWorkspaceSyncTargetPhase').mockImplementation(async descriptor => {
    if (refuseCommit && descriptor.method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE
      && WorkspaceSyncTargetBootstrapReleaseV1Schema.parse(descriptor.request).reason === 'relationship_committed') {
      commitRefused = true;
      throw Object.assign(new Error('Target commit transport refused'), { code: 'target_unavailable' });
    }
    return callTargetPhase(descriptor);
  });
  const result = await setup.executeNativeRelationshipAction(await setup.prepareInvocation({
    ...setup.request, operationId: `sync-commit-cleanup-${refuseCommit}` }));
  const persisted = await readProjectAccountRows({ credentials: setup.credentials,
    serverId: setup.installed.homeServerIdentityId, selection: { kinds: ['workspace-ref', 'relationship-graph'] } });
  if (refuseCommit) {
    expect(commitRefused).toBe(true);
    expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable',
      failureCause: { errorCode: 'target_unavailable' } });
    expect((await setup.fixture.parentManagedWorkspaceSync!.listRelationships({})).relationships).toEqual([]);
    expect(persisted.relationships).toEqual([]);
  } else {
    expect(result).toMatchObject({ ok: true, result: { created: true } });
    expect(persisted.relationships).toHaveLength(1);
    expect(persisted.relationships[0].committedAtMs).toEqual(expect.any(Number));
    expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  }
});

it.skipIf(process.platform !== 'linux').each([false, true])(
  'links an encrypted folder owned by the requester to another Account (retry after a refused commit: %s)', async refuseCommit => {
  executionBoundary.member = false;
  let commitsRefused = 0;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: 'member-a', targetCustodianAccountId: 'requester', accountMode: 'e2ee',
    sourceResourceMode: 'e2ee', targetResourceMode: 'e2ee', workerCleanCopy: true, originalActionHomeHttp: true,
    readTargetRpcResponse: ({ method }) => {
      if (!refuseCommit || commitsRefused !== 0 || !method.endsWith(`:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE}`)) return;
      commitsRefused++;
      return { errorCode: 'target_unavailable', error: 'Target commit unavailable' };
    },
  });
  const { purpose: _purpose, ...replica } = setup.request.actionInput;
  await rm(setup.targetPath, { recursive: true });
  const link = async (operationId: string) => setup.executeNativeRelationshipAction(
    await setup.prepareInvocation({ ...setup.request, operationId, actionInput: replica }));
  if (refuseCommit) {
    const failed = await link('owner-link-failed');
    expect(commitsRefused).toBe(1);
    expect(failed).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
  }
  const created = await link('owner-link');
  expect(created, JSON.stringify({ created, target: setup.targetRpcDiagnostics }))
    .toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')('stops an encrypted link to another Account and keeps its files', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: 'member-a', targetCustodianAccountId: 'requester', accountMode: 'e2ee',
    sourceResourceMode: 'e2ee', targetResourceMode: 'e2ee', workerCleanCopy: true, originalActionHomeHttp: true });
  const { purpose: _purpose, ...replica } = setup.request.actionInput;
  await rm(setup.targetPath, { recursive: true });
  const created = await setup.executeNativeRelationshipAction(await setup.prepareInvocation({ ...setup.request, actionInput: replica }));
  expect(created).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Sync creation failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const target = setup.envelope.target;
  if (!target) throw new Error('Native relationship envelope has no target');
  const actionId = 'workspace.sync.relationship.terminate';
  const requestId = 'stop-owner-link';
  const input = { relationshipId, controllerMachineId: setup.installed.machineId };
  const dispatch = (presentUserConfirmation?: NonNullable<Parameters<typeof dispatchOriginalAccountAction>[0]['invocation']>['presentUserConfirmation']) =>
    dispatchOriginalAccountAction({ actionId, input, requestId,
    target, credentials: setup.credentials, serverHttpBaseUrl: setup.installed.serverHttpBaseUrl,
    serverIdentityId: setup.installed.homeServerIdentityId, authority: 'present_user',
    invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' },
      ...(presentUserConfirmation ? { presentUserConfirmation } : {}) } });
  const review = await dispatch();
  expect(review).toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
  if (review.ok || !review.details || typeof review.details !== 'object'
    || !('reviewDigest' in review.details) || typeof review.details.reviewDigest !== 'string') {
    throw new Error('Stop review unavailable');
  }
  const stopped = await dispatch({ actionId, requestId, accountId: setup.authorization.binding.accountId,
    serverId: setup.installed.homeServerIdentityId, target, reviewDigest: review.details.reviewDigest,
    inputDigest: computeActionInputApprovalDigestV1(actionId, input) });
  expect(stopped, JSON.stringify({ stopped, source: setup.rpcDiagnostics.slice(-8), target: setup.targetRpcDiagnostics.slice(-8) }))
    .toMatchObject({ ok: true, result: { relationshipId, terminated: true } });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')('creates a second Worker copy after recovering an earlier relationship at SOURCE startup', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true });
  const first = await setup.executeNativeRelationshipAction();
  expect(first).toMatchObject({ ok: true, result: { created: true } });
  if (!first.ok) throw new Error('Initial Worker copy failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(first.result);
  await setup.restartSourceParent();
  const phases: string[] = [];
  const callTargetPhase = setup.installed.machine.callWorkspaceSyncTargetPhase.bind(setup.installed.machine);
  vi.spyOn(setup.installed.machine, 'callWorkspaceSyncTargetPhase').mockImplementation(async descriptor => {
    const result = await callTargetPhase(descriptor);
    phases.push(descriptor.routing.phase);
    return result;
  });
  const secondPath = `${setup.targetPath}-after-restart`;
  const second = await setup.prepareInvocation({ ...setup.request, operationId: `${setup.request.operationId}-after-restart`,
    actionInput: { ...setup.request.actionInput, targetPath: secondPath } });
  const result = await setup.executeNativeRelationshipAction(second);
  expect(setup.fixture.parent.handoffAdapter.resolvePrivateExecution?.({ relationshipId })).not.toBeNull();
  expect(phases).toEqual(expect.arrayContaining(['prepare', 'release']));
  expect(result).toMatchObject({ ok: true, result: { created: true } });
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('Recovered SOURCE controller is unavailable');
  expect((await controller.listRelationships({})).relationships).toEqual(expect.arrayContaining([
    expect.objectContaining({ definition: expect.objectContaining({ relationshipId }),
      status: expect.objectContaining({ state: 'watching' }) }),
  ]));
  const snapshot = await readProjectAccountRows({ credentials: setup.credentials, serverId: setup.installed.homeServerIdentityId,
    selection: { kinds: ['workspace-ref', 'relationship-graph'] } });
  expect(snapshot.relationships).toEqual(expect.arrayContaining([
    expect.objectContaining({ relationshipId, committedAtMs: expect.any(Number) }),
    expect.objectContaining({ relationshipId: WorkspaceSyncRelationshipCreateResultV1Schema.parse(result.ok ? result.result : {}).relationshipId,
      committedAtMs: expect.any(Number) }),
  ]));
  expect(await readFile(join(secondPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

/** An encrypted person's links between their own two computers. The stored sign-in is what a restarted daemon reads. */
async function createOwnEncryptedLinks(accountKey: 'with' | 'without') {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: 'member-a', targetCustodianAccountId: 'member-a', accountMode: 'e2ee', targetResourceMode: 'e2ee',
    targetKeyNeedsAccountKey: true, workerCleanCopy: true, originalActionHomeHttp: true });
  const installed = setup.installed.bootstrap.credentials;
  if (installed.encryption?.type !== 'legacy') throw new Error('Expected the fixture recovery secret');
  const { secret } = installed.encryption;
  const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
  await writeStoredCredentialsForServerId(setup.installed.serverId, createRequesterHopAccount({ accountId: 'member-a',
    kind: 'terminal', tokenEpoch: 0, encryption: { type: 'dataKey' as const, machineKey,
      publicKey: tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey,
      ...(accountKey === 'with' ? { contentRoot: deriveAccountContentRootV2(secret) } : {}) } }).credentials);
  const { purpose: _purpose, ...replica } = setup.request.actionInput;
  const link = async (operationId: string, targetPath: string) => setup.executeNativeRelationshipAction(
    await setup.prepareInvocation({ ...setup.request, operationId, actionInput: { ...replica, targetPath } }));
  await rm(setup.targetPath, { recursive: true });
  return { setup, link };
}

it.skipIf(process.platform !== 'linux').each(['with', 'without'] as const)(
  "an encrypted person's own link after a restart of a computer signed in %s the Account key", async accountKey => {
  const { setup, link } = await createOwnEncryptedLinks(accountKey);
  const first = await link('own-link', setup.targetPath);
  expect(first, JSON.stringify(first)).toMatchObject({ ok: true, result: { created: true } });
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(first.ok ? first.result : {});

  await setup.restartSourceParent();

  const secondPath = `${setup.targetPath}-after-restart`;
  const second = await link('own-link-after-restart', secondPath);
  expect(second, JSON.stringify(second)).toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(secondPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect((await setup.fixture.parentManagedWorkspaceSync!.listRelationships({})).relationships).toEqual(expect.arrayContaining([
    expect.objectContaining({ definition: expect.objectContaining({ relationshipId }),
      status: expect.objectContaining({ state: 'watching' }) }),
  ]));
  await writeFile(join(setup.sourcePath, 'payload.txt'), 'changed after the restart');
  await setup.fixture.parentManagedWorkspaceSync!.flush(relationshipId);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('changed after the restart');
});

it.skipIf(process.platform !== 'linux')("a link whose private record holds no key doesn't stop the person's other links after a restart", async () => {
  const { setup, link } = await createOwnEncryptedLinks('with');
  const ids: string[] = [];
  for (const name of ['kept', 'keyless']) {
    const created = await link(`own-${name}`, `${setup.targetPath}-${name}`);
    expect(created, JSON.stringify(created)).toMatchObject({ ok: true, result: { created: true } });
    ids.push(WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.ok ? created.result : {}).relationshipId);
  }
  const roots = (await readdir(tmpdir())).filter(name => name.startsWith('happier-bind-child-source-phase-'))
    .map(name => join(tmpdir(), name, setup.installed.machineId, 'requester-session-credentials'));
  const records = (await Promise.all(roots.map(root => readdir(root, { recursive: true })
    .then(names => names.map(name => join(root, String(name))), () => [])))).flat()
    .filter(path => path.endsWith(`relationship-${encodeURIComponent(ids[1]!)}.json`));
  expect(records).toHaveLength(1);
  const { credentials: { encryption: _keys, ...signIn }, ...record } = JSON.parse(await readFile(records[0]!, 'utf8'));
  await writeFile(records[0]!, JSON.stringify({ ...record, credentials: signIn }));

  await setup.restartSourceParent();

  const added = await link('own-added', `${setup.targetPath}-added`);
  const listed = (await setup.fixture.parentManagedWorkspaceSync!.listRelationships({})).relationships
    .map(value => ({ id: value.definition.relationshipId, state: value.status.state }));
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(`${setup.targetPath}-added`, 'payload.txt'), 'utf8')).toBe('before quiesce');
  // Without its private record the second link runs on the computer's own sign-in: it is the same person's.
  expect(listed).toEqual(expect.arrayContaining(ids.map(id => ({ id, state: 'watching' }))));
});

it.skipIf(process.platform !== 'linux')('ends a person’s running link at once when they lose access to the computer that runs it', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true });
  const created = await setup.executeNativeRelationshipAction();
  expect(created).toMatchObject({ ok: true, result: { created: true } });
  const { parent, parentManagedWorkspaceSync: controller } = setup.fixture;
  expect(await controller.list()).toEqual([expect.objectContaining({ state: 'watching' })]);
  const [accountId, ...others] = parent.readRequesterAccountIds();
  expect(others).toEqual([]);
  await parent.endRequesterLinks('somebody-else');
  expect(await controller.list()).toHaveLength(1);
  await parent.endRequesterLinks(accountId!);
  expect(await controller.list()).toEqual([]);
  expect(parent.readRequesterAccountIds()).toEqual([]);
});

it.skipIf(process.platform !== 'linux')('ends the connection a person’s own computer holds to a computer they may no longer use', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget: true, targetCustodianAccountId: 'target-owner', socketIo, allowRelationshipAction: true });
  const created = await setup.executeRelationshipAction();
  if (!created.ok) throw new Error(`The link was refused: ${JSON.stringify(created)}`);
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const { targetParent: target, sourceRef, targetRef } = setup.fixture;
  if (!target) throw new Error('The target computer is unavailable');
  const admitted = { operationId: relationshipId,
    sourceMachineId: sourceRef.machineId, targetMachineId: targetRef.machineId, actorAccountId: 'member-a' };
  const { port } = await target.acquireWorkspaceSyncMachineIngress(admitted);
  const connects = () => new Promise<boolean>(resolve => {
    const socket = connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
  expect(target.readRequesterAccountIds()).toEqual(['member-a']);
  await target.endRequesterLinks('somebody-else');
  expect([await connects(), await connects()]).toEqual([true, true]);
  await target.endRequesterLinks('member-a');
  expect(await connects()).toBe(false);
  // A connection grant from just before the loss opens nothing, and the folder is free again.
  await expect(target.acquireWorkspaceSyncMachineIngress(admitted)).rejects.toMatchObject({ code: 'peer_unavailable' });
  const root = await setup.fixture.probeTarget();
  expect(root).not.toHaveProperty('kind');
  if (!('kind' in root)) await root.release();
  expect(target.readRequesterAccountIds()).toEqual([]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux').each(['missing admission', 'withdrawn grant'] as const)(
  'isolates a recovered relationship with %s while a new Worker copy commits', async failure => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true });
  const first = await setup.executeNativeRelationshipAction();
  expect(first).toMatchObject({ ok: true, result: { created: true } });
  if (!first.ok) throw new Error('Initial Worker copy failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(first.result);
  // Model an existing custody file written before sourceAdmission was persisted.
  const roots = (await readdir(tmpdir())).filter(name => name.startsWith('happier-bind-child-source-phase-'))
    .map(name => join(tmpdir(), name, setup.sourceRef.machineId, 'requester-session-credentials', 'source'));
  const files = (await Promise.all(roots.map(root => readdir(root, { recursive: true })
    .then(names => names.map(name => join(root, String(name))), () => []))))
    .flat().filter(path => path.endsWith(`relationship-${encodeURIComponent(relationshipId)}.json`));
  expect(files).toHaveLength(1);
  const stored = JSON.parse(await readFile(files[0]!, 'utf8'));
  expect(stored.sourceAdmission).toBeDefined();
  if (failure === 'missing admission') {
    delete stored.sourceAdmission;
    await writeFile(files[0]!, JSON.stringify(stored));
  }
  let stagedRelationshipId: string | undefined;
  if (failure === 'missing admission') {
    // Historical Home boundary: a staged, never-committed copy survives beside
    // the committed pre-admission link. Build both through the real create first.
    const staged = await setup.executeNativeRelationshipAction(await setup.prepareInvocation({
      ...setup.request, operationId: `${setup.request.operationId}-historical-staged`,
      actionInput: { ...setup.request.actionInput, targetPath: `${setup.targetPath}-historical-staged` },
    }));
    expect(staged).toMatchObject({ ok: true, result: { created: true } });
    if (!staged.ok) throw new Error('Historical staged copy fixture failed');
    const stagedId = WorkspaceSyncRelationshipCreateResultV1Schema.parse(staged.result).relationshipId;
    stagedRelationshipId = stagedId;
    const stagedFiles = (await Promise.all(roots.map(root => readdir(root, { recursive: true })
      .then(names => names.map(name => join(root, String(name))), () => []))))
      .flat().filter(path => path.endsWith(`relationship-${encodeURIComponent(stagedId)}.json`));
    expect(stagedFiles).toHaveLength(1);
    const stagedCustody = JSON.parse(await readFile(stagedFiles[0]!, 'utf8'));
    delete stagedCustody.sourceAdmission;
    await writeFile(stagedFiles[0]!, JSON.stringify(stagedCustody));
    const graphIndex = setup.rows.findIndex(row => ProjectAccountRowV1Schema.parse(row).key.kind === 'relationship-graph');
    const graph = ProjectAccountRowV1Schema.parse(setup.rows[graphIndex]);
    if (graph.content?.t !== 'plain') throw new Error('Expected plain historical Home row');
    const payload = graph.content.v;
    const value = ProjectAccountRelationshipGraphV1Schema.parse(payload.value);
    setup.rows[graphIndex] = ProjectAccountRowV1Schema.parse({ ...graph, revision: graph.revision + 1,
      content: { t: 'plain', v: { ...payload, value: { relationships: value.relationships.map(link =>
        link.relationshipId === stagedId ? { ...link, enabled: false, committedAtMs: null } : link) } } } });
  }
  const get = vi.mocked(axios.get).getMockImplementation();
  if (!get) throw new Error('HTTP boundary is unavailable');
  let refusedReads = 0;
  const withdrawal = failure === 'withdrawn grant' ? vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
    if (String(url).endsWith('/v1/machines/machine')) {
      refusedReads++;
      throw new axios.AxiosError('Machine access withdrawn', undefined, undefined, undefined,
        { ...await get(url, config), status: 403, data: { error: 'access_denied' } });
    }
    return get(url, config);
  }) : undefined;
  await setup.restartSourceParent();
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('Recovered SOURCE controller is unavailable');
  if (withdrawal) {
    await vi.waitFor(async () => {
      await expect(readFile(files[0]!, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    });
    expect(refusedReads).toBeGreaterThan(0);
    vi.mocked(axios.get).mockImplementation(get); // A fresh grant permits R2; R1's retired custody stays absent.
  }
  const phases: string[] = [];
  const callTargetPhase = setup.installed.machine.callWorkspaceSyncTargetPhase.bind(setup.installed.machine);
  vi.spyOn(setup.installed.machine, 'callWorkspaceSyncTargetPhase').mockImplementation(async descriptor => {
    const result = await callTargetPhase(descriptor);
    phases.push(descriptor.routing.phase);
    return result;
  });
  const secondPath = `${setup.targetPath}-after-restart`;
  const second = await setup.prepareInvocation({ ...setup.request, operationId: `${setup.request.operationId}-after-restart`,
    actionInput: { ...setup.request.actionInput, targetPath: secondPath } });
  const result = await setup.executeNativeRelationshipAction(second);
  expect(phases).toEqual(expect.arrayContaining(['prepare', 'release']));
  expect(result).toMatchObject({ ok: true, result: { created: true } });
  const relationships = (await controller.listRelationships({})).relationships;
  if (stagedRelationshipId) expect(relationships).toEqual(expect.arrayContaining([
    expect.objectContaining({ definition: expect.objectContaining({ relationshipId: stagedRelationshipId,
      enabled: false, committedAtMs: null }) }),
  ]));
  if (failure === 'missing admission') {
    expect(relationships).toEqual(expect.arrayContaining([
      expect.objectContaining({ definition: expect.objectContaining({ relationshipId }),
        status: expect.objectContaining({ state: 'error', errorCode: 'workspace_sync_unavailable' }) }),
    ]));
  } else {
    expect(relationships).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ definition: expect.objectContaining({ relationshipId }) }),
    ]));
  }
  const snapshot = await readProjectAccountRows({ credentials: setup.credentials, serverId: setup.installed.homeServerIdentityId,
    selection: { kinds: ['workspace-ref', 'relationship-graph'] } });
  expect(snapshot.relationships).toEqual(expect.arrayContaining([
    expect.objectContaining({ relationshipId, committedAtMs: expect.any(Number) }),
    expect.objectContaining({ relationshipId: WorkspaceSyncRelationshipCreateResultV1Schema.parse(result.ok ? result.result : {}).relationshipId,
      committedAtMs: expect.any(Number) }),
  ]));
  expect(await readFile(join(secondPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});


it.skipIf(process.platform !== 'linux').each([
  { role: 'manage', admission: 'its own' },
  { role: 'manage', admission: 'another relationship’s' },
  { role: 'use', admission: 'its own' },
] as const)(
  'a recovered $role requester relationship reaches its TARGET after the SOURCE daemon restarts only with $admission standing admission', async ({ role, admission }) => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role, socketIo, remoteTarget: true, originalActionHomeHttp: true,
    ...(role === 'use' ? { isolationOff: true, gitReplica: 'existing', remoteSeed: true, allowRelationshipAction: true }
      : { targetCustodianAccountId: 'requester', workerCleanCopy: true }) });
  if (role === 'use') runScmExecutable(setup.sourcePath, 'git', ['clone', '-q', '.', setup.targetPath]);
  const first = await setup.executeNativeRelationshipAction();
  expect(first).toMatchObject({ ok: true, result: { created: true } });
  if (!first.ok) throw new Error('Initial Worker copy failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(first.result);
  if (admission !== 'its own') {
    // Present creation's signed admission as if it belonged to a different operation.
    // The SOURCE daemon's home is the testkit's private temp root for its Machine.
    const roots = (await readdir(tmpdir())).filter(name => name.startsWith('happier-bind-child-source-phase-'))
      .map(name => join(tmpdir(), name, setup.sourceRef.machineId, 'requester-session-credentials', 'source'));
    const files = (await Promise.all(roots.map(root => readdir(root, { recursive: true })
      .then(names => names.map(name => join(root, String(name))), () => []))))
      .flat().filter(path => path.endsWith(`relationship-${encodeURIComponent(relationshipId)}.json`));
    expect(files).toHaveLength(1);
    const stored = JSON.parse(await readFile(files[0]!, 'utf8'));
    expect(stored.sourceAdmission?.routing.operationId).toBe(setup.request.operationId);
    stored.sourceAdmission.routing.operationId = `${setup.request.operationId}-other`;
    await writeFile(files[0]!, JSON.stringify(stored));
  }
  // Daemon start rebuilds the SOURCE execution from its retained custody, with the
  // same installed target-phase transport; no person or Action is in the loop.
  await setup.restartSourceParent();
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('Recovered SOURCE controller is unavailable');
  // Startup recovery runs in the background; wait for R1's settled runtime state.
  const listed = await vi.waitFor(async () => {
    const entry = (await controller.listRelationships({})).relationships
      .find(value => value.definition.relationshipId === relationshipId);
    expect(['watching', 'error']).toContain(entry?.status.state);
    return entry;
  }, { timeout: 60_000, interval: 100 });
  if (admission === 'its own') {
    expect(listed?.status, JSON.stringify(listed?.status)).toMatchObject({ state: 'watching' });
  } else {
    expect(listed?.status, JSON.stringify(listed?.status)).toMatchObject({ state: 'error', errorCode: 'workspace_sync_unavailable' });
  }
});

it.skipIf(process.platform !== 'linux').each([
  { label: 'requester-owned TARGET reachable', unreachable: false, targetCustodianAccountId: 'member-a' },
  { label: 'requester-owned TARGET unreachable', unreachable: true, targetCustodianAccountId: 'member-a' },
  { label: 'SOURCE-custodian-owned TARGET reachable', unreachable: false, targetCustodianAccountId: 'requester' },
])('recovers a retained SOURCE through the real machine bootstrap construction order ($label)', async ({ unreachable, targetCustodianAccountId }) => {
  executionBoundary.member = false;
  let refuseTarget = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    workerCleanCopy: true, originalActionHomeHttp: true, targetCustodianAccountId, readTargetRpcResponse: () => {
      if (refuseTarget) throw Object.assign(new Error('TARGET transport unavailable'), { code: 'peer_unavailable' });
    } });
  const created = await setup.executeNativeRelationshipAction();
  expect(created).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Initial Worker copy failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  setup.targetRpcDiagnostics.length = 0;
  refuseTarget = unreachable;
  await setup.restartSourceParent(true);
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('Recovered SOURCE controller is unavailable');
  const relationship = await vi.waitFor(async () => {
    const entry = (await controller.listRelationships({})).relationships
      .find(value => value.definition.relationshipId === relationshipId);
    expect(['watching', 'error']).toContain(entry?.status.state);
    return entry;
  }, { timeout: 60_000, interval: 100 });
  expect(relationship?.status, JSON.stringify({ status: relationship?.status,
    unpublished: setup.targetRpcDiagnostics.filter(entry => entry.message === 'Source target client unpublished').length,
    targetCalls: setup.targetRpcDiagnostics.filter(entry => entry.message === 'Source target-phase descriptor').length })).toMatchObject(unreachable
    ? { state: 'error', errorCode: 'peer_unavailable' } : { state: 'watching' });
  expect(setup.targetRpcDiagnostics.some(entry => entry.message === 'Source target-phase descriptor')).toBe(true);
});

it.skipIf(process.platform !== 'linux')('preflights the shared Manage destination through the source Action before creating its worker copy', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, accountMode: 'e2ee', targetResourceMode: 'e2ee', originalActionHomeHttp: true });

  const result = await setup.executeNativeRelationshipAction();
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { created: true } });
  expect(setup.approvalArtifacts.size).toBe(0);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  expect(setup.custodianRows).toEqual(setup.custodianBefore);
});


it.skipIf(process.platform !== 'linux').each([true, false])(
  'settles retained TARGET recovery before normal requester readiness (pending journal=%s)', async pending => {
    executionBoundary.member = false;
    const recovery = { pending, root: '', calls: 0 };
    executionBoundary.recovery = recovery;
    const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
      targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true,
      prepareActiveServerDirectory: async directory => {
        if (!directory.includes('/target-parent/')) return;
        const resolution = join(directory, 'workspace-sync', 'resolution');
        await mkdir(resolution, { recursive: true, mode: 0o700 });
        // The native helper owns this opaque record's payload; the real discovery
        // and recovery owners consume its pipe response through the OS adapter.
        await writeFile(join(resolution, 'workspace-recovery-pending.json'), 'native journal');
      } });
    recovery.root = setup.targetPath;

    const result = await setup.executeNativeRelationshipAction();
    expect(result, JSON.stringify(result)).toMatchObject(pending
      ? { ok: false, failureCause: { phase: 'rpc.handler', errorCode: 'workspace_sync_recovery_needed' } }
      : { ok: true, result: { created: true } });
    expect(recovery.calls).toBe(1);
    expect(setup.custodianRows).toEqual(setup.custodianBefore);
    if (pending) expect(await readdir(setup.targetPath)).toEqual([]);
    else expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  });

it.skipIf(process.platform !== 'linux').each([
  { sourceCustodianAccountId: 'member-a', accountMode: 'plain' as const },
  { sourceCustodianAccountId: 'requester', accountMode: 'plain' as const },
  { sourceCustodianAccountId: 'member-a', accountMode: 'e2ee' as const },
])(
  'creates a same-Machine distinct-root Sync through its owner Action ($sourceCustodianAccountId/$accountMode)', async ({ sourceCustodianAccountId, accountMode }) => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId, socketIo,
    accountMode, targetResourceMode: accountMode, allowRelationshipAction: true });
  const rejectedSelfCalls: string[] = [];
  // Model Home's real exclusion of the originating daemon socket.
  Reflect.set(setup.installed.machine, 'socket', createApiSessionSocketStub({ connected: true,
    emitWithAck: async (event, payload) => {
      if (event === MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1) {
        return MachineUpdateOperationProtocolCapabilitiesResponseV1Schema.parse({ v: 1, result: 'success', revision: 1 });
      }
      if (event === 'rpc-call' && payload && typeof payload === 'object' && 'method' in payload
        && typeof payload.method === 'string' && payload.method.startsWith(`${setup.installed.machineId}:`)
        && payload.method !== `${setup.installed.machineId}:${RPC_METHODS.CAPABILITIES_DESCRIBE}`) {
        rejectedSelfCalls.push(payload.method);
        return { ok: false, error: 'Cannot call RPC on the same socket' };
      }
      return resolveApiSessionSocketDefaultAck(event, payload);
    } }));
  await setup.prepareActionIngress();
  const result = await setup.executeRelationshipAction();
  expect(result, JSON.stringify({ result, rejectedSelfCalls })).toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  if (sourceCustodianAccountId !== 'member-a') expect(setup.custodianRows).toEqual(setup.custodianBefore);
  const secondPath = `${setup.targetPath}-second`;
  const second = await setup.prepareInvocation({ ...setup.request, operationId: `${setup.request.operationId}-second`,
    actionInput: { ...setup.request.actionInput, targetPath: secondPath } });
  expect(await setup.executeRelationshipAction(second)).toMatchObject({ ok: true, result: { created: true } });
  expect(await readFile(join(secondPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

function readAccountLinks(setup: Awaited<ReturnType<typeof createRequesterWorkspaceSyncFixture>>) {
  const graph = setup.rows.map(row => ProjectAccountRowV1Schema.parse(row)).find(row => row.key.kind === 'relationship-graph');
  if (graph?.content?.t !== 'plain') throw new Error('Expected the plain Account graph row');
  return ProjectAccountRelationshipGraphV1Schema.parse(graph.content.v.value).relationships;
}

/** A Project rows write that enables any link but the given one: the write that commits a Replace. */
function enablesLinkOtherThan(body: unknown, relationshipId: string): boolean {
  const enabled: string[] = [];
  JSON.stringify(body, (_key, value: unknown) => {
    if (value && typeof value === 'object' && 'relationshipId' in value && 'enabled' in value && value.enabled === true
      && typeof value.relationshipId === 'string') enabled.push(value.relationshipId);
    return value;
  });
  return enabled.some(id => id !== relationshipId);
}

async function listSourceLinks(setup: Awaited<ReturnType<typeof createRequesterWorkspaceSyncFixture>>) {
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('SOURCE controller is unavailable');
  return (await controller.listRelationships({})).relationships.map(value => [value.definition.relationshipId, value.status.state]);
}

// READY208 e3b96ce8: a person's own-Machine "Replace link" reached the TARGET
// preflight and Home refused its Project rows read, signed under the Replace
// root, at verification_purpose. That root verifies only its own effect; the
// person's rows come through the requester's open Account custody.
it.skipIf(process.platform !== 'linux').each(['member-a', 'requester'] as const)(
  'replaces a person\'s own same-Machine link through the requester Account rows (custodian %s)', async sourceCustodianAccountId => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId, socketIo,
    accountMode: 'plain', targetResourceMode: 'plain', allowRelationshipAction: true });
  const rejectedSelfCalls = rejectSelfCalls(setup);
  await setup.prepareActionIngress();
  const created = await setup.executeRelationshipAction();
  if (!created.ok) throw new Error(`Original link refused: ${JSON.stringify(created)}`);
  const original = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const replace = async (operationId: string, input: Partial<typeof setup.request.actionInput> & { replaceRelationshipId: string }) =>
    setup.executeRelationshipAction(await setup.prepareInvocation({ ...setup.request, operationId,
      actionInput: { ...setup.request.actionInput, destinationIntent: 'use_existing', ...input } }));
  // A link the person does not own lends nothing: its root stays held.
  const foreign = await replace('member-sync-replace-foreign', { replaceRelationshipId: 'another-link' });
  expect(foreign, JSON.stringify(foreign)).toMatchObject({ ok: false, failureCause: { errorCode: 'workspace_root_in_use' } });
  // The person's own link passes the TARGET preflight under its own loan.
  const service = setup.fixture.parent.workspaceSync;
  const preflight = service.preflightHandoffTargetReplacement.bind(service);
  const preflights: unknown[] = [];
  vi.spyOn(service, 'preflightHandoffTargetReplacement').mockImplementation(async (...args) => {
    try {
      const value = await preflight(...args);
      preflights.push({ value });
      return value;
    } catch (error) { preflights.push({ error: readRpcErrorCode(error) ?? String(error) }); throw error; }
  });
  const replaced = await replace('member-sync-replace', { replaceRelationshipId: original.relationshipId });
  expect(preflights, JSON.stringify({ replaced, rejectedSelfCalls })).toEqual([{ value: expect.objectContaining({ type: 'not_required' }) }]);
  expect(replaced, JSON.stringify(replaced)).toMatchObject({ ok: true, result: { created: true } });
  // The replaced link is retired on SOURCE and TARGET: only its successor is in
  // the graph and Watching, on the roots the predecessor held.
  const successor = WorkspaceSyncRelationshipCreateResultV1Schema.parse(replaced.ok ? replaced.result : null).relationshipId;
  expect(successor).not.toBe(original.relationshipId);
  expect(readAccountLinks(setup)).toEqual([expect.objectContaining({ relationshipId: successor, enabled: true })]);
  expect(await listSourceLinks(setup)).toEqual([[successor, 'watching']]);
  expect(rejectedSelfCalls).toEqual([]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

// W28-E-SYNC row 2 (build #152): a Manage holder replaced their own link whose
// TARGET is another person's Machine and was refused
// project_requester_authority_unavailable. The requester's Account custody is
// not open there; the link's TARGET loan carries the signed admission that made it.
// TS-QA-SWEEP-1122 (cut 40, request 924ae8c9) hit the same lookup between one
// person's own two Machines (TARGET custodian member-a).
it.skipIf(process.platform !== 'linux').each(['target-owner', 'member-a'] as const)(
  'replaces a person\'s own link on another Machine under the link\'s signed admission (TARGET custodian %s)', async targetCustodianAccountId => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget: true, targetCustodianAccountId, socketIo, allowRelationshipAction: true });
  const created = await setup.executeRelationshipAction();
  if (!created.ok) throw new Error(`Original link refused: ${JSON.stringify(created)}`);
  const original = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const replace = async (operationId: string, input: Partial<typeof setup.request.actionInput> & { replaceRelationshipId: string }) =>
    setup.executeRelationshipAction(await setup.prepareInvocation({ ...setup.request, operationId,
      actionInput: { ...setup.request.actionInput, destinationIntent: 'use_existing', ...input } }));
  // A link the person does not own lends nothing: its root stays held.
  const foreign = await replace('cross-sync-replace-foreign', { replaceRelationshipId: 'another-link' });
  expect(foreign, JSON.stringify(foreign)).toMatchObject({ ok: false, failureCause: { errorCode: 'workspace_root_in_use' } });
  expect(await listSourceLinks(setup)).toEqual([[original.relationshipId, 'watching']]);
  const replaced = await replace('cross-sync-replace', { replaceRelationshipId: original.relationshipId });
  expect(replaced, JSON.stringify(replaced)).toMatchObject({ ok: true, result: { created: true } });
  const successor = WorkspaceSyncRelationshipCreateResultV1Schema.parse(replaced.ok ? replaced.result : null).relationshipId;
  expect(successor).not.toBe(original.relationshipId);
  expect(readAccountLinks(setup)).toEqual([expect.objectContaining({ relationshipId: successor, enabled: true })]);
  expect(await listSourceLinks(setup)).toEqual([[successor, 'watching']]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')(
  'keeps a person\'s original link on another person\'s Machine exactly as it was when its Replace fails', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget: true, targetCustodianAccountId: 'target-owner', socketIo, allowRelationshipAction: true });
  const created = await setup.executeRelationshipAction();
  if (!created.ok) throw new Error(`Original link refused: ${JSON.stringify(created)}`);
  const original = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const before = readAccountLinks(setup);
  const targetBefore = [...setup.targetAccountRows];
  // Home refuses the write that would commit the replacement, after the handover.
  const post = vi.mocked(axios.post).getMockImplementation();
  if (!post) throw new Error('HTTP boundary is unavailable');
  vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => String(url).includes('/v1/account/project-rows/')
    && !/\/(list|read)$/u.test(String(url)) && enablesLinkOtherThan(body, original.relationshipId)
    ? { status: 200, data: { status: 'invalid-request' } } : await post(url, body, config));
  const replaced = await setup.executeRelationshipAction(await setup.prepareInvocation({ ...setup.request,
    operationId: 'cross-sync-replace-fails', actionInput: { ...setup.request.actionInput, destinationIntent: 'use_existing',
      replaceRelationshipId: original.relationshipId } }));
  expect(replaced, JSON.stringify(replaced)).toMatchObject({ ok: false, errorCode: 'workspace_sync_unavailable',
    error: expect.stringContaining('project_account_rows_invalid-request') });
  expect(readAccountLinks(setup), JSON.stringify(replaced)).toEqual(before);
  expect(await listSourceLinks(setup)).toEqual([[original.relationshipId, 'watching']]);
  expect(setup.targetAccountRows).toEqual(targetBefore);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

// A failed Replace must never cost the person the link it was replacing: the
// graph row, its TARGET custody and its running state stay exactly as they were.
it.skipIf(process.platform !== 'linux').each(['member-a', 'requester'] as const)(
  'keeps a person\'s original link exactly as it was when its Replace fails (custodian %s)', async sourceCustodianAccountId => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId, socketIo,
    accountMode: 'plain', targetResourceMode: 'plain', allowRelationshipAction: true });
  await setup.prepareActionIngress();
  const created = await setup.executeRelationshipAction();
  if (!created.ok) throw new Error(`Original link refused: ${JSON.stringify(created)}`);
  const original = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const before = readAccountLinks(setup);
  expect(before).toEqual([expect.objectContaining({ relationshipId: original.relationshipId, enabled: true })]);
  // Home refuses the write that would commit the replacement: the last step,
  // after the original's runtime and TARGET custody were handed over.
  const post = vi.mocked(axios.post).getMockImplementation();
  if (!post) throw new Error('HTTP boundary is unavailable');
  vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => String(url).includes('/v1/account/project-rows/')
    && !/\/(list|read)$/u.test(String(url)) && enablesLinkOtherThan(body, original.relationshipId)
    ? { status: 200, data: { status: 'invalid-request' } } : await post(url, body, config));
  const replaced = await setup.executeRelationshipAction(await setup.prepareInvocation({ ...setup.request,
    operationId: 'member-sync-replace-fails', actionInput: { ...setup.request.actionInput, destinationIntent: 'use_existing',
      replaceRelationshipId: original.relationshipId } }));
  // Home's refusal is outside the Sync RPC vocabulary: it settles as the owner's
  // closed code with Home's cause in the diagnostic.
  expect(replaced, JSON.stringify(replaced)).toMatchObject({ ok: false, errorCode: 'workspace_sync_unavailable',
    error: expect.stringContaining('project_account_rows_invalid-request') });
  // Row, TARGET custody and running state: the same row, Watching again on its roots.
  expect(readAccountLinks(setup), JSON.stringify(replaced)).toEqual(before);
  expect(await listSourceLinks(setup)).toEqual([[original.relationshipId, 'watching']]);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
});

it.skipIf(process.platform !== 'linux')('restores requester target custody through the controller reconnect after target daemon restart', async () => {
  executionBoundary.member = false;
  const signingKey = tweetnacl.sign.keyPair();
  let holdTunnel = false;
  let releaseTunnel!: () => void;
  const tunnelRelease = new Promise<void>(resolve => { releaseTunnel = resolve; });
  let tunnelOpened!: () => void;
  const tunnelOpening = new Promise<void>(resolve => { tunnelOpened = resolve; });
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget: true, targetCustodianAccountId: 'target-owner', remoteSeed: true, socketIo, allowRelationshipAction: true,
    nativeCarrierHome: {
      // Home HTTP and native tunnel opening are external process/network boundaries.
      resolveTrustRoots: () => [{ keyId: 'reconnect-home', publicKey: Buffer.from(signingKey.publicKey).toString('base64url') }],
      readTargetMachine: async id => ({ id, operationProtocolCapabilitiesRevision: 1,
        operationProtocolCapabilities: { irohMachineEndpoint: { protocolVersions: [1],
          endpointId: (id === 'target-parent' ? 'b' : 'a').repeat(64), directAddresses: ['127.0.0.1:7777'] } } }),
      mintGrant: async request => {
        const { kind, ttlMs, ...binding } = request;
        const now = Date.now();
        const payload = { ...binding, grantId: 'reconnect-grant', accountId: 'member-a', iat: now, exp: now + ttlMs,
          aud: 'happier-daemon-route-grant' as const, proofKind: kind };
        return { payload, signature: { keyId: 'reconnect-home', alg: 'Ed25519' as const,
          valueBase64Url: Buffer.from(tweetnacl.sign.detached(Buffer.from(createDirectRouteGrantSigningInputV2(payload)),
            signingKey.secretKey)).toString('base64url') } };
      },
      admitNativeTunnel: async ({ handshake }) => {
        const target = setup.fixture.targetParent;
        if (!target || handshake.flow !== 'workspace_sync' || handshake.initiator.kind !== 'machine') {
          throw new Error('Target native boundary is unavailable');
        }
        const ingress = await target.acquireWorkspaceSyncMachineIngress({ operationId: handshake.operationId,
          sourceMachineId: handshake.initiator.machineId, targetMachineId: handshake.target.machineId,
          actorAccountId: handshake.accountId });
        if (holdTunnel) {
          tunnelOpened();
          await tunnelRelease;
        }
        return ingress;
      },
    } });
  const targetBefore = [...setup.targetAccountRows];
  const created = await setup.executeRelationshipAction();
  expect(created).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Sync creation failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  await setup.restartTargetParent();
  const unclaimed = await setup.fixture.probeTarget();
  expect(unclaimed).not.toHaveProperty('kind');
  if (!('kind' in unclaimed)) await unclaimed.release();
  const controller = setup.fixture.parentManagedWorkspaceSync;
  if (!(controller instanceof WorkspaceSyncController)) throw new Error('Source controller is unavailable');
  const definition = (await controller.listRelationships({})).relationships.find(item => item.definition.relationshipId === relationshipId)?.definition;
  if (!definition) throw new Error('Created Sync relationship is unavailable');
  holdTunnel = true;
  const opening = controller.openExternalStream({ endpointId: deriveWorkspaceSyncEndpointId(relationshipId, 'beta') });
  await tunnelOpening;
  // A normal Account graph refresh can settle while the network acknowledges
  // the retained target ingress. Identical intent must keep its live custody.
  try { await controller.rehydrateFromSettings([definition]); }
  finally { releaseTunnel(); }
  const stream = await opening;
  try {
    const recovered = await setup.fixture.probeTarget();
    if (!('kind' in recovered)) await recovered.release();
    expect(recovered).toMatchObject({ kind: 'overlap' });
    expect(setup.targetAccountRows).toEqual(targetBefore);
  } finally {
    stream.destroy();
    await setup.fixture.parent.workspaceSync.relationshipOwner.stop(relationshipId);
  }
});

it.skipIf(process.platform !== 'linux').each([false, true])(
  're-enables Sync after Disable through setEnabled (remoteTarget=%s)', async remoteTarget => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', sourceCustodianAccountId: 'member-a',
    remoteTarget, socketIo, allowRelationshipAction: true });
  const created = await setup.executeRelationshipAction();
  expect(created).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Sync creation failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  await readProjectAccountRows({ credentials: setup.installed.bootstrap.credentials,
    serverId: setup.installed.serverId, publication: 'installed' });
  const owner = setup.fixture.parent.workspaceSync.relationshipOwner;
  await owner.setEnabled(relationshipId, false);
  await writeFile(join(setup.targetPath, 'payload.txt'), 'edited while disabled');
  await expect(owner.setEnabled(relationshipId, true)).resolves.toBeUndefined();
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('edited while disabled');
  await owner.stop(relationshipId);
  expect(await setup.fixture.parentManagedWorkspaceSync!.list()).toEqual([]);
});

// SEC-FORKC-1114E R4: a member-placed Manage requester's same-Machine relationship write is
// admitted at the in-process preflight before any in-process prepare can write the destination.
it.skipIf(process.platform !== 'linux')('admits a Manage member same-Machine worker copy at preflight before the in-process prepare', async () => {
  executionBoundary.member = true;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: false,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true });
  const rejectedSelfCalls = rejectSelfCalls(setup);
  const manager = Reflect.get(setup.installed.machine, 'rpcHandlerManager') as { invokeLocal: (...args: never[]) => Promise<unknown> };
  const targetPhases: Array<Readonly<{ method: string; role: unknown }>> = [];
  const invokeLocal = manager.invokeLocal.bind(manager);
  vi.spyOn(manager, 'invokeLocal').mockImplementation(async (method: string, params: unknown, options?: { rpcContext?: RpcHandlerContext }) => {
    if (method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT || method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE) {
      targetPhases.push({ method, role: options?.rpcContext?.machineAdmission?.role });
    }
    return invokeLocal(method as never, params as never, options as never);
  });
  // Its own relationship identity; the live link is stopped so later rows start clean.
  const result = await setup.executeNativeRelationshipAction(await setup.prepareInvocation({
    ...setup.request, operationId: 'member-sync-manage-member' }));
  expect(result, JSON.stringify({ result, rejectedSelfCalls, targetPhases, diagnostics: setup.rpcDiagnostics }))
    .toMatchObject({ ok: true, result: { created: true } });
  expect(targetPhases[0]).toEqual({ method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT, role: 'manage' });
  expect(targetPhases.findIndex(phase => phase.method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE)).toBeGreaterThan(0);
  expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  if (!result.ok) throw new Error('Sync creation failed');
  const binding = setup.authorization.binding;
  const requester = await setup.fixture.parent.workspaceSync.forRequester!({ signal: new AbortController().signal,
    callerAuthority: 'present_user', verifyMachineAdmissionCurrent: async () => true, callerInputAuthorization: setup.authorization,
    machineAdmission: { actorAccountId: binding.accountId, custodianAccountId: binding.custodianAccountId,
      machineId: setup.installed.machineId, installationId: setup.installed.installation.installationId,
      role: 'manage', encryptionMode: 'plain' } });
  await requester.relationshipOwner.stop(WorkspaceSyncRelationshipCreateResultV1Schema.parse(result.result).relationshipId);
});

// SEC-FORKC-1114E R3: a retained requester retires its same-Machine worker copy; the in-process
// copy phases carry the current reviewed retirement, and only the requester's own retirement removes it.
it.skipIf(process.platform !== 'linux').each([true, false])(
  'retires a same-Machine worker copy through the retained requester (own retirement=%s)', async ownRetirement => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: false,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, originalActionHomeHttp: true, withRetainedCopyRemoval: true });
  const rejectedSelfCalls = rejectSelfCalls(setup);
  // Only a copy this Sync created is removable: let the in-process prepare create the destination.
  await rm(setup.targetPath, { recursive: true });
  // Its own relationship identity: later rows reuse the fixture's default operation id.
  const created = await setup.executeNativeRelationshipAction(await setup.prepareInvocation({
    ...setup.request, operationId: `member-sync-retire-${ownRetirement}` }));
  expect(created, JSON.stringify({ created, rejectedSelfCalls })).toMatchObject({ ok: true, result: { created: true } });
  if (!created.ok) throw new Error('Sync creation failed');
  const { relationshipId } = WorkspaceSyncRelationshipCreateResultV1Schema.parse(created.result);
  const retained = setup.fixture.parent.handoffAdapter.resolvePrivateExecution?.({ relationshipId });
  const expectedRelationship = retained?.execution.getSnapshot?.()?.relationships
    .find(relationship => relationship.relationshipId === relationshipId);
  if (!expectedRelationship) throw new Error('Retained requester relationship is unavailable');
  const binding = setup.authorization.binding;
  const actionInput = { workspace: { serverId: setup.installed.homeServerIdentityId, refId: expectedRelationship.alphaWorkspaceRefId },
    machineId: setup.installed.machineId, expectedRelationship,
    removeTargetCopy: { workspaceRefId: expectedRelationship.betaWorkspaceRefId,
      rootFingerprint: await computeWorkspaceSyncRootFingerprint(setup.targetPath), skipCleanup: true } };
  const retirement = setup.adoptHomeAuthorization({ v: 1, token: `retire-root-${ownRetirement}`, binding: { ...binding,
    accountId: ownRetirement ? binding.accountId : 'foreign-account', actionId: 'projects.worker.copy.retire',
    requestId: 'retire-receipt' } });
  const approval = { actionReceiptId: 'retire-receipt', actionInput };
  if (!ownRetirement) {
    // The controller cannot admit another Account's root. Exercise the retained
    // TARGET ingress with that root and the exact same copy review.
    if (!retained?.execution.callTargetPhase) throw new Error('Missing retained target transport');
    await expect(retained.execution.callTargetPhase({ machineId: setup.installed.machineId,
      method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_REMOVE,
      request: approval, callerInputAuthorization: retirement,
      routing: { v: 1, phase: 'remove', operationId: retained.input.operationId,
        accountServerId: setup.installed.homeServerIdentityId, targetMachineId: setup.installed.machineId,
        targetRootPath: setup.targetPath } })).rejects.toMatchObject({ code: 'forbidden' });
    expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
    return;
  }
  const { prepareRequesterAccountContext } = await setup.prepareActionIngress();
  const authorization = sealExternalActionRequesterAccountContextV1({ authorization: retirement,
    purpose: { kind: 'external_action' }, credentials: await encodeRequesterCredentials(setup.credentials), accountProofKeys: resolveAccountProofKeys(setup.credentials),
    invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' } },
    ...await readOwnInstallationRecipient(setup.installed.installation), randomBytes: tweetnacl.randomBytes });
  const prepared = await prepareRequesterAccountContext({ authorization });
  if (!prepared) throw new Error('Requester retirement ingress refused');
  onTestFinished(() => prepared.dispose());
  const machineAdmission = { actorAccountId: binding.accountId, custodianAccountId: binding.custodianAccountId,
    machineId: setup.installed.machineId, installationId: setup.installed.installation.installationId,
    role: 'manage' as const, encryptionMode: 'plain' as const };
  const verifyMachineAdmissionCurrent = async () => setup.installed.isHomeCurrent();
  const rpcContext = { machineAdmission, verifyMachineAdmissionCurrent };
  const actionContext = { surface: 'ui' as const, authority: 'present_user' as const, actionRequestId: 'retire-receipt',
    externalActionExecutionAuthorization: prepared.authorization, ...rpcContext };
  const result = await setup.installed.machine.observeActionExecution({
    actionId: 'projects.worker.copy.retire', input: actionInput, actionContext, rpcContext, response: 'terminal',
    actionRequestId: actionContext.actionRequestId,
    execute: async operation => {
      const requester = await setup.fixture.parent.workspaceSync.forRequester!({ signal: operation.signal,
        callerAuthority: 'present_user', callerInputAuthorization: prepared.authorization,
        localActionContext: { ...actionContext, ...operation }, ...rpcContext });
      await requester.relationshipOwner.stop(relationshipId, operation.signal, { expectedRelationship,
        removeTargetCopy: actionInput.removeTargetCopy, approval });
      return { ok: true, result: { status: 'retired' } };
    },
  });
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'retired' } });
  await expect(readdir(setup.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
});

// HANDOFF-MEMBER-CAPTURE-1114 (owner ruling 2026-11-15): a Can use requester's handoff
// copy into another person's separate-users Machine runs inside their own member
// capture; Manage keeps today's native placement.
it.skipIf(process.platform !== 'linux').each([
  ['use', 'before-effects refusals'], ['use', 'retained custody'], ['manage', 'native control'],
  ['use', 'private checkout refusals'],
] as const)(
  'captures a %s handoff copy at the TARGET owner (%s)', async (role, scenario) => {
  executionBoundary.member = role === 'use';
  const sourceKey = tweetnacl.sign.keyPair();
  const setup: Awaited<ReturnType<typeof createRequesterWorkspaceSyncFixture>> = await createRequesterWorkspaceSyncFixture({ role, socketIo,
    readHomePost: async (_url, body) => {
      const mint = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
      if (!mint.success || !mint.data.handoffPreflight) return undefined;
      // Authenticated Home is the boundary: its admitted peer projection is
      // consumed by the real handoff authorization producer and RPC ingress.
      expect(mint.data.handoffPreflight.authorization).toEqual(root);
      return { status: 200, data: setup.adoptHomeAuthorization({ ...root, token: 'handoff-target-preflight', binding: {
        ...root.binding, machineId: setup.installed.machineId, installationId: setup.installed.installation.installationId,
        custodianAccountId: 'requester', target: mint.data.envelope.target,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(mint.data.envelope),
        handoffPreflight: { rootRequestId: root.binding.requestId, rootRequestEnvelopeDigest: root.binding.requestEnvelopeDigest },
      } }) };
    } });
  const { installed, fixture, targetPath, custodianRef } = setup;
  const home = installed.homeServerIdentityId;
  const admission = { actorAccountId: 'member-a', custodianAccountId: 'requester', machineId: installed.machineId,
    installationId: installed.installation.installationId, role, encryptionMode: 'plain' as const };
  const root = setup.adoptHomeAuthorization({ v: 1, token: 'handoff-root', binding: {
    accountId: 'member-a', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
    custodianAccountId: 'member-a', serverIdentityId: home, machineId: 'member-source', installationId: 'member-source-installation',
    actionId: 'session.handoff', requestId: 'handoff-copy', requestEnvelopeDigest: 'A'.repeat(43),
    target: { kind: 'machine', machineId: 'member-source' },
    handoffAdmission: { sessionId: 'moved-session', sourceMachineId: 'member-source', sourceInstallationId: 'member-source-installation',
      targetMachineId: installed.machineId, targetInstallationId: installed.installation.installationId } } });
  // The installed fixture first starts before Sync composition. Rebind its
  // public receiver once the actual runtime is available, as production does.
  installed.machine.setRPCHandlers({ spawnSession: async () => { throw new Error('No Session spawn expected'); },
    stopSession: async () => true, requestShutdown() {} });
  const action = { kind: 'copy_once' as const, contentPolicy: setup.request.actionInput.contentPolicy };
  const capture = async (input: Partial<Readonly<{ operationId: string; targetPath: string; release: true }>> = {}) => {
    const request = sealSessionRequesterHandoffWorkspaceCaptureRpcRequestV1({
      request: { kind: 'requester_session_handoff_workspace_capture_v1', input: {
        sessionId: 'moved-session', sourceMachineId: 'member-source', targetMachineId: installed.machineId,
        operationId: 'handoff-copy', accountServerId: home, sourceRootPath: '/member/workspace', targetPath,
        workspaceAction: action, ...input }, requesterBootstrap: {
        v: 1, disposition: 'ordinary_requester', credentials: await encodeRequesterCredentials(setup.credentials) } },
      installationId: installed.installation.installationId,
      ...await readOwnInstallationRecipient(installed.installation), randomBytes: tweetnacl.randomBytes });
    const authorization = await prepareExternalActionHandoffPreflightAuthorization({ authorization: root, input: request,
      machineId: installed.machineId, sourceMachineId: 'member-source', sourceInstallationId: 'member-source-installation',
      privateKey: Buffer.from(sourceKey.secretKey).toString('base64url'), serverHttpBaseUrl: installed.serverHttpBaseUrl, credentials: setup.credentials });
    if (!authorization) throw new Error('The actual handoff peer authorization producer refused the capture');
    return SessionHandoffWorkspaceCaptureResultV3Schema.parse(readMachineActionRpcResult(await installed.invoke(
      RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3, request,
      { actorAccountId: admission.actorAccountId, role, callerAuthority: 'present_user', callerInputAuthorization: authorization })));
  };
  if (role === 'manage') {
    expect(await capture()).toEqual({ ok: true, capture: 'not_required' });
    expect(fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: 'handoff-copy' })).toBeNull();
    return;
  }
  if (scenario === 'private checkout refusals') {
    const rootRefusal = await capture({ targetPath: '/' });
    expect(rootRefusal).toMatchObject({
      ok: false, errorCode: 'workspace_private_checkout_required',
      failureCause: { phase: 'session.handoff.workspace_capture', nativeErrorReason: 'workspace_private_checkout_required' },
      details: { kind: 'refused', code: 'workspace_private_checkout_required' },
    });
    expect(rootRefusal.ok ? undefined : rootRefusal.details?.destinationReview).toBeUndefined();
    await expect(capture({ targetPath: custodianRef.rootPath })).resolves.toMatchObject({
      ok: false, errorCode: 'workspace_private_checkout_review_required',
      failureCause: { phase: 'session.handoff.workspace_capture', nativeErrorReason: 'workspace_private_checkout_review_required' },
      details: {
        kind: 'refused', code: 'workspace_private_checkout_review_required', destinationReview: {
          accountId: admission.actorAccountId, serverId: home, machineId: installed.machineId,
          destinationParentPath: setup.member.workspaceRoot, destinationDirectoryName: expect.any(String),
        },
      },
    });
    expect(fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: 'handoff-copy' })).toBeNull();
    return;
  }
  const admissionReadsBeforeCapture = setup.requesterAdmissionReads.length;
  const captured = await capture();
  const captureAdmissionReads = setup.requesterAdmissionReads.slice(admissionReadsBeforeCapture);
  expect(captureAdmissionReads.filter(path => path === '/v1/account/profile')).toHaveLength(1);
  expect(captureAdmissionReads.filter(path => path === '/v2/account/settings')).toHaveLength(1);
  expect(captured).toMatchObject({ ok: true, capture: 'member', targetRootPath: targetPath, targetWorkspaceRefId: setup.targetRef.id });
  if (!captured.ok || captured.capture !== 'member') throw new Error('Member capture is unavailable');
  const retainedCapture = fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: 'handoff-copy' });
  if (!retainedCapture?.execution.nativeSync) throw new Error('The actual retained member capture is unavailable');
  expect(await retainedCapture.execution.accountRowsCustody.isCurrent()).toBe(true);
  await expect(retainedCapture.execution.assertTransferCurrent()).resolves.toBeUndefined();
  let releaseTarget: (() => Promise<unknown>) | undefined;
  try {
  if (scenario === 'before-effects refusals') {
  // Both endpoint rows exist in the requester's Account after the capture.
  const persisted = await readProjectAccountRows({ credentials: setup.credentials, serverId: home,
    selection: { kinds: ['workspace-ref'] } });
  expect(persisted.workspaceRefs).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: captured.sourceWorkspaceRefId, machineId: 'member-source', rootPath: '/member/workspace' }),
    expect.objectContaining({ id: setup.targetRef.id, machineId: installed.machineId, rootPath: targetPath }),
  ]));

  }

  // Both scenarios use the installed ingress and the same retained member owner.
  let borrowerGrantCurrent = true;
  const ingress = new RpcHandlerManager({ scopePrefix: installed.machineId, localMachineId: installed.machineId,
    encryptionMode: 'plain', logger: () => {},
    authorizeRequest: incoming => authorizeMachineRpcRequest(incoming, { machineId: installed.machineId,
      resolveInstallationId: () => installed.installation.installationId,
      resolveCustodianAccountId: async () => 'requester', resolveHomeServerIdentityId: async () => home,
      // Home's current admission is the network boundary.
      verifyMachineAdmission: async incoming => incoming.context.machineId === 'member-source' || borrowerGrantCurrent,
      resolvePrivateWorkspaceSyncTargetExecution: input => resolvePrivateWorkspaceSyncTargetExecution(fixture.parent.handoffAdapter, input) }) });
  registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: ingress, service: fixture.parent.workspaceSync });
  const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1,
    sourceWriter: { machineId: 'member-source', installationId: 'member-source-installation' },
    source: { v: 1, phase: 'prepare', operationId: 'handoff-copy', accountServerId: home, sourceMachineId: 'member-source',
      sourceRootPath: '/member/workspace', sourceSessionId: 'moved-session', sourceContext: { machineAdmission: {
        actorAccountId: 'member-a', custodianAccountId: 'member-a', machineId: 'member-source',
        installationId: 'member-source-installation', role: 'manage', encryptionMode: 'plain' },
      callerAuthority: 'present_user', workspaceWrites: 'allow' } },
    target: { v: 1, phase: 'preflight', operationId: 'handoff-copy', accountServerId: home,
      targetMachineId: installed.machineId, targetRootPath: targetPath } });
  await native.identity.run('member', async () => writeFile(join(targetPath, 'existing.txt'), 'member-reviewed target bytes'));
  const retainedNative = retainedCapture.execution.nativeSync;
  if (scenario === 'before-effects refusals') {
  const hostNative = vi.spyOn(fixture.parent.workspaceSync, 'preflightHandoffTargetReplacement');
  const fingerprint = await native.identity.run('member', async () => computeWorkspaceSyncRootFingerprint(targetPath));
  const preflight = await ingress.handleRequest({
    method: `${installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT}`,
    params: { v: 1, operationId: 'handoff-copy', serverId: home, machineId: installed.machineId, targetPath,
      destinationIntent: 'materialize_from_source_workspace' },
    callerAuthority: 'present_user', machineAdmission: admission, callerInputAuthorization: root,
    workspaceSyncSourceWriterTargetRouting: routing });
  expect(preflight).toMatchObject({ type: 'approval_required', approval: {
    machineId: installed.machineId, canonicalRoot: targetPath, serverId: home, operationId: 'handoff-copy',
    rootFingerprint: fingerprint, consequences: ['replace_nonempty_workspace_target'],
  } });
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'existing.txt'), 'utf8')))
    .toBe('member-reviewed target bytes');
  const loan = await retainedNative.acquireLocalRoot({ ownerId: 'member-preflight-no-loan', canonicalRoot: targetPath, operation: 'sync' });
  expect(loan).not.toHaveProperty('kind');
  if (!('kind' in loan)) await loan.release();
  expect(hostNative).not.toHaveBeenCalled();
  // The member folder stays the member's: the host cannot read it.
  await expect(realpath(targetPath)).rejects.toMatchObject({ code: 'EACCES' });
  }

  // The same real member owner admits target custody only under the SOURCE's
  // exact write ceiling, then retains it for terminal cleanup.
  const prepareRequest = WorkspaceSyncTargetBootstrapPrepareV1Schema.parse({ v: 1,
    bootstrapOperationId: 'handoff-copy', owner: { kind: 'copy_once', operation: {
      v: 1, operationId: 'handoff-copy', controllerMachineId: 'member-source',
      alphaWorkspaceRefId: captured.sourceWorkspaceRefId, betaWorkspaceRefId: captured.targetWorkspaceRefId,
      contentPolicy: action.contentPolicy } }, targetWorkspaceRefId: captured.targetWorkspaceRefId,
    endpointRole: 'beta', policyDigest: action.contentPolicy.policyDigest, createIfMissing: true,
    targetBootstrap: 'use_existing' });
  const prepareRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...routing,
    target: { ...routing.target, phase: 'prepare' } });
  const prepare = async (selectedRouting = prepareRouting, authorization = root, request = prepareRequest, receivingAdmission = admission) => {
    const result = await ingress.handleRequest({
    method: `${installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE}`,
    params: request, callerAuthority: authorization.binding.sessionActionOrigin ? 'account_automation' : 'present_user',
    machineAdmission: receivingAdmission, callerInputAuthorization: authorization,
    ...(authorization.binding.sessionActionOrigin ? { sessionActionOrigin: authorization.binding.sessionActionOrigin } : {}),
    workspaceSyncSourceWriterTargetRouting: selectedRouting });
    const prepared = WorkspaceSyncTargetBootstrapPrepareResultV1Schema.safeParse(result);
    if (prepared.success && prepared.data.state === 'ready') releaseTarget = () => release(
      WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...selectedRouting,
        target: { ...selectedRouting.target, phase: 'release' } }),
      { ...releaseRequest, bootstrapOperationId: request.bootstrapOperationId, targetWorkspaceRefId: request.targetWorkspaceRefId });
    return result;
  };
  const probe = async () => retainedNative.acquireLocalRoot({ ownerId: 'member-target-custody-probe',
    canonicalRoot: targetPath, operation: 'sync' });
  const releaseRequest = WorkspaceSyncTargetBootstrapReleaseV1Schema.parse({ v: 1,
    bootstrapOperationId: 'handoff-copy', targetWorkspaceRefId: captured.targetWorkspaceRefId, reason: 'abort' });
  const releaseRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
    target: { ...prepareRouting.target, phase: 'release' } });
  const release = (selectedRouting = releaseRouting, request = releaseRequest) => ingress.handleRequest({
    method: `${installed.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE}`,
    params: request, callerAuthority: 'present_user',
    // Home authenticates the SOURCE writer's own socket; retained target custody
    // supplies the original borrower, without a fresh borrower grant or Root.
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'member-a',
      ...selectedRouting.sourceWriter, role: 'manage', encryptionMode: 'plain' },
    workspaceSyncSourceWriterTargetRouting: selectedRouting });
  releaseTarget = () => release();
  if (scenario === 'before-effects refusals') {
  for (const rejected of [
    { request: { ...prepareRequest, targetWorkspaceRefId: 'another-target' },
      refusal: { errorCode: 'agent_isolation_unavailable', effectAttempted: false } },
    { routing: WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
      target: { ...prepareRouting.target, targetRootPath: '/another/target' } }),
      refusal: { errorCode: 'agent_isolation_unavailable', effectAttempted: false } },
    { routing: WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
      target: { ...prepareRouting.target, targetRootPath: '/root/protected-sync-target' } }),
      refusal: { errorCode: 'agent_isolation_unavailable', effectAttempted: false } },
    { routing: WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
      sourceWriter: { machineId: 'other-source', installationId: 'other-installation' } }),
      refusal: { code: 'bootstrap_definition_conflict' } },
    { admission: { ...admission, actorAccountId: 'another-borrower' },
      refusal: { errorCode: 'RPC_FORBIDDEN', effectAttempted: false } },
  ]) {
    expect(await prepare(rejected.routing, root, rejected.request, rejected.admission))
      .toMatchObject(rejected.refusal);
    const available = await probe();
    expect(available).not.toHaveProperty('kind');
    if (!('kind' in available)) await available.release();
  }
  const deniedRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
    source: { ...prepareRouting.source, sourceContext: { ...prepareRouting.source.sourceContext, workspaceWrites: 'deny' } } });
  const deniedPrepare = await prepare(deniedRouting);
  expect(deniedPrepare).toMatchObject({ code: 'workspace_write_denied' });
  const deniedOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1,
    caller: { kind: 'session', sessionId: 'moved-session', starterDepth: 0, turnDepth: 0 },
    sourceTurnId: 'handoff-source-turn', requestId: 'handoff-copy', callerPermissionMode: 'read-only', workspaceWrites: 'deny' });
  const originAuthorization = setup.adoptHomeAuthorization({ ...root, token: 'handoff-origin-denied', binding: {
    ...root.binding, sessionActionOrigin: deniedOrigin,
    sessionActionSource: { machineId: 'member-source', installationId: 'member-source-installation' } } });
  const { workspaceWrites: _explicitCeiling, ...originSourceContext } = prepareRouting.source.sourceContext;
  const deniedOriginRouting = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...prepareRouting,
    source: { ...prepareRouting.source, sourceContext: { ...originSourceContext,
      callerAuthority: 'account_automation', sessionActionOrigin: deniedOrigin } } });
  expect(await prepare(deniedOriginRouting, originAuthorization)).toMatchObject({ code: 'workspace_write_denied' });
  const unacquired = await probe();
  expect(unacquired).not.toHaveProperty('kind');
  if (!('kind' in unacquired)) await unacquired.release();
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'existing.txt'), 'utf8')))
    .toBe('member-reviewed target bytes');

  } else {
  expect(await prepare()).toMatchObject({ state: 'ready', created: false });
  expect(await probe()).toMatchObject({ kind: 'overlap' });
  for (const substituted of [
    { ...releaseRouting, sourceWriter: { machineId: 'other-source', installationId: 'other-installation' } },
    { ...releaseRouting, source: { ...releaseRouting.source, sourceRootPath: '/another/source' } },
    { ...releaseRouting, source: { ...releaseRouting.source, sourceContext: {
      ...releaseRouting.source.sourceContext, workspaceWrites: 'deny' } } },
    { ...releaseRouting, source: { ...releaseRouting.source, sourceContext: {
      ...releaseRouting.source.sourceContext, machineAdmission: {
        ...releaseRouting.source.sourceContext.machineAdmission, actorAccountId: 'another-borrower' } } } },
  ]) {
    expect(await release(WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(substituted)))
      .toMatchObject({ code: 'bootstrap_definition_conflict' });
    expect(await probe()).toMatchObject({ kind: 'overlap' });
  }
  const unknownOperation = 'never-prepared-handoff';
  expect(await release(WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ ...releaseRouting,
    target: { ...releaseRouting.target, operationId: unknownOperation } }),
    { ...releaseRequest, bootstrapOperationId: unknownOperation })).toEqual({ ok: true, released: false });
  expect(await probe()).toMatchObject({ kind: 'overlap' });
  borrowerGrantCurrent = false;
  expect(await prepare()).toHaveProperty('errorCode');
  expect(await probe()).toMatchObject({ kind: 'overlap' });
  expect(await release()).toEqual({ ok: true, released: true });
  expect(await release()).toEqual({ ok: true, released: false });
  const released = await probe();
  expect(released).not.toHaveProperty('kind');
  if (!('kind' in released)) await released.release();
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'existing.txt'), 'utf8')))
    .toBe('member-reviewed target bytes');
  borrowerGrantCurrent = true;
  }

  // The SOURCE's terminal call releases the capture and the admitted bootstrap.
  expect(await capture({ release: true })).toEqual({ ok: true, capture: 'released' });
  expect(fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: 'handoff-copy' })).toBeNull();
  expect(await retainedCapture.execution.accountRowsCustody.isCurrent()).toBe(false);
  await expect(retainedCapture.execution.assertTransferCurrent()).rejects.toMatchObject({ code: 'project_requester_authority_unavailable' });
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'existing.txt'), 'utf8')))
    .toBe('member-reviewed target bytes');

  if (scenario === 'before-effects refusals') {
  // The positive capture passes before testing a path outside the member's own folder.
  // The lifecycle boundary owns refusal; the checkout owner tests its exact diagnostic.
  await expect(capture({ operationId: 'handoff-arbitrary', targetPath: custodianRef.rootPath }))
    .resolves.toMatchObject({ ok: false });
  expect(fixture.parent.handoffAdapter.resolvePrivateExecution?.({ operationId: 'handoff-arbitrary' })).toBeNull();
  expect(await native.identity.run('member', () => readFile(join(targetPath, 'existing.txt'), 'utf8')))
    .toBe('member-reviewed target bytes');
  }
  } finally { await releaseTarget?.(); await capture({ release: true }); }
});

// An Agent's Action in a Session reaches the SOURCE with requester transport
// custody only. The SOURCE preflight's requester read stays the row owner's
// decision; the Session path ends in the deferred approval instead (below).
it.skipIf(process.platform !== 'linux')('reads requester rows at the SOURCE preflight only with ingress custody', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    targetCustodianAccountId: 'requester', workerCleanCopy: true, accountMode: 'e2ee', targetResourceMode: 'e2ee', originalActionHomeHttp: true });
  const full = readRequesterAccountActionContext(setup.account.authorization)!;
  const withRequesterContext = (value: Readonly<Record<string, unknown>>): ExternalActionExecutionAuthorizationV1 => {
    const projectionDescriptors = Object.getOwnPropertyDescriptors(setup.account.authorization.requesterAccountProjection!);
    Reflect.deleteProperty(projectionDescriptors, requesterActionContext);
    const projection = Object.defineProperties({}, projectionDescriptors);
    const carrierDescriptors = Object.getOwnPropertyDescriptors(setup.account.authorization);
    Reflect.deleteProperty(carrierDescriptors, 'requesterAccountProjection');
    const carrier = Object.defineProperties({}, carrierDescriptors) as ExternalActionExecutionAuthorizationV1;
    Object.defineProperty(carrier, 'requesterAccountProjection', { value: projection, enumerable: false });
    Object.defineProperty(projection, requesterActionContext, { value: Object.freeze({ ...value, authorization: carrier }), enumerable: false });
    return carrier;
  };
  const preflight = (authorization: ExternalActionExecutionAuthorizationV1) => (setup.fixture.parent.workspaceSync as unknown as {
    preflightRelationshipTarget: (request: unknown, context: RpcHandlerContext) => Promise<unknown> }).preflightRelationshipTarget({
    v: 1, serverId: setup.installed.homeServerIdentityId, machineId: setup.request.actionInput.targetMachineId,
    operationId: setup.request.operationId, targetPath: setup.request.actionInput.targetPath,
    activatesExactMirror: true, destinationIntent: 'materialize_from_source_workspace',
  }, { signal: new AbortController().signal, callerAuthority: 'account_automation', callerInputAuthorization: authorization,
    originalActionEnvelope: setup.envelope, verifyMachineAdmissionCurrent: async () => true,
    machineAdmission: { actorAccountId: authorization.binding.accountId, custodianAccountId: authorization.binding.accountId,
      machineId: setup.installed.machineId, installationId: setup.installed.installation.installationId, role: 'manage',
      encryptionMode: setup.sourceResourceMode } } as RpcHandlerContext).then(() => null, (error: unknown) => readRpcErrorCode(error) ?? (error as { code?: string }).code);

  expect(await preflight(setup.account.authorization)).not.toBe('project_requester_authority_unavailable');
  expect(await preflight(withRequesterContext({ ...full, isCurrent: async () => false, isCustodyCurrent: async () => false })))
    .toBe('project_requester_authority_unavailable');
  expect(await preflight(withRequesterContext({ credentials: full.credentials, serverHttpBaseUrl: full.serverHttpBaseUrl,
    isCurrent: full.isCurrent, resolveEncryption: full.resolveEncryption }))).toBe('workspace_sync_client_required');
});

// An Agent asks for a Worker clean copy from a Session on the person's own
// Machine. The ask inspects only the destination and the deferred approval
// keeps that proof; the person's approval replays exactly that proof. The
// person's own click to another person's Worker is the control.
it.skipIf(process.platform !== 'linux').each([
  { asker: 'session_agent', target: 'unchanged', worker: 'member-a' },
  { asker: 'session_agent', target: 'changed', worker: 'member-a' },
  { asker: 'session_agent', target: 'awaiting approval', worker: 'requester' },
  { asker: 'person', target: 'unchanged', worker: 'requester' },
] as const)('asks a worker clean copy with the destination inspection in its approval ($asker, $worker Worker, target $target before approval)', async ({ asker, target, worker }) => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: 'member-a', targetCustodianAccountId: worker, workerCleanCopy: true, originalActionHomeHttp: true });
  // As live: the Worker folder does not exist yet.
  await rm(setup.targetPath, { recursive: true });
  const requesterReadsBeforeAsk = setup.requesterProjectionReads();
  const askAsPerson = async () => {
    // The person's own request through the Home-signed API host, as in the API-host test.
    await setup.prepareActionIngress();
    return dispatchOriginalAccountAction({ actionId: 'workspace.sync.relationship.create',
      input: setup.request.actionInput, requestId: setup.request.operationId, target: setup.envelope.target,
      credentials: setup.credentials, serverHttpBaseUrl: setup.installed.serverHttpBaseUrl,
      serverIdentityId: setup.installed.homeServerIdentityId, authority: 'present_user',
      invocation: { surface: 'api', authority: 'present_user', caller: { kind: 'host' } },
      });
  };
  const ask = asker === 'person' ? await askAsPerson() : await setup.askAsSessionAgent(setup.request);
  if (!ask.ok || !ask.result || typeof ask.result !== 'object' || !('artifactId' in ask.result)
    || typeof ask.result.artifactId !== 'string') {
    throw new Error(`Expected the Worker copy approval: ${JSON.stringify({ ask, diagnostics: setup.targetRpcDiagnostics })}`);
  }
  if (asker === 'session_agent') expect(setup.requesterProjectionReads()).toBe(requesterReadsBeforeAsk);
  const artifactId = ask.result.artifactId;
  const stored = decodePlainArtifactStoredContent(String(setup.approvalArtifacts.get(artifactId)?.body));
  const asked = ApprovalRequestV2Schema.parse(JSON.parse(String((stored as { body?: unknown } | null)?.body)));
  expect(asked).toMatchObject({
    actionId: 'workspace.sync.relationship.create', handoffTargetReplacementApproval: {
      consequences: ['delete_target_only_files_during_exact_mirror'], machineId: setup.request.actionInput.targetMachineId,
      operationId: setup.request.operationId } });
  expect(setup.approvalArtifacts.size).toBe(1);
  if (target === 'awaiting approval') {
    await expect(readdir(setup.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
    return;
  }
  if (target === 'changed') {
    await mkdir(setup.targetPath, { recursive: true });
    await writeFile(join(setup.targetPath, 'worker-local.txt'), 'appeared after the ask');
  }
  const decision = await setup.executeApprovalDecision(artifactId, {
    request: setup.request, envelope: setup.envelope, authorization: setup.authorization });
  const result = decision.ok && decision.result && typeof decision.result === 'object' && 'execution' in decision.result
    ? decision.result.execution : decision;
  if (target === 'unchanged') {
    expect(result, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics, target: setup.targetRpcDiagnostics })).toMatchObject({ ok: true, result: { created: true } });
    expect(await readFile(join(setup.targetPath, 'payload.txt'), 'utf8')).toBe('before quiesce');
  } else {
    expect(result, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics })).toMatchObject({ ok: false, errorCode: 'approval_stale' });
    expect(await readdir(setup.targetPath)).toEqual(['worker-local.txt']);
  }
});

it.skipIf(process.platform !== 'linux')('reports a Home refusal before a Session can ask to link a worker copy', async () => {
  executionBoundary.member = false;
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, remoteTarget: true,
    sourceCustodianAccountId: 'member-a', targetCustodianAccountId: 'requester',
    workerCleanCopy: true, originalActionHomeHttp: true });
  await rm(setup.targetPath, { recursive: true });
  const warning = vi.spyOn(logger, 'warnLocalFile').mockImplementation(() => undefined);
  onTestFinished(() => warning.mockRestore());
  const post = vi.mocked(axios.post);
  const respond = post.getMockImplementation();
  if (!respond) throw new Error('The fixture must provide the Home HTTP boundary');
  const refused = vi.fn();
  post.mockImplementation(async (url, body, config) => {
    if (String(url).endsWith('/v1/machines/machine/admission/verify')
      && body && typeof body === 'object' && 'workspaceSyncSourceWriterTargetRouting' in body) {
      const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(body.workspaceSyncSourceWriterTargetRouting);
      if (routing.target.phase === 'preflight') {
        refused(routing.source.operationId);
        return { status: 403, data: { error: 'access_denied' } };
      }
    }
    return respond(url, body, config);
  });

  const requestId = 'b6a04b9a-f5a7-4d42-8e6d-2e99953186a0';
  const result = await setup.askAsSessionAgent({ ...setup.request, operationId: requestId,
    actionInput: { ...setup.request.actionInput, mode: 'keep_synced' } });
  expect(refused, JSON.stringify({ result, diagnostics: setup.rpcDiagnostics })).toHaveBeenCalledExactlyOnceWith(requestId);
  expect(setup.approvalArtifacts.size).toBe(0);
  await expect(readdir(setup.targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
  const failureCause = { phase: 'workspace_sync.target_preflight.home_admission', errorCode: 'peer_unavailable',
    nativeErrorReason: 'home_admission_denied', httpStatus: 403 };
  expect(result).toMatchObject({ ok: false, errorCode: 'peer_unavailable', failureCause });
  expect(warning.mock.calls.filter(([message]) => message === '[Workspace Sync] Target preflight refused'))
    .toEqual([['[Workspace Sync] Target preflight refused', { requestId, failureCause: expect.objectContaining(failureCause) }]]);
});

// A Session root carries transport custody only: a Move preparation refuses it
// with a typed reason, and changing a relationship needs the private capture.
function withTransportOnlyRequester(authorization: ExternalActionExecutionAuthorizationV1,
  value: Readonly<Record<string, unknown>>, binding: Partial<ExternalActionExecutionAuthorizationV1['binding']> = {}) {
  const projectionDescriptors = Object.getOwnPropertyDescriptors(authorization.requesterAccountProjection!);
  Reflect.deleteProperty(projectionDescriptors, requesterActionContext);
  const projection = Object.defineProperties({}, projectionDescriptors);
  const carrierDescriptors = Object.getOwnPropertyDescriptors(authorization);
  Reflect.deleteProperty(carrierDescriptors, 'requesterAccountProjection');
  Reflect.deleteProperty(carrierDescriptors, 'binding');
  const carrier = Object.defineProperties({}, carrierDescriptors) as ExternalActionExecutionAuthorizationV1;
  Object.defineProperty(carrier, 'binding', { value: { ...authorization.binding, ...binding }, enumerable: true });
  Object.defineProperty(carrier, 'requesterAccountProjection', { value: projection, enumerable: false });
  Object.defineProperty(projection, requesterActionContext, { value: Object.freeze({ ...value, authorization: carrier }), enumerable: false });
  return carrier;
}

it.skipIf(process.platform !== 'linux')('refuses a Move preparation for another Account\'s Session root or stale requester custody with its typed reason', async () => {
  executionBoundary.member = false;
  // The installed Account is 'requester'; the asking root belongs to 'member-a'.
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo });
  const full = readRequesterAccountActionContext(setup.account.authorization)!;
  const workspace = { serverId: setup.installed.homeServerIdentityId, refId: setup.sourceRef.id };
  const destination = { kind: 'workers' as const, destination: { kind: 'machine' as const, machineId: 'worker-machine' } };
  const request = ProjectServiceRelocateInputV1Schema.parse({ workspace, sourceMachineId: setup.installed.machineId,
    serviceName: 'web', requestId: 'agent-move', currentTarget: { kind: 'managed_service', machineId: setup.installed.machineId,
      managedServiceId: 'native-web', workspaceId: setup.sourceRef.id, cwd: setup.sourcePath,
      declaration: { workspaceRefId: setup.sourceRef.id, selection: { kind: 'manifest', name: 'web' } } },
    destination, selectedTarget: { machineId: 'worker-machine' }, desiredPlacement: { workspace, serviceName: 'web',
      expectedRevision: 'absent', expected: { kind: 'absent' }, value: { runsOn: destination, unavailable: 'fail' } } });
  const reads: string[] = [];
  const prepare = (root: ExternalActionExecutionAuthorizationV1) => prepareProjectServiceMoveChildren({ request,
    context: { externalActionExecutionAuthorization: root, signal: new AbortController().signal },
    credentials: setup.installed.bootstrap.credentials, serverBaseUrl: setup.installed.serverHttpBaseUrl,
    readRelationshipStatuses: async () => { reads.push('statuses'); return []; },
    inspectSetup: async () => { reads.push('inspect'); return null; } });
  expect(await prepare(withTransportOnlyRequester(setup.account.authorization, { credentials: full.credentials,
    serverHttpBaseUrl: full.serverHttpBaseUrl, isCurrent: full.isCurrent, resolveEncryption: full.resolveEncryption })))
    .toMatchObject({ ok: false, errorCode: 'project_requester_authority_unavailable', details: { reason: 'transport_only_root' } });
  expect(await prepare(withTransportOnlyRequester(setup.account.authorization, { ...full, isCurrent: async () => false })))
    .toMatchObject({ ok: false, errorCode: 'project_requester_authority_unavailable', details: { reason: 'requester_not_current' } });
  expect(reads).toEqual([]);
});

it.skipIf(process.platform !== 'linux')('refuses pause and flush from an installed Agent Session root without a private capture', async () => {
  executionBoundary.member = false;
  // The asking root's Account 'member-a' is the installed Account here.
  const setup = await createRequesterWorkspaceSyncFixture({ role: 'manage', socketIo, sourceCustodianAccountId: 'member-a' });
  const full = readRequesterAccountActionContext(setup.account.authorization)!;
  const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1,
    caller: { kind: 'session', sessionId: 'agent-session', starterDepth: 0, turnDepth: 0 },
    sourceTurnId: 'agent-turn', requestId: 'agent-sync-list', callerPermissionMode: 'default' });
  const root = withTransportOnlyRequester(setup.account.authorization, { credentials: full.credentials,
    serverHttpBaseUrl: full.serverHttpBaseUrl, isCurrent: full.isCurrent, resolveEncryption: full.resolveEncryption },
  { sessionActionOrigin, sessionActionSource: { machineId: setup.installed.machineId,
    installationId: setup.installed.installation.installationId } });
  const service = setup.fixture.parent.workspaceSync as unknown as { forRequester(context: RpcHandlerContext): Promise<{
    controller: { list(signal: AbortSignal): Promise<readonly unknown[]>;
      pause(id: string, signal: AbortSignal): Promise<unknown>; flush(id: string, signal: AbortSignal): Promise<unknown> } }> };
  const signal = new AbortController().signal;
  const view = await service.forRequester({ signal, callerAuthority: 'account_automation', callerInputAuthorization: root,
    sessionActionOrigin, verifyMachineAdmissionCurrent: async () => true,
    machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'member-a', machineId: setup.installed.machineId,
      installationId: setup.installed.installation.installationId, role: 'manage', encryptionMode: setup.sourceResourceMode } });
  await expect(view.controller.list(signal)).resolves.toEqual(expect.any(Array));
  const code = (error: unknown) => readRpcErrorCode(error) ?? (error as { code?: string }).code;
  expect(await view.controller.pause('member-sync', signal).then(() => null, code)).toBe('relationship_not_owned');
  expect(await view.controller.flush('member-sync', signal).then(() => null, code)).toBe('relationship_not_owned');
});
