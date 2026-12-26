import { installationXWingPublicKeyFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { randomBytes, randomUUID } from 'node:crypto';
import { enqueueSessionPendingByMachineOnSocket } from '@/api/machine/enqueueSessionPendingByMachine';
import { installDaemonMachineAdmissionTransport } from '@/daemon/machineAdmissionTransport';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import nacl from 'tweetnacl';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import type { ActionId } from '@happier-dev/protocol';
import { RESTRICTED_SPAWN_PUBLICATION_PROOF_HEADER, sealMachineSessionSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import type { StartProjectV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { createSessionDataKeyCipher } from '@/api/encryption';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { AccountPqEnrollmentMutationResponseV1Schema, enrollAccountFromRecoverySecretV1 } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { MACHINE_PLAIN_DATA_KEY_MARKER, signMachineInstallationProof } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { DISCUSSION_AGENT_POST_EVENT_V1, DiscussionAgentPublisherPublicationV1Schema, DiscussionAgentPublisherResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import { SessionTurnMutationV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DATABASE_PLUGIN_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1, databaseActionLocalIdV1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { ACTIONS_SETTINGS_DEFAULTS_MIGRATION_V1 } from '@happier-dev/protocol/actions/actionSettings';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { readRequestPluginChangesV1, type RequestPluginDataV1 } from '@happier-dev/protocol/plugins/data/requestPluginDataV1';
import { projectExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { bindExternalActionExecutionAuthorizationHttpPathV1, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { sealExternalActionRequestV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { sealAdmittedMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { projectApiTokenSessionSpawnAdmissionV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { admitSessionSpawnNewTargetedAuthoringInputV2, SessionSpawnNewMachineActionInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { readRestrictedSpawnSessionIdentityV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { StoredApprovalRequestSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { resolveApprovalExecutor } from '@happier-dev/protocol/approvals/resolveApprovalExecutor';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { createPlainSessionOwnerMetadataEnvelopeV1, createSessionOwnerMetadataV1, projectSessionSharedMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT } from '@happier-dev/protocol/sessions/runtime/activity/transport';
import { createDeploymentSocketHome } from '../../../../server/sources/testkit/deploymentSocketHome.testkit.mjs';
import { createSignedAccountContentBinding } from '../../../../server/sources/testkit/accountEncryption';
import { accessKeysRoutes } from '../../../../server/sources/app/api/routes/accessKeys/accessKeysRoutes';
import { registerDiscussionRoutes } from '../../../../server/sources/app/api/routes/discussions/registerDiscussionRoutes';
import { registerQualifiedConnectedAccountCredentialRoutesV4 } from '../../../../server/sources/app/api/routes/connect/qualifiedConnectedAccounts/registerQualifiedConnectedAccountCredentialRoutesV4';
import { sessionPendingRoutes } from '../../../../server/sources/app/api/routes/session/pendingRoutes';
import { sessionRoutes } from '../../../../server/sources/app/api/routes/session/sessionRoutes';
import { registerAutomationActionIndexRoutes } from '../../../../server/sources/app/api/routes/automations/registerAutomationActionIndexRoutes';
import { auth } from '../../../../server/sources/app/auth/auth';
import { db } from '../../../../server/sources/storage/db';
import { resolveMachineAccess } from '../../../../server/sources/app/machines/machineAccess';
import { inTx } from '../../../../server/sources/storage/inTx';
import { setEligibleMachineAccessGrantInTx } from '../../../../server/sources/testkit/machineAccessGrant.testkit';

import type { AgentSessionRuntime, AgentSessionRuntimeContext, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { createNativeAgentSessionOperations } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession';
import { dispatchCurrentAgentRuntimeDaemonServiceRequest } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { createTurnRequester } from '@/agent/runtime/session/turn/turnRequester';
import { createSessionDaemonAuthorityFixture } from '@/mcp/runtime/sessionDaemonAuthority.testkit';
import { stampTurnFacts } from '@/agent/runtime/session/turn/stampTurnFacts';
import { registerDiscussionAgentPublisher } from '@/discussions/discussionAgentPublisher';
import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { projectAgentRuntimeDaemonServiceTurnWitnessV1, type AgentRuntimeDaemonServiceTurnWitnessV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceTurnWitness';
import { createSessionSocketTransport } from '@/api/session/connection/createSessionSocketTransport';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent } from '@/api/machine/machineRpcAuthorization';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { createMachineSocketTransport } from '@/api/machine/connection/createMachineSocketTransport';
import { createMachineContentCodec } from '@/api/machine/machineStoredContent';
import { ApiMachineClient } from '@/api/apiMachine';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { dispatchOriginalAccountAction, verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { publishServerHttpRuntimeOrigin, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import axios from '@/api/client/credentialAxios';
import { configuration, reloadConfiguration } from '@/configuration';
import { fetchServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { readAccountSettingsV2Raw, sealAccountSettingsV2RawContent } from '@/settings/accountSettings/updateAccountSettingsV2WithRetry';
import { AccountSettingsV2UpdateResponseSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { updateSettings, writeStoredCredentialsForServerId, type StoredCredentials } from '@/persistence';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { decryptSessionPayload, encryptSessionPayload } from '@/session/transport/encryption/sessionStoredContentCodec';
import { machineSecretGrantTestKeys } from '@/deployments/secrets/machineSecretGrant.testkit';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAdmittedPluginRuntimeFixture, createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { createTestGitScmBackendRegistry } from '@/scm/rpc/__tests__/testRpcHarness';
import { registerScmHandlers } from '@/rpc/handlers/scm';
import { keepScopedSessionStoppedByPerson, readKeptScopedSession, writeSessionMarker } from '@/daemon/sessionRegistry';
import { reopenWaitingScopedSessions } from '@/daemon/sessions/reopenScopedSession';
import { legacyPidSessionTrackingKey, type TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
import { ConnectedServiceRuntimeRegistry } from '@/daemon/connectedServices/runtimeRegistry/registry';
import { createProviderAccountUsageStore } from '@/daemon/connectedServices/accountUsage/store';
import { createRequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/createRequesterSessionRuntimeContext';
import { createRequesterSessionControlRuntimeFixture } from '@/daemon/testkit/requesterSessionControlRuntimeFixture';
import type { RequesterSessionAccountContextCustody } from '@/daemon/sessionEncryption/requesterSessionAccountContextCustody';
import { readOwnSessionMachineWorkspace } from '@/session/machineControlLocality';
import { createFilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { createRequesterWorkspaceReaderResolver } from '@/workspaces/projectSetup/projectSetupReadiness';
import { readAgentIsolationSnapshot } from '@/daemon/agentIsolation/agentIsolationPolicy';
import { retainExecutionRunState } from '@/daemon/executionRunRegistry';
import { cmdSessionReviewStart } from '@/cli/commands/session/review/start';
import { handleSessionCommand } from '@/cli/commands/session/handleSessionCommand';
import { captureStdoutJsonOutput } from '@/testkit/logger/captureOutput';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1, SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { ensureLocalMachineId, updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { execFileSync } from 'node:child_process';
import { createDaemonSessionAccountActionExecutor } from '../agentRuntime/createDaemonSessionAccountActionExecutor';
import { bindRequesterSessionRuntimeMachineAdmissionCurrentness, prepareRequesterSessionBootstrap, type AdmittedRequesterSessionBootstrap } from '../sessionEncryption/requesterSessionCredentials';
import { REQUESTER_SESSION_CREDENTIAL_FILE_ENV, REQUESTER_SESSION_ID_ENV, requesterSessionCredentialPath } from '../sessionEncryption/requesterSessionCustody';
import { takeRunStartHandoverForSession } from '../sessionEncryption/reviewRunKeyHandover';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { captureProcessBirthWitness } from '@/daemon/processIdentity';
import * as processCustody from '@/subprocess/supervision/processCustody';
import { registerCapabilitiesHandlers } from '@/rpc/handlers/capabilities';
import { mutateQualifiedConnectedAccountCredentialV4 } from '@/api/client/qualifiedConnectedAccountApi';
import { sealConnectedAccountCredentialForWrite } from '@/daemon/connectedServices/accountScopedCryptoMaterial';
import { enableLocalSessionRpcCalls, registerLocalSessionRpcTarget } from '@/session/transport/rpc/localSessionRpcChannel';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { readOwnAccountXWingPublicKey } from '@/api/encryption/resourceDataKey';
import { publishMachineOperationProtocolCapabilitiesOnSocket } from '@/api/machine/publishMachineOperationProtocolCapabilities';
import type { MachineOperationProtocolCapabilitiesV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { createS0DeploymentDaemonIngress } from '@/deployments/deploymentDaemonIngress.composed.testkit';
import { createDaemonExternalActionContributedDefinitionLister, createDaemonExternalActionContributedInvoker } from '@/daemon/externalActions/createDaemonExternalActionContributedInvoker';
import { createDaemonExternalActionExecution, createRequesterAccountOperationContext } from '../externalActions/execution';
import { executeExternalAction } from '../externalActions/executeExternalAction';
import { createDaemonApprovalExecutionOriginCurrentnessFromCredentials } from '../externalActions/daemonExternalActionTargetResolver';
import { createDaemonShutdownCancellationDomains } from './shutdownCancellationDomains';
import { readInstallationIdentityIfExistsSync } from '../identity/store';
import { createDaemonSessionAccountActionAuthorizationPreparer } from './createDaemonSessionAccountActionAuthorizationPreparer';
import * as installationStore from '@/daemon/identity/store';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';
import { commitRestrictedDaemonSessionBirth, readRestrictedSessionHttpAuthority } from '../spawn/commitRestrictedDaemonSessionBirth';
import { registerSessionCreationTargetPreparationRpc } from '@/session/creation/registerSessionCreationTargetPreparationRpc';
import { completeSpawnActionResult } from '@happier-dev/protocol/actions/executor/resultProjection';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

function unmounted<T>(name: string): T {
  const unavailable = () => { throw new Error(`Unexpected daemon capability: ${name}`); };
  return new Proxy(unavailable, { get: unavailable }) as T;
}

/** The Home, its database and its sockets are real; only the physical Agent processes are absent. */
/** What the owner's computer reports about itself. A new connection reports it again. */
const computerRuns = { externalActionExecutionAuthorization: { protocolVersions: [1] }, requesterExecutionIsolation: { protocolVersions: [1] },
  sessionInputAdmission: { protocolVersions: [1, 2, 3] } } satisfies MachineOperationProtocolCapabilitiesV1;

async function openHome(startTransport?: { drop: 'before' | 'after' | null }) {
  const signatures: string[] = [];
  const home = await createDeploymentSocketHome({ configureApp: async app => {
    accessKeysRoutes(app);
    sessionRoutes(app);
    sessionPendingRoutes(app);
    registerDiscussionRoutes(app);
    registerQualifiedConnectedAccountCredentialRoutesV4(app);
    registerAutomationActionIndexRoutes(app);
    app.addHook('onRequest', async request => {
      if (request.method === 'POST' && request.url.endsWith('/execution-authorization')) signatures.push(request.url);
    });
    if (startTransport) {
      app.addHook('onRequest', async (request, reply) => {
        if (startTransport.drop !== 'before' || request.method !== 'POST' || request.url !== '/v1/actions/session.spawn_new') return;
        startTransport.drop = null;
        reply.hijack().raw.destroy();
      });
      app.addHook('onSend', async (request, reply, payload) => {
        if (startTransport.drop !== 'after' || request.method !== 'POST' || request.url !== '/v1/actions/session.spawn_new') return payload;
        startTransport.drop = null;
        reply.hijack().raw.destroy();
        return payload;
      });
    }
  } });
  const cleanups: (() => unknown | Promise<unknown>)[] = [() => home.close()];
  onTestFinished(async () => { for (const cleanup of cleanups.reverse()) await cleanup(); });
  vi.stubEnv('HAPPIER_SERVER_URL', home.baseUrl);
  vi.stubEnv('HAPPIER_ACTIVE_SERVER_ID', home.serverId);
  vi.stubEnv('HAPPIER_HOME_DIR', join(home.baseDir, 'cli'));
  reloadConfiguration();
  cleanups.push(() => { vi.unstubAllEnvs(); reloadConfiguration(); });
  cleanups.push(publishServerHttpRuntimeOrigin(home.baseUrl, 'https'));
  const serverId = configuration.activeServerId;
  await updateSettings(settings => ({ ...settings, machineId: home.machineId, servers: { ...settings.servers, [serverId]: {
    id: serverId, name: 'Guest Sessions', serverUrl: home.baseUrl, webappUrl: home.baseUrl,
    createdAt: 1, updatedAt: 1, lastUsedAt: 1, homeConnectionDescriptorAuthority: 'exact',
    homeConnectionDescriptor: { v: 1, homeServerIdentityId: home.serverId,
      canonicalServerUrl: home.baseUrl, revision: 1, endpoints: [{ kind: 'https', url: home.baseUrl }] },
  } } }));
  await mkdir(dirname(configuration.installationIdentityFile), { recursive: true });
  await writeFile(configuration.installationIdentityFile, JSON.stringify({ version: 1, installationId: home.installationId,
    createdAt: 1, publicKey: Buffer.from(home.keys.publicKey).toString('base64url'),
    privateKey: Buffer.from(home.keys.secretKey).toString('base64url'),
    xWingSeed: Buffer.from((await machineSecretGrantTestKeys(home.keys.secretKey)).xWingSeed).toString('base64url') }), { mode: 0o600 });
  const ownerCredentials: StoredCredentials = { token: home.daemonToken, encryption: null, credentialProvenance: 'stored_session' };
  await writeStoredCredentialsForServerId(serverId, ownerCredentials);
  await db.machine.update({ where: { id: home.machineId }, data: { operationProtocolCapabilities: computerRuns, operationProtocolCapabilitiesRevision: 1 } });
  /** The computer's road for requests, once it is connected. */
  const requestRoad: { current?: Awaited<ReturnType<typeof createS0DeploymentDaemonIngress>>['externalActionIngressOwner'] } = {};
  return { home, serverId, signatures, cleanups, ownerCredentials, requestRoad,
    features: await fetchServerFeaturesSnapshot({ serverUrl: home.baseUrl, token: home.daemonToken }) };
}
type Home = Awaited<ReturnType<typeof openHome>>;

/** A person with "Can use" on the owner's computer, or Full access, and a computer of their own. */
async function addGuest({ home }: Home, encryptionMode: 'plain' | 'e2ee', level: 'view' | 'admin' = 'view') {
  const secret = encryptionMode === 'e2ee' ? nacl.randomBytes(32) : null;
  const keys = secret ? nacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(secret)) : null;
  const { id: accountId } = await db.account.create({ data: { encryptionMode,
    ...(secret && keys ? createSignedAccountContentBinding(keys.publicKey, nacl.sign.keyPair.fromSeed(secret)) : {}) } });
  const token = await auth.createToken(accountId, undefined, { kind: 'account', authority: 'present_user', signIn: 'new',
    authenticationEvidence: [{ kind: 'home_method', methodId: 'key_challenge' }] });
  if (secret) {
    await enrollAccountFromRecoverySecretV1({ homeId: home.serverId, accountId, recoverySecret: secret,
      randomBytes: nacl.randomBytes, credentialIsCurrent: async () => true,
      mutate: async payload => AccountPqEnrollmentMutationResponseV1Schema.parse((await axios.patch(
        `${home.baseUrl}/v1/account/encryption`, payload, { headers: { Authorization: `Bearer ${token}` } })).data) });
    // They saved Settings on their own device, which the owner's computer can't open.
    const device: StoredCredentials = { token, encryption: { type: 'legacy', secret } };
    const { version, writePolicy } = await runWithServerHttpBaseUrl(home.baseUrl, () => readAccountSettingsV2Raw({ credentials: device }));
    const saved = await axios.post(`${home.baseUrl}/v2/account/settings`, { expectedVersion: version, content: sealAccountSettingsV2RawContent({
      writePolicy, credentials: device, envelopeKind: 'encrypted', randomBytes, raw: {} }) }, { headers: { Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json', ...buildCurrentAccountStoredContentCompatibilityHttpHeaders() } });
    expect(AccountSettingsV2UpdateResponseSchema.parse(saved.data)).toMatchObject({ success: true });
  }
  expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: home.accountId, machineId: home.machineId,
    principal: { kind: 'account', accountId }, level }))).toMatchObject({ kind: 'saved' });
  const terminal = await auth.createToken(accountId, undefined, { signIn: 'new', kind: 'terminal', authority: 'account_automation' });
  const signInId = (await auth.verifyToken(terminal))?.signIn?.id;
  if (!signInId) throw new Error('Missing guest computer sign-in');
  const machineKey = keys ? randomBytes(32) : null;
  const machineMetadata = { host: 'guest computer', platform: 'linux', happyCliVersion: 'test', homeDir: home.baseDir, happyHomeDir: home.baseDir };
  const installation = nacl.sign.keyPair();
  const ownMachine = await db.machine.create({ data: { id: randomUUID(), accountId, signInId, active: true, installationId: randomUUID(),
    installationPublicKey: new Uint8Array(installation.publicKey), installationXWingPublicKey: installationXWingPublicKeyFixture(new Uint8Array(installation.publicKey)),
    metadata: machineKey ? await createMachineContentCodec({ encryptionMode: 'e2ee', encryptionKey: machineKey, encryptionVariant: 'dataKey' })
      .encodeStored(machineMetadata) : encodePlainMachineStoredContent(machineMetadata),
    dataEncryptionKey: machineKey && keys ? sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: machineKey,
      recipientPublicKey: keys.publicKey, randomBytes }) : new Uint8Array(decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)) } });
  // The owner's computer holds this person's sign-in and the public half of their key, never a private one.
  const sealTo = secret ? await readOwnAccountXWingPublicKey({ encryption: { type: 'legacy', secret } }) : null;
  const credentials: StoredCredentials = { token, encryption: null, credentialProvenance: 'stored_session', ...(sealTo ? { accountXWingPublicKey: sealTo } : {}) };
  return { accountId, encryptionMode, level, keys, secret, credentials, machineId: ownMachine.id, machineToken: terminal, installationId: ownMachine.installationId!, installation };
}

/** One computer's own connection to Home. */
async function connectComputer({ home, cleanups }: Home, { token, machineId, accountId, installationId, installation }: Readonly<{
  token: string; machineId: string; accountId: string; installationId: string; installation: Readonly<{ publicKey: Uint8Array; secretKey: Uint8Array }>;
}>) {
  const { socket, transport } = createMachineSocketTransport({ serverUrl: home.baseUrl, token, machineId,
    installationId, installationPublicKey: encodeBase64(installation.publicKey, 'base64url'), env: {},
    installationProof: signMachineInstallationProof({ privateKey: installation.secretKey,
      payload: { version: 1, installationId, machineId, accountId } }) });
  cleanups.push(() => transport.disconnect({ intentional: true }));
  await transport.connect();
  return socket;
}

/** The guest's own computer, answering the Stop that Home delivers to it. */
async function runGuestComputer(fixture: Home, guest: Awaited<ReturnType<typeof addGuest>>) {
  const { home } = fixture;
  const stops: { sessionId: unknown; authority: unknown }[] = [];
  const socket = await connectComputer(fixture, { ...guest, token: guest.machineToken });
  const calls = new RpcHandlerManager({ scopePrefix: guest.machineId, encryptionMode: 'plain',
    authorizeRequest: (request, source) => authorizeMachineRpcRequest(request, { machineId: guest.machineId,
      resolveCustodianAccountId: async () => guest.accountId, resolveInstallationId: () => guest.installationId,
      verifyMachineAdmission: admission => verifyMachineRpcAdmissionCurrent({ ...admission, privateKey: guest.installation.secretKey,
        daemonToken: guest.machineToken, serverHttpBaseUrl: home.baseUrl }) }, source) });
  calls.registerHandler(RPC_METHODS.STOP_SESSION, async (request: { sessionId: string }, context) => {
    stops.push({ sessionId: request.sessionId, authority: context?.callerAuthority });
    await db.session.update({ where: { id: request.sessionId }, data: { active: false } });
    return { status: 'stopped' };
  });
  socket.on(SOCKET_RPC_EVENTS.REQUEST, (request: Parameters<typeof calls.handleRequest>[0], reply: (response: unknown) => void) => {
    void calls.handleRequest(request).then(reply);
  });
  const registered = new Promise<void>(resolve => socket.on(SOCKET_RPC_EVENTS.REGISTERED, () => resolve()));
  calls.onSocketConnect(socket);
  await registered;
  return stops;
}

async function createSession(home: Home['home'], input: Readonly<{ accountId: string; machineId: string; active?: boolean; recipientPublicKey?: Uint8Array; ownerSecret?: Uint8Array; key?: Uint8Array }>) {
  const metadata = createTestMetadata({ machineId: input.machineId, path: home.baseDir, homeDir: home.baseDir, permissionMode: 'default' });
  const owner = createSessionOwnerMetadataV1({ metadata });
  if (!owner.ok) throw new Error('Invalid Session fixture');
  const { encryptionMode } = await db.account.findUniqueOrThrow({ where: { id: input.accountId } });
  const key = input.recipientPublicKey ? input.key ?? randomBytes(32) : null;
  const { id } = await db.session.create({ data: { tag: randomUUID(), active: input.active ?? false, accountId: input.accountId,
    ...(key ? { encryptionMode: 'e2ee', metadata: encryptSessionPayload({ ctx: { encryptionKey: key, encryptionVariant: 'dataKey' },
      payload: input.ownerSecret ? projectSessionSharedMetadataV1({ metadata }) : metadata }),
      ...(input.ownerSecret ? { metadataLayoutVersion: 1, ownerMetadata: JSON.stringify(sealSessionOwnerMetadataEnvelopeV1({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: { type: 'legacy', secret: input.ownerSecret },
        ownerMetadata: owner.ownerMetadata, randomBytes: nacl.randomBytes })) } : {}) }
      : encryptionMode === 'e2ee' ? { encryptionMode: 'plain', metadata: JSON.stringify(metadata) }
      : { encryptionMode: 'plain', metadataLayoutVersion: 1, metadata: JSON.stringify(projectSessionSharedMetadataV1({ metadata })),
        ownerMetadata: JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1(owner.ownerMetadata)) }) } });
  if (key && input.recipientPublicKey) await db.sessionDataKeyEnvelope.create({ data: { sessionId: id, recipientAccountId: input.accountId,
    encryptedDataKey: sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey: key,
      recipientPublicKey: input.recipientPublicKey, randomBytes }) } });
  await db.accessKey.create({ data: { accountId: input.accountId, sessionId: id, machineId: input.machineId, data: 'fixture' } });
  return id;
}

/** The Session's running host on its own computer, answering the calls Home delivers to it. */
async function runSession({ home, cleanups }: Home, input: Readonly<{ token: string; sessionId: string; machineId: string; key?: Uint8Array }>, received?: string[],
  serve?: (calls: RpcHandlerManager) => void) {
  const runner = createSessionSocketTransport({ token: input.token, serverUrl: home.baseUrl, machineId: input.machineId, sessionId: input.sessionId });
  cleanups.push(() => runner.transport.disconnect({ intentional: true }));
  await runner.transport.connect();
  expect(await runner.socket.timeout(10_000).emitWithAck(SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT, {
    sessionId: input.sessionId, mutationId: randomUUID(), snapshot: { state: 'idle', activeCount: 0 },
  })).toMatchObject({ status: expect.stringMatching(/^(applied|unchanged)$/) });
  if (!received && !serve) return runner.socket;
  const calls = new RpcHandlerManager({ scopePrefix: input.sessionId,
    ...(input.key ? { encryptionMode: 'e2ee' as const, encryptionKey: input.key, encryptionVariant: 'dataKey' as const } : { encryptionMode: 'plain' as const }) });
  if (received) calls.registerHandler('abort', async () => { received.push('abort'); return null; });
  serve?.(calls);
  runner.socket.on(SOCKET_RPC_EVENTS.REQUEST, (request: Parameters<typeof calls.handleRequest>[0], reply: (response: unknown) => void) => {
    void calls.handleRequest(request).then(reply);
  });
  const registered = new Promise<void>(resolve => runner.socket.on(SOCKET_RPC_EVENTS.REGISTERED, () => resolve()));
  calls.onSocketConnect(runner.socket);
  await registered;
  return runner.socket;
}

function openInstalledMachine({ home, cleanups }: Home,
  withSessionAccountContext?: RequesterSessionAccountContextCustody['withSessionAccountContext']) {
  // The owner didn't ask for a separate system user per person.
  const metadata = { host: 'owner computer', platform: 'linux', happyCliVersion: 'test', homeDir: home.baseDir, happyHomeDir: home.baseDir };
  const machine = new ApiMachineClient(home.daemonToken, { id: home.machineId, encryptionMode: 'plain', metadata, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 },
  undefined, { resolveCurrentServerIdentityId: () => home.serverId,
    ...(withSessionAccountContext ? { withSessionAccountContext, agentIsolation: { read: keepsNobodyApart } } : {}) });
  cleanups.push(() => machine.shutdown());
  const installHandlers = (externalActionIngressOwner?: NonNullable<Parameters<ApiMachineClient['setRPCHandlers']>[1]>['externalActionIngressOwner']) =>
    machine.setRPCHandlers({ spawnSession: unmounted('Session start'), stopSession: async () => true, requestShutdown() {} },
      externalActionIngressOwner ? { externalActionIngressOwner } : undefined);
  if (!withSessionAccountContext) installHandlers();
  return { machine, installHandlers };
}

/** The daemon's own Action road for one Session on the owner's computer. */
async function openSessionActions(fixture: Home, guest?: Awaited<ReturnType<typeof addGuest>>,
  running?: Readonly<{
    key: Uint8Array;
    serve: (calls: RpcHandlerManager) => void;
    beforeBootstrap?: (sessionId: string) => Promise<unknown>;
  }>, retainWorkspace = false) {
  const { home, serverId, features, cleanups } = fixture;
  const accountId = guest?.accountId ?? home.accountId;
  // An encrypted guest's device seals the Session it starts: this computer opens neither its key's envelope nor the guest's own record of it.
  const sessionId = await createSession(home, { accountId, machineId: home.machineId, active: true,
    ...(guest?.keys && guest.secret ? { recipientPublicKey: guest.keys.publicKey, ownerSecret: guest.secret, key: running?.key } : {}) });
  await running?.beforeBootstrap?.(sessionId);
  let credentials = guest?.credentials ?? fixture.ownerCredentials;
  let bootstrap: NonNullable<Awaited<ReturnType<typeof prepareRequesterSessionBootstrap>>>['admitted'] | undefined;
  if (guest) {
    const prepared = await prepareRequesterSessionBootstrap({
      ownRequestEvidence: { kind: 'admitted' }, credentials,
      attribution: { serverId, accountId, machineId: home.machineId, installationId: home.installationId },
      homeServerIdentityId: home.serverId, preparedSessionId: sessionId, boundSessionId: sessionId,
      boundary: { serverId, serverHttpBaseUrl: home.baseUrl, happyHomeDir: configuration.happyHomeDir },
      verifyMachineAdmissionCurrent: async () => (await resolveMachineAccess({ actorAccountId: accountId, machineId: home.machineId }))?.accessState === 'ready',
      machineAdmission: { actorAccountId: accountId, custodianAccountId: home.accountId, machineId: home.machineId,
        installationId: home.installationId, role: guest.level === 'admin' ? 'manage' : 'use', encryptionMode: 'plain' },
    });
    if (!prepared) throw new Error('Missing guest Session bootstrap');
    cleanups.push(() => prepared.cleanupOnFailure());
    bootstrap = prepared.admitted;
    bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap, boundary: { machineId: home.machineId, daemonToken: home.daemonToken,
      readInstallation: readInstallationIdentityIfExistsSync, isHomeCurrent: () => true, getObservedServerIdentityId: () => home.serverId } });
    if (!await bootstrap.bindExistingSession(sessionId)) throw new Error('Missing guest Session custody');
    credentials = bootstrap.credentials;
  }
  // The Session's own host answers a Discussion post for the turn that is running in it.
  const turn: { read: () => AgentRuntimeDaemonServiceTurnWitnessV1 | null } = { read: () => null };
  const socket: Awaited<ReturnType<typeof runSession>> = await runSession(fixture, { token: credentials.token, sessionId, machineId: home.machineId, key: running?.key }, undefined, running?.serve ?? (calls =>
    registerDiscussionAgentPublisher({ rpcHandlerManager: calls, serverId, serverUrl: home.baseUrl, machineId: home.machineId,
      getServerIdentityId: () => home.serverId, readOwnerAccountCredentials: async () => credentials,
      isApprovalExecutionOriginCurrent: unmounted('Discussion approval'),
      session: { sessionId, getActiveTurnAdmissionWitness: () => turn.read(),
        postAgentDiscussionMessage: async publication => DiscussionAgentPublisherResponseV1Schema.parse(await socket.timeout(10_000)
          .emitWithAck(DISCUSSION_AGENT_POST_EVENT_V1, DiscussionAgentPublisherPublicationV1Schema.parse({ ...publication, v: 1, sessionId }))) } })));
  const readAccountSettingsSnapshot = () => {
    const snapshot = bootstrap?.savedSecretOperationContext.readSnapshot();
    if (!snapshot) throw new Error('Missing guest Settings');
    return snapshot;
  };
  const requesterRuntime = bootstrap ? { bootstrap, readAccountSettingsSnapshot, isCurrent: bootstrap.isCurrent } : null;
  const isSessionCallerCurrent = async () => true;
  const resolveCurrentMachineExecutionOriginContext = async () => ({ machineId: home.machineId, serverIdentityId: home.serverId });
  const relayDiscussionAgentPublication: Parameters<typeof createDaemonExternalActionExecution>[0]['relayDiscussionAgentPublication'] =
    async (sessionCredentials, _serverHttpBaseUrl, request, signal) => DiscussionAgentPublisherResponseV1Schema.parse(
      await callSessionRpc({ token: sessionCredentials.token, sessionId, method: `${sessionId}:${SESSION_RPC_METHODS.DISCUSSION_AGENT_POST_V1}`,
        request, timeoutMs: null, mode: 'plain', ...(signal ? { signal } : {}) }));
  // The Session's process reported its folder and Agent to the computer it runs on.
  const reported = createTestMetadata({ machineId: home.machineId, path: home.baseDir, homeDir: home.baseDir, permissionMode: 'default' });
  const readHostedSessionMetadata = (id: string) => id === sessionId ? reported : undefined;
  // With Full access the computer's own handlers answer, and a command really runs.
  const withSessionAccountContext = retainWorkspace && bootstrap ? await retainGuestWorkspace(fixture, bootstrap, sessionId) : undefined;
  const installed = guest?.level === 'admin' ? openInstalledMachine(fixture, withSessionAccountContext) : null;
  const machine = installed?.machine ?? null;
  const createExecutor = createDaemonExternalActionExecution({
    readHostedSessionMetadata,
    params: { machineId: home.machineId, serverId, serverBaseUrl: home.baseUrl, credentials: fixture.ownerCredentials,
      getApiMachineForSessions: () => machine, resolveServerFeaturesSnapshot: () => features, resolveCurrentMachineExecutionOriginContext },
    requiresPortableSessionSpawnServerIdentity: () => false,
    requesterAccountOperationContext: createRequesterAccountOperationContext({ machineId: home.machineId, custodianAccountId: home.accountId,
      installationIdentity: readInstallationIdentityIfExistsSync() }),
    acquireDaemonPluginRuntimeRegistryLease: () => pluginReloadController.acquireRuntimeRegistry(),
    shutdownCancellationDomains: createDaemonShutdownCancellationDomains(), isSessionCallerCurrent,
    externalActionApprovalExecutionOriginCurrentness: createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
      credentials: fixture.ownerCredentials, serverId, serverApiUrl: home.baseUrl, machineId: home.machineId, isSessionCallerCurrent }),
    externalActionIngressOwner: { currentServerId: home.serverId, resolveTarget: unmounted('request target'), executor: unmounted('request executor'),
      prepareRequesterAccountContext: request => fixture.requestRoad.current?.prepareRequesterAccountContext?.(request) ?? Promise.resolve(null) }, externalActionContributedApprovalReplay: null,
    observeContributedPluginExecution: machine ? request => machine.observePluginActionExecution(request) : unmounted('plugin execution'),
    relayDiscussionAgentPublication,
    externalActionInstallationIdentity: readInstallationIdentityIfExistsSync(),
    ownerRemainder: unmounted('process remainder'), isRuntimePublicationQuiescing: () => false, pluginRuntimeController: pluginReloadController,
    connectedAccountRequestAuthRegistry: unmounted('connected accounts'), requireConnectedAccountRequestAuthHttpPort: unmounted('connected account port'),
    localServicesActionFeatureGate: unmounted('local services gate'), localServicesRuntimeActionRoutes: unmounted('local services routes'),
    localServicesRuntime: unmounted('local services'), externalActionContributedInvoker: createDaemonExternalActionContributedInvoker(), externalActionContributedDefinitionLister: createDaemonExternalActionContributedDefinitionLister(),
    externalActionTranscriptFollowLeaseRegistry: null,
  });
  const executed: string[] = [];
  const issued: Awaited<ReturnType<ReturnType<typeof createDaemonSessionAccountActionAuthorizationPreparer>>>[] = [];
  const prepareAuthorization = createDaemonSessionAccountActionAuthorizationPreparer({
    credentials, requesterRuntime, serverId, serverHttpBaseUrl: home.baseUrl, machineId: home.machineId, externalActionAccountId: home.accountId,
    resolveCurrentMachineExecutionOriginContext, resolveServerFeaturesSnapshot: () => features, isSessionCallerCurrent, isRuntimeCurrent: () => true,
    readTrackedSessionAttribution: () => undefined,
  });
  const execute = createDaemonSessionAccountActionExecutor({
    token: credentials.token, credentials, requesterRuntime, serverId, serverHttpBaseUrl: home.baseUrl, machineId: home.machineId,
    readAccountEncryptionMode: async () => guest?.encryptionMode ?? 'plain', anotherAccountSession: guest !== undefined,
    ...(guest?.encryptionMode === 'e2ee' ? { startLimits: { approvalProfileId: null, approvalProfileTeamOrGroupDerived: null } } : {}),
    readHostedSessionMetadata,
    resolveServerFeaturesSnapshot: () => features,
    postAgentDiscussionMessage: (request, witness, options) => relayDiscussionAgentPublication(credentials, home.baseUrl, { request, witness }, options?.signal),
    prepareExternalActionAuthorization: async request => {
      const prepared = await prepareAuthorization(request);
      issued.push(prepared);
      return prepared;
    },
    createExecutor: (workDepth, isCallerCurrent, postAgentDiscussionMessage, knownExecutionPlacement) => {
      const executor = createExecutor(credentials, workDepth, isCallerCurrent, undefined, requesterRuntime, undefined, undefined,
        postAgentDiscussionMessage, knownExecutionPlacement);
      return { ...executor, execute: (actionId, input, context) => { executed.push(actionId); return executor.execute(actionId, input, context); } };
    },
  });
  const run = (actionId: ActionId, input: unknown, executionRun?: Readonly<{ runId: string; occurrenceId: string }>, inSessionId = sessionId, askedBy?: string) => runWithServerHttpBaseUrl(home.baseUrl, () => execute({
    kind: 'action.execute', actionId, input: StrictJsonValueSchema.parse(input), requestId: randomUUID(), surface: 'agent',
    ...(executionRun ? { executionRun } : {}),
    witness: projectAgentRuntimeDaemonServiceTurnWitnessV1({ turnId: randomUUID(), inputId: randomUUID(), userMessageSeq: 1, userMessageSeqs: [1],
      callerPermissionMode: 'default', agentStartCaller: { kind: 'session', sessionId: inSessionId, starterDepth: 0, turnDepth: 0 },
      ...(askedBy ? { actionRequestAttributionV1: { requestRef: 'asked', requester: { serverId: home.serverId, accountId: askedBy },
        persona: { serverId: home.serverId, sessionId: inSessionId }, origin: null } } : {}) }),
  }, { sessionId: inSessionId, isCurrent: async () => true }));
  return { run, execute, sessionId, executed, createExecutor, socket, turn, issued, bootstrap, installed };
}

type Policy = Readonly<Partial<Record<ActionId, Readonly<{ disabledSurfaces?: readonly string[]; approvalRequiredSurfaces?: readonly string[] }>>>>;
type Waived = Readonly<Partial<Record<ActionId, readonly string[]>>>;
/** Stop and Archive are off for an Agent until the person allows them. */
const allowForAgent = (accountId: string, actions: Policy, approvalWaivedSurfaces: Waived = {}) =>
  db.account.update({ where: { id: accountId }, data: { settingsVersion: 1, settings: JSON.stringify({ actionsSettingsV1: {
    v: 1, defaultsMigration: ACTIONS_SETTINGS_DEFAULTS_MIGRATION_V1, actions, approvalWaivedSurfaces } }) } });

async function retainGuestWorkspace({ home, serverId, ownerCredentials, cleanups }: Home,
  bootstrap: AdmittedRequesterSessionBootstrap, sessionId: string): Promise<RequesterSessionAccountContextCustody['withSessionAccountContext']> {
  const trackedSessions: TrackedSessionMap = new Map();
  const registry = new ConnectedServiceRuntimeRegistry();
  const materialized = join(home.baseDir, 'materialized');
  const processEnv = { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' };
  let requester: Awaited<ReturnType<typeof createRequesterSessionRuntimeContext>> = null;
  const host = await createRequesterSessionControlRuntimeFixture({ happyHomeDir: configuration.happyHomeDir,
    activeServerDir: configuration.activeServerDir, serverId, serverHttpBaseUrl: home.baseUrl,
    machineId: home.machineId, custodianAccountId: home.accountId, credentials: ownerCredentials,
    connectedServicesMaterializationBaseDir: materialized, registry, trackedSessions,
    getRequester: () => requester, resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', processEnv });
  cleanups.push(() => host.dispose());
  requester = await createRequesterSessionRuntimeContext({ bootstrap, bootstrapOwnership: 'borrowed',
    providerAccountUsageStore: createProviderAccountUsageStore(), activeServerDir: configuration.activeServerDir,
    connectedServicesMaterializationBaseDir: materialized, resolveQualifiedConnectedAccountV4Support: () => 'indeterminate',
    coordinatorInput: { machineId: home.machineId, machineIdProvider: () => home.machineId, runtimeId: 'guest-workspace',
      happyHomeDir: configuration.happyHomeDir, logger: { debug() {}, info() {}, warn() {} }, processEnv,
      trackedSessionsByKey: trackedSessions, connectedServiceRuntimeRegistry: registry,
      connectedServiceAuthGroupPreTurnSwitchCoordinator: host.runtime.connectedServiceAuthGroupPreTurnSwitchCoordinator } });
  if (!requester) throw new Error('Missing retained guest runtime');
  cleanups.push(() => requester?.dispose());
  const trackingKey = legacyPidSessionTrackingKey(process.pid);
  trackedSessions.set(trackingKey, { trackingKey, pid: process.pid, happySessionId: sessionId, startedBy: 'daemon',
    requesterWorkAttributionV1: bootstrap.attribution, requesterSessionRuntimeContext: requester });
  await writeSessionMarker({ trackingKey, pid: process.pid, processStartTimeMs: 1, happySessionId: sessionId,
    respawn: { version: 1, directory: home.baseDir }, requesterWorkAttributionV1: bootstrap.attribution });
  return host.runtime.withSessionAccountContext;
}

/** A guest's Session on the owner's computer, the guest's Session on their own, and a Session the owner didn't share. */
async function openGuestJourney(encryptionMode: 'plain' | 'e2ee', policy?: Policy, level?: 'view' | 'admin',
  running?: Parameters<typeof openSessionActions>[2], retainWorkspace = false) {
  const fixture = await openHome();
  const guest = await addGuest(fixture, encryptionMode, level);
  if (policy) await allowForAgent(guest.accountId, policy);
  const { home } = fixture;
  const ownId = await createSession(home, { accountId: guest.accountId, machineId: guest.machineId, active: true });
  const received: string[] = [];
  await runSession(fixture, { token: guest.credentials.token, sessionId: ownId, machineId: guest.machineId }, received);
  const unsharedId = await createSession(home, { accountId: home.accountId, machineId: home.machineId, active: true });
  const unsharedReceived: string[] = [];
  await runSession(fixture, { token: home.daemonToken, sessionId: unsharedId, machineId: home.machineId }, unsharedReceived);
  return { fixture, guest, ownId, unsharedId, received, unsharedReceived, ...await openSessionActions(fixture, guest, running, retainWorkspace) };
}
/** The owner didn't ask for a separate system user per person. */
const keepsNobodyApart = () => readAgentIsolationSnapshot({ metadata: { status: 'ready', metadata: { host: 'owner computer', platform: 'linux', happyCliVersion: 'test', homeDir: '/', happyHomeDir: '/' }, metadataVersion: 1 },
  daemonState: null, runtimeId: undefined, platform: 'linux' });

/** The encrypted guest's own device. It holds their keys, which the owner's computer never does. */
async function openGuestDevice(fixture: Home, guest: Awaited<ReturnType<typeof addGuest>>, createExecutor: Awaited<ReturnType<typeof openSessionActions>>['createExecutor'],
  bootstrap?: Awaited<ReturnType<typeof openSessionActions>>['bootstrap'],
  configureRpc?: Parameters<typeof createS0DeploymentDaemonIngress>[0]['configureRpc']) {
  const { home, serverId, features } = fixture;
  const daemon = await createS0DeploymentDaemonIngress({ home, isSessionCallerCurrent: async () => true, operationProtocolCapabilities: computerRuns,
    ...(configureRpc ? { configureRpc, readAgentIsolation: keepsNobodyApart } : {}),
    resolveRequesterSessionBootstrap: async id => bootstrap && id === bootstrap.getBoundSessionId() ? { ...bootstrap, release: async () => {} } : null,
    createExternalActionExecutor: ({ credentials, requester }) =>
      createExecutor(credentials, undefined, undefined, undefined, undefined, undefined, requester) });
  fixture.cleanups.push(() => daemon.close());
  fixture.requestRoad.current = daemon.externalActionIngressOwner;
  const device: StoredCredentials = guest.secret ? { ...guest.credentials, encryption: { type: 'legacy', secret: guest.secret } } : guest.credentials;
  const headers = { Authorization: `Bearer ${device.token}`, 'Content-Type': 'application/json', ...buildCurrentAccountStoredContentCompatibilityHttpHeaders() };
  const saveActions = async (actions: Readonly<Partial<Record<ActionId, Readonly<{ disabledSurfaces?: readonly ['agent']; approvalRequiredSurfaces?: readonly ['agent'] }>>>>,
    approvalWaivedSurfaces: Waived = {}) => {
    const { version, writePolicy } = await runWithServerHttpBaseUrl(home.baseUrl, () => readAccountSettingsV2Raw({ credentials: device }));
    const saved = await axios.post(`${home.baseUrl}/v2/account/settings`, { expectedVersion: version, content: sealAccountSettingsV2RawContent({
      writePolicy, credentials: device, envelopeKind: 'encrypted', randomBytes,
      raw: { actionsSettingsV1: { v: 1, defaultsMigration: ACTIONS_SETTINGS_DEFAULTS_MIGRATION_V1, actions, approvalWaivedSurfaces } } }) }, { headers });
    expect(AccountSettingsV2UpdateResponseSchema.parse(saved.data)).toMatchObject({ success: true });
  };
  const sendAnyRequest = () => runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({ credentials: device,
    externalActionClient: true, serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId, readCredentials: async () => device,
    resolveServerFeaturesSnapshot: () => features }).execute('agents.models.list', { agentId: 'codex', machineId: home.machineId }, { surface: 'cli', authority: 'present_user',
    serverId, serverIdentityId: home.serverId, runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' }, actionRequestId: randomUUID(),
    externalActionTarget: { kind: 'machine', machineId: home.machineId } }));
  return { saveActions, sendAnyRequest, ingress: daemon.externalActionIngressOwner, credentials: device, close: () => daemon.close() };
}

const readRow = (id: string) => db.session.findUniqueOrThrow({ where: { id } });

it.each(['plain', 'e2ee'] as const)("reads the %s guest's own Sessions and computers from the owner's computer", async encryptionMode => {
  const { fixture, guest, ownId, unsharedId, run } = await openGuestJourney(encryptionMode);
  const { home } = fixture;
  const ownersOther = await db.machine.create({ data: { id: randomUUID(), accountId: home.accountId, installationId: randomUUID(),
    metadata: encodePlainMachineStoredContent({ host: 'another computer of the owner' }),
    dataEncryptionKey: new Uint8Array(decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)) } });

  expect(await run('session.status.get', { sessionId: ownId })).toMatchObject({ ok: true, result: { session: { id: ownId, machineId: guest.machineId } } });
  expect(await run('session.activity.get', { sessionId: ownId })).toMatchObject({ ok: true, result: { sessionId: ownId, active: true } });
  expect(await run('session.wait.idle', { sessionId: ownId, timeoutSeconds: 1 })).toMatchObject({ ok: true, result: { sessionId: ownId, idle: true } });
  for (const actionId of ['session.status.get', 'session.activity.get', 'session.work_state.get', 'session.wait.idle'] as const) {
    expect(await run(actionId, { sessionId: unsharedId }), actionId).toMatchObject({ ok: false, errorCode: 'session_not_found' });
  }

  for (const actionId of ['session.transcript.get', 'session.events.get', 'session.history.get', 'session.messages.recent.get'] as const) {
    // The Session's own Agent, and the Agent of a background Run in it.
    for (const executionRun of [undefined, { runId: randomUUID(), occurrenceId: randomUUID() }]) {
      const read = await run(actionId, { sessionId: ownId }, executionRun);
      expect(read, `${actionId} ${JSON.stringify(read)}`).toMatchObject({ ok: true });
      expect(await run(actionId, { sessionId: unsharedId }, executionRun), actionId).toMatchObject({ ok: false, errorCode: 'session_not_found' });
    }
  }

  const machines = await run('machines.list', {});
  expect(machines).toMatchObject({ ok: true, result: { items: expect.arrayContaining([expect.objectContaining({ id: guest.machineId })]) } });
  expect(JSON.stringify(machines)).not.toContain(ownersOther.id);
  expect(fixture.signatures).toEqual([]);
}, 180_000);

it("lists an encrypted guest's own Sessions to their Agent although the owner's computer can't open their Settings", async () => {
  const { guest, ownId, unsharedId, sessionId, run } = await openGuestJourney('e2ee');
  const listed = await run('session.list', { limit: 10 });
  expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, result: { sessions: expect.arrayContaining([
    expect.objectContaining({ id: ownId, machineId: guest.machineId }), expect.objectContaining({ id: sessionId })]) } });
  expect(JSON.stringify(listed)).not.toContain(unsharedId);
}, 180_000);

it.each(['plain', 'e2ee'] as const)("tells a %s guest's Agent which Agents it can start in its Session", async encryptionMode => {
  const { fixture, run } = await openGuestJourney(encryptionMode, undefined, 'admin');
  const listed = await run('agents.backends.list', { includeDisabled: false });
  expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, result: { items: expect.arrayContaining([
    expect.objectContaining({ enabled: true, identity: expect.any(Object) })]) } });
  expect(fixture.signatures).toEqual([]);
}, 180_000);

it.each(['plain', 'e2ee'] as const)("never changes by itself who may open the %s guest's Sessions or computers", async encryptionMode => {
  const grants = ['session.access.grant.set', 'machines.access.grant.set'] as const;
  const { fixture, guest, ownId, run } = await openGuestJourney(encryptionMode, Object.fromEntries(grants.map(id => [id, {}])));
  const { home } = fixture;
  const owner = { kind: 'account', accountId: home.accountId };
  const readAccess = async () => JSON.stringify([await db.sessionGrant.findMany({ where: { sessionId: ownId } }),
    await db.machineGrant.findMany({ where: { machineId: guest.machineId } })]);
  const before = await readAccess();
  // A plain guest is asked. For an encrypted guest this computer can't even write the question.
  for (const [actionId, input] of [
    ['session.access.grant.set', { sessionId: ownId, subject: owner, accessLevel: 'view', canApprovePermissions: false }],
    ['machines.access.grant.set', { serverId: home.serverId, machineId: guest.machineId, principal: owner, level: 'view', accessClass: 'full' }],
  ] as const) {
    const settled = await run(actionId, input).catch((error: unknown) => ({ ok: false, error: String(error) }));
    expect.soft(settled, `${actionId} ${JSON.stringify(settled)}`).toMatchObject(encryptionMode === 'plain'
      ? { ok: true, result: { kind: 'approval_request_created' } } : { ok: false });
  }
  expect(await readAccess()).toBe(before);
}, 180_000);

it("reads the guest's own Account from the owner's computer, and what the owner's computer answers needs Manage there", async () => {
  const { fixture, guest, unsharedId, run } = await openGuestJourney('plain');
  const { home } = fixture;
  for (const [actionId, input, result] of [
    ['machines.vitals.summaries.list', {}, expect.arrayContaining([expect.objectContaining({ machineId: guest.machineId })])],
    ['machines.detail', { serverId: home.serverId, machineId: guest.machineId }, { machineId: guest.machineId }],
    ['machines.presence.read', { serverId: home.serverId, machineId: guest.machineId }, { kind: 'present', machineId: guest.machineId }],
    ['settings.get', { anchor: 'usage.modelPrices' }, { value: expect.anything() }],
  ] as const) {
    const read = await run(actionId, input);
    expect(read, `${actionId} ${JSON.stringify(read)}`).toMatchObject({ ok: true, result });
  }
  // Somebody else's Account and Session stay closed.
  expect(await run('widgets.item.list', { surface: { serverId: home.serverId, accountId: home.accountId, owner: { kind: 'home' } } })).toMatchObject({ ok: false, errorCode: 'account_target_mismatch' });
  expect(await run('session.capabilities.get', { sessionId: unsharedId })).toMatchObject({ ok: false });
  expect(fixture.signatures).toEqual([]);

  const managed = await run('machines.provisioners.list', { homeId: home.serverId });
  expect(managed, JSON.stringify(managed)).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', details: { reason: 'machine_manage_required' } });
  expect(fixture.signatures).toHaveLength(1);
}, 180_000);

const text = (value: string) => ({ v: 1, parts: [{ t: 'text', text: value }] });
/** The computer's owner starts a Discussion, with one of their Sessions in it when named. */
async function startDiscussion({ home, serverId, features }: Home, sessionId?: string) {
  const person: StoredCredentials = { token: home.token, encryption: null, credentialProvenance: 'stored_session' };
  const created = await runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({ credentials: person, serverId,
    serverApiUrl: home.baseUrl, serverIdentityId: home.serverId, readCredentials: async () => person, resolveServerFeaturesSnapshot: () => features,
  }).execute('discussion.create', { creationLocalId: randomUUID(), title: 'Results', ...(sessionId ? { participants: [{ kind: 'session', sessionId }] } : {}),
    firstMessage: { localId: randomUUID(), content: text('Tell us when it is done.') } }, { surface: 'ui', authority: 'present_user', serverId,
    runtimeAccountId: home.accountId, actionCaller: { kind: 'host' }, bypassApprovals: true }));
  expect(created, JSON.stringify(created)).toMatchObject({ ok: true });
  return (await db.discussion.findFirstOrThrow({ where: { ownerAccountId: home.accountId }, select: { id: true } })).id;
}

type Begins = 'the Agent goes on by itself' | 'somebody types in its terminal';
/** The Agent running in one Session: its native host, its turns in Home and its road to the daemon are the real ones. */
async function runAgent(fixture: Home, { sessionId, execute, socket, turn }: Awaited<ReturnType<typeof openSessionActions>>, accountId: string) {
  const { home } = fixture;
  const computer = await connectComputer(fixture, { token: home.daemonToken, machineId: home.machineId, accountId: home.accountId,
    installationId: home.installationId, installation: home.keys });
  await publishMachineOperationProtocolCapabilitiesOnSocket({ socket: computer, machineId: home.machineId, capabilities: computerRuns });
  fixture.cleanups.push(installDaemonMachineAdmissionTransport({ serverId: fixture.serverId, transport: (request, options) =>
    enqueueSessionPendingByMachineOnSocket({ socket: computer, machineId: home.machineId, readInstallation: readInstallationIdentityIfExistsSync, request,
      ...(options ? { options } : {}) }) }));
  const daemon = await createSessionDaemonAuthorityFixture({ sessionId, controlRoute: { ownAccountId: accountId },
    execute: operation => runWithServerHttpBaseUrl(home.baseUrl, () => execute(operation, { sessionId, isCurrent: async () => true })) });
  fixture.cleanups.push(() => daemon.close());
  const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
  let sequence = 0;
  const emit = (event: Record<string, unknown>) => {
    for (const listener of listeners) listener({ sessionId, emittedAtMs: 1, sequence: ++sequence, ...event } as AgentSessionRuntimeEvent);
  };
  // The Agent's process is the external boundary.
  const provider: AgentSessionRuntime = {
    runtimeCapabilities: { providerContinuations: { supported: true } },
    async send(request) {
      emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
      emit({ kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
      emit({ kind: 'tool-call', turnId: 'asked', toolCallId: 'call', toolName: 'Bash', input: {} });
      emit({ kind: 'provider-continuation-registered', continuationId: 'work', parentTurnId: 'asked', parentToolCallId: 'call' });
      emit({ kind: 'turn-complete', turnId: 'asked' });
      return { status: 'admitted' };
    },
    watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
    dispose() {},
  };
  const lifetime = new AbortController();
  const dispatch = (operation: Parameters<typeof execute>[0] | Record<string, unknown>, admitsTurn?: true) =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({ authority: daemon.authority, ...(admitsTurn ? { admitsTurn } : {}),
      createRequest: token => ({ v: 1, context: { token, sessionId }, operation } as never) });
  const native = createNativeAgentSessionOperations(provider, sessionId, undefined, undefined, undefined, undefined, undefined, {
    context: { signal: lifetime.signal } as AgentSessionRuntimeContext,
    cwd: '/tmp', connectedAccounts: [], capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
    cancellation: { declared: false }, configuration: { declared: false }, compaction: { capability: null },
  }, undefined, [], undefined, undefined, async witness => {
    const admitted = await dispatch({ kind: 'turn.admission.authorize', requestId: witness.inputId, witness: projectAgentRuntimeDaemonServiceTurnWitnessV1(witness) }, true);
    if (!admitted.ok) throw new Error(admitted.error.code);
    return { status: 'admitted' };
  });
  fixture.cleanups.push(async () => { lifetime.abort(); await native.resetOrDisposeRuntime(); });
  const turnRequester = createTurnRequester({ sessionId, ownAccountId: accountId, createdHere: true, readLastTypedSender: async () => null, didOthersWrite: async () => false,
    getServerIdentityId: () => home.serverId });
  native.setSelfStartedTurnLimit!(turnRequester.limit, turnId => ({ ...turnRequester.typedInTerminal(turnId),
    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
    agentStartCaller: { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 } }));
  const unsubscribe = native.subscribeRuntimeEvents(() => {});
  fixture.cleanups.push(unsubscribe);
  const readWitness = () => projectAgentRuntimeDaemonServiceTurnWitnessV1({ ...native.readActiveTurnAdmissionWitness!()!, callerPermissionMode: 'yolo' });
  turn.read = () => native.readActiveTurnAdmissionWitness?.() ? readWitness() : null;
  const publishTurn = async (turnId: string, facts: Parameters<typeof stampTurnFacts>[0]) => expect(await socket.timeout(10_000).emitWithAck('session-turn-mutation',
    SessionTurnMutationV1Schema.parse({ v: 1, sessionId, mutationId: randomUUID(), turnId, action: 'begin', agentId: 'claude', observedAt: Date.now(), ...stampTurnFacts(facts) })))
    .not.toMatchObject({ result: expect.stringMatching(/^(error|forbidden|not-found)$/) });
  const ask = async () => {
    await publishTurn('asked', { sessionWorkDepth: 0 });
    await native.sendTurnPrompt('asked', { localId: 'asked', turnId: 'asked', userMessageSeq: 1, userMessageSeqs: [1],
      agentStartCaller: { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 },
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
      actionRequestAttributionV1: { requestRef: 'asked', requester: { serverId: home.serverId, accountId: accountId }, persona: { serverId: home.serverId, sessionId }, origin: null } });
  };
  const begin = async (begins: Begins) => {
    await publishTurn('by-itself', { sessionWorkDepth: 0, hostContextOnly: true });
    if (begins === 'the Agent goes on by itself') emit({ kind: 'turn-start', turnId: 'by-itself', startedBy: 'provider', causedByTurnId: 'asked', continuationId: 'work' });
    else {
      emit({ kind: 'turn-start', turnId: 'by-itself', startedBy: 'provider' });
      emit({ kind: 'turn-progress', turnId: 'by-itself', typedInTerminal: true });
    }
    expect(readWitness().turnId).toBe('by-itself');
  };
  const act = async (actionId: ActionId, input: unknown) => {
    const response = await dispatch({ kind: 'action.execute', actionId, input: StrictJsonValueSchema.parse(input), requestId: randomUUID(), surface: 'agent', witness: readWitness() });
    if (!response.ok || response.result.kind !== 'action.execution') throw new Error(JSON.stringify(response));
    return response.result.outcome;
  };
  return { ask, begin, act };
}

it.each<Begins>(['the Agent goes on by itself', 'somebody types in its terminal'])("acts as the guest, not as the computer's owner, when in the guest's Session %s", async begins => {
  const journey = await openGuestJourney('plain', { 'discussion.post': {}, 'session.message.send': {} });
  const { fixture, guest, unsharedId } = journey;
  const { home } = fixture;
  const settings = (accountId: string) => db.account.findUniqueOrThrow({ where: { id: accountId }, select: { settings: true, settingsVersion: true } });
  const ownersSettings = await settings(home.accountId);
  const agent = await runAgent(fixture, journey, guest.accountId);
  await agent.ask();
  await agent.begin(begins);
  const { act } = agent;
  const read = await act('settings.get', { anchor: 'usage.modelPrices' });
  expect(read, JSON.stringify(read)).toMatchObject({ ok: true });
  const changed = await act('settings.set', { anchor: 'usage.coachPreferences', value: { v: 1, disabledChecks: [], modelSuggestion: 'off' } });
  expect(JSON.stringify(changed)).not.toContain('Ask the Session owner to send this request');
  expect(await settings(home.accountId)).toEqual(ownersSettings);
  expect(await act('widgets.item.list', { surface: { serverId: home.serverId, accountId: home.accountId, owner: { kind: 'home' } } }))
    .toMatchObject({ ok: false, errorCode: 'account_target_mismatch' });
  expect(await act('session.status.get', { sessionId: unsharedId })).toMatchObject({ ok: false, errorCode: 'session_not_found' });
  const ownersDiscussion = await startDiscussion(fixture);
  expect(await act('discussion.post', { discussionId: ownersDiscussion, localId: randomUUID(), content: text('It is done.') })).toMatchObject({ ok: false });
  expect(await db.discussionMessage.count({ where: { discussionId: ownersDiscussion } })).toBe(1);
  expect(await act('session.message.send', { sessionId: unsharedId, localId: 'told', message: 'It is done.', reply: 'none' })).toMatchObject({ ok: false });
  expect(await db.sessionPendingMessage.count({ where: { sessionId: unsharedId } })).toBe(0);
}, 180_000);

it.each<Begins>(['the Agent goes on by itself', 'somebody types in its terminal'])("posts in a Discussion and messages another Session in the owner's own Session when %s", async begins => {
  const fixture = await openHome();
  const { home } = fixture;
  await allowForAgent(home.accountId, { 'discussion.post': {}, 'session.message.send': {} }, { 'discussion.post': ['agent'] });
  const session = await openSessionActions(fixture);
  const otherId = await createSession(home, { accountId: home.accountId, machineId: home.machineId, active: true });
  await runSession(fixture, { token: home.daemonToken, sessionId: otherId, machineId: home.machineId });
  const discussionId = await startDiscussion(fixture, session.sessionId);

  const agent = await runAgent(fixture, session, home.accountId);
  // Text typed in the terminal needs no earlier message from the App.
  if (begins === 'the Agent goes on by itself') await agent.ask();
  await agent.begin(begins);
  const posted = await agent.act('discussion.post', { discussionId, localId: randomUUID(), content: text('It is done.') });
  const sent = await agent.act('session.message.send', { sessionId: otherId, localId: 'told', message: 'It is done.', reply: 'none' });
  expect({ posted, sent }, JSON.stringify({ posted, sent })).toMatchObject({ posted: { ok: true }, sent: { ok: true, result: { status: 'accepted' } } });
  expect(await db.discussionMessage.count({ where: { discussionId } })).toBe(2);
  expect(await db.sessionPendingMessage.count({ where: { sessionId: otherId, localId: 'told' } })
    + await db.sessionMessage.count({ where: { sessionId: otherId, localId: 'told' } })).toBe(1);
}, 180_000);

/** A Session a person's own device started here: the Home signed its start, and the device sealed its key to this computer. */
async function startSessionHere({ home, serverId, cleanups }: Home, guest: Awaited<ReturnType<typeof addGuest>>, active: boolean, pid = 12_372,
  existing?: Readonly<{ sessionId: string; key: Uint8Array; project?: StartProjectV1 }>) {
  if (!guest.keys || !guest.secret) throw new Error('Missing guest keys');
  const requestId = randomUUID();
  const target = { kind: 'machine' as const, machineId: home.machineId };
  const { tokenEpoch } = await db.account.findUniqueOrThrow({ where: { id: guest.accountId }, select: { tokenEpoch: true } });
  const input = SessionSpawnNewMachineActionInputV2Schema.parse({ creationKey: requestId, directory: { kind: 'path', path: home.baseDir },
    executionTarget: { serverId: home.serverId, machineId: home.machineId }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
    configuration: { mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1, selectionSource: 'inherited' },
      permissionIntent: { value: null, updatedAtMs: 1 }, options: {} } });
  const envelope = sealExternalActionRequestV2({ input, sessionSpawnAdmission: projectApiTokenSessionSpawnAdmissionV1(admitSessionSpawnNewTargetedAuthoringInputV2(input)),
    material: { type: 'dataKey', machineKey: nacl.randomBytes(32) }, writePolicy: 'invocation', randomBytes: nacl.randomBytes,
    projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding: { serverIdentityId: home.serverId, accountId: guest.accountId,
      authentication: { kind: 'account', tokenEpoch }, actionId: 'session.spawn_new', requestId, target } });
  const minted = await axios.post(
    `${home.baseUrl}${bindExternalActionExecutionAuthorizationHttpPathV1('session.spawn_new')}`, { v: 1, machineId: home.machineId, envelope,
    restrictedSpawnBeforeActionSelection: [] },
    { headers: { Authorization: `Bearer ${guest.credentials.token}` }, validateStatus: () => true });
  expect(minted.status, JSON.stringify(minted.data)).toBe(200);
  const { v, token, binding } = ExternalActionExecutionAuthorizationV1Schema.parse(minted.data);
  expect(binding).toMatchObject({ accountId: guest.accountId, custodianAccountId: home.accountId, restrictedTarget: true });
  const key = existing?.key ?? randomBytes(32);
  const sessionId = existing?.sessionId ?? await createSession(home, { accountId: guest.accountId, machineId: home.machineId, active, recipientPublicKey: guest.keys.publicKey,
    ownerSecret: guest.secret, key });
  await db.session.update({ where: { id: sessionId }, data: { ...readRestrictedSpawnSessionIdentityV1(binding), runtimeMachineTarget: {
    homeId: home.serverId, accountId: guest.accountId, sessionId, machineId: home.machineId, installationId: home.installationId } } });
  // The Home has confirmed this computer's registration.
  await ensureLocalMachineId({ accountId: home.accountId, initialMachineId: home.machineId });
  await updateMachineRegistration(current => ({ ...current, confirmedByServer: true }));
  const installation = readInstallationIdentityIfExistsSync()!;
  const machineEnvelope = await sealAdmittedMachineInstallationDataKeyEnvelopeV1({ dataKey: key, scope: { purpose: 'session', sessionId }, randomBytes: nacl.randomBytes,
    installation: { homeId: home.serverId, accountId: home.accountId, machineId: home.machineId, installationId: home.installationId,
      installationXWingPk: await readInstallationXWingPublicKey(installation) } });
  await db.accessKey.updateMany({ where: { sessionId }, data: { machineEnvelope: machineEnvelope! } });
  if (existing?.project) {
    const grant = await sealMachineSessionSecretGrantV1({
      issuer: { homeId: home.serverId, accountId: guest.accountId }, sessionCipher: createSessionDataKeyCipher(key),
      subject: { v: 1, kind: 'session', sessionId, machineId: home.machineId, installationId: home.installationId, credential: { kind: 'startProject' } },
      installationXWingPublicKey: decodeBase64(await readInstallationXWingPublicKey(installation), 'base64url'),
      content: { kind: 'startProject', project: existing.project }, randomBytes,
    });
    const published = await axios.post(`${home.baseUrl}/v1/sessions/${sessionId}/machine-secret-grants`, {
      operation: 'set', sessionId, machineId: home.machineId, installationId: home.installationId, grants: [grant],
    }, { headers: { Authorization: `Bearer ${guest.credentials.token}`, [RESTRICTED_SPAWN_PUBLICATION_PROOF_HEADER]: token },
      validateStatus: () => true });
    expect(published.status).toBe(200);
    expect(published.data).toMatchObject({ ok: true });
  }
  const keepRunner = (pid: number) => writeSessionMarker({ trackingKey: legacyPidSessionTrackingKey(pid), pid, processStartTimeMs: 1, happySessionId: sessionId,
    respawn: { version: 1, directory: home.baseDir }, scopedSessionRequester: { homeServerIdentityId: home.serverId, start: { v, token, binding },
      attribution: { serverId: home.serverId, accountId: guest.accountId, machineId: home.machineId, installationId: home.installationId },
      sessionKeyDigest: digestScopedSessionKey(sessionId, key), ...(existing?.project ? { startValues: { project: true } } : {}) } });
  await keepRunner(pid);
  if (active && !existing) await runSession({ home, serverId, cleanups } as Home, { token: guest.credentials.token, sessionId, machineId: home.machineId, key });
  return { sessionId, key, keepRunner };
}

it.each(['running', 'stopped by itself', 'stopped by its person'] as const)("lets an encrypted guest's Agent message their other Session on this computer (%s), and nobody else's", async state => {
  const journey = await openGuestJourney('e2ee');
  const { fixture, guest, ownId, unsharedId, createExecutor } = journey;
  const other = await startSessionHere(fixture, guest, state === 'running');
  // Another guest's Session, which this computer holds just as well.
  const somebodyElses = await startSessionHere(fixture, await addGuest(fixture, 'e2ee'), state === 'running', 12_373);
  if (state === 'stopped by its person') await keepScopedSessionStoppedByPerson(other.sessionId);
  const device = await openGuestDevice(fixture, guest, createExecutor);
  await device.saveActions({ 'session.message.send': {} });
  await device.sendAnyRequest();
  await device.close();
  const agent = await runAgent(fixture, journey, guest.accountId);
  await agent.ask();
  await agent.begin('the Agent goes on by itself');
  const send = (sessionId: string, localId: string) => agent.act('session.message.send', { sessionId, localId, message: 'It is done.', reply: 'none' });

  const sent = await send(other.sessionId, 'told');
  expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true, result: { status: 'accepted' } });
  // A message nobody reads yet is never only "accepted".
  expect(JSON.stringify(sent).includes('Its person stopped this Session'), JSON.stringify(sent)).toBe(state === 'stopped by its person');
  // The Home asks this computer for the start only when the person left the Session to end by itself.
  const startedFor: Array<string | undefined> = [];
  const start = () => reopenWaitingScopedSessions({ token: fixture.ownerCredentials.token, serverId: fixture.serverId, machineId: fixture.home.machineId,
    serverHttpBaseUrl: fixture.home.baseUrl, spawnSession: async options => {
      startedFor.push(options.scopedSessionReopen?.waitingMessageId); return { type: 'success', sessionId: other.sessionId }; } });
  await start();
  expect(startedFor).toEqual(state === 'stopped by itself' ? ['told'] : []);
  const waiting = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId: other.sessionId, localId: 'told' } } });
  // The Home holds it sealed under that Session's own key.
  expect(JSON.stringify(waiting.content)).not.toContain('It is done.');
  const { c: ciphertextBase64 } = waiting.content as { c: string };
  expect(JSON.stringify(decryptSessionPayload({ ctx: { encryptionKey: other.key, encryptionVariant: 'dataKey' }, ciphertextBase64 }))).toContain('It is done.');

  if (state === 'stopped by its person') {
    // Their own message starts it, and with its new runner the mark is gone.
    await db.session.update({ where: { id: other.sessionId }, data: { active: false } });
    const own = await axios.post(`${fixture.home.baseUrl}/v2/sessions/${other.sessionId}/pending`, { localId: 'own', ciphertext: ciphertextBase64,
      messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: true },
    { headers: { Authorization: `Bearer ${guest.credentials.token}` }, validateStatus: () => true });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    await start();
    expect(startedFor).toEqual(['own']);
    await other.keepRunner(12_374);
    expect((await readKeptScopedSession(other.sessionId))?.personStoppedAt).toBeUndefined();
  }

  for (const sessionId of [unsharedId, somebodyElses.sessionId, ownId]) {
    const refused = await send(sessionId, 'refused');
    expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false });
    expect(await db.sessionPendingMessage.count({ where: { sessionId } })).toBe(0);
  }
}, 180_000);

it("opens a kept encrypted transcript for the Full guest's Agent", async () => {
  const { fixture, guest, unsharedId, run } = await openGuestJourney('e2ee', undefined, 'admin');
  const { sessionId } = await startSessionHere(fixture, guest, true);
  for (const actionId of ['session.transcript.get', 'session.events.get', 'session.history.get', 'session.messages.recent.get'] as const) {
    const read = await run(actionId, { sessionId });
    expect(read, `${actionId} ${read.ok ? 'ok' : read.errorCode}`).toMatchObject({ ok: true });
    expect(await run(actionId, { sessionId: unsharedId }), actionId).toMatchObject({ ok: false, errorCode: 'session_not_found' });
  }
}, 180_000);

it.each(['plain', 'e2ee'] as const)("tells a %s guest's Agent that a Session on another computer can't be messaged from here", async encryptionMode => {
  const journey = await openGuestJourney(encryptionMode, encryptionMode === 'plain' ? { 'session.message.send': {} } : undefined);
  const { fixture, guest, ownId, createExecutor } = journey;
  if (encryptionMode === 'e2ee') {
    const device = await openGuestDevice(fixture, guest, createExecutor);
    await device.saveActions({ 'session.message.send': {} });
    await device.sendAnyRequest();
    await device.close();
  }
  const agent = await runAgent(fixture, journey, guest.accountId);
  await agent.ask();
  await agent.begin('the Agent goes on by itself');
  const refused = await agent.act('session.message.send', { sessionId: ownId, localId: 'far', message: 'It is done.', reply: 'none' });
  expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, error: expect.stringContaining('Send it from your App') });
  expect(await db.sessionPendingMessage.count({ where: { sessionId: ownId } })).toBe(0);
}, 180_000);

it("cancels, stops and archives a guest's own Session, and nothing of the owner's", async () => {
  const journey = await openGuestJourney('plain', { 'session.stop': {}, 'session.archive': {} });
  const { fixture, guest, ownId, unsharedId, received, unsharedReceived, run } = journey;
  const stops = await runGuestComputer(fixture, guest);

  expect(await run('session.turn.cancel', { sessionId: ownId })).toMatchObject({ ok: true, result: { requested: true } });
  expect(received).toEqual(['abort']);
  const stopped = await run('session.stop', { sessionId: ownId });
  expect(stopped, JSON.stringify(stopped)).toMatchObject({ ok: true, result: { sessionId: ownId, stopped: true } });
  // The other computer still judges this as an Agent's call, never as the person's press.
  expect(stops).toEqual([{ sessionId: ownId, authority: 'account_automation' }]);
  expect(await run('session.archive', { sessionId: ownId })).toMatchObject({ ok: true });
  expect((await readRow(ownId)).archivedAt).not.toBeNull();

  const before = await readRow(unsharedId);
  expect(await run('session.turn.cancel', { sessionId: unsharedId })).toMatchObject({ ok: false, errorCode: 'session_not_found' });
  expect(await run('session.stop', { sessionId: unsharedId })).toMatchObject({ result: { ok: false, code: 'session_not_found' } });
  expect(await run('session.archive', { sessionId: unsharedId })).toMatchObject({ ok: false });
  expect(await readRow(unsharedId)).toEqual(before);
  expect(unsharedReceived).toEqual([]);
  expect(fixture.signatures).toEqual([]);
}, 180_000);

it('asks the guest before archiving and runs once after their answer', async () => {
  const { fixture, guest, ownId, run, createExecutor } = await openGuestJourney('plain', { 'session.archive': { approvalRequiredSurfaces: ['agent'] } });
  const { home, serverId, features } = fixture;
  // The owner's daemon is online: the answer goes back to the computer where the Agent asked.
  const daemon = await createS0DeploymentDaemonIngress({ home, isSessionCallerCurrent: async () => true,
    createExternalActionExecutor: ({ credentials, requester }) =>
      createExecutor(credentials, undefined, undefined, undefined, undefined, undefined, requester) });
  fixture.cleanups.push(() => daemon.close());
  await db.session.update({ where: { id: ownId }, data: { active: false } });
  const asked = await run('session.archive', { sessionId: ownId });
  expect(asked).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
  const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(asked.ok ? asked.result : null);
  // The Agent doesn't answer its own Ask.
  expect(await run('approval.request.decide', { artifactId, decision: 'approve' })).toMatchObject({ ok: false });
  expect((await readRow(ownId)).archivedAt).toBeNull();

  const decide = () => runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({ credentials: guest.credentials, serverId,
    serverApiUrl: home.baseUrl, serverIdentityId: home.serverId, readCredentials: async () => guest.credentials, resolveServerFeaturesSnapshot: () => features,
  }).execute('approval.request.decide', { artifactId, decision: 'approve' }, { surface: 'cli', authority: 'present_user', serverId,
    runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' } }));
  const decided = await decide();
  expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
  expect((await readRow(ownId)).archivedAt).not.toBeNull();
  await db.session.update({ where: { id: ownId }, data: { archivedAt: null } });
  await decide();
  expect((await readRow(ownId)).archivedAt).toBeNull();
}, 180_000);

it("changes nothing for an encrypted guest whose choices and keys the owner's computer doesn't hold", async () => {
  const { fixture, guest, ownId, run } = await openGuestJourney('e2ee');
  const { home, serverId, features } = fixture;
  if (!guest.keys) throw new Error('Missing guest keys');
  const sealedId = await createSession(home, { accountId: guest.accountId, machineId: guest.machineId, active: true, recipientPublicKey: guest.keys.publicKey });
  const stored = () => Promise.all([readRow(ownId), readRow(sealedId), db.artifact.count({ where: { accountId: guest.accountId } })]);
  const before = await stored();
  for (const actionId of ['session.status.get', 'session.work_state.get', 'session.wait.idle',
    'session.transcript.get', 'session.events.get', 'session.history.get', 'session.messages.recent.get'] as const) {
    expect(await run(actionId, { sessionId: sealedId }), actionId).toMatchObject({ ok: false, errorCode: 'encryption_material_unavailable' });
  }
  // These two write to the Agent's own Session; the others name one.
  const ownWrites = [['session.tasks.set', { items: [{ title: 'Private task', status: 'pending' }] }],
    ['session.update.post', { summary: 'Private update' }]] as const;
  for (const [actionId, input] of [...ownWrites, ...[ownId, sealedId].flatMap(sessionId => [['session.mode.set', { sessionId, modeId: 'plan' }],
    ['session.archive', { sessionId }], ['session.stop', { sessionId }]] as const)]) {
    expect(await run(actionId, input), actionId).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  }
  // Without the Off above, the missing key alone still stops a write.
  const keyless = createCliActionExecutorFromCredentials({ credentials: guest.credentials, serverId, serverApiUrl: home.baseUrl,
    serverIdentityId: home.serverId, readCredentials: async () => guest.credentials, resolveServerFeaturesSnapshot: () => features });
  for (const [actionId, input] of [...ownWrites, ['session.mode.set', { sessionId: sealedId, modeId: 'plan' }]] as const) {
    const refused = await runWithServerHttpBaseUrl(home.baseUrl, () => keyless.execute(actionId, input, { surface: 'cli', authority: 'account_automation',
      serverId, runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' }, defaultSessionId: sealedId }));
    expect(refused, `${actionId} ${JSON.stringify(refused)}`).toMatchObject({ ok: false, errorCode: 'encryption_material_unavailable' });
  }
  expect(await stored()).toEqual(before);
  expect(fixture.signatures).toEqual([]);
}, 180_000);

it("a running Session of an encrypted guest obeys the Off they switched on elsewhere, from their next request to the owner's computer", async () => {
  const { fixture, guest, ownId, run, createExecutor } = await openGuestJourney('e2ee');
  const { saveActions, sendAnyRequest } = await openGuestDevice(fixture, guest, createExecutor);
  const saveArchive = (row: Readonly<{ disabledSurfaces?: readonly ['agent'] }>) => saveActions({ 'session.archive': row });

  await db.session.update({ where: { id: ownId }, data: { active: false } });
  await saveArchive({});
  expect(await run('session.archive', { sessionId: ownId })).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  const sent = await sendAnyRequest();
  const archived = await run('session.archive', { sessionId: ownId });
  expect(archived, JSON.stringify({ sent, archived })).toMatchObject({ ok: true });
  expect((await readRow(ownId)).archivedAt).not.toBeNull();
  await db.session.update({ where: { id: ownId }, data: { archivedAt: null } });

  await saveArchive({ disabledSurfaces: ['agent'] });
  await sendAnyRequest();
  expect(await run('session.archive', { sessionId: ownId })).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  expect((await readRow(ownId)).archivedAt).toBeNull();
}, 180_000);

const commandAllowed: Waived = { 'machines.command.run': ['agent'] };
it.each(['plain', 'e2ee'] as const)("runs a command in the folder of the %s guest's Session when they have Full access", async encryptionMode => {
  const journey = await openGuestJourney(encryptionMode, undefined, 'admin');
  const { fixture, guest, createExecutor } = journey;
  if (encryptionMode === 'plain') await allowForAgent(guest.accountId, {}, commandAllowed);
  else {
    const device = await openGuestDevice(fixture, guest, createExecutor);
    await device.saveActions({}, commandAllowed);
    await device.sendAnyRequest();
    await device.close();
  }
  const agent = await runAgent(fixture, journey, guest.accountId);
  await agent.ask();
  await agent.begin('the Agent goes on by itself');
  const before = fixture.signatures.length;
  const ran = await agent.act('machines.command.run', { command: 'pwd' });
  expect(ran, JSON.stringify(ran)).toMatchObject({ ok: true, result: { exitCode: 0, stdout: `${fixture.home.baseDir}\n` } });
  expect(fixture.signatures).toHaveLength(before + 1);
}, 180_000);

it.each(['plain', 'e2ee'] as const)('asks the %s guest before a command and runs it once after their answer', async encryptionMode => {
  const { fixture, guest, run, bootstrap, createExecutor } = await openGuestJourney(encryptionMode, undefined, 'admin');
  const { home, serverId, features } = fixture;
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap);
  if (encryptionMode === 'e2ee') {
    await device.saveActions({});
    await device.sendAnyRequest();
  }
  const marker = join(home.baseDir, 'ran');
  const runs = async () => (await readFile(marker, 'utf8').catch(() => '')).length / 2;
  const asked = await run('machines.command.run', { command: `echo x >> '${marker}'; echo the answer` });
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
  expect(await runs()).toBe(0);
  const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(asked.ok ? asked.result : null);
  const decide = () => runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({ credentials: device.credentials, serverId,
    serverApiUrl: home.baseUrl, serverIdentityId: home.serverId, readCredentials: async () => device.credentials, resolveServerFeaturesSnapshot: () => features,
  }).execute('approval.request.decide', { artifactId, decision: 'approve' }, { surface: 'cli', authority: 'present_user', serverId,
    runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' } }));
  const decided = await decide();
  expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true },
    delivery: { status: 'accepted', localId: `approval-result:${artifactId}` } } });
  expect(await runs()).toBe(1);
  // The Agent gets the output as the next input of its Session.
  const answers = await db.sessionPendingMessage.findMany({ where: { localId: `approval-result:${artifactId}` } });
  expect(answers).toMatchObject([{ status: 'queued', authorAccountId: guest.accountId, content: { t: encryptionMode === 'plain' ? 'plain' : 'encrypted' } }]);
  expect(JSON.stringify(answers).includes('the answer')).toBe(encryptionMode === 'plain');
  await decide();
  expect(await runs()).toBe(1);
}, 180_000);

it("runs an encrypted guest's request only for their own Session on this computer", async () => {
  const { fixture, guest, run, issued, bootstrap, createExecutor } = await openGuestJourney('e2ee', undefined, 'admin');
  const { home } = fixture;
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap);
  await device.saveActions({}, commandAllowed);
  await device.sendAnyRequest();
  const marker = join(home.baseDir, 'ran');
  const command = { command: `echo x >> '${marker}'` };
  const runs = async () => (await readFile(marker, 'utf8').catch(() => '')).length / 2;

  const needsApp = { ok: false, errorCode: 'encryption_material_unavailable', error: "This needs your encryption key, which isn't on this computer. Do it in your App." };
  expect(await run('agents.models.list', { agentId: 'codex', machineId: guest.machineId })).toMatchObject(needsApp);
  // Another guest's Session on the same computer.
  const other = await openSessionActions(fixture, await addGuest(fixture, 'e2ee', 'admin'));
  expect(await run('machines.command.run', command, undefined, other.sessionId)).toMatchObject({ ok: false });
  // The computer's owner writes in the guest's Session: their turn never gets a request made for the guest.
  const before = issued.length;
  await expect(run('machines.command.run', command, undefined, undefined, home.accountId)).rejects.toMatchObject({ code: 'account_storage_currentness_unavailable' });
  expect(issued).toHaveLength(before);
  expect(await runs()).toBe(0);

  expect(await run('machines.command.run', command)).toMatchObject({ ok: true });
  expect(await runs()).toBe(1);
  const signed = issued.at(-1);
  if (!signed || 'ok' in signed) throw new Error('Missing the signed request');
  const { authorization, originalActionEnvelope: envelope } = signed;
  const { binding } = authorization;
  if (!envelope || !('authentication' in binding) || !binding.sessionActionOrigin) throw new Error('Missing the Session request');
  const deliver = (from: Readonly<{ token: string }>) => runWithServerHttpBaseUrl(home.baseUrl, () => executeExternalAction({ ...device.ingress,
    actionId: binding.actionId, envelope, principal: { accountId: binding.accountId, authentication: binding.authentication, sessionActionOrigin: binding.sessionActionOrigin },
    executionAuthorization: { v: 1, token: from.token, binding, ...(authorization.invocationTransportKey ? { invocationTransportKey: authorization.invocationTransportKey } : {}) },
    currentMachineId: home.machineId, currentInstallationId: home.installationId, currentAccountId: home.accountId,
    verifyExecutionAuthorization: request => verifyExternalActionExecutionAuthorizationCurrent({ ...request, privateKey: home.keys.secretKey,
      installationId: home.installationId, serverHttpBaseUrl: home.baseUrl }) }));
  // This computer opens such a request only where it makes it: a copy from outside stays closed, signed or not.
  for (const token of [authorization.token, 'not-signed-by-this-computer']) {
    expect(await deliver({ token })).toMatchObject({ kind: 'invalid_request', failureCause: { nativeErrorReason: 'reviewed_input_unavailable' } });
  }
  expect(await runs()).toBe(1);
}, 180_000);

it.each((['plain', 'e2ee'] as const).flatMap(mode => (['off', 'ask', 'nothing', 'allow'] as const).map(choice => ({ mode, choice }))))(
  "follows a $mode guest's choice when their Agent reads a file ($choice)", async ({ mode, choice }) => {
  const actionId = 'daemon.filesystem.readFile';
  const { fixture, guest, run, bootstrap, createExecutor, installed } = await openGuestJourney(mode, undefined, 'admin', undefined, true);
  const { home, serverId, features } = fixture;
  const note = 'Read by the guest’s Agent';
  await writeFile(join(home.baseDir, 'note.txt'), note);
  const chosen = { [actionId]: choice === 'off' ? { disabledSurfaces: ['agent'] as const }
    : choice === 'ask' ? { approvalRequiredSurfaces: ['agent'] as const } : {} };
  const waived = choice === 'allow' ? { [actionId]: ['agent'] } : {};
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap);
  if (!installed) throw new Error('Missing installed Machine');
  installed.installHandlers(device.ingress);
  if (mode === 'plain') await allowForAgent(guest.accountId, chosen, waived);
  else {
    await device.saveActions(chosen, waived);
    await device.sendAnyRequest();
  }
  const questions = () => db.artifact.count({ where: { accountId: guest.accountId } });
  const before = await questions();
  const read = await run(actionId, { rootPath: home.baseDir, path: 'note.txt' });
  const expectedRead = { ok: true, result: { success: true, content: Buffer.from(note).toString('base64') } };
  if (choice === 'off') {
    expect(read).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  } else if (choice === 'ask') {
    expect(read, JSON.stringify(read)).toMatchObject({ ok: true, result: { kind: 'approval_request_created', actionId } });
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(read.ok ? read.result : null);
    const decided = await runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({
      credentials: device.credentials, serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId,
      readCredentials: async () => device.credentials, resolveServerFeaturesSnapshot: () => features,
    }).execute('approval.request.decide', { artifactId, decision: 'approve' }, { surface: 'cli', authority: 'present_user',
      serverId, runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' } }));
    expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: expectedRead } });
  } else {
    expect(read, JSON.stringify(read)).toMatchObject(expectedRead);
  }
  expect(await questions()).toBe(before + (choice === 'ask' ? 1 : 0));
}, 180_000);

it.each(['ask', 'allow', 'off'] as const)("leaves a Workflow that an encrypted guest's Agent wants to start to the guest's App (%s)", async saved => {
  const { fixture, guest, run, issued, bootstrap, createExecutor } = await openGuestJourney('e2ee', undefined, 'admin');
  const { home } = fixture;
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap);
  await device.saveActions(saved === 'off' ? { 'workflow.run.start': { disabledSurfaces: ['agent'] } } : {},
    saved === 'allow' ? { 'workflow.run.start': ['agent'] } : {});
  await device.sendAnyRequest();
  const requests = () => db.artifact.count({ where: { accountId: guest.accountId } });
  const before = await requests();
  const start = (author?: string) => run('workflow.run.start', { source: { kind: 'inline', definition: { version: 1, blocks: [
    { kind: 'step', id: 'review', name: 'Review', document: { text: 'Review the changes', references: [], attachments: [] } }] } } }, undefined, undefined, author);
  const asked = await start();
  if (saved === 'off') {
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: false, errorCode: 'action_disabled' });
    expect(await requests()).toBe(before);
    return;
  }
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
  // Nothing was signed for this computer, and nothing runs here.
  expect(issued.filter(item => item && 'authorization' in item && item.authorization.binding.actionId === 'workflow.run.start')).toEqual([]);
  const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(asked.ok ? asked.result : null);
  const inTerminal = (actionId: 'approval.request.get' | 'approval.request.decide', input: unknown) => runWithServerHttpBaseUrl(home.baseUrl, () =>
    createCliActionExecutorFromCredentials({ credentials: device.credentials, serverId: fixture.serverId, serverApiUrl: home.baseUrl,
      serverIdentityId: home.serverId, readCredentials: async () => device.credentials, resolveServerFeaturesSnapshot: () => fixture.features,
    }).execute(actionId, input, { surface: 'cli', authority: 'present_user', serverId: fixture.serverId, runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' } }));
  // A terminal can't start it, so the question stays open for the App.
  expect(await inTerminal('approval.request.decide', { artifactId, decision: 'approve' })).toMatchObject({ ok: false,
    errorCode: 'present_user_required', effectAttempted: false, error: 'Approve this in your App. It starts the Workflow with your accounts.' });
  const stored = await inTerminal('approval.request.get', { artifactId });
  const { automaticChecks: _observed, ...record } = (stored.ok ? stored.result as { request: Record<string, unknown> } : { request: {} }).request;
  const request = StoredApprovalRequestSchema.parse(record);
  expect(request).toMatchObject({ status: 'open', actionId: 'workflow.run.start', actionArgs: { runId: expect.any(String) },
    executionOriginV1: { caller: { kind: 'session' }, target: { kind: 'machine', machineId: home.machineId, project: { directory: home.baseDir } } },
    // What the guest's App shows them and then confirms to the Home.
    preview: { requesterCredentialDisclosure: { custodian: { accountId: home.accountId }, effectiveAccessClass: 'full', fullSignIn: true } } });
  expect(resolveApprovalExecutor(request)).toEqual({ kind: 'app', placement: 'machine' });
  expect(await inTerminal('approval.request.decide', { artifactId, decision: 'reject' })).toMatchObject({ ok: true });
  // The computer's owner writes in the guest's Session: their turn asks the guest nothing.
  const after = await requests();
  await expect(start(home.accountId)).rejects.toMatchObject({ code: 'account_storage_currentness_unavailable' });
  expect(await requests()).toBe(after);
}, 180_000);

/** The guest's Session process on the owner's computer, which only that computer's daemon reaches. */
async function serveOwnProcess(fixture: Home, guest: Awaited<ReturnType<typeof addGuest>>, sessionId: string, calls: () => RpcHandlerManager) {
  // Only what the OS says about the caller is given: this process is the daemon of this computer.
  const peer = [vi.spyOn(processCustody, 'resolveProcessCustodyPeerIdentityExecutable').mockReturnValue('fixture-peer-identity'),
    vi.spyOn(processCustody, 'observeLocalIpcPeerIdentity').mockResolvedValue({ pid: process.pid, uid: process.getuid?.() ?? null })];
  onTestFinished(() => peer.forEach(spy => spy.mockRestore()));
  const birth = await captureProcessBirthWitness(process.pid);
  enableLocalSessionRpcCalls();
  const end = await registerLocalSessionRpcTarget({ sessionId, credentialToken: guest.credentials.token, rpcCalls: false, admittedStarts: true,
    cancelRequest: () => {}, readTrustedCaller: async () => birth,
    handleRequest: async (request, context) => await calls().handleRequest(request, undefined, 'local_session_channel', context) });
  fixture.cleanups.push(end);
  return end;
}

it("starts an encrypted guest's Run in their own Session on the account they name, and in nobody else's", async () => {
  const started: Record<string, unknown>[] = [];
  let sessionCalls: RpcHandlerManager | undefined;
  const { fixture, guest, unsharedId, unsharedReceived, sessionId, createExecutor, bootstrap } = await openGuestJourney('e2ee', undefined, 'admin', { key: randomBytes(32), serve: calls => {
    sessionCalls = calls;
    calls.registerHandler(SESSION_RPC_METHODS.EXECUTION_RUN_START, async (request: object) => {
      started.push({ ...request });
      return { runId: `run-${started.length}`, callId: 'run-call', sidechainId: 'run-side' };
    });
  } });
  const { home, serverId, features } = fixture;
  await serveOwnProcess(fixture, guest, sessionId, () => sessionCalls!);
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap, rpc => {
    registerCapabilitiesHandlers(rpc);
    return [RPC_METHODS.CAPABILITIES_DESCRIBE];
  });
  await device.saveActions({});
  const ref = { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'current' };
  await runWithServerHttpBaseUrl(home.baseUrl, async () => mutateQualifiedConnectedAccountCredentialV4({ token: device.credentials.token, mutation: { ref,
    authenticationModeId: 'oauth', expectedCredentialRevision: null, metadata: { kind: 'oauth', scopes: [] },
    content: await sealConnectedAccountCredentialForWrite({ credentials: device.credentials, randomBytes, serverBaseUrl: home.baseUrl,
      payload: { v: 1, values: { accessToken: 'current-access', refreshToken: 'current-refresh', expiresAtMs: String(Date.now() + 86_400_000) } } }) } }));
  const connectedServices = { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': { source: 'connected', selection: 'profile', profileId: ref.accountId } } };
  const start = async (inSession: string, credentials: StoredCredentials, account: object = { connectedServices }) => await runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({ credentials,
    externalActionClient: true, serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId, readCredentials: async () => credentials,
    resolveServerFeaturesSnapshot: () => features }).execute('execution.run.start', { sessionId: inSession, intent: 'agent', instructions: 'Check it', permissionMode: 'read_only',
    backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, ...account,
    retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming' }, { surface: 'cli', authority: 'present_user', actionRequestId: randomUUID() }));
  const own = await start(sessionId, device.credentials);
  expect(own, JSON.stringify(own)).toMatchObject({ ok: true, result: { runId: 'run-1' } });
  expect(started).toEqual([expect.objectContaining({ instructions: 'Check it', connectedServices })]);
  // Neither the guest in the owner's Session, nor the computer's owner in the guest's.
  const ownersCredentials: StoredCredentials = { token: home.token, encryption: null };
  for (const refused of [await start(unsharedId, device.credentials), await start(sessionId, ownersCredentials)]) {
    expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false });
  }
  expect(started).toHaveLength(1);
  expect(unsharedReceived).toEqual([]);
  // On the Agent's default their device answers for them: they have set none, so the Run opens on no account of the Session's.
  const onDefault = await start(sessionId, device.credentials, { childSelection: 'agentDefault' });
  expect(onDefault, JSON.stringify(onDefault)).toMatchObject({ ok: true, result: { runId: 'run-2' } });
  expect(started[1]).toMatchObject({ instructions: 'Check it', modelSelection: null, connectedServices: null });
  expect(started[1]).not.toHaveProperty('childSelection');

  // The commands of their own bring the same accounts, under one request of theirs each.
  const command = async (argv: string[], credentials: StoredCredentials = device.credentials) => {
    const output = captureStdoutJsonOutput<{ ok: boolean }>();
    await runWithServerHttpBaseUrl(home.baseUrl, () => handleSessionCommand([...argv, '--json'], { readCredentialsFn: async () => credentials })).finally(() => output.restore());
    return output.json();
  };
  const begin = (word: string, inSession: string, account: object) => [word, 'start', inSession, '--backends', 'codex', '--instructions', 'Check it',
    '--permission-mode', 'read_only', '--input-json', JSON.stringify(account)];
  for (const word of ['delegate', 'plan']) {
    started.length = 0;
    const named = await command(begin(word, sessionId, { connectedServices }));
    expect(named, JSON.stringify(named)).toMatchObject({ ok: true, data: { results: [{ ok: true, result: { runId: 'run-1' } }] } });
    const unnamed = await command(begin(word, sessionId, { childSelection: 'agentDefault' }));
    expect(unnamed, JSON.stringify(unnamed)).toMatchObject({ ok: true, data: { results: [{ ok: true, result: { runId: 'run-2' } }] } });
    expect(started).toEqual([expect.objectContaining({ connectedServices }), expect.objectContaining({ connectedServices: null })]);
    expect(await command(begin(word, unsharedId, { connectedServices }))).toMatchObject({ ok: false });
    expect(await command(begin(word, sessionId, { connectedServices }), ownersCredentials)).toMatchObject({ ok: false });
    expect(started).toHaveLength(2);
  }
  expect(unsharedReceived).toEqual([]);

  // A message to that Run waits at Home, sealed, as the App's does. Nobody writes to a Run of the other person.
  const waiting = async (id: string) => await db.sessionPendingMessage.findMany({ where: { sessionId: id }, select: { authorAccountId: true, targetExecutionRunId: true, content: true } });
  const sent = await command(['run', 'send', sessionId, 'run-1', 'And the tests']);
  expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true, data: { runId: 'run-1', sent: true } });
  expect(await command(['run', 'send', unsharedId, 'run-1', 'No'])).toMatchObject({ ok: false });
  expect(await command(['run', 'send', sessionId, 'run-1', 'No'], ownersCredentials)).toMatchObject({ ok: false });
  expect(await waiting(sessionId)).toEqual([{ authorAccountId: guest.accountId, targetExecutionRunId: 'run-1', content: { t: 'encrypted', c: expect.any(String) } }]);
  expect(await waiting(unsharedId)).toEqual([]);
}, 180_000);

it("starts a Review in an encrypted guest's Session from their own device, with the engines of the owner's computer", async () => {
  // The Session's own process notes what it is asked to start; the Agent itself isn't started here.
  const started: Record<string, unknown>[] = [];
  let sessionCalls: RpcHandlerManager | undefined;
  const key = randomBytes(32);
  const { fixture, guest, sessionId, createExecutor, bootstrap } = await openGuestJourney('e2ee', undefined, 'admin', { key, serve: calls => {
    sessionCalls = calls;
    const receives = (method: string, answer: (runId: string) => object) => calls.registerHandler(method, async (request: object, context) => {
      const env = createEnvKeyScope([REQUESTER_SESSION_CREDENTIAL_FILE_ENV, REQUESTER_SESSION_ID_ENV]);
      env.patch({ [REQUESTER_SESSION_CREDENTIAL_FILE_ENV]: requesterSessionCredentialPath({ happyHomeDir: configuration.happyHomeDir, sessionId, attribution: { serverId: fixture.serverId } }),
        [REQUESTER_SESSION_ID_ENV]: sessionId });
      const held = (await takeRunStartHandoverForSession(context?.localActionContext?.actionRequestId).finally(() => env.restore()))?.review;
      started.push({ ...request, key: held?.reviewRunKey, asks: held && readAccountIdFromToken(held.credentials.token) });
      return answer(`review-run-${started.length}`);
    });
    receives(SESSION_RPC_METHODS.EXECUTION_RUN_START, runId => ({ runId, callId: 'review-call', sidechainId: 'review-side' }));
    receives(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION, runId => ({ ok: true, result: { v: 1, kind: 'native', runId, callId: 'review-call', sidechainId: 'review-side',
      reviewRound: { reviewId: 'the-review', roundOrdinal: 2 } } }));
  } });
  const { home, serverId, features } = fixture;
  const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController, runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
  fixture.cleanups.push(() => runtime.dispose());
  const endOwnProcess = await serveOwnProcess(fixture, guest, sessionId, () => sessionCalls!);
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap, rpc => {
    const filesystem = createFilesystemEffectAdmission({ readAgentIsolation: keepsNobodyApart, resolveHomeServerIdentityId: async () => home.serverId,
      resolveHostIdentity: async () => ({ machineId: home.machineId, installationId: home.installationId, custodianAccountId: home.accountId }),
      // The daemon reads whose Session it is, and that it runs in no managed target, with what it keeps for that Session.
      readRetainedSessionWorkspace: async (id, signal, candidatePath) => await readOwnSessionMachineWorkspace({ sessionId: id, signal, candidatePath,
        credentials: bootstrap!.credentials, serverHttpBaseUrl: home.baseUrl, machineId: home.machineId, currentMachineHost: '', currentMachineHomeDir: '' }) });
    registerScmHandlers(rpc, home.baseDir, { machineId: home.machineId, registry: createTestGitScmBackendRegistry(),
      selectWorkspaceSource: filesystem.selectWorkspaceSource, admitWorkspaceSource: filesystem.rpc, resolveRequester: filesystem.resolveRpcRequester });
    return [RPC_METHODS.SCM_STATUS_SNAPSHOT, RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE, RPC_METHODS.SCM_BACKEND_DESCRIBE,
      RPC_METHODS.SCM_DIFF_FILE, RPC_METHODS.SCM_CHANGE_INCLUDE, RPC_METHODS.SCM_COMMIT_CREATE];
  });
  await startSessionHere(fixture, guest, true, 12_371, { sessionId, key });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: home.baseDir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.name', 'Guest test');
  git('config', 'user.email', 'guest@example.test');
  await writeFile(join(home.baseDir, 'changed.txt'), 'one\n');
  git('add', 'changed.txt');
  git('commit', '-qm', 'first');
  await writeFile(join(home.baseDir, 'changed.txt'), 'two\n');
  await device.saveActions({});
  const scm = (method: string, input: object = {}) => callExactMachineRpc({ credentials: device.credentials,
    serverUrl: home.baseUrl, machineId: home.machineId, method, authorization: { kind: 'session.write', sessionId },
    request: { cwd: home.baseDir, ...input } });
  expect(await scm(RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE, { sessionId, source: { kind: 'workingTree' }, projection: { kind: 'index' } }))
    .toMatchObject({ success: true, comparison: { repository: { rootPath: home.baseDir } } });
  expect(await scm(RPC_METHODS.SCM_STATUS_SNAPSHOT)).toMatchObject({ success: true, snapshot: { repo: { rootPath: home.baseDir } } });
  expect(await scm(RPC_METHODS.SCM_DIFF_FILE, { path: 'changed.txt' })).toMatchObject({ success: true, diff: expect.stringContaining('+two') });
  fixture.signatures.length = 0;
  const engineId = 'agent:happier.agent.claude/claude';
  const act = async (actionId: 'review.start' | 'review.new_round', input: object, named: { machineId?: string } = {}) => await runWithServerHttpBaseUrl(home.baseUrl, () =>
    createCliActionExecutorFromCredentials({ ...named, credentials: device.credentials, externalActionClient: true, serverId, serverApiUrl: home.baseUrl,
      serverIdentityId: home.serverId, readCredentials: async () => device.credentials, resolveServerFeaturesSnapshot: () => features })
      .execute(actionId, { sessionId, ...input }, { surface: 'cli', authority: 'present_user', actionRequestId: randomUUID() }));
  const review = await act('review.start', { instructions: 'Check it', permissionMode: 'read_only', reviewers: [{ kind: 'engine', engineId }],
    source: { kind: 'workingTree' } });
  const facts = JSON.stringify({ review, started, signatures: fixture.signatures });
  expect(review.ok, facts).toBe(true);
  const record = await db.artifact.findFirstOrThrow({ where: { accountId: guest.accountId, reviewMetadata: { isNot: null } }, select: { id: true, dataEncryptionKey: true } });
  expect(review, facts).toMatchObject({ ok: true, result: { intent: 'review', reviewRound: { reviewId: record.id, roundOrdinal: 1 },
    results: [{ ok: true, result: { runId: 'review-run-1' } }] } });
  // The engine came from the owner's computer, and that computer got the one Review's key with this person's request.
  expect(started, facts).toEqual([expect.objectContaining({ intent: 'review', asks: guest.accountId, permissionMode: 'read_only',
    backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    key: { discussionId: record.id, reviewDataKey: expect.any(String), dataEncryptionKey: Buffer.from(record.dataEncryptionKey).toString('base64') } })]);
  // Nothing else was signed for that computer, the Review itself included.
  expect(fixture.signatures.map(path => path.split('/').at(-2)), facts).toEqual(['review.engines.list', 'execution.run.start']);

  // A new round goes to the same process, with the same Review's key. The computer keeps which Review the finished Run belongs to.
  const startedBy = { serverId, accountId: guest.accountId, machineId: home.machineId, installationId: home.installationId };
  await retainExecutionRunState({ runId: 'review-run-1', callId: 'review-call', sidechainId: 'review-side', sessionId, depth: 0, intent: 'review',
    backendId: 'claude', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, instructions: 'Check it', permissionMode: 'read_only',
    retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response', status: 'succeeded', startedAtMs: 1, finishedAtMs: 2,
    intentInput: { reviewRound: { reviewId: record.id, roundOrdinal: 1 } }, requesterWorkAttributionV1: startedBy }, undefined, startedBy);
  const next = await act('review.new_round', { runId: 'review-run-1', continuedReviewId: record.id });
  expect(next, JSON.stringify({ next, started })).toMatchObject({ ok: true, result: { runId: 'review-run-2' } });
  expect(started[1]).toMatchObject({ runId: 'review-run-1', actionId: 'review.new_round', asks: guest.accountId, key: { discussionId: record.id } });
  // The Run's own command asks for the same round.
  const byCommand = captureStdoutJsonOutput<{ ok: boolean }>();
  await runWithServerHttpBaseUrl(home.baseUrl, () => handleSessionCommand(['run', 'action', sessionId, 'review-run-1', 'review.new_round', '--input-json',
    JSON.stringify({ continuedReviewId: record.id }), '--json'], { readCredentialsFn: async () => device.credentials })).finally(() => byCommand.restore());
  expect(byCommand.json(), JSON.stringify(byCommand.json())).toMatchObject({ ok: true });
  expect(started[2]).toEqual(started[1]);
  started.length = 2;

  // The same when they name that computer, and with the command of its own: the engines are still the ones of that computer.
  fixture.signatures.length = 0;
  const named = await act('review.start', { instructions: 'Check it', permissionMode: 'read_only', reviewers: [{ kind: 'engine', engineId }],
    source: { kind: 'workingTree' } }, { machineId: home.machineId });
  expect(named, JSON.stringify(named)).toMatchObject({ ok: true, result: { results: [{ ok: true, result: { runId: 'review-run-3' } }] } });
  expect(fixture.signatures.map(path => path.split('/').at(-2))).toEqual(['review.engines.list', 'execution.run.start']);
  const output = captureStdoutJsonOutput<{ ok: boolean }>();
  await runWithServerHttpBaseUrl(home.baseUrl, () => cmdSessionReviewStart(['review', 'start', sessionId, '--engines', engineId, '--instructions', 'Check it',
    '--permission-mode', 'read_only', '--json'], { readCredentialsFn: async () => device.credentials })).finally(() => output.restore());
  expect(output.json(), JSON.stringify(output.json())).toMatchObject({ ok: true });
  expect(started).toHaveLength(4);
  expect(fixture.signatures.map(path => path.split('/').at(-2))).toEqual(['review.engines.list', 'execution.run.start', 'review.engines.list', 'execution.run.start']);

  expect(await scm(RPC_METHODS.SCM_CHANGE_INCLUDE, { paths: ['changed.txt'] })).toMatchObject({ success: true });
  expect(git('diff', '--cached', '--name-only').trim()).toBe('changed.txt');
  const committed = await scm(RPC_METHODS.SCM_COMMIT_CREATE, { message: 'guest change' });
  expect(committed, JSON.stringify(committed)).toMatchObject({ success: true });
  expect(git('log', '-1', '--format=%s').trim()).toBe('guest change');

  // The Session has stopped: both say what the person can do, and start nothing.
  await endOwnProcess();
  const again = await act('review.new_round', { runId: 'review-run-1', continuedReviewId: record.id });
  const another = await act('review.start', { instructions: 'Check it', permissionMode: 'read_only', reviewers: [{ kind: 'engine', engineId }],
    source: { kind: 'workingTree' } });
  const stopped = { errorCode: 'requester_session_custody_unavailable', error: SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1,
    failureCause: { phase: 'execution_authorization', nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } };
  expect(again, JSON.stringify(again)).toMatchObject({ ok: false, ...stopped });
  expect(another, JSON.stringify(another)).toMatchObject({ result: { results: [{ ok: false, ...stopped }] } });
  expect(started).toHaveLength(4);
}, 180_000);

it("runs no command for an encrypted guest who can only use the computer", async () => {
  const { fixture, guest, run, createExecutor } = await openGuestJourney('e2ee');
  const device = await openGuestDevice(fixture, guest, createExecutor);
  await device.saveActions({}, commandAllowed);
  await device.sendAnyRequest();
  const refused = await run('machines.command.run', { command: 'pwd' });
  expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, details: { reason: 'machine_manage_required' } });
}, 180_000);

it.each(['view', 'admin'] as const)("saves what a plain guest's Agent changes in its own Session (%s)", async level => {
  const { sessionId, run } = await openGuestJourney('plain', undefined, level);
  for (const [actionId, input] of [['session.title.set', { sessionId, title: 'From the Agent' }], ['session.bot.set', { sessionId, bot: { kind: 'bot' } }],
    ['session.status.set_reason', { reason: 'Waiting' }]] as const) {
    const saved = await run(actionId, input);
    expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true });
  }
  expect(JSON.parse((await readRow(sessionId)).metadata)).toMatchObject({ summary: { text: 'From the Agent' }, bot: { kind: 'bot' } });
}, 180_000);

it("leaves what an encrypted guest's Agent changes in its own Session to that Session's process, which alone holds the key", async () => {
  const { fixture, guest, sessionId, ownId, run, createExecutor, bootstrap } = await openGuestJourney('e2ee', undefined, 'admin', { key: randomBytes(32),
    serve: calls => { calls.registerHandler('abort', async () => null); } });
  const { serverId } = fixture;
  const device = await openGuestDevice(fixture, guest, createExecutor, bootstrap);
  await device.saveActions({});
  await device.sendAnyRequest();
  const before = await readRow(sessionId);
  const ownProcess = { ok: false, errorCode: 'session_field_saved_by_own_process' };
  for (const [actionId, input] of [['session.title.set', { sessionId, title: 'From the Agent' }], ['session.bot.set', { sessionId, bot: { kind: 'bot' } }],
    ['session.bot.face.set', { sessionId, face: { style: 'solid' } }], ['session.status.set_reason', { reason: 'Waiting' }],
    ['session.status.set_progress', { progress: { done: 1, total: 2 } }], ['session.status.clear', {}],
    ['session.context.update', { sessionId, serverId, expectedMetadataRevision: 0, intent: { kind: 'detach', entryId: 'notes' } }],
    ['session.memory.set', { sessionId, serverId, expectedMetadataRevision: 0, enabled: false }]] as const) {
    expect(await run(actionId, input), actionId).toMatchObject(ownProcess);
  }
  // This one asks the person first, and nobody here could prepare that question.
  expect(await run('session.approval_profile.set', { sessionId, serverId, expectedMetadataRevision: 0, approvalProfileId: null }))
    .toMatchObject({ ok: false, errorCode: 'session_field_not_saved' });
  // Its other Sessions have their own process.
  await db.session.update({ where: { id: ownId }, data: { encryptionMode: 'e2ee' } });
  const other = await run('session.title.set', { sessionId: ownId, title: 'From the Agent' });
  expect(other, JSON.stringify(other)).toMatchObject({ ok: false });
  expect(other).not.toMatchObject(ownProcess);
  // What the guest switched off stays off.
  await device.saveActions({ 'session.title.set': { disabledSurfaces: ['agent'] } });
  await device.sendAnyRequest();
  expect(await run('session.title.set', { sessionId, title: 'From the Agent' })).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  expect(await readRow(sessionId)).toMatchObject({ metadata: before.metadata, metadataVersion: before.metadataVersion });
}, 180_000);

it('keeps a refused signature refused, and keeps asking for one in the owner\'s own Session', async () => {
  const { fixture, run, executed } = await openGuestJourney('plain');
  const refused = await run('sessions.external.status.get', { sessionId: 'external' });
  expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false });
  expect(fixture.signatures).toHaveLength(1);
  expect(executed).toEqual([]);

  const owners = await openSessionActions(fixture);
  await owners.run('session.status.get', { sessionId: owners.sessionId });
  expect(fixture.signatures).toHaveLength(2);
}, 180_000);

it("reads the Full guest's accepted Project on its computer", async () => {
  const fixture = await openHome();
  const { home } = fixture;
  const guest = await addGuest(fixture, 'e2ee', 'admin');
  const key = randomBytes(32);
  const workspace = { id: 'guest-checkout', serverId: home.serverId, machineId: home.machineId, rootPath: home.baseDir,
    projectKey: 'guest-project', createdAtMs: 1 };
  const { sessionId, createExecutor, run } = await openSessionActions(fixture, guest, {
    key,
    serve: calls => calls.registerHandler('abort', async () => null),
    beforeBootstrap: sessionId => startSessionHere(fixture, guest, true, undefined,
      { sessionId, key, project: { rows: { workspaceRefs: [workspace] } } }),
  });
  await mkdir(join(home.baseDir, '.happier'), { recursive: true });
  await writeFile(join(home.baseDir, '.happier/project.json'), JSON.stringify({ version: 1,
    environmentVariables: [{ name: 'DATABASE_URL', kind: 'config', required: true }] }));
  await writeFile(join(home.baseDir, '.env'), 'DATABASE_URL=postgresql://dev@127.0.0.1:5432/guest_project\n');
  const readAgentIsolation = () => ({ enabled: false, status: { kind: 'disabled' as const }, workspaceRoots: [] });
  const workspaceReader = createRequesterWorkspaceReaderResolver({
    admission: createFilesystemEffectAdmission({
      resolveHomeServerIdentityId: async () => home.serverId,
      resolveHostIdentity: async () => ({ custodianAccountId: home.accountId, machineId: home.machineId,
        installationId: home.installationId }),
      readAgentIsolation,
    }),
    readAgentIsolation: () => ({ read: readAgentIsolation }),
    nativeOperationRuntime: { prepareNativeOperation: async () => { throw new Error('Isolation is disabled on this Machine'); } },
    readServer: () => ({ serverId: home.serverId, serverHttpBaseUrl: home.baseUrl }),
  });
  const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: [DATABASE_PLUGIN_ID_V1], resolveCurrentMachineId: () => home.machineId,
      resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: home.machineId, serverIdentityId: home.serverId }),
      resolveRequesterWorkspaceReader: workspaceReader } });
  fixture.cleanups.push(() => runtime.dispose());
  const device = await openGuestDevice(fixture, guest, createExecutor);
  await device.sendAnyRequest();
  const status = await run('session.status.get', { sessionId, includeAcceptedWorkspace: true });
  expect(status, JSON.stringify(status)).toMatchObject({ ok: true, result: { session: { id: sessionId },
    acceptedWorkspace: { checkout: { workspaceId: workspace.id } }, acceptedProject: { projectKey: workspace.projectKey } } });
  const listAcceptedProject = {
    action: { pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1) },
    input: { scope: { kind: 'session' } },
  };
  const expectedTarget = { ok: true, result: { targets: [
    { target: { kind: 'worktree', projectKey: workspace.projectKey, source: { kind: 'env_file', variable: 'DATABASE_URL' } } },
  ] } };
  const listed = await run(ACTION_INVOKE_ACTION_ID_V1, listAcceptedProject);
  expect(listed, JSON.stringify(listed)).toMatchObject(expectedTarget);

  const otherGuest = await startSessionHere(fixture, await addGuest(fixture, 'e2ee'), false, 12_373);
  const listFromDevice = (defaultSessionId: string) => runWithServerHttpBaseUrl(home.baseUrl, () =>
    createCliActionExecutorFromCredentials({ credentials: device.credentials, externalActionClient: true,
      serverId: fixture.serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId,
      readCredentials: async () => device.credentials, resolveServerFeaturesSnapshot: () => fixture.features })
      .execute(ACTION_INVOKE_ACTION_ID_V1, listAcceptedProject, { surface: 'cli', authority: 'present_user',
        serverId: fixture.serverId, serverIdentityId: home.serverId, runtimeAccountId: guest.accountId,
        actionCaller: { kind: 'host' }, actionRequestId: randomUUID(), defaultSessionId,
        externalActionTarget: { kind: 'machine', machineId: home.machineId } }));
  const deviceResult = await listFromDevice(sessionId);
  expect(deviceResult, JSON.stringify(deviceResult)).toMatchObject({ ok: true, result: { targets: [] } });
  const otherResult = await listFromDevice(otherGuest.sessionId);
  expect(otherResult, JSON.stringify(otherResult)).toMatchObject({ ok: false, errorCode: 'action_forbidden' });
  // Discovery alone opens the kept Session for the signed person.
  const [actionId, requestId, target] = ['session.status.get' as const, randomUUID(), { kind: 'machine' as const, machineId: home.machineId }];
  const input = { sessionId };
  const invocation = projectExternalActionRequesterInvocationV1({ actionId, account: { accountId: guest.accountId, serverId: home.serverId }, target,
    context: { surface: 'ui', actionCaller: { kind: 'host' }, authority: 'present_user', defaultSessionId: sessionId },
    requesterPolicy: { requestId, input, settings: { v: 1, actions: {} }, settingsVersion: 1, settingsWithheld: true } });
  if (!invocation || 'ok' in invocation) throw new Error('The device sent no request');
  const deviceStatus = await dispatchOriginalAccountAction({ actionId, input, requestId, target, credentials: device.credentials,
    serverHttpBaseUrl: home.baseUrl, serverIdentityId: home.serverId, authority: 'present_user', invocation });
  expect(deviceStatus, JSON.stringify(deviceStatus)).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable' });
}, 180_000);

it("reads the encrypted guest's Session for database discovery on its computer", async () => {
  const fixture = await openHome();
  const guest = await addGuest(fixture, 'e2ee', 'admin');
  const key = randomBytes(32);
  const { sessionId, createExecutor, run } = await openSessionActions(fixture, guest, {
    key, serve: calls => calls.registerHandler('abort', async () => null),
  });
  await startSessionHere(fixture, guest, true, undefined, { sessionId, key });
  const otherGuest = await startSessionHere(fixture, await addGuest(fixture, 'e2ee'), false, 12_373);
  const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: [DATABASE_PLUGIN_ID_V1] } });
  fixture.cleanups.push(() => runtime.dispose());
  const device = await openGuestDevice(fixture, guest, createExecutor);
  await device.sendAnyRequest();

  const listed = await run('action.invoke', {
    action: { pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1) },
    input: { scope: { kind: 'session' } },
  });
  expect(listed, JSON.stringify(listed)).toMatchObject({ ok: false, errorCode: 'database_target_unavailable' });
  const status = await run('session.status.get', { sessionId, includeAcceptedWorkspace: true });
  expect(status, JSON.stringify(status)).toMatchObject({ ok: true, result: { session: { id: sessionId } } });
  expect(await run('session.status.get', { sessionId: otherGuest.sessionId, includeAcceptedWorkspace: true }))
    .toMatchObject({ ok: false, errorCode: 'session_not_found' });
}, 180_000);

it("keeps the Home and computer for an encrypted guest's database catalogue Ask", async () => {
  const fixture = await openHome();
  const { home, serverId, features } = fixture;
  const guest = await addGuest(fixture, 'e2ee', 'admin');
  const key = randomBytes(32);
  const { sessionId, createExecutor } = await openSessionActions(fixture, guest, {
    key, serve: calls => calls.registerHandler('abort', async () => null),
    beforeBootstrap: sessionId => startSessionHere(fixture, guest, true, undefined, { sessionId, key }),
  });
  const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: [DATABASE_PLUGIN_ID_V1], resolveCurrentMachineId: () => home.machineId,
      resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: home.machineId, serverIdentityId: home.serverId }) } });
  fixture.cleanups.push(() => runtime.dispose());
  const device = await openGuestDevice(fixture, guest, createExecutor);
  await device.sendAnyRequest();
  const credentials = device.credentials;
  await runWithServerHttpBaseUrl(home.baseUrl, async () => {
    const executor = createCliActionExecutorFromCredentials({ credentials, externalActionClient: true,
      serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId,
      readCredentials: async () => credentials, resolveServerFeaturesSnapshot: () => features });
    const asked = await executor.execute(ACTION_INVOKE_ACTION_ID_V1, {
      action: { pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1) },
      input: { scope: { kind: 'catalog' } },
    }, { surface: 'cli', authority: 'present_user', serverId, serverIdentityId: home.serverId,
      runtimeAccountId: guest.accountId, actionCaller: { kind: 'host' }, actionRequestId: randomUUID(),
      defaultSessionId: sessionId, externalActionTarget: { kind: 'machine', machineId: home.machineId } });
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(asked.ok ? asked.result : null);
    const { createCliApprovalsArtifactStore } = await import('@/session/actions/approvals/artifactStore');
    const ask = await createCliApprovalsArtifactStore({ credentials, serverId, serverIdentityId: home.serverId,
      serverHttpBaseUrl: home.baseUrl }).targetActionApprovalsGet({ artifactId });
    expect(ask).toMatchObject({ status: 'open', replayPlacement: { machineId: home.machineId },
      executionOriginV1: { serverIdentityId: home.serverId, accountId: guest.accountId, machineId: home.machineId,
        originalActionEnvelope: { v: 2 },
        externalActionExecutionAuthorization: { invocationTransportKey: { installationId: home.installationId } } } });
    expect(ask?.executionOriginV1?.externalActionExecutionAuthorization?.requesterAccountContext).toBeUndefined();

    const [actionId, requestId, target] = ['approval.request.decide' as const, randomUUID(),
      { kind: 'machine' as const, machineId: home.machineId }];
    const input = { artifactId, decision: 'approve', serverIdentityId: home.serverId, originServerId: serverId };
    const invocation = projectExternalActionRequesterInvocationV1({ actionId,
      account: { accountId: guest.accountId, serverId: home.serverId }, target,
      context: { surface: 'ui', actionCaller: { kind: 'host' }, authority: 'present_user' },
      requesterPolicy: { requestId, input, settings: { v: 1, actions: {} }, settingsVersion: 1, settingsWithheld: true } });
    if (!invocation || 'ok' in invocation) throw new Error('The App sent no yes');
    const decided = await dispatchOriginalAccountAction({ actionId, input, requestId, target, credentials,
      serverHttpBaseUrl: home.baseUrl, serverIdentityId: home.serverId, authority: 'present_user', invocation });
    expect(decided, JSON.stringify(decided)).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable' });
  });
}, 180_000);

// Last in this file: afterwards the process no longer finds the bundled plugins, which other tests here need.
it("asks an encrypted guest when their Agent's call needs what they saved in a plugin, and runs it with what their App sends with the yes", async () => {
  const { fixture, guest, run, bootstrap, createExecutor } = await openGuestJourney('e2ee', undefined, 'admin');
  const { home, serverId } = fixture;
  const pluginId = 'acme.saved-choice';
  const ran: unknown[] = [];
  Reflect.set(globalThis, '__savedChoiceRuns', ran);
  const action = { title: 'Turn on', scopes: ['global'], surfaces: ['agent', 'ui'], placementBindings: ['commandPalette'], dangerLevel: 'safe', execution: { target: 'daemon' },
    resultSchema: { type: 'object', properties: { before: { type: 'boolean' } }, required: ['before'], additionalProperties: false } };
  const runtime = await createAuthoredAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: home.machineId, serverIdentityId: home.serverId }) }, plugins: [{
    manifest: createPluginManifestV2Fixture({ id: pluginId,
      hostAccess: { required: [{ id: 'account-storage', capability: 'storage.account', reason: 'Keep the choice.', scope: { enabled: true } }], optional: [] },
      contributes: { actions: [{ ...action, id: 'turn-on' }, { ...action, id: 'undeclared' },
        { id: 'request-data', title: 'Name the choice', scopes: ['global'], surfaces: ['plugin'], dangerLevel: 'safe', readOnly: true,
          execution: { target: 'account', account: { artifactId: 'choice-account-runtime', exportName: 'activate' }, invokingUi: true, requestDataFor: { actions: ['turn-on'] } } }] } }),
    files: { 'daemon.mjs': `export function activate(api) { for (const id of ['turn-on', 'undeclared']) api.actions.register(id, async (_input, context) => {
      const { kv } = context.services.storage.account;
      const saved = await kv.get('choice');
      globalThis.__savedChoiceRuns.push(id);
      await kv.set('choice', true, { expectedVersion: saved?.version ?? 'absent' });
      return { before: saved?.value ?? false };
    }); }` },
  }] });
  fixture.cleanups.push(() => runtime.dispose());
  let decidedBy: Parameters<typeof createExecutor>[6];
  const device = await openGuestDevice(fixture, guest, (...args) => {
    if (args[6]?.invocation?.requesterPolicy?.pluginData) decidedBy = args[6];
    return createExecutor(...args);
  }, bootstrap);
  await device.saveActions({});
  await device.sendAnyRequest();
  const call = (localId: string) => run('action.invoke', { action: { pluginId, localId }, input: null });
  const approve = async (sent: RequestPluginDataV1, answer: object = {}) => {
    const asked = await call('turn-on');
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(asked.ok ? asked.result : null);
    const [actionId, requestId, target] = ['approval.request.decide' as const, randomUUID(), { kind: 'machine' as const, machineId: home.machineId }];
    const input = { artifactId, decision: 'approve', serverIdentityId: home.serverId, originServerId: serverId, ...answer };
    const invocation = projectExternalActionRequesterInvocationV1({ actionId, account: { accountId: guest.accountId, serverId: home.serverId }, target,
      context: { surface: 'ui', actionCaller: { kind: 'host' }, authority: 'present_user' },
      requesterPolicy: { requestId, input, settings: { v: 1, actions: {} }, settingsVersion: 1, settingsWithheld: true, pluginData: [sent] } });
    if (!invocation || 'ok' in invocation) throw new Error('The App sent no yes');
    return await runWithServerHttpBaseUrl(home.baseUrl, () => dispatchOriginalAccountAction({ actionId, input, requestId, target, credentials: device.credentials,
      serverHttpBaseUrl: home.baseUrl, serverIdentityId: home.serverId, authority: 'present_user', invocation }));
  };
  const decided = await approve({ pluginId, kv: [{ key: 'choice', entry: { version: 4, value: false } }] });
  expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true, result: { before: false } } } });
  expect(ran).toEqual(['turn-on']);
  // Their App saves what changed.
  expect(readRequestPluginChangesV1(decidedBy?.invocation?.requesterPolicy?.pluginData ?? [])).toEqual([
    { pluginId, kv: [{ key: 'choice', sentVersion: 4, entry: { version: 5, value: true } }] }]);

  // What the App finished itself is the answer, and nothing runs here.
  const finished = await approve({ pluginId, kv: [], result: { before: true } });
  expect(finished, JSON.stringify(finished)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true, result: { before: true } } } });
  expect(ran).toEqual(['turn-on']);

  // The App may answer this Ask by itself, when the person allowed the Action.
  const bySettings = await approve({ pluginId, kv: [{ key: 'choice', entry: { version: 5, value: true } }] }, { bySettings: true });
  expect(bySettings, JSON.stringify(bySettings)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true, result: { before: true } } } });
  expect(ran).toEqual(['turn-on', 'turn-on']);

  // A plugin that doesn't say what this Action reads can't bring it along: the refusal stays.
  expect(await call('undeclared')).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable' });
}, 180_000);


it.each(['committed', 'never reached Home', 'ambiguous without a birth'] as const)(
  "recovers a guest's CLI start on the owner's computer after replacing the Home listener (%s)",
  async first => {
    const transport: { drop: 'before' | 'after' | null } = { drop: null };
    const fixture = await openHome(transport);
    const { home, serverId, features } = fixture;
    const guest = await addGuest(fixture, 'e2ee', 'admin');
    if (!guest.secret) throw new Error('Missing fixture recovery material');
    const credentials: StoredCredentials = { ...guest.credentials, encryption: { type: 'legacy', secret: guest.secret } };
    const installed = createCliActionExecutorFromCredentials({ credentials: fixture.ownerCredentials, serverId,
      serverApiUrl: home.baseUrl, serverIdentityId: home.serverId });
    let launched = 0;
    let rejectLaunch = first === 'ambiguous without a birth';
    const connect = () => createS0DeploymentDaemonIngress({
      home, readAgentIsolation: keepsNobodyApart, operationProtocolCapabilities: computerRuns,
      configureRpc: rpc => {
        registerSessionCreationTargetPreparationRpc({ rpcHandlerManager: rpc });
        return [RPC_METHODS.DAEMON_SESSION_CREATION_PREPARE, RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT];
      },
      createExternalActionExecutor: () => ({ ...installed, execute: async (actionId, input, context) => {
        if (actionId !== 'session.spawn_new') return installed.execute(actionId, input, context);
        if (rejectLaunch) return { ok: false, errorCode: 'action_outcome_unknown', error: 'action_outcome_unknown' };
        const authorization = context?.externalActionExecutionAuthorization;
        const authority = authorization && readRestrictedSessionHttpAuthority(authorization, home.daemonToken);
        if (!authorization || !authority) throw new Error('Home did not authorize the guest start');
        const birth = await commitRestrictedDaemonSessionBirth({ authorization, authority, token: home.daemonToken,
          metadata: createTestMetadata({ machineId: home.machineId, path: home.baseDir, homeDir: home.baseDir, permissionMode: 'default' }) });
        if (!birth) throw new Error('Home refused the guest birth');
        if (birth.created) launched++;
        return completeSpawnActionResult({ type: 'success', sessionId: birth.sessionId, disposition: birth.created ? 'created' : 'rejoined',
          executionTarget: { serverId: home.serverId, machineId: home.machineId }, organizationPlacement: birth.organizationPlacement,
          initialInput: { status: 'notRequested' } });
      } }),
    });
    let daemon = await connect();
    fixture.cleanups.push(() => daemon.close());
    const requestId = randomUUID();
    const target = { serverId: home.serverId, machineId: home.machineId };
    const spawn = SessionSpawnNewMachineActionInputV2Schema.parse({ creationKey: requestId, directory: { kind: 'path', path: home.baseDir },
      executionTarget: target, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      configuration: { mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1, selectionSource: 'inherited' },
        permissionIntent: { value: null, updatedAtMs: 1 }, options: {} } });
    const run = (resume = false) => runWithServerHttpBaseUrl(home.baseUrl, () => createCliActionExecutorFromCredentials({
      credentials, externalActionClient: true, serverId, serverApiUrl: home.baseUrl, serverIdentityId: home.serverId,
      readCredentials: async () => credentials, resolveServerFeaturesSnapshot: () => features,
    }).execute('session.spawn_new', spawn, { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' },
      actionRequestId: requestId, ...(resume ? { resumeActionRequest: true } : {}) }));
    const rows = () => db.session.findMany({ where: { accountId: guest.accountId }, select: { id: true } });

    transport.drop = first === 'never reached Home' ? 'before' : 'after';
    const uncertain = await run();
    expect(transport.drop, JSON.stringify(uncertain)).toBeNull();
    expect(uncertain).toMatchObject({ ok: false });
    const before = await rows();
    expect(before).toHaveLength(first === 'committed' ? 1 : 0);

    await daemon.close();
    await home.replaceListener();
    // A committed birth should be recoverable before the computer reconnects.
    if (first !== 'committed') daemon = await connect();
    rejectLaunch = false;
    const repeated = await run(true);
    expect(repeated, JSON.stringify(repeated)).toMatchObject({ ok: true, result: {
      type: 'success', disposition: before.length ? 'rejoined' : 'created',
      ...(before[0] ? { sessionId: before[0].id } : {}),
    } });
    expect(await rows()).toEqual([{ id: repeated.ok ? (repeated.result as { sessionId: string }).sessionId : '' }]);
    expect(launched).toBe(1);
  }, 180_000);
