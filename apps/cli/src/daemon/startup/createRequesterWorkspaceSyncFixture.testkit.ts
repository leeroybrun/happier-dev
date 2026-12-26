import { readOwnInstallationRecipient } from '@/daemon/externalActions/openInstalledControllerCodec';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { signMachineInstallationXWingKeyV1 } from '@happier-dev/protocol/machines/identity/installationXWingKeySignatureV1';
import { createRequesterHopAccount } from '@/testkit/auth/requesterHop';
import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import axios from 'axios';
import { answerOtherComputerSignIn } from '@/testkit/http/otherComputerSignIn';
import { ApiMachineClient, type ApiMachineClientLifecycleDependencies } from '@/api/apiMachine';
import { ApiClient } from '@/api/api';
import type { Socket } from 'socket.io-client';
import { createInstalledProjectFiniteRuntime } from './createInstalledProjectFiniteRuntime';
import { createProjectNativeIo } from '@/workspaces/projectSetup/projectNativeIo';
import { createDaemonMachineBootstrapRuntime } from './createDaemonMachineBootstrapRuntime';
import { bootstrapMachineSyncRuntime, retireMachineSyncRuntimeAttempt } from '../machine/bootstrapMachineSyncRuntime';
import { createDaemonExternalActionExecution, createRequesterAccountOperationContext, requiresPortableSessionSpawnServerIdentity } from '@/daemon/externalActions/execution';
import { createProcessOwnershipRuntime } from '@/daemon/processes/ownership/processOwnershipRuntime';
import { createLeftBehindPass } from '@/daemon/processes/leftBehind/leftBehindPass';
import { createEndOwnerRemainder } from '@/daemon/processes/endOwnerRemainder';
import { createLocalServicesDaemonRuntime } from '@/daemon/local/services/runtime';
import { createLocalServicesDaemonFeatureGate } from '@/daemon/local/services/featureGate';
import { createDaemonShutdownCancellationDomains } from '@/daemon/startup/shutdownCancellationDomains';
import { createConnectedAccountRequestAuthSubjectRegistry } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import type { ExternalActionIngressOwner } from '@/rpc/handlers/externalAction';
import { DiscussionAgentPublisherResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { requesterWorkspaceSyncTargetInstallationFiles } from './requesterWorkspaceSyncFilesystem.testkit';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { expect, onTestFinished, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { computeWorkspaceSyncPolicyDigest, ExternalActionExecutionAuthorizationV1Schema, WorkspaceSyncRelationshipCreateRpcRequestV1Schema,
  type WorkspaceSyncRelationshipCreateRpcRequestV1 } from '@happier-dev/protocol';
import { sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { ApprovalExecutionV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { createDaemonExternalActionTargetResolver, createDaemonApprovalExecutionOriginCurrentnessFromCredentials } from '@/daemon/externalActions/daemonExternalActionTargetResolver';
import { createDaemonApprovalExecutionAuthorizationPreparer } from '@/daemon/externalActions/approvalExecutionAuthorization';
import { computeExternalActionRequestEnvelopeDigestV1, signExternalActionApprovalInputV1, verifyExternalActionMachineRequestV1, verifyExternalActionMachineRpcRequestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { ExternalActionMachineRpcExecutionV1Schema, ExternalActionExecutionAuthorizationRequestV1Schema,
  ExternalActionDaemonDispatchRequestSchema, ExternalActionMachineBootstrapV1Schema, parseExternalActionDaemonDispatchResult,
  bindExternalActionExecutionAuthorizationHttpPathV1, EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1, type ExternalActionRequestEnvelope,
  type ExternalActionExecutionAuthorizationV1, type ExternalActionExecutionAuthorizationRequestV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { ACTION_API_SERVER_ORIGIN, SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, MachineUpdateOperationProtocolCapabilitiesRequestV1Schema,
  MachineUpdateOperationProtocolCapabilitiesResponseV1Schema } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { isWorkspaceSyncSourceWriterCleanupPhaseV1, SocketRpcContinuationFrameV1Schema, WorkspaceSyncSeedRoutingV1Schema, WorkspaceSyncSourceWriterTargetRoutingV1Schema } from '@happier-dev/protocol/socketRpc';
import { bindExternalActionExecutionAuthorizationVerifyHttpPathV1, EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER,
  EXTERNAL_ACTION_EFFECT_ACTION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER } from '@happier-dev/protocol/actions/externalActionApi';
import { createInstalledFilesystemMachineFixture } from '@/daemon/testkit/installedFilesystemMachineFixture';
import { createAgentIsolationMemberPreparationBoundary } from '@/daemon/agentIsolation/agentIsolationEffects.testkit';
import { deriveAgentIsolationMemberIdentity, buildAgentIsolationProvisioningSteps } from '@/daemon/agentIsolation/provisioning';
import { writeAgentIsolationMemberBinding } from '@/daemon/agentIsolation/memberBindings';
import type { HostAgentIsolationLaunchContext } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { workspaceCheckoutNativeBoundary as native } from '@/workspaces/activation/workspaceCheckoutNative.testkit';
import { runWorkspaceEffectWorker } from '@/workspaces/activation/workspaceEffectWorker';
import { registerMachineWorkspaceSyncRpcHandlers, resolvePrivateWorkspaceSyncTargetExecution } from '@/api/machine/rpcHandlers.workspaceSync';
import { admitRequesterAccountActionContext, prepareInstalledRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent,
  doesWorkspaceSyncTargetRequestMatchRouting, readWorkspaceSyncTargetMethod,
  doesWorkspaceSyncSourceRootMatchRouting, doesWorkspaceSyncSourceWriterTargetRootMatchRouting } from '@/api/machine/machineRpcAuthorization';
import { encodeRequesterCredentials, readStoredCredentialsForServerId, writeStoredCredentialsForServerId } from '@/persistence';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { dispatchOriginalAccountAction, projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';
import { createPlainProjectAccountRefRow, createProjectAccountRowsHttpBoundary } from '@/workspaces/projectAccountRows.testkit';
import type { ProjectAccountRowV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { configuration } from '@/configuration';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { prepareWorkspaceSyncRequestOnDevice } from '@/workspaces/sync/workspaceSyncRequestDevice';
import { prepareAccountSettingsV2Content } from '@/settings/accountSettings/updateAccountSettingsV2WithRetry';
import { composeBindChildSourcePhaseTestRuntime } from './createProductionDaemonWorkspaceSyncRuntime.testkit';
import { buildActionExecutorContextForRpc } from '@/rpc/handlers/_actionDispatchAdapter';
import { createApiSessionSocketStub, resolveApiSessionSocketDefaultAck } from '@/testkit/backends/apiSessionSocketHarness';
import { MachineInstallationProofPayloadV1Schema, MachineInstallationProofV1Schema, verifyMachineInstallationProof, type MachineInstallationIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import type { RpcRequest, RpcHandlerRegistrar, RpcHandlerContext } from '@/api/rpc/types';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { updateMachineOwnerShareStatementV1 } from '@happier-dev/protocol/machines/machineOwnerShareStatementV1';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { prepareRecipientSealedExternalActionTransportV2, sealExternalActionRequestV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import type { StoredCredentials } from '@/persistence';
import { sealMachineInstallationKeySelfBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent, createMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { encodeBase64, encrypt } from '@/api/encryption';
import { sealOwnResourceDataKey } from '@/api/encryption/resourceDataKey';
import { readCarrierMutation } from '@/api/artifacts/accountArtifactStore.testkit';
import { artifactReadResponse } from '@/testkit/http/artifactHome';
import { materializeWorkspaceRefForMachineRoot } from '@/workspaces/workspaceRefsV1';
import { readProjectAccountRows } from '@/workspaces/projectAccountRows';
import { createProjectWorkerAction } from '@/workspaces/execution/projectWorkerAction';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createDaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { PROJECT_WORKER_COPY_INSPECT_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectWorkersActionIdsV1';
import { ActionIdSchema, WORKSPACE_SYNC_RELATIONSHIP_CONTROL_ACTION_RPC_METHODS, isWorkspaceSyncRelationshipControlActionId, isWorkspaceSyncRelationshipWriteActionId } from '@happier-dev/protocol/actions/actionIds';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, ActionAutomationIndexV1Schema } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import type { ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createDaemonSessionAccountActionExecutor } from '../agentRuntime/createDaemonSessionAccountActionExecutor';
import { createDaemonSessionAccountActionAuthorizationPreparer } from './createDaemonSessionAccountActionAuthorizationPreparer';

/** Real Sync receiver/native/controller composition; callers install OS boundaries only. */
type RelationshipWriteActionId = 'workspace.sync.relationship.create' | 'workspace.sync.relationship.replace';
/** A Replace names the link it replaces; the UI sends it under the Replace root. */
const relationshipWriteActionId = (request: WorkspaceSyncRelationshipCreateRpcRequestV1): RelationshipWriteActionId =>
  'replaceRelationshipId' in request.actionInput ? 'workspace.sync.relationship.replace' : 'workspace.sync.relationship.create';

export async function createRequesterWorkspaceSyncFixture(options: Readonly<{
  cold?: true;
  role: 'use' | 'manage';
  /** A Manage requester on a separate-users Machine (Use always gets one). */
  separateUsers?: true;
  sourceCustodianAccountId?: string;
  realMemberProcess?: Readonly<{ denyWorkspacePromotion?: () => boolean }>;
  installedCredentials?: StoredCredentials;
  requesterCredentials?: StoredCredentials;
  socketIo: Parameters<typeof composeBindChildSourcePhaseTestRuntime>[0]['socketIo'];
  readHomePost?: Parameters<typeof composeBindChildSourcePhaseTestRuntime>[0]['readAdditionalHttpPostResponse'];
  readHomeGet?: Parameters<typeof composeBindChildSourcePhaseTestRuntime>[0]['readAdditionalHttpResponse'];
  readTargetSessionDirectories?: () => Iterable<string>;
  withRetainedCopyRemoval?: boolean;
  forwardHomeRpc?: (payload: unknown, receive: (packet: RpcRequest) => Promise<unknown>, authenticatedToken?: string,
    continuation?: Readonly<{
      bind: (forward: (peer: 'source' | 'target', frame: unknown) => void) => () => void;
      deliver: (peer: 'source' | 'target', event: string, frame: unknown) => void;
    }>) => Promise<unknown>;
  readTargetRpcResponse?: (payload: Readonly<{ method: string; params: unknown }>) => unknown;
  afterTargetRpcResponse?: (payload: Readonly<{ method: string; params: unknown }>) => void;
  remoteTarget?: boolean;
  accountMode?: 'plain' | 'e2ee';
  targetCustodianAccountId?: string;
  targetResourceMode?: 'plain' | 'e2ee';
  /** Follows the target's when one person owns both Machines. */
  sourceResourceMode?: 'plain' | 'e2ee';
  /** The requester's own target Machine key is sealed with the Account key, as Machines registered today do. */
  targetKeyNeedsAccountKey?: boolean;
  workerCleanCopy?: boolean;
  allowRelationshipAction?: boolean;
  allowRelationshipControls?: boolean;
  isolateInstalledProjectRows?: boolean;
  remoteSeed?: boolean;
  /** A chosen conflict version travels between the two Machines, either way. */
  resolutionTransfer?: boolean;
  isolationOff?: boolean;
  gitReplica?: 'existing' | 'missing';
  nativeCarrierHome?: Parameters<typeof composeBindChildSourcePhaseTestRuntime>[0]['nativeCarrierHome'];
  originalActionHomeHttp?: boolean;
  readRawMachineAdmission?: (payload: Readonly<{ machineId: string; method: string; params: unknown; token?: string }>) => Promise<NonNullable<RpcRequest['machineAdmission']>>;
  prepareActiveServerDirectory?: Parameters<typeof composeBindChildSourcePhaseTestRuntime>[0]['prepareActiveServerDirectory'];
}>) {
  const { role, socketIo } = options;
  // Close the native children after their owning daemons release the remote handles.
  const memberWorkerCleanups: Array<() => Promise<void>> = [];
  if (options.realMemberProcess) onTestFinished(async () => {
    await Promise.all(memberWorkerCleanups.map(cleanup => cleanup()));
  });
  let recoveredTargetClient: ApiMachineClient | null | undefined;
  const sourceCustodianAccountId = options.sourceCustodianAccountId ?? 'requester';
  const accountMode = options.accountMode ?? 'plain';
  const targetCustodianAccountId = options.targetCustodianAccountId ?? 'member-a';
  const targetResourceMode = options.targetResourceMode ?? 'plain';
  const oneCustodian = targetCustodianAccountId === sourceCustodianAccountId;
  const ownerEncryption = options.installedCredentials?.encryption;
  const installedSecret = ownerEncryption?.type === 'legacy' ? ownerEncryption.secret : tweetnacl.randomBytes(32);
  const targetSecret = oneCustodian ? installedSecret : tweetnacl.randomBytes(32);
  const installedOwnerE2ee = (options.sourceResourceMode ?? (oneCustodian ? targetResourceMode : 'plain')) === 'e2ee';
  const sharesEncryptedMachine = installedOwnerE2ee && sourceCustodianAccountId !== 'member-a';
  const installedCredentials = options.installedCredentials ?? createRequesterHopAccount({
    accountId: sourceCustodianAccountId,
    ...(sharesEncryptedMachine ? { tokenEpoch: 0, kind: 'account' as const } : {}),
    encryption: installedOwnerE2ee ? { type: 'legacy' as const, secret: installedSecret } : null,
  }).credentials;
  const sourceResourceMode = installedOwnerE2ee ? 'e2ee' as const : 'plain' as const;
  const sourceMaterial = { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(installedSecret) };
  const sourcePublicKey = tweetnacl.box.keyPair.fromSecretKey(sourceMaterial.machineKey).publicKey;
  const sourceResourceKey = installedOwnerE2ee ? createMachineDataEncryptionKeyV1({ material: sourceMaterial,
    dataKeyPublicKey: sourcePublicKey, randomBytes: tweetnacl.randomBytes }) : null;
  /** An encrypted owner's own signed record that they shared this computer with the person. */
  const writeOwnerShare = async (row: { metadata: Record<string, unknown> | null },
    identity: Parameters<typeof updateMachineOwnerShareStatementV1>[0]['identity'], ownerSecret: Uint8Array, sharedRole: typeof role) => {
    await updateMachineOwnerShareStatementV1({
      port: { read: async () => ({ status: 'ready', metadata: row.metadata ?? {}, metadataVersion: 0 }),
        compareAndSwap: async ({ metadata }) => { row.metadata = metadata; return { status: 'applied', metadata, metadataVersion: 0 }; } },
      identity, contentRoot: deriveAccountContentRootV2(ownerSecret), randomBytes: tweetnacl.randomBytes,
      change: { principal: { kind: 'account', accountId: 'member-a' }, role: sharedRole },
    });
  };
  let preparation: ReturnType<typeof createAgentIsolationMemberPreparationBoundary> | undefined;
  let workspaceRoot = '';
  let memberReads = 0;
  const agentIsolation: HostAgentIsolationLaunchContext = {
    managedHappierBinaryPath: '/opt/happier/cli/current/happier',
    read: () => !options.isolationOff && (role === 'use' || options.separateUsers) ? ({ enabled: true, memberProvisioning: 'linuxUsersV1',
      status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [workspaceRoot] })
      : ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }),
    readMember: async input => { memberReads++; if (!preparation) throw new Error('Native member fixture is not ready'); return preparation.members.read(input); },
    prepareMember: async input => {
      if (!preparation) throw new Error('Native member fixture is not ready');
      const result = await preparation.members.prepare(input);
      if (result.kind !== 'ready') throw new Error('Native member preparation refused');
      return result;
    },
  };
  let workspaceSyncService: ApiMachineClientLifecycleDependencies['workspaceSync'];
  let projectFiniteRuntime: ApiMachineClientLifecycleDependencies['createProjectFiniteRuntime'];
  let targetProjectFiniteRuntime: ApiMachineClientLifecycleDependencies['createProjectFiniteRuntime'];
  let projectFinitePorts: Parameters<NonNullable<typeof projectFiniteRuntime>>[0] | undefined;
  // The Session an Agent asks from in `executeRelationshipAction(..., { askedBy: 'session_agent' })`.
  const agentSessionId = 'agent-session';
  const installed = await createInstalledFilesystemMachineFixture({ agentIsolation, credentials: installedCredentials,
    accountId: sourceCustodianAccountId,
    ...(options.withRetainedCopyRemoval ? {
      createProjectFiniteRuntime: (ports, ingress) => {
        projectFinitePorts = ports;
        return projectFiniteRuntime?.(ports, ingress) ?? Promise.resolve(null);
      },
    } : {}),
    // The SOURCE owner's published policy: a running daemon's admission reads it.
    ...(options.isolationOff ? { metadata: { host: 'source-host', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/source',
      happyHomeDir: '/home/source/.happier', agentIsolation: { enabled: false } } } : {}),
    readWorkspaceSync: () => workspaceSyncService,
    ...(sourceResourceKey ? { machineEncryption: { encryptionKey: sourceResourceKey.encryptionKey, encryptionVariant: 'dataKey' } } : {}),
    readAdditionalHttpResponse: async url => {
      if (!installedOwnerE2ee) return undefined;
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'e2ee', updatedAt: 1 } };
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: { mode: 'e2ee', version: 1,
        signingKeyFingerprint: 'fixture-signing', contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(
          sourcePublicKey), updatedAt: 1 } };
      if (url.endsWith('/v2/account/settings')) return { status: 200, data: { version: 0,
        content: prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials: installedCredentials, raw: {}, envelopeKind: 'encrypted' }) } };
      return undefined;
    } });
  if (sharesEncryptedMachine) {
    // The owner shared this encrypted computer: their own signed record says so, not only the Home's answer.
    await writeStoredCredentialsForServerId(installed.serverId, installedCredentials);
    await writeOwnerShare(Reflect.get(installed.machine, 'machine'), { homeId: installed.homeServerIdentityId, accountId: sourceCustodianAccountId,
      machineId: installed.machineId, installationId: installed.installation.installationId }, installedSecret, role);
  }
  const identity = { kind: 'isolated' as const, separationRequired: true, homeServerIdentityId: installed.homeServerIdentityId,
    requester: { serverId: installed.homeServerIdentityId, accountId: 'member-a', machineId: installed.machineId,
      installationId: installed.installation.installationId } };
  const member = deriveAgentIsolationMemberIdentity(identity);
  workspaceRoot = member.workspaceRoot;
  preparation = createAgentIsolationMemberPreparationBoundary({ activeServerDir: configuration.activeServerDir,
    requesterIdentity: identity, custodianAccountId: sourceCustodianAccountId, encryptionMode: 'plain', uid: 2401 });
  if (!options.cold) for (const step of buildAgentIsolationProvisioningSteps({ requesterIdentity: identity, daemonUsername: 'happier',
    daemonPrimaryGroup: 'happier', binaryPath: agentIsolation.managedHappierBinaryPath! })) preparation.installed.add(step.id);
  const backing = join(installed.directory, 'member-home'), workspaceBacking = join(installed.directory, 'member-workspace');
  await mkdir(backing); await mkdir(workspaceBacking);
  native.mounts = [
    { path: member.home, backing, uid: 2401, gid: 2401, mode: 0o40700 },
    { path: member.workspaceRoot, backing: workspaceBacking, uid: 2401, gid: 1001, mode: 0o42770 },
  ];
  native.accountLookups.set(JSON.stringify(['--service=files', 'passwd', member.username]),
    `${member.username}:x:2401:2401:${member.ownershipMarker}:${member.home}:/usr/sbin/nologin\n`);
  native.accountLookups.set(JSON.stringify(['--service=files', 'group', member.username]), `${member.username}:x:2401:\n`);
  native.accountLookups.set(JSON.stringify(['--service=files', 'group', 'happier']), 'happier:x:1001:\n');
  if (!options.cold) await writeAgentIsolationMemberBinding(configuration.activeServerDir, { ...member, agentUid: 2401, agentGid: 2401 });
  native.launch = async (input, output) => {
    native.phases.push('native_frame_read_started');
    const frame = await readAgentLaunchFrame(input);
    native.phases.push('native_frame_read_completed');
    expect(frame.nativeIdentity?.agentUid).toBe(2401);
    await runWorkspaceEffectWorker([], { input, output, signal: new AbortController().signal,
      currentDirectory: () => member.workspaceRoot });
  };
  if (options.realMemberProcess) {
    native.memberProcess = {
      expectedIdentity: { username: member.username, agentUid: 2401, agentGid: 2401, home: member.home },
      gitTrace: join(installed.directory, 'member-git.log'),
      workspaceRoot: member.workspaceRoot,
      registerCleanup: cleanup => { memberWorkerCleanups.push(cleanup); },
      ...options.realMemberProcess,
    };
  }
  const rows: ProjectAccountRowV1[] = [];
  const custodianRows: ProjectAccountRowV1[] = sourceCustodianAccountId === 'member-a' ? rows : [];
  const targetPrivateRef = { id: 'target-custodian-private-ref', serverId: installed.homeServerIdentityId, machineId: 'target-parent',
    rootPath: join(installed.directory, 'target-custodian-private'), createdAtMs: 1 };
  const targetAccountRows: ProjectAccountRowV1[] = [createPlainProjectAccountRefRow(targetPrivateRef)];
  const targetAccountRowRequests: string[] = [];
  let requesterProjectionReads = 0;
  const requesterMachineAuthorityReads: string[] = [];
  const requesterAdmissionReads: string[] = [];
  const requesterRowRequests: Array<Readonly<{ path: string; body: unknown }>> = [];
  const requesterRows = createProjectAccountRowsHttpBoundary(rows), ownerRows = createProjectAccountRowsHttpBoundary(custodianRows);
  const targetRows = createProjectAccountRowsHttpBoundary(targetAccountRows);
  const requesterRoots = new Map<string, NonNullable<RpcHandlerContext['callerInputAuthorization']>>();
  const approvalArtifacts = new Map<string, Readonly<{ id: string }> & Record<string, unknown>>();
  const requesterEncryption = options.requesterCredentials?.encryption;
  const secret = requesterEncryption?.type === 'legacy' ? requesterEncryption.secret
    : installedOwnerE2ee ? installedSecret : tweetnacl.randomBytes(32);
  const credentials = options.requesterCredentials ?? createRequesterHopAccount({
    accountId: 'member-a',
    ...(options.originalActionHomeHttp ? { tokenEpoch: 0, kind: 'account' as const } : {}),
    encryption: accountMode === 'e2ee' ? { type: 'legacy' as const, secret } : null,
  }).credentials;
  const targetCredentials = targetCustodianAccountId === 'member-a' ? credentials
    : targetCustodianAccountId === sourceCustodianAccountId ? installed.bootstrap.credentials : createRequesterHopAccount({
      accountId: targetCustodianAccountId,
      encryption: targetResourceMode === 'e2ee' ? { type: 'legacy' as const, secret: targetSecret } : null,
    }).credentials;
  const material = { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(secret) };
  const targetMaterial = targetCustodianAccountId === 'member-a' ? material
    : { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(targetSecret) };
  const targetResourceKey = targetResourceMode === 'e2ee' ? createMachineDataEncryptionKeyV1({
    material: targetMaterial, dataKeyPublicKey: tweetnacl.box.keyPair.fromSecretKey(targetMaterial.machineKey).publicKey,
    randomBytes: tweetnacl.randomBytes }) : null;
  const targetKeys = tweetnacl.sign.keyPair();
  /** The X-Wing key an installation published, signed by that installation. */
  const xWingRecipientOf = async (installation: MachineInstallationIdentityV1, identityPath?: string) => {
    const installationXWingPublicKey = await readInstallationXWingPublicKey(installation, identityPath);
    return { installationXWingPublicKey, installationXWingKeySignature: signMachineInstallationXWingKeyV1(
      { installationId: installation.installationId, installationXWingPublicKey }, Buffer.from(installation.privateKey, 'base64url')) };
  };
  // Read now: later calls can run where the identity path means the other computer.
  const installedRecipient = await xWingRecipientOf(installed.installation);
  const targetInstallation = { version: 1 as const, createdAt: 1, installationId: 'target-parent-installation',
    publicKey: Buffer.from(targetKeys.publicKey).toString('base64url'), privateKey: Buffer.from(targetKeys.secretKey).toString('base64url') };
  const targetMetadata = { host: 'target', platform: 'linux', homeDir: installed.directory,
    happyCliVersion: 'test', happyHomeDir: installed.directory, installationPublicKey: targetInstallation.publicKey };
  // A daemon publishes its installation key in its own Machine content; an E2EE
  // sealer pins the Home-delivered key to it (docs/encryption.md).
  const sourceMetadata = { host: 'source', platform: 'linux', homeDir: installed.directory,
    happyCliVersion: 'test', happyHomeDir: installed.directory, installationPublicKey: installed.installation.publicKey };
  const sourceResource = sourceResourceKey ? { encryptionKey: sourceResourceKey.encryptionKey,
    ownerDataEncryptionKey: encodeBase64(sourceResourceKey.dataEncryptionKey), ownerPublicKey: sourcePublicKey,
    requesterPublicKey: tweetnacl.box.keyPair.fromSecretKey(material.machineKey).publicKey,
    requesterDataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: sourceResourceKey.encryptionKey,
      recipientPublicKey: tweetnacl.box.keyPair.fromSecretKey(material.machineKey).publicKey, randomBytes: tweetnacl.randomBytes })),
    metadata: encodeBase64(encrypt(sourceResourceKey.encryptionKey, 'dataKey', sourceMetadata)) } : null;
  const targetResource = targetResourceKey ? { encryptionKey: targetResourceKey.encryptionKey,
    ownerDataEncryptionKey: encodeBase64(targetResourceKey.dataEncryptionKey),
    ownerPublicKey: tweetnacl.box.keyPair.fromSecretKey(targetMaterial.machineKey).publicKey,
    requesterPublicKey: tweetnacl.box.keyPair.fromSecretKey(material.machineKey).publicKey,
    requesterDataEncryptionKey: options.targetKeyNeedsAccountKey
      ? sealOwnResourceDataKey({ type: 'legacy', secret }, 'machine', targetResourceKey.encryptionKey)
      : encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: targetResourceKey.encryptionKey,
        recipientPublicKey: tweetnacl.box.keyPair.fromSecretKey(material.machineKey).publicKey, randomBytes: tweetnacl.randomBytes })),
    metadata: encodeBase64(encrypt(targetResourceKey.encryptionKey, targetResourceKey.encryptionVariant, targetMetadata)) } : null;
  // A daemon also confirms its installation key with the Account key; an own E2EE
  // destination receives nothing without that proof.
  const targetContentRoot = targetResourceMode === 'e2ee' ? resolveCliAccountScopedCryptoMaterial(targetCredentials, 'exclude')?.contentRoot : undefined;
  const targetInstallationKeySelfBinding = targetContentRoot ? { installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({
    target: { homeId: installed.homeServerIdentityId, accountId: targetCustodianAccountId, machineId: 'target-parent',
      installationId: targetInstallation.installationId, installationPublicKey: targetKeys.publicKey },
    contentRoot: targetContentRoot, randomBytes: tweetnacl.randomBytes }) } : {};
  const rowCipher = createProjectAccountRowCipherV1({ mode: accountMode, writePolicy: admitAccountWritePolicy({ mode: accountMode, accountScopedWriteV2At: null }),
    material: accountMode === 'e2ee' ? { type: 'legacy', secret } : null, randomBytes: tweetnacl.randomBytes });
  const sealRefRow = (ref: Parameters<typeof createPlainProjectAccountRefRow>[0], cipher: typeof rowCipher) => {
    const row = createPlainProjectAccountRefRow(ref);
    if (!row.content || row.content.t !== 'plain') throw new Error('Expected initial plain fixture row');
    return { ...row, content: cipher.seal(row.content.v) };
  };
  const createRequesterRefRow = (ref: Parameters<typeof createPlainProjectAccountRefRow>[0]) => sealRefRow(ref, rowCipher);
  const sealOwnerRefRow = (ref: Parameters<typeof createPlainProjectAccountRefRow>[0], ownerSecret: Uint8Array) =>
    sealRefRow(ref, createProjectAccountRowCipherV1({ mode: 'e2ee', writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
      material: { type: 'legacy', secret: ownerSecret }, randomBytes: tweetnacl.randomBytes }));
  if (targetResource && targetCustodianAccountId !== 'member-a') targetAccountRows[0] = sealOwnerRefRow(targetPrivateRef, targetSecret);
  const controlSettings = options.allowRelationshipControls ? {
    actionsSettingsV1: { v: 1, approvalWaivedSurfaces: {
      'workspace.sync.relationship.terminate': ['cli'], 'workspace.sync.relationship.flush': ['cli'],
    } },
  } : {};
  const settings = prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials, raw: options.allowRelationshipAction
    ? { actionsSettingsV1: { v: 1, approvalWaivedSurfaces: {
      'workspace.sync.relationship.create': ['ui'], ...controlSettings.actionsSettingsV1?.approvalWaivedSurfaces,
    } } }
    : controlSettings, envelopeKind: accountMode === 'e2ee' ? 'encrypted' : 'plain' });
  const originalHomePost = vi.mocked(axios.post).getMockImplementation();
  const selectedRoot = role === 'use' && !options.isolationOff ? member.workspaceRoot : installed.directory;
  const sourcePath = join(selectedRoot, 'source-parent-ref');
  const targetPath = join(options.remoteTarget ? installed.directory : selectedRoot, 'target-parent-ref');
  const targetInstallationPath = join(installed.directory, 'target-installation.json');
  if (options.remoteTarget) await writeFile(targetInstallationPath, JSON.stringify(targetInstallation), { mode: 0o600 });
  const targetRecipient = options.remoteTarget ? await xWingRecipientOf(targetInstallation, targetInstallationPath) : null;
  const withTargetInstallation = <T>(run: () => T): T => requesterWorkspaceSyncTargetInstallationFiles.run({
    path: configuration.installationIdentityFile, backingPath: targetInstallationPath,
  }, run);
  const machineBootstrap = (target: boolean) => ExternalActionMachineBootstrapV1Schema.parse({
    id: target ? 'target-parent' : installed.machineId, active: true, kind: 'persistent',
    revokedAt: null, replacedByMachineId: null, managedMachineRef: null,
    installationId: target ? targetInstallation.installationId : installed.installation.installationId,
    access: { custodian: { accountId: target ? targetCustodianAccountId : sourceCustodianAccountId, displayName: 'Custodian' },
      role: target ? 'manage' : role, resourceMode: target ? targetResourceMode : sourceResourceMode, accessState: 'ready' },
  });
  const targetRpcDiagnostics: Array<Readonly<{ message: string; data?: unknown }>> = [];
  const seedRequests: Parameters<typeof authorizeMachineRpcRequest>[0][] = [];
  let targetRpc: RpcHandlerManager | undefined;
  let sourceRpc: RpcHandlerManager | undefined;
  const targetMachine = options.remoteTarget && options.remoteSeed
    ? runWithServerHttpBaseUrl(installed.serverHttpBaseUrl, () => new ApiMachineClient(targetCredentials.token, {
      id: 'target-parent', ...(targetResource ? { encryptionMode: 'e2ee' as const,
        encryptionKey: targetResource.encryptionKey, encryptionVariant: 'dataKey' as const } : { encryptionMode: 'plain' as const }),
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
    })) : undefined;
  if (targetMachine) Reflect.set(targetMachine, 'socket', createApiSessionSocketStub({ connected: true,
    emitWithAck: async (event, payload) => {
      if (event !== 'rpc-call') return resolveApiSessionSocketDefaultAck(event, payload);
      if (!payload || typeof payload !== 'object' || !('workspaceSyncSeedRouting' in payload)
        || !('method' in payload) || typeof payload.method !== 'string' || !('params' in payload)
        || !('requestId' in payload) || typeof payload.requestId !== 'string' || !('externalActionExecution' in payload)) {
        throw new Error('Incomplete signed seed packet');
      }
      const routing = WorkspaceSyncSeedRoutingV1Schema.parse(payload.workspaceSyncSeedRouting);
      const signed = ExternalActionMachineRpcExecutionV1Schema.parse(payload.externalActionExecution);
      expect(verifyExternalActionMachineRpcRequestV1({ publicKey: targetInstallation.publicKey,
        signature: signed.machineSignature, authorizationToken: signed.authorization.token,
        effectActionId: signed.effectActionId, target: signed.target, installationId: signed.installationId,
        method: payload.method, requestId: payload.requestId, params: payload.params, workspaceSyncSeedRouting: routing })).toBe(true);
      const sourceContext = routing.sourceWriterTarget.source.sourceContext;
      const receiver = sourceRpc;
      if (!receiver || !sourceContext) throw new Error('Installed SOURCE receiver is unavailable');
      if (options.forwardHomeRpc) {
        const response = await options.forwardHomeRpc(payload, packet =>
          requesterWorkspaceSyncTargetInstallationFiles.exit(() => receiver.handleRequest(packet, undefined, 'authenticated_home_socket')));
        // The stream between the two computers is this fixture's, and so is the grant that opens it.
        return routing.carrierPublicKey && response && typeof response === 'object' && 'ok' in response && response.ok === true
          ? { ...response, workspaceSyncSeedCarrier: fixture.mintAdmittedSeedCarrier(routing.carrierPublicKey) } : response;
      }
      // Match real Home (registerSocketRpcHandlers.ts): consume carrierPublicKey on
      // the wire hop and forward only the receiver projection to SOURCE.
      const forwardedSeedRouting = { v: routing.v, sourceWriterTarget: routing.sourceWriterTarget, target: routing.target };
      const received: RpcRequest = { ...payload, requestId: payload.requestId,
        method: payload.method, params: payload.params, workspaceSyncSeedRouting: forwardedSeedRouting, externalActionExecution: signed,
        callerInputAuthorization: signed.authorization, machineAdmission: sourceContext.machineAdmission,
        callerAuthority: sourceContext.callerAuthority, sessionActionOrigin: sourceContext.sessionActionOrigin,
        callerInputConstraints: sourceContext.callerInputConstraints };
      const result = await requesterWorkspaceSyncTargetInstallationFiles.exit(() => receiver.handleRequest(received));
      return { ok: true, result, ...(routing.carrierPublicKey ? {
        workspaceSyncSeedCarrier: fixture.mintAdmittedSeedCarrier(routing.carrierPublicKey) } : {}) };
    } }));
  const homeActionRequests: ReturnType<typeof ExternalActionDaemonDispatchRequestSchema.parse>[] = [];
  const homeActionRefusals: string[] = [];
  const homeActionRoutes: Array<{ actionId: string; machineId: string; phase: 'mint' | 'dispatch' }> = [];
  const adoptHomeAuthorization = (value: unknown) => {
    const wire = ExternalActionExecutionAuthorizationV1Schema.parse(value);
    requesterRoots.set(wire.token, wire);
    return wire;
  };
  const createHomeAuthorization = (envelope: ExternalActionRequestEnvelope, token = 'member-sync-root', session?:
    Pick<ExternalActionExecutionAuthorizationRequestV1, 'sessionActionOrigin' | 'sessionActionSource'>,
    actionId: RelationshipWriteActionId | keyof typeof WORKSPACE_SYNC_RELATIONSHIP_CONTROL_ACTION_RPC_METHODS | typeof PROJECT_WORKER_COPY_INSPECT_ACTION_ID_V1 = 'workspace.sync.relationship.create') => {
    return adoptHomeAuthorization({ v: 1, token, binding: {
      accountId: 'member-a', custodianAccountId: sourceCustodianAccountId, serverIdentityId: installed.homeServerIdentityId,
      machineId: installed.machineId, installationId: installed.installation.installationId,
      actionId, accountEncryptionMode: accountMode, admittedMachineRole: role,
      authentication: { kind: session ? 'terminal' : 'account', tokenEpoch: 0 }, requestId: envelope.requestId,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target: envelope.target,
      // Home signs what an encrypted request says it needs from the computer.
      ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}), ...session } });
  };
  // Authenticated Home forwards the verified source root beside its physical
  // receiving admission. Keep that network projection, including its signature.
  const relayedRequester = (payload: unknown) => {
    if (!payload || typeof payload !== 'object' || !('externalActionExecution' in payload)) return undefined;
    const execution = ExternalActionMachineRpcExecutionV1Schema.parse(payload.externalActionExecution);
    if (!('method' in payload) || typeof payload.method !== 'string' || !('requestId' in payload)
      || typeof payload.requestId !== 'string' || !('params' in payload) || !('workspaceSyncSourceWriterTargetRouting' in payload)) {
      throw new Error('Incomplete signed physical Sync packet');
    }
    const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(payload.workspaceSyncSourceWriterTargetRouting);
    expect(verifyExternalActionMachineRpcRequestV1({ publicKey: installed.installation.publicKey,
      signature: execution.machineSignature, authorizationToken: execution.authorization.token,
      requesterAccountContext: execution.authorization.requesterAccountContext,
      effectActionId: execution.effectActionId, target: execution.target, installationId: execution.installationId,
      method: payload.method, requestId: payload.requestId, params: payload.params,
      workspaceSyncSourceWriterTargetRouting: routing })).toBe(true);
    return execution.authorization;
  };
  /** The stream back from the TARGET is this fixture's too, and so is the grant that opens it. */
  const withTargetCarrier = (payload: object, response: unknown) => {
    const routing = 'workspaceSyncSourceWriterTargetRouting' in payload
      ? WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(payload.workspaceSyncSourceWriterTargetRouting) : undefined;
    return routing?.carrierPublicKey && response && typeof response === 'object' && 'ok' in response && response.ok === true
      ? { ...response, workspaceSyncSeedCarrier: fixture.mintAdmittedSeedCarrier(routing.carrierPublicKey, 'target') } : response;
  };
  let sendContinuationFrame: ((peer: 'source' | 'target', frame: unknown) => void) | undefined;
  const targetContinuationSocket = options.withRetainedCopyRemoval ? createApiSessionSocketStub({ connected: true,
    emit: (event, [frame]) => {
      if (event === SOCKET_RPC_EVENTS.CONTINUATION) sendContinuationFrame?.('target', frame);
    },
  }) : undefined;
  const sourceSocket = createApiSessionSocketStub({ connected: true,
    emit: (event, [frame]) => {
      if (event === SOCKET_RPC_EVENTS.CONTINUATION) sendContinuationFrame?.('source', frame);
    },
    emitWithAck: async (event, payload) => {
      if (event === MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1) {
        expect(MachineUpdateOperationProtocolCapabilitiesRequestV1Schema.parse(payload).machineId).toBe(installed.machineId);
        return MachineUpdateOperationProtocolCapabilitiesResponseV1Schema.parse({ v: 1, result: 'success', revision: 1 });
      }
      if (event !== 'rpc-call') return resolveApiSessionSocketDefaultAck(event, payload);
      const receiver = options.remoteTarget ? targetRpc : sourceRpc;
      const receiverInstallation = options.remoteTarget ? targetInstallation : installed.installation;
      if (!receiver || !payload || typeof payload !== 'object' || !('method' in payload)
        || typeof payload.method !== 'string' || !('params' in payload)) throw new Error('Missing physical target receiver');
      if (options.forwardHomeRpc) return withTargetCarrier(payload, await options.forwardHomeRpc(payload, packet =>
        options.remoteTarget
          ? withTargetInstallation(() => receiver.handleRequest(packet, undefined, 'authenticated_home_socket'))
          : receiver.handleRequest(packet, undefined, 'authenticated_home_socket'), undefined, targetContinuationSocket ? {
        bind: forward => {
          sendContinuationFrame = forward;
          return () => { sendContinuationFrame = undefined; };
        },
        deliver: (peer, event, frame) => {
          if (peer === 'target') withTargetInstallation(() => targetContinuationSocket.trigger(event, frame));
          else requesterWorkspaceSyncTargetInstallationFiles.exit(() => sourceSocket.trigger(event, frame));
        },
      } : undefined));
      const routing = 'workspaceSyncSourceWriterTargetRouting' in payload
        ? WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(payload.workspaceSyncSourceWriterTargetRouting) : undefined;
      const sourceContext = routing?.source.sourceContext;
      // Home admits root-free reads and cleanup as the authenticated installed SOURCE writer.
      // It forwards that admission to the retained TARGET endpoint, not a new B root.
      const installedWriterControl = routing && isWorkspaceSyncSourceWriterCleanupPhaseV1(routing.target.phase)
        && !('externalActionExecution' in payload);
      if (installedWriterControl) {
        expect(routing.sourceWriter).toEqual({ machineId: installed.machineId,
          installationId: installed.installation.installationId });
      }
      const incoming: RpcRequest = { ...payload, method: payload.method, params: payload.params,
        callerInputAuthorization: relayedRequester(payload),
        machineAdmission: installedWriterControl ? { actorAccountId: sourceCustodianAccountId, custodianAccountId: sourceCustodianAccountId,
          machineId: installed.machineId, installationId: installed.installation.installationId,
          role: 'manage', encryptionMode: sourceResourceMode } : {
          actorAccountId: 'member-a', custodianAccountId: options.remoteTarget ? targetCustodianAccountId : sourceCustodianAccountId,
          machineId: options.remoteTarget ? 'target-parent' : installed.machineId,
          installationId: receiverInstallation.installationId, role: options.remoteTarget ? 'manage' : role,
          encryptionMode: options.remoteTarget ? targetResourceMode : sourceResourceMode },
        // Home forwards both the installed writer and this writer's current physical target admission.
        ...(installedWriterControl ? { receivingMachineAdmission: { actorAccountId: sourceCustodianAccountId,
          custodianAccountId: targetCustodianAccountId, machineId: 'target-parent', installationId: receiverInstallation.installationId,
          role: 'manage' as const, encryptionMode: targetResourceMode } } : {}),
        // Root-free control carries the installed SOURCE's authority.
        callerAuthority: installedWriterControl ? 'present_user' : sourceContext?.callerAuthority ?? 'present_user',
        ...(installedWriterControl ? {} : { sessionActionOrigin: sourceContext?.sessionActionOrigin,
          callerInputConstraints: sourceContext?.callerInputConstraints }) };
      const root = incoming.callerInputAuthorization;
      if (routing && root) targetRpcDiagnostics.push({ message: 'Physical receiver root binding', data: {
        sourceRootMatches: doesWorkspaceSyncSourceRootMatchRouting(root, routing.source),
        targetRootMatches: doesWorkspaceSyncSourceWriterTargetRootMatchRouting(root, routing, incoming.machineAdmission),
        authorityMatches: routing.source.sourceContext.callerAuthority === incoming.callerAuthority,
        sessionOriginMatches: isDeepStrictEqual(routing.source.sourceContext.sessionActionOrigin, incoming.sessionActionOrigin),
        constraintsMatch: isDeepStrictEqual(routing.source.sourceContext.callerInputConstraints, incoming.callerInputConstraints),
        sourceAuthority: routing.source.sourceContext.callerAuthority, receiverAuthority: incoming.callerAuthority,
      } });
      const response = options.readTargetRpcResponse?.({ method: payload.method, params: payload.params });
      if (response !== undefined) return { ok: true, result: response };
      // Home relays the operation's own messages between the two computers while the call runs.
      let delivered = incoming;
      if (targetContinuationSocket && incoming.continuation === true && typeof incoming.requestId === 'string') {
        const { requestId } = incoming;
        delivered = { ...incoming, continuationReturn: { socketId: 'source-socket', requestId, proof: 'home-relay' } };
        sendContinuationFrame = (peer, value) => {
          const { returnTo: _returnTo, ...frame } = SocketRpcContinuationFrameV1Schema.parse(value);
          const delivery = { ...frame, requestId, senderSocketId: `${peer}-socket` };
          if (peer === 'source') withTargetInstallation(() => targetContinuationSocket.trigger(SOCKET_RPC_EVENTS.CONTINUATION, delivery));
          else requesterWorkspaceSyncTargetInstallationFiles.exit(() => sourceSocket.trigger(SOCKET_RPC_EVENTS.CONTINUATION, delivery));
        };
        sourceSocket.trigger(SOCKET_RPC_EVENTS.CONTINUATION, { requestId, selectedSocketId: 'target-socket' });
      }
      const receive = () => receiver.handleRequest(delivered, undefined, 'authenticated_home_socket');
      const result = await (options.remoteTarget ? withTargetInstallation(receive) : receive());
      options.afterTargetRpcResponse?.({ method: payload.method, params: payload.params });
      return { ok: true, result };
    } });
  Reflect.set(installed.machine, 'socket', sourceSocket);
  const fixture = await composeBindChildSourcePhaseTestRuntime({ socketIo, withScmRuntime: true, projectRowsFromHttp: true,
    ...(options.withRetainedCopyRemoval ? { workerRunAtMost: 1,
      resolveSourceProjectRuntime: context => installed.machine.resolveProjectFiniteRuntime(context),
      ...(options.remoteTarget ? { resolveTargetProjectRuntime: async context =>
        projectFinitePorts ? await targetProjectFiniteRuntime?.(projectFinitePorts, context) ?? null : null } : {}),
    } : {}),
    ...(options.allowRelationshipControls || options.isolateInstalledProjectRows ? { isolateInstalledProjectRows: true } : {}),
    ...(options.gitReplica ? { gitWorktreeSeed: true } : {}),
    ...(options.nativeCarrierHome ? { nativeCarrierHome: options.nativeCarrierHome } : {}),
    serverId: installed.homeServerIdentityId, profileId: installed.serverId, managedHomeId: installed.homeServerIdentityId,
    ...(options.prepareActiveServerDirectory ? { prepareActiveServerDirectory: options.prepareActiveServerDirectory } : {}),
    credentials: installed.bootstrap.credentials, sourceMachineId: installed.machineId, sourcePath, targetPath,
    sourceAccountIncludesTargetRefs: sourceCustodianAccountId === 'member-a',
    ...(options.remoteTarget ? { separateTargetParent: true, targetCredentials,
      readTargetSessionDirectories: options.readTargetSessionDirectories,
      ...(options.remoteSeed ? { remoteSeed: true } : {}), ...(options.resolutionTransfer ? { resolutionTransfer: true } : {}),
      ...(targetMachine ? { callWorkspaceSeedExport: async (descriptor, context) => {
        try {
          return await targetMachine.callWorkspaceSyncSeedExport({ ...descriptor, credentials: targetCredentials,
            context: buildActionExecutorContextForRpc({ ...context, serverId: installed.serverId }) });
        } catch (error) {
          targetRpcDiagnostics.push({ message: 'Seed transport failure', data: error instanceof Error
            ? { name: error.name, message: error.message, stack: error.stack, code: readRpcErrorCode(error) } : { name: 'UnknownThrownValue' } });
          throw error;
        }
      } } : {}),
    } : {}),
    // Installed daemons provide this transport for local targets too.
    callWorkspaceTargetPhase: (descriptor, context) => {
        // Match startDaemon's unpublished client during the bootstrap-order test.
        const client = recoveredTargetClient === undefined ? installed.machine : recoveredTargetClient;
        if (!client) {
          targetRpcDiagnostics.push({ message: 'Source target client unpublished', data: {} });
          throw Object.assign(new Error('Workspace target authority is unavailable'), { code: 'peer_unavailable' });
        }
        targetRpcDiagnostics.push({ message: 'Source target-phase descriptor', data: { method: descriptor.method,
          originalEnvelopePresent: context?.workspaceSyncSourceRouting?.originalActionEnvelope !== undefined,
          sourceRootMatches: context?.callerInputAuthorization && context.workspaceSyncSourceRouting
            ? doesWorkspaceSyncSourceRootMatchRouting(context.callerInputAuthorization, context.workspaceSyncSourceRouting) : null,
          writerRootMatches: context?.callerInputAuthorization && context.workspaceSyncSourceRouting?.sourceContext
            ? doesWorkspaceSyncSourceWriterTargetRootMatchRouting(context.callerInputAuthorization, { v: 1,
              source: { ...context.workspaceSyncSourceRouting, sourceContext: context.workspaceSyncSourceRouting.sourceContext },
              target: descriptor.routing,
              sourceWriter: { machineId: installed.machineId, installationId: installed.installation.installationId } }) : null,
          methodMatches: descriptor.method === readWorkspaceSyncTargetMethod(descriptor.routing.phase),
          requestMatches: context?.workspaceSyncSourceRouting?.sourceContext ? doesWorkspaceSyncTargetRequestMatchRouting(
            descriptor.request, { ...descriptor.routing, targetContext: context.workspaceSyncSourceRouting.sourceContext }) : null } });
        return client.callWorkspaceSyncTargetPhase({ ...descriptor,
          credentials: installed.bootstrap.credentials, context: buildActionExecutorContextForRpc({ ...context,
            serverId: installed.serverId }) });
    },
    privateCheckout: { prepareNativeOperation: async input => {
      native.phases.push('native_prepare_started');
      try { return await installed.machine.prepareNativeOperation(input); }
      finally { native.phases.push('native_prepare_settled'); }
    } }, agentIsolation,
    requesterMachineAdmissionBoundary: { machineId: installed.machineId, daemonToken: installed.bootstrap.credentials.token,
      isHomeCurrent: installed.isHomeCurrent, readInstallation: () => installed.installation },
    handleAdditionalSocketAck: async (payload, token) => {
      if (!payload || typeof payload !== 'object' || !('method' in payload) || typeof payload.method !== 'string' || !('params' in payload)) return undefined;
      rpcDiagnostics.push({ message: 'Machine socket ACK method', data: { method: payload.method } });
      const approval = payload.method === `${installed.machineId}:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`
        || payload.method === `${installed.machineId}:${RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED}`;
      const target = payload.method.startsWith('target-parent:') ? targetRpc : payload.method.startsWith(`${installed.machineId}:`)
        ? approval ? installed.rpcHandlerManager : sourceRpc : undefined;
      if (!target) return undefined;
      const isTarget = target === targetRpc;
      if (options.forwardHomeRpc) return options.forwardHomeRpc(payload, packet => isTarget
        ? withTargetInstallation(() => target.handleRequest(packet, undefined, 'authenticated_home_socket'))
        : target.handleRequest(packet, undefined, 'authenticated_home_socket'), token);
      const response = isTarget ? options.readTargetRpcResponse?.({ method: payload.method, params: payload.params }) : undefined;
      if (response !== undefined) return { ok: true, result: response };
      const request: RpcRequest = { ...payload, method: payload.method, params: payload.params,
        machineAdmission: options.readRawMachineAdmission ? await options.readRawMachineAdmission({ machineId: isTarget ? 'target-parent' : installed.machineId, method: payload.method, params: payload.params, token }) : { actorAccountId: 'member-a', custodianAccountId: isTarget ? targetCustodianAccountId : sourceCustodianAccountId,
          machineId: isTarget ? 'target-parent' : installed.machineId, installationId: isTarget ? targetInstallation.installationId : installed.installation.installationId,
          role: isTarget ? 'manage' : role, encryptionMode: isTarget ? targetResourceMode : sourceResourceMode }, callerAuthority: 'present_user' };
      const result = isTarget ? await withTargetInstallation(() => target.handleRequest(request)) : await target.handleRequest(request);
      if (isTarget) options.afterTargetRpcResponse?.({ method: payload.method, params: payload.params });
      return { ok: true, result };
    },
    readAdditionalHttpResponse: async (url, config) => {
      const home = await options.readHomeGet?.(url, config);
      if (home) return home;
      // Real Home answers: an Account with no Action automations, and the
      // asking Agent Session's detail that approval replay re-reads.
      if (new URL(url).pathname === AUTOMATION_ACTION_INDEX_HTTP_PATH_V1) return { status: 200,
        data: ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] }) };
      if (new URL(url).pathname === `/v2/sessions/${agentSessionId}`) return { status: 200, data: { session: createSessionRecordFixture({
        id: agentSessionId, active: true, encryptionMode: 'plain', dataEncryptionKey: null, share: null,
        metadata: JSON.stringify({ machineId: installed.machineId, permissionMode: 'default', permissionModeUpdatedAt: 1 }) }) } };
      if (options.originalActionHomeHttp && new URL(url).pathname === '/v1/machines') return { status: 200,
        data: [machineBootstrap(false), machineBootstrap(true)] };
      const artifactPath = new URL(url).pathname;
      if (artifactPath.startsWith('/v1/artifacts/')) {
        const row = approvalArtifacts.get(artifactPath.split('/')[3]!);
        return { status: row ? 200 : 404, data: row ?? {} };
      }
      const bearer = config?.headers?.Authorization;
      const requester = typeof bearer === 'string' && bearer.startsWith('Bearer ')
        && readAccountIdFromToken(bearer.slice(7)) === 'member-a';
      if (requester && (artifactPath === '/v1/account/profile'
        || artifactPath === '/v1/account/encryption/currentness' || artifactPath === '/v2/account/settings')) {
        requesterAdmissionReads.push(artifactPath);
      }
      if (requester && (url.endsWith('/v1/account/profile') || url.endsWith('/v1/machines/machine'))
        && new Error().stack?.includes('readRequesterMachineAdmissionCurrent')) requesterMachineAuthorityReads.push(new URL(url).pathname);
      const targetAccount = config?.headers?.Authorization === `Bearer ${targetCredentials.token}`;
      const selectedMode = requester ? accountMode : targetAccount ? targetResourceMode : sourceResourceMode;
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: selectedMode, updatedAt: 1 } };
      if (url.endsWith('/v1/machines/target-parent')) return { status: 200, data: { machine: {
        ...machineBootstrap(true),
        id: 'target-parent', active: true, managedMachineRef: null, installationId: targetInstallation.installationId,
        installationPublicKey: Buffer.from(targetInstallation.publicKey, 'base64url').toString('base64'),
        ...(requester === (targetCustodianAccountId === 'member-a') ? targetInstallationKeySelfBinding : {}),
        dataEncryptionKey: targetResource ? requester ? targetResource.requesterDataEncryptionKey : targetResource.ownerDataEncryptionKey : MACHINE_PLAIN_DATA_KEY_MARKER,
        access: { custodian: { accountId: targetCustodianAccountId, displayName: 'Target custodian' }, role: 'manage',
          resourceMode: targetResourceMode, accessState: 'ready' }, metadataVersion: 1, daemonStateVersion: 0, daemonState: null,
        metadata: targetResource?.metadata ?? encodePlainMachineStoredContent(targetMetadata),
      } } };
      if (url.endsWith('/v1/machines/machine')) return { status: 200, data: { machine: {
        ...machineBootstrap(false),
        id: installed.machineId, active: true, managedMachineRef: null, installationId: installed.installation.installationId,
        installationPublicKey: Buffer.from(installed.installation.publicKey, 'base64url').toString('base64'),
        dataEncryptionKey: sourceResource ? requester ? sourceResource.requesterDataEncryptionKey : sourceResource.ownerDataEncryptionKey : MACHINE_PLAIN_DATA_KEY_MARKER,
        access: { custodian: { accountId: sourceCustodianAccountId, displayName: 'Custodian' }, role: requester ? role : 'manage',
          resourceMode: sourceResourceMode, accessState: 'ready' }, metadataVersion: 1, daemonStateVersion: 0, daemonState: null,
        metadata: sourceResource?.metadata ?? encodePlainMachineStoredContent(sourceMetadata),
      } } };
      return url.endsWith('/v1/account/profile') ? { status: 200, data: {
        id: requester ? 'member-a' : config?.headers?.Authorization === `Bearer ${targetCredentials.token}` ? targetCustodianAccountId : sourceCustodianAccountId } }
        : url.endsWith('/v2/account/settings') ? { status: 200, data: { content: requester ? settings : targetAccount
          ? prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials: targetCredentials, raw: {}, envelopeKind: targetResourceMode === 'e2ee' ? 'encrypted' : 'plain' })
          : prepareAccountSettingsV2Content({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials: installed.bootstrap.credentials, raw: controlSettings, envelopeKind: installedOwnerE2ee ? 'encrypted' : 'plain' }), version: 1 } }
        : url.endsWith('/v1/account/encryption/currentness') ? { status: 200, data: { mode: selectedMode, version: 1,
          signingKeyFingerprint: selectedMode === 'e2ee' ? 'fixture-signing' : null,
          contentKeyFingerprint: selectedMode === 'e2ee' ? computeAccountEncryptionMigrateKeyFingerprintV1(
            tweetnacl.box.keyPair.fromSecretKey((requester ? material : targetAccount ? targetMaterial : sourceMaterial).machineKey).publicKey) : null, settingsVersion: 1, updatedAt: 1 } } : undefined;
    },
    readAdditionalHttpPostResponse: async (url, body, config) => {
      const home = await options.readHomePost?.(url, body, config);
      if (home !== undefined) return home;
      const otherComputerSignIn = answerOtherComputerSignIn(url, body, config);
      if (otherComputerSignIn) return otherComputerSignIn;
      const artifactPath = new URL(url).pathname;
      const actionId = artifactPath.split('/')[3] ?? '';
      const hasAction = actionId === 'workspace.sync.relationship.create' || actionId === PROJECT_WORKER_COPY_INSPECT_ACTION_ID_V1
        || isWorkspaceSyncRelationshipControlActionId(actionId);
      const mint = options.originalActionHomeHttp && hasAction && artifactPath === bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
      if (options.originalActionHomeHttp && hasAction && (mint || artifactPath === EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1 + actionId)) {
        const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
        homeActionRoutes.push({ actionId, machineId: request.machineId, phase: mint ? 'mint' : 'dispatch' });
        if (request.machineId !== installed.machineId) return { status: 409, data: { error: 'target_unavailable' } };
        if (mint) {
          const { sessionActionOrigin, sessionActionSource, installationProof } = request;
          const session = sessionActionOrigin && sessionActionSource ? { sessionActionOrigin, sessionActionSource } : undefined;
          if (session) {
            const requestId = request.envelope.requestId;
            const valid = requestId !== undefined && request.machineId === installed.machineId && session.sessionActionSource.machineId === installed.machineId
              && session.sessionActionSource.installationId === installed.installation.installationId
              && session.sessionActionOrigin.caller.kind === 'session' && session.sessionActionOrigin.caller.sessionId === agentSessionId
              && installationProof !== undefined
              && verifyMachineInstallationProof({ publicKey: installed.installation.publicKey, proof: installationProof,
                payload: { version: 1, machineId: installed.machineId, installationId: installed.installation.installationId,
                  accountId: sourceCustodianAccountId, externalActionOrigin: { homeId: installed.homeServerIdentityId,
                    actionId: 'workspace.sync.relationship.create', requestId,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope), origin: session.sessionActionOrigin } } });
            if (!valid) return { status: 403, data: { error: 'access_denied' } };
          }
          const { installationId, publicKey } = installed.installation;
          return { status: 200, data: { ...createHomeAuthorization(request.envelope, `member-sync-root-${request.envelope.requestId}`, session, actionId),
            installationRecipient: { installationId, installationPublicKey: publicKey, ...installedRecipient } } };
        }
        const dispatch = ExternalActionDaemonDispatchRequestSchema.parse({ actionId,
          envelope: request.envelope, executionAuthorization: request.executionAuthorization,
          principal: { accountId: 'member-a', authentication: { kind: 'account', tokenEpoch: 0 },
            authority: config?.headers?.[AUTHORITY_CEILING_HEADER_V1] === 'account_automation' ? 'account_automation' : 'present_user' },
          placement: { machineId: installed.machineId, target: request.envelope.target } });
        homeActionRequests.push(dispatch);
        const received = await installed.rpcHandlerManager.handleRequest({
          method: `${installed.machineId}:${EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1}`, params: dispatch,
          authorization: ACTION_API_SERVER_ORIGIN, machineAdmission: { actorAccountId: 'member-a',
            custodianAccountId: sourceCustodianAccountId, machineId: installed.machineId,
            installationId: installed.installation.installationId, role, encryptionMode: sourceResourceMode } },
          undefined, 'authenticated_home_socket');
        const result = parseExternalActionDaemonDispatchResult(received);
        if (result?.kind !== 'response') {
          homeActionRefusals.push(readRpcErrorCode(received) ?? result?.errorCode ?? `invalid_response ${JSON.stringify(received)}`);
          throw new Error('Original Home Action receiver refused');
        }
        return { status: 200, data: result.prepared.response };
      }
      if (artifactPath === '/v1/artifacts/read') return artifactReadResponse(body, id => approvalArtifacts.get(id) ?? null);
      if (artifactPath === '/v1/artifacts' || artifactPath.startsWith('/v1/artifacts/')) {
        const mutation = readCarrierMutation(body);
        const id = typeof mutation.id === 'string' ? mutation.id : artifactPath.split('/')[3]!;
        const previous = approvalArtifacts.get(id);
        const version = Number(previous?.bodyVersion ?? 0) + 1;
        const bearer = config?.headers?.Authorization;
        const ownerAccountId = typeof bearer === 'string' && bearer.startsWith('Bearer ')
          && readAccountIdFromToken(bearer.slice(7)) === 'member-a' ? 'member-a' : sourceCustodianAccountId;
        approvalArtifacts.set(id, { ...previous, ...mutation, id, ownerAccountId, access: 'owner', publicAudience: 'none',
          encryptionMode: ownerAccountId === 'member-a' ? accountMode : sourceResourceMode,
          headerVersion: version, bodyVersion: version, seq: version, createdAt: 1, updatedAt: version });
        return { status: 200, data: { id, success: true, headerVersion: version, bodyVersion: version } };
      }
      if (url.endsWith('/v1/machines/machine/admission/verify')
        && body && typeof body === 'object' && 'proof' in body
        && ('workspaceSyncSourceWriterTargetRouting' in body || 'workspaceSyncSeedRouting' in body)) {
        const { proof, ...wirePurpose } = body;
        const { v: _version, ...rpcAdmission } = wirePurpose as Record<string, unknown>;
        const ok = verifyMachineInstallationProof({ publicKey: installed.installation.publicKey,
          proof: MachineInstallationProofV1Schema.parse(proof), payload: MachineInstallationProofPayloadV1Schema.parse({
            version: 1, accountId: sourceCustodianAccountId, machineId: installed.machineId,
            installationId: installed.installation.installationId, rpcAdmission }) });
        const destination = 'workspaceSyncSeedRouting' in body || !options.remoteTarget
          ? { machineId: installed.machineId, installation: installed.installation }
          : { machineId: 'target-parent', installation: targetInstallation };
        return { status: ok ? 200 : 403, data: ok ? { v: 1, ok: true,
          destinationInstallation: { machineId: destination.machineId, installationId: destination.installation.installationId,
            installationPublicKey: destination.installation.publicKey },
          destinationRecipient: destination.machineId === 'target-parent' ? targetRecipient : installedRecipient } : { error: 'access_denied' } };
      }
      if (url.endsWith('/v1/machines/machine/admission/verify') && originalHomePost) {
        const response: unknown = await originalHomePost(url, body, config);
        if (!response || typeof response !== 'object' || !('status' in response) || typeof response.status !== 'number') {
          throw new Error('Invalid Machine admission boundary response');
        }
        return { status: response.status, data: 'data' in response ? response.data : undefined };
      }
      if (options.remoteTarget && url.endsWith('/v1/machines/target-parent/admission/verify') && body && typeof body === 'object'
        && 'proof' in body) {
        const { proof, ...wirePurpose } = body;
        const { v: _version, ...rpcAdmission } = wirePurpose as Record<string, unknown>;
        const ok = verifyMachineInstallationProof({ publicKey: targetInstallation.publicKey,
          proof: MachineInstallationProofV1Schema.parse(proof), payload: MachineInstallationProofPayloadV1Schema.parse({ version: 1,
            machineId: 'target-parent', installationId: targetInstallation.installationId, accountId: targetCustodianAccountId, rpcAdmission }) });
        return { status: ok ? 200 : 403, data: ok ? { v: 1, ok: true,
          ...('workspaceSyncSeedRouting' in body ? { destinationInstallation: { machineId: installed.machineId,
            installationId: installed.installation.installationId, installationPublicKey: installed.installation.publicKey } } : {})
        } : { error: 'access_denied' } };
      }
      const path = new URL(url).pathname;
      const authorizationToken = config?.headers?.[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
      const authorizationRoot = typeof authorizationToken === 'string' ? requesterRoots.get(authorizationToken) : undefined;
      if (authorizationRoot && path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(authorizationRoot.binding.actionId)) {
        const signature = config?.headers?.[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER];
        const root = authorizationRoot;
        const ok = root
          && config?.headers?.[EXTERNAL_ACTION_EFFECT_ACTION_HEADER] === root.binding.actionId
          && typeof signature === 'string' && verifyExternalActionMachineRequestV1({
            publicKey: installed.installation.publicKey, signature, authorizationToken: root.token,
            effectActionId: root.binding.actionId, target: { kind: 'machine', machineId: installed.machineId },
            installationId: installed.installation.installationId, requestId: root.binding.requestId, method: 'POST', path, body });
        return { status: ok ? 200 : 403, data: ok ? { ok: true } : { error: 'access_denied' } };
      }
      if (!url.includes('/v1/account/project-rows/')) return undefined;
      if (targetCustodianAccountId !== 'member-a' && targetCustodianAccountId !== sourceCustodianAccountId
        && config?.headers?.Authorization === `Bearer ${targetCredentials.token}`) {
        targetAccountRowRequests.push(new URL(url).pathname);
        return targetRows(url, body);
      }
      // Signed Action HTTP projections carry the requester's original root;
      // they deliberately do not disclose the requester's bearer credential.
      const rootToken = config?.headers?.[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
      const root = typeof rootToken === 'string' ? requesterRoots.get(rootToken) : undefined;
      const signature = config?.headers?.[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER];
      const effectActionId = config?.headers?.[EXTERNAL_ACTION_EFFECT_ACTION_HEADER];
      const signedRequester = root && typeof signature === 'string' && typeof effectActionId === 'string' && verifyExternalActionMachineRequestV1({
        publicKey: installed.installation.publicKey, signature, authorizationToken: root.token,
        effectActionId, target: root.binding.target,
        installationId: installed.installation.installationId, requestId: root.binding.requestId,
        method: 'POST', path: new URL(url).pathname, body });
      // Home's Account row family never admits a Sync relationship-write root:
      // that root verifies only its own effect (Home's owner test of 2026-11-23).
      if (signedRequester && isWorkspaceSyncRelationshipWriteActionId(effectActionId)) {
        return { status: 401, data: { error: 'invalid_token', authorizationRefusal: 'verification_purpose' } };
      }
      const bearer = config?.headers?.Authorization;
      const requester = (typeof bearer === 'string' && bearer.startsWith('Bearer ')
        && readAccountIdFromToken(bearer.slice(7)) === 'member-a')
        || signedRequester === true;
      if (requester) requesterRowRequests.push({ path: new URL(url).pathname, body });
      if (requester && url.endsWith('/list')) {
        requesterProjectionReads++;
      }
      return requester ? requesterRows(url, body) : ownerRows(url, body);
    },
  });
  if (options.remoteTarget) {
    if (!fixture.targetParent) throw new Error('Physical target runtime is unavailable');
    const targetShare: { metadata: Record<string, unknown> | null } = { metadata: null };
    const sharesEncryptedTarget = targetResource !== null && targetCustodianAccountId !== 'member-a';
    if (sharesEncryptedTarget) await writeOwnerShare(targetShare, { homeId: installed.homeServerIdentityId, accountId: targetCustodianAccountId,
      machineId: 'target-parent', installationId: targetInstallation.installationId }, targetSecret, 'manage');
    targetRpc = new RpcHandlerManager({ scopePrefix: 'target-parent', localMachineId: 'target-parent',
      ...(targetResource ? { encryptionMode: 'e2ee' as const, encryptionKey: targetResource.encryptionKey, encryptionVariant: 'dataKey' as const }
        : { encryptionMode: 'plain' as const }), logger: (message, data) => { targetRpcDiagnostics.push({ message, data }); }, authorizeRequest: async (request, source) => {
        const routing = request.workspaceSyncSourceWriterTargetRouting;
        targetRpcDiagnostics.push({ message: 'Target receiver input', data: { method: request.method,
          sourceRootMatches: routing && request.callerInputAuthorization
            ? doesWorkspaceSyncSourceRootMatchRouting(request.callerInputAuthorization, routing.source) : null,
          targetRootMatches: routing && request.callerInputAuthorization
            ? doesWorkspaceSyncSourceWriterTargetRootMatchRouting(request.callerInputAuthorization, routing, request.machineAdmission) : null } });
        return authorizeMachineRpcRequest(request, {
        machineId: 'target-parent', resolveInstallationId: () => targetInstallation.installationId,
        ...(sharesEncryptedTarget ? { readOwnerShareCustody: () => ({ installed: { token: targetCredentials.token }, read: async () => ({
          accountId: targetCustodianAccountId, contentRoot: deriveAccountContentRootV2(targetSecret), statement: targetShare.metadata?.ownerShareStatement }) }) } : {}),
        resolvePrivateWorkspaceSyncTargetExecution: admission => resolvePrivateWorkspaceSyncTargetExecution(
          { resolvePrivateExecution: fixture.targetParent!.handoffAdapter.resolvePrivateExecution,
            hasRetainedRecoveryAdmission: fixture.targetParent!.workspaceSync.hasRetainedRecoveryAdmission }, admission),
        resolveCustodianAccountId: async () => targetCustodianAccountId, resolveHomeServerIdentityId: async () => installed.homeServerIdentityId,
        // The Worker's own Agent isolation policy, as a running daemon reads it.
        readAgentIsolation: () => agentIsolation.read(),
        verifyMachineAdmission: received => verifyMachineRpcAdmissionCurrent({ ...received,
          ...(received.workspaceSyncTargetRouting ? { workspaceSyncTargetReceiver: { machineId: 'target-parent',
            installationId: targetInstallation.installationId } } : {}),
          privateKey: targetInstallation.privateKey, daemonToken: targetCredentials.token, serverHttpBaseUrl: installed.serverHttpBaseUrl }),
      }, source);
      } });
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: targetRpc, service: fixture.targetParent.workspaceSync });
    if (options.resolutionTransfer) await fixture.registerSeedExport(targetRpc, 'target');
    if (targetContinuationSocket) targetRpc.onSocketConnect(targetContinuationSocket as unknown as Socket);
  }
  if (options.gitReplica !== 'missing') await mkdir(targetPath);
  const targetRef = options.workerCleanCopy ? materializeWorkspaceRefForMachineRoot([fixture.sourceRef], {
    serverId: fixture.sourceRef.serverId, machineId: fixture.targetRef.machineId, rootPath: targetPath,
    parentWorkspace: { serverId: fixture.sourceRef.serverId, workspaceId: fixture.sourceRef.id,
      machineId: fixture.sourceRef.machineId, rootPath: sourcePath },
    nowMs: 1, createId: () => fixture.targetRef.id,
  }).workspaceRef : fixture.targetRef;
  rows.push(createRequesterRefRow(fixture.sourceRef), createRequesterRefRow(targetRef));
  const custodianRef = { ...fixture.sourceRef, id: 'custodian-private-ref', rootPath: join(installed.directory, 'custodian-private') };
  custodianRows.push(installedOwnerE2ee ? sealOwnerRefRow(custodianRef, installedSecret) : createPlainProjectAccountRefRow(custodianRef));
  const custodianBefore = [...custodianRows];
  if (sourceCustodianAccountId === 'member-a') {
    await runWithServerHttpBaseUrl(installed.serverHttpBaseUrl, () => readProjectAccountRows({
      credentials: installed.bootstrap.credentials, serverId: installed.serverId, publication: 'installed' }));
  }
  if (role === 'use' && !options.isolationOff) {
    if (!options.remoteTarget) native.privateRoot = targetPath;
    native.privateRoots = [sourcePath];
  }
  const content = { v: 1 as const, selection: options.gitReplica ? 'git_worktree' as const : 'all_files' as const,
    extraIgnorePatterns: [], extraIncludePatterns: [] };
  const request = { v: 1 as const, operationId: 'member-sync-create', actionInput: { v: 1 as const, sourceWorkspaceRefId: fixture.sourceRef.id,
    targetMachineId: fixture.targetRef.machineId, targetPath,
    mode: options.gitReplica ? 'keep_synced' : options.workerCleanCopy ? 'mirror_exactly' : 'keep_both_in_sync',
    ...(options.workerCleanCopy ? { purpose: 'worker_clean_copy' as const } : {}),
    destinationIntent: options.gitReplica === 'existing' ? 'use_existing' : 'materialize_from_source_workspace',
    contentPolicy: { ...content, policyDigest: computeWorkspaceSyncPolicyDigest(content) } } } satisfies WorkspaceSyncRelationshipCreateRpcRequestV1;
  const prepareInvocation = async (input: WorkspaceSyncRelationshipCreateRpcRequestV1, original?: Readonly<{
    envelope: ExternalActionRequestEnvelope; authorization: ExternalActionExecutionAuthorizationV1;
  }>) => {
    const invocation = WorkspaceSyncRelationshipCreateRpcRequestV1Schema.parse(input);
    const actionId = relationshipWriteActionId(invocation);
    const encryptionBinding = { accountId: 'member-a', serverIdentityId: installed.homeServerIdentityId,
      actionId, authentication: { kind: 'account' as const, tokenEpoch: 0 },
      requestId: invocation.operationId, target: { kind: 'machine' as const, machineId: installed.machineId } };
    // Another person's computer opens an encrypted request with its one-request key only, never the Account key.
    const transport = prepareRecipientSealedExternalActionTransportV2({ foreignCustodian: sourceCustodianAccountId !== 'member-a',
      accountEncryptionMode: accountMode }, tweetnacl.randomBytes);
    const envelope = original?.envelope ?? (accountMode === 'e2ee' ? sealExternalActionRequestV2({ binding: encryptionBinding,
      projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
      ...(transport ?? { material, writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) }), input: invocation.actionInput, randomBytes: tweetnacl.randomBytes })
      : { v: 1 as const, requestId: invocation.operationId, target: encryptionBinding.target, input: invocation.actionInput });
    const wire = original?.authorization ?? (actionId === 'workspace.sync.relationship.create' ? createHomeAuthorization(envelope)
      : createHomeAuthorization(envelope, `member-sync-root-${invocation.operationId}`, undefined, actionId));
    requesterRoots.set(wire.token, wire);
    // An encrypted person's own device opens this link's rows and sends only those (production preparation).
    const preparedSync = accountMode === 'e2ee' && sourceCustodianAccountId !== 'member-a'
      ? await prepareWorkspaceSyncRequestOnDevice({ credentials, serverId: installed.homeServerIdentityId,
        serverHttpBaseUrl: installed.serverHttpBaseUrl, actionId, actionInput: invocation.actionInput,
        requestId: invocation.operationId }) : undefined;
    const workspaceSyncRows = preparedSync?.rows;
    // This only builds a request; `executeNativeRelationshipAction` sends one of its own.
    await preparedSync?.settle({ ok: false, errorCode: 'cancelled', error: 'cancelled', effectAttempted: false });
    const hostInvocation = { surface: 'ui', authority: 'present_user', caller: { kind: 'host' } } as const;
    const recipient = { credentials: await encodeRequesterCredentials(credentials), randomBytes: tweetnacl.randomBytes,
      ...await readOwnInstallationRecipient(installed.installation) };
    const { requesterAccountContext: _actionBox, ...root } = transport && !original ? sealExternalActionRequesterAccountContextV1({ ...recipient,
      authorization: wire, purpose: { kind: 'external_action' }, transportMaterial: transport.material }) : wire;
    const account = await admitRequesterAccountActionContext({ authorization: root, credentials,
      invocation: hostInvocation, ...(workspaceSyncRows ? { workspaceSyncRows } : {}),
      serverId: installed.serverId, serverIdentityId: installed.homeServerIdentityId, serverHttpBaseUrl: installed.serverHttpBaseUrl,
      isCurrent: async () => installed.isHomeCurrent(), isRetainedCustodyCurrent: async () => installed.isHomeCurrent() });
    if (!account) throw new Error('Requester Account admission refused');
    onTestFinished(() => account.dispose());
    const sealed = sealExternalActionRequesterAccountContextV1({ ...recipient, authorization: root,
      invocation: hostInvocation, ...(workspaceSyncRows ? { workspaceSyncRows } : {}),
      purpose: { kind: 'machine_rpc', method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE, params: invocation },
      accountProofKeys: resolveAccountProofKeys(credentials) });
    const authorization = await projectExternalActionRequesterHttpAuthorization({ authorization: sealed,
      serverId: installed.serverId, serverIdentityId: installed.homeServerIdentityId, serverHttpBaseUrl: installed.serverHttpBaseUrl,
      target: wire.binding.target, installationId: installed.installation.installationId, privateKey: installed.installation.privateKey,
      rootAdmitted: true });
    if (!authorization) throw new Error('Requester signed projection refused');
    return { request: invocation, account, authorization, wire, envelope };
  };
  const { account, authorization, wire, envelope } = await prepareInvocation(request);
  // The source controller consumes the installed Account ingress itself. This
  // is the same public receiver composition as Machine RPC authorization tests;
  // no Session daemon or Action effect is needed to link Workspaces.
  const rpcDiagnostics: Array<Readonly<{ message: string; data?: unknown }>> = [];
  const authorizeSourceRequest = (request: Parameters<typeof authorizeMachineRpcRequest>[0],
    source: Parameters<typeof authorizeMachineRpcRequest>[2]) => {
    if (request.workspaceSyncSeedRouting) seedRequests.push(request);
    return authorizeMachineRpcRequest(request, {
      machineId: installed.machineId, resolveInstallationId: () => installed.installation.installationId,
      resolveCustodianAccountId: async () => sourceCustodianAccountId, resolveHomeServerIdentityId: async () => installed.homeServerIdentityId,
      // The SOURCE daemon's own Agent isolation policy, as production admission reads it.
      readAgentIsolation: () => agentIsolation.read(),
      resolvePrivateWorkspaceSyncTargetExecution: admission => resolvePrivateWorkspaceSyncTargetExecution(
        { resolvePrivateExecution: fixture.parent.handoffAdapter.resolvePrivateExecution,
          hasRetainedRecoveryAdmission: fixture.parent.workspaceSync.hasRetainedRecoveryAdmission }, admission),
      verifyMachineAdmission: received => verifyMachineRpcAdmissionCurrent({ ...received,
        ...(received.workspaceSyncSeedRouting ? { workspaceSyncSeedReceiver: { machineId: installed.machineId,
          installationId: installed.installation.installationId, accountId: sourceCustodianAccountId } } : {}),
        privateKey: installed.installation.privateKey, daemonToken: installed.bootstrap.credentials.token,
        serverHttpBaseUrl: installed.serverHttpBaseUrl }),
    }, source);
  };
  const rpc = new RpcHandlerManager({ scopePrefix: installed.machineId, localMachineId: installed.machineId,
    ...(sourceResource ? { encryptionMode: 'e2ee' as const, encryptionKey: sourceResource.encryptionKey, encryptionVariant: 'dataKey' as const } : { encryptionMode: 'plain' as const }), logger: (message, data) => { rpcDiagnostics.push({ message, data }); },
    prepareRequesterAccountContext: input => prepareInstalledRequesterAccountActionContext({ ...input,
      purpose: input.purpose ?? { kind: 'external_action' },
      ownCredentials: installed.bootstrap.credentials,
      machineId: installed.machineId, serverId: installed.serverId, serverHttpBaseUrl: installed.serverHttpBaseUrl,
      isRetainedCustodyCurrent: async () => installed.isHomeCurrent(),
      resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: installed.machineId,
        serverIdentityId: installed.homeServerIdentityId }),
      createExecutor: () => createActionExecutor(createUnavailableActionTransportDeps()) }),
    authorizeRequest: authorizeSourceRequest });
  const diagnosticRegistrarFor = (manager: RpcHandlerManager): RpcHandlerRegistrar => ({
    registerHandler: (method, handler) => manager.registerHandler(method, async (request, context) => {
      if (method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE) {
        rpcDiagnostics.push({ message: 'Sync handler input', data: { originalEnvelopePresent: context?.originalActionEnvelope !== undefined } });
      }
      try { return await handler(request, context); }
      catch (error) {
        const causes: unknown[] = [];
        let current: unknown = error;
        while (current instanceof Error) {
          causes.push({ name: current.name, message: current.message, stack: current.stack,
            ...(current instanceof AggregateError ? { errors: current.errors.map(error => error instanceof Error
              ? { name: error.name, message: error.message, code: readRpcErrorCode(error) } : { name: 'UnknownThrownValue' }) } : {}),
            ...('code' in current ? { code: current.code } : {}) });
          current = current.cause;
        }
        rpcDiagnostics.push({ message: 'Sync handler failure', data: causes });
        throw error;
      }
    }),
  });
  registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: diagnosticRegistrarFor(rpc), service: fixture.parent.workspaceSync });
  // As in production, the installed daemon's own manager carries the Sync
  // handlers: a same-Machine TARGET phase is invoked there in-process.
  registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: installed.rpcHandlerManager, service: fixture.parent.workspaceSync });
  sourceRpc = rpc;
  workspaceSyncService = fixture.parent.workspaceSync;
  if (options.withRetainedCopyRemoval) {
    const admission = fixture.workerAdmissions.get(installed.machineId);
    const prepareBetween = fixture.parent.handoffAdapter.prepareBetween;
    if (!admission || !prepareBetween) throw new Error('Missing installed Project worker runtime');
    const computer: Parameters<typeof createInstalledProjectFiniteRuntime>[0] = {
      api: await ApiClient.create(installed.bootstrap.credentials),
      credentials: installed.bootstrap.credentials,
      externalActionAccountId: sourceCustodianAccountId,
      finiteServerId: installed.serverId,
      finiteServerHttpBaseUrl: installed.serverHttpBaseUrl,
      registeredMachineId: installed.machineId,
      admission,
      nativeIo: createProjectNativeIo(),
      successHomeDir: installed.directory,
      isCurrent: async () => installed.isHomeCurrent(),
      prepareBetween,
      resolveCurrentMachineExecutionOriginContext: async () => null,
    };
    projectFiniteRuntime = createInstalledProjectFiniteRuntime(computer);
    // The target computer's own daemon runs the Project's cleanup there.
    targetProjectFiniteRuntime = createInstalledProjectFiniteRuntime({ ...computer, credentials: targetCredentials,
      externalActionAccountId: targetCustodianAccountId, registeredMachineId: 'target-parent',
      admission: fixture.workerAdmissions.get('target-parent') ?? admission });
  }
  await fixture.registerSeedExport(installed.rpcHandlerManager);
  await fixture.registerSeedExport(rpc);
  const installTerminalSignIn = async () => {
    const token = `e30.${Buffer.from(JSON.stringify({ sub: sourceCustodianAccountId, tokenEpoch: 0,
      provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } })).toString('base64url')}.signature`;
    await writeStoredCredentialsForServerId(installed.serverId, { ...installed.bootstrap.credentials, token });
    const sessionCredentials = await readStoredCredentialsForServerId(installed.serverId);
    if (!sessionCredentials) throw new Error('Expected the installed Account sign-in');
    await runWithServerHttpBaseUrl(installed.serverHttpBaseUrl, () => bootstrapAccountSettingsContext({
      credentials: sessionCredentials, mode: 'blocking' }));
    return sessionCredentials;
  };
  const initializeActionIngress = async () => {
    if (options.allowRelationshipControls) await installTerminalSignIn();
    const shutdown = createDaemonShutdownCancellationDomains();
    const admission = createProjectWorkerAdmission({ machineId: installed.machineId,
      admissionDrain: createDaemonAdmissionDrain(), readPolicy: async () => ({ status: 'unavailable' }) });
    const workerAction = createProjectWorkerAction({ machineId: installed.machineId, serverId: installed.serverId,
      serverHttpBaseUrl: installed.serverHttpBaseUrl, credentials: installed.bootstrap.credentials,
      accountId: sourceCustodianAccountId, admission, workspaceSync: fixture.parent.workspaceSync,
      isFiniteExecutionLive: () => true });
    // This receiver owns no Sessions, Runs or Services. These are the same
    // production lifecycle owners, with an empty fixture-owned root inventory.
    const daemonScopeKey = `sync-fixture:${installed.machineId}`;
    const ownership = createProcessOwnershipRuntime({ daemonScopeKey, listRoots: () => [] });
    const leftBehind = createLeftBehindPass({ processOwnershipRuntime: ownership });
    const localServices = createLocalServicesDaemonRuntime({ machineId: installed.machineId,
      processOwnershipRuntime: ownership, startLoop: false });
    onTestFinished(async () => { shutdown.beginShutdown(); leftBehind.dispose(); await localServices.stop(); });
    const resolveOrigin = async () => ({ machineId: installed.machineId, serverIdentityId: installed.homeServerIdentityId });
    let createExecutor: ReturnType<typeof createDaemonExternalActionExecution>;
    const prepareRequesterAccountContext: NonNullable<Parameters<typeof createDaemonApprovalExecutionAuthorizationPreparer>[0]['prepareRequesterAccountContext']> = async input => prepareInstalledRequesterAccountActionContext({
      ownCredentials: installed.bootstrap.credentials,
      authorization: input.authorization, purpose: input.purpose ?? { kind: 'external_action' },
      ...(input.approvedAskReplay ? { approvedAskReplay: input.approvedAskReplay } : {}),
      machineId: installed.machineId, serverId: installed.serverId, serverHttpBaseUrl: installed.serverHttpBaseUrl,
      isRetainedCustodyCurrent: async () => installed.isHomeCurrent(),
      // The installed Session owner: the asking Agent Session's own Account custody.
      resolveRequesterSessionBootstrap: async (sessionId, attribution) => sessionId !== agentSessionId ? null
        : { credentials, attribution, serverHttpBaseUrl: installed.serverHttpBaseUrl, getBoundSessionId: () => agentSessionId,
          isCurrent: async () => installed.isHomeCurrent(), release: async () => {} },
      resolveCurrentMachineExecutionOriginContext: resolveOrigin,
      createExecutor: admitted => createExecutor(admitted.credentials, undefined, undefined, undefined, undefined, undefined, admitted) });
    const ingressOwner: ExternalActionIngressOwner = {
      currentServerId: installed.serverId, currentServerHttpBaseUrl: installed.serverHttpBaseUrl,
      prepareRequesterAccountContext,
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: installed.bootstrap.credentials,
        serverApiUrl: installed.serverHttpBaseUrl }),
      externalActionMachineRequestPrivateKey: installed.installation.privateKey,
      get executor() { return createExecutor(installed.bootstrap.credentials); },
    };
    const currentness = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
      credentials: installed.bootstrap.credentials, machineId: installed.machineId, serverId: installed.serverId,
      serverApiUrl: installed.serverHttpBaseUrl, resolveCurrentMachineExecutionOriginContext: resolveOrigin,
      // The Session registry boundary: only the fixture's asking Agent Session is live.
      isSessionCallerCurrent: async ({ caller }) => caller.sessionId === agentSessionId });
    createExecutor = createDaemonExternalActionExecution({
      params: { machineId: installed.machineId, serverId: installed.serverId, serverBaseUrl: installed.serverHttpBaseUrl,
        credentials: installed.bootstrap.credentials, getApiMachineForSessions: () => installed.machine,
        resolveProjectWorkerAction: () => workerAction,
        resolveCurrentMachineExecutionOriginContext: resolveOrigin },
      requiresPortableSessionSpawnServerIdentity,
      requesterAccountOperationContext: createRequesterAccountOperationContext({ machineId: installed.machineId,
        custodianAccountId: sourceCustodianAccountId, installationIdentity: installed.installation }),
      acquireDaemonPluginRuntimeRegistryLease: () => acquireAuthoritativePluginRuntimeRegistryLease({
        happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController }),
      shutdownCancellationDomains: shutdown,
      // The fixture's only registered Session caller is its asking Agent Session.
      isSessionCallerCurrent: async ({ caller }) => caller.kind === 'session' && caller.sessionId === agentSessionId,
      externalActionApprovalExecutionOriginCurrentness: currentness,
      externalActionIngressOwner: ingressOwner,
      externalActionInstallationIdentity: installed.installation,
      externalActionContributedApprovalReplay: null,
      externalActionContributedInvoker: null,
      externalActionContributedDefinitionLister: null,
      externalActionTranscriptFollowLeaseRegistry: null,
      observeContributedPluginExecution: request => installed.machine.observePluginActionExecution(request),
      relayDiscussionAgentPublication: (credentials, serverHttpBaseUrl, publication, signal) => runWithServerHttpBaseUrl(serverHttpBaseUrl, async () => {
        const sessionId = publication.request.sessionId;
        const transport = await resolveSessionTransportContext({ reason: 'session-control', credentials, idOrPrefix: sessionId,
          ...(signal ? { signal } : {}) });
        if (!transport.ok || transport.sessionId !== sessionId) return { v: 1, ok: false, error: 'discussion_post_denied' } as const;
        const rpc = { token: credentials.token, sessionId, method: `${sessionId}:${SESSION_RPC_METHODS.DISCUSSION_AGENT_POST_V1}`,
          request: publication, timeoutMs: null, ...(signal ? { signal } : {}) };
        return DiscussionAgentPublisherResponseV1Schema.parse(transport.mode === 'plain'
          ? await callSessionRpc({ ...rpc, mode: 'plain' }) : await callSessionRpc({ ...rpc, mode: 'e2ee', ctx: transport.ctx }));
      }),
      ownerRemainder: createEndOwnerRemainder({ processOwnershipRuntime: ownership, daemonScopeKey, firstPass: leftBehind.firstPass }),
      isRuntimePublicationQuiescing: () => shutdown.daemonWorkSignal.aborted,
      pluginRuntimeController: pluginReloadController,
      connectedAccountRequestAuthRegistry: createConnectedAccountRequestAuthSubjectRegistry(),
      // As in startup, the port reader refuses until an HTTP server publishes it.
      // This fixture owns no connected-account request-auth HTTP listener.
      requireConnectedAccountRequestAuthHttpPort: () => { throw new Error('connected_account_request_auth_http_port_unavailable'); },
      localServicesActionFeatureGate: createLocalServicesDaemonFeatureGate({ env: process.env,
        // This fixture serves no server feature snapshot; the gate fails closed.
        resolveServerFeaturesSnapshot: () => undefined }),
      localServicesRuntimeActionRoutes: { inventoryRoutes: localServices.inventoryRoutes,
        launcherRoutes: localServices.launcherRoutes, previewRoutes: localServices.previewRoutes, actionRoutes: localServices.actionRoutes },
      localServicesRuntime: localServices,
    });
    installed.machine.setRPCHandlers({ spawnSession: async () => { throw new Error('No Session spawn expected'); },
      stopSession: async () => ({ status: 'stopped' }), requestShutdown() {} }, { externalActionIngressOwner: ingressOwner });
    registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: diagnosticRegistrarFor(installed.rpcHandlerManager), service: fixture.parent.workspaceSync });
    return { prepareRequesterAccountContext, createExecutor, resolveOrigin };
  };
  let actionIngress: ReturnType<typeof initializeActionIngress> | undefined;
  const prepareActionIngress = () => actionIngress ??= initializeActionIngress();
  type PreparedInvocation = Readonly<{
    request: WorkspaceSyncRelationshipCreateRpcRequestV1;
    envelope: typeof envelope;
    authorization: NonNullable<RpcHandlerContext['callerInputAuthorization']>;
  }>;
  const prepareExecutorContext = async (invocation: PreparedInvocation) => {
    requesterRoots.set(invocation.authorization.token, invocation.authorization);
    const { prepareRequesterAccountContext } = await prepareActionIngress();
    const prepared = await prepareRequesterAccountContext({ authorization: invocation.authorization,
      purpose: { kind: 'machine_rpc', method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE, params: invocation.request } });
    if (!prepared) throw new Error('Requester Action ingress refused');
    onTestFinished(() => prepared.dispose());
    const context = { ...buildActionExecutorContextForRpc({ actionId: ActionIdSchema.parse(invocation.authorization.binding.actionId),
      serverId: installed.serverId, runtimeAccountId: prepared.authorization.binding.accountId,
      callerAuthority: 'present_user', callerInputAuthorization: prepared.authorization,
      originalActionEnvelope: invocation.envelope, verifyMachineAdmissionCurrent: async () => installed.isHomeCurrent(),
      machineAdmission: { actorAccountId: invocation.authorization.binding.accountId, custodianAccountId: sourceCustodianAccountId, machineId: installed.machineId,
        installationId: installed.installation.installationId, role, encryptionMode: sourceResourceMode } }),
      surface: 'ui' as const,
      // The receiving external-Action ingress signs approval input with this
      // installed Machine key, including when its executor uses B credentials.
      signExternalActionApprovalInput: (({ actionId, input, target, requesterConfirmation, sessionTargetsV1 }) =>
        signExternalActionApprovalInputV1({ authorizationToken: invocation.authorization.token,
          actionId, input, target, privateKey: installed.installation.privateKey,
          ...(requesterConfirmation ? { requesterConfirmation } : {}),
          ...(sessionTargetsV1 ? { sessionTargetsV1 } : {}) })) satisfies NonNullable<import('@happier-dev/protocol').ActionExecutorContext['signExternalActionApprovalInput']>,
    };
    const executor = prepared.executor;
    return { executor, context };
  };
  const executeApprovalDecision = async (artifactId: string, invocation: PreparedInvocation) => {
    const { executor, context } = await prepareExecutorContext(invocation);
    return executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context);
  };
  const askAsSessionAgent = async (request: WorkspaceSyncRelationshipCreateRpcRequestV1) => {
    const { createExecutor, resolveOrigin } = await prepareActionIngress();
    const sessionCredentials = await installTerminalSignIn();
    const isCurrent = async () => installed.isHomeCurrent();
    const execute = createDaemonSessionAccountActionExecutor({ machineId: installed.machineId, serverId: installed.serverId,
      serverHttpBaseUrl: installed.serverHttpBaseUrl, token: sessionCredentials.token, credentials: sessionCredentials,
      readAccountEncryptionMode: async () => accountMode,
      createExecutor: (getCurrentTurnWorkDepth, isCallerCurrent) => createExecutor(sessionCredentials, getCurrentTurnWorkDepth, isCallerCurrent),
      prepareExternalActionAuthorization: createDaemonSessionAccountActionAuthorizationPreparer({ credentials: sessionCredentials,
        requesterRuntime: null, serverHttpBaseUrl: installed.serverHttpBaseUrl, serverId: installed.serverId, machineId: installed.machineId,
        externalActionAccountId: sourceCustodianAccountId, resolveCurrentMachineExecutionOriginContext: resolveOrigin,
        isSessionCallerCurrent: async ({ caller }) => caller.sessionId === agentSessionId,
        isRuntimeCurrent: () => installed.isHomeCurrent(), readTrackedSessionAttribution: () => undefined }),
    });
    return execute({ kind: 'action.execute', actionId: 'workspace.sync.relationship.create', input: request.actionInput,
      requestId: request.operationId, surface: 'agent', witness: { turnId: 'agent-turn', inputId: 'agent-input',
        userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0, callerPermissionMode: 'default',
        agentStartCaller: { kind: 'session', sessionId: agentSessionId, starterDepth: 0, turnDepth: 0 } } },
    { sessionId: agentSessionId, isCurrent });
  };
  /** `decide: false` returns the person's review instead of approving it. */
  const executeRelationshipAction = async (invocation: PreparedInvocation = { request, envelope, authorization }, decide = true) => {
    const { executor, context } = await prepareExecutorContext(invocation);
    const result = await executor.execute(relationshipWriteActionId(invocation.request), invocation.request.actionInput,
      { ...context, actionRequestId: invocation.request.operationId });
    if (decide && result.ok && result.result && typeof result.result === 'object' && 'kind' in result.result
      && result.result.kind === 'approval_request_created' && 'artifactId' in result.result
      && typeof result.result.artifactId === 'string') {
      const decision = await executor.execute('approval.request.decide', { artifactId: result.result.artifactId, decision: 'approve' }, context);
      if (decision.ok && decision.result && typeof decision.result === 'object' && 'execution' in decision.result) {
        return ApprovalExecutionV2Schema.parse(decision.result.execution);
      }
      return decision;
    }
    return result;
  };
  const executeNativeRelationshipAction = async (invocation: PreparedInvocation = { request, envelope, authorization }) => {
    await prepareActionIngress();
    const target = invocation.envelope.target;
    if (!target) throw new Error('Native relationship envelope has no target');
    const dispatch = (confirmation?: NonNullable<ExternalActionRequesterInvocationV1['presentUserConfirmation']>) =>
      dispatchOriginalAccountAction({ actionId: 'workspace.sync.relationship.create', input: invocation.request.actionInput,
        requestId: invocation.request.operationId, target, credentials,
        serverHttpBaseUrl: installed.serverHttpBaseUrl, serverIdentityId: installed.homeServerIdentityId,
        authority: 'present_user', invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' },
          ...(confirmation ? { presentUserConfirmation: confirmation } : {}) },
        });
    const review = await dispatch();
    if (invocation.request.actionInput.mode !== 'mirror_exactly'
      && (review.ok || review.errorCode !== 'action_interactive_review_required')) return review;
    expect(review, JSON.stringify({ review, refusals: homeActionRefusals, diagnostics: rpcDiagnostics, target: targetRpcDiagnostics }))
      .toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
    if (review.ok || !review.details || typeof review.details !== 'object'
      || !('reviewDigest' in review.details) || typeof review.details.reviewDigest !== 'string') {
      throw new Error('Native destination review unavailable');
    }
    return dispatch({ actionId: 'workspace.sync.relationship.create', requestId: invocation.request.operationId,
        accountId: invocation.authorization.binding.accountId, serverId: installed.homeServerIdentityId,
        target, reviewDigest: review.details.reviewDigest,
        inputDigest: computeActionInputApprovalDigestV1('workspace.sync.relationship.create', invocation.request.actionInput) });
  };
  return { installed, fixture, identity, member, rows, custodianRows, custodianRef, custodianBefore,
    restartSourceParent: async (throughMachineBootstrap = false) => {
      const construct: Parameters<typeof fixture.restartSourceParent>[0] = throughMachineBootstrap ? async create => {
        recoveredTargetClient = null;
        let production: Awaited<ReturnType<typeof create>> | undefined;
        const bootstrap = createDaemonMachineBootstrapRuntime({
          api: await ApiClient.create(installed.bootstrap.credentials), credentials: installed.bootstrap.credentials,
          resolveCurrentServerIdentityId: () => installed.homeServerIdentityId,
          controlPort: 41233, runtimeId: 'recovered-sync', publicReleaseChannel: 'dev', startupSource: 'manual',
          serviceLabel: undefined, transferRuntimeStatePublisher: null,
          spawnSession: async () => { throw new Error('Unexpected Session'); },
          spawnSessionForInternalResume: async () => { throw new Error('Unexpected Session'); },
          stopSession: async () => ({ status: 'stopped' }), awaitAgentSessionOpen: async () => { throw new Error('Unexpected Session'); },
          isSessionAlreadyRunning: async () => false, loadLocalSessionMetadataForHandoff: async () => null,
          beforeShutdown: async () => {}, requestShutdown() {}, directPeerServerLifecycle: null,
          // These hosts are not entered by client construction.
          directTransferRegistryHost: {} as never, daemonServerWorkScheduler: {} as never,
          setDaemonServerWorkOnline() {}, onMachineConnectionOnline: async () => {},
          reconcileConnectedServicesProjection: async () => {}, isShuttingDown: () => false,
          createWorkspaceSyncRuntime: async () => { production = await create(); return production; },
        });
        const machine = { id: installed.machineId, encryptionMode: 'plain' as const,
          metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 };
        const attempt = await bootstrapMachineSyncRuntime({ ...bootstrap, machine, machineId: machine.id,
          preferredHost: 'test-host', happyHomeDir: configuration.happyHomeDir, happyLibDir: configuration.happyHomeDir,
          filesystemAccessPolicy: { kind: 'osUser' }, takeoverRequested: false,
          connectedServiceRefreshLoopHandle: null, connectedServiceQuotasLoopHandle: null });
        const client = attempt.apiMachineForSessions;
        if (!client) throw new Error('Machine bootstrap did not publish a client');
        onTestFinished(async () => { await retireMachineSyncRuntimeAttempt(attempt); await bootstrap.beforeShutdown(); });
        // bootstrapMachineSyncRuntime connects the client before publishing it.
        // Reuse this fixture's authenticated Home socket boundary at that step.
        Reflect.set(client, 'socket', sourceSocket);
        // startDaemon publishes its Session client only after bootstrap returns.
        recoveredTargetClient = client;
        if (!production) throw new Error('Sync runtime was not constructed');
        return production;
      } : undefined;
      await fixture.restartSourceParent(construct);
      registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: diagnosticRegistrarFor(rpc), service: fixture.parent.workspaceSync });
      registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: diagnosticRegistrarFor(installed.rpcHandlerManager), service: fixture.parent.workspaceSync });
    },
    restartTargetParent: async () => {
      await fixture.restartTargetParent();
      if (!targetRpc || !fixture.targetParent) throw new Error('Physical target RPC is unavailable');
      registerMachineWorkspaceSyncRpcHandlers({ rpcHandlerManager: targetRpc, service: fixture.targetParent.workspaceSync });
    },
    sourcePath, targetPath, sourceRef: fixture.sourceRef, targetRef,
    request, account, authorization, credentials, wire, envelope, prepareInvocation, prepareActionIngress, askAsSessionAgent, executeRelationshipAction, executeNativeRelationshipAction, executeApprovalDecision, homeActionRequests, homeActionRefusals, homeActionRoutes, adoptHomeAuthorization, rpc, targetRpc, targetMachine, targetInstallation, targetResource, sourceResource, sourceResourceMode, accountMode,
    memberReads: () => memberReads, requesterProjectionReads: () => requesterProjectionReads, requesterRowRequests, requesterMachineAuthorityReads, requesterAdmissionReads, rpcDiagnostics, targetRpcDiagnostics, approvalArtifacts,
    targetAccountRows, targetAccountRowRequests, seedRequests, authorizeSourceRequest };
}
