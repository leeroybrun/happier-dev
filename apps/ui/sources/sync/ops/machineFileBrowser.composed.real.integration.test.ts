import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import tweetnacl from 'tweetnacl';
import Fastify from 'fastify';
import { io } from 'socket.io-client';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { computeMachineOwnerEnvelopeFingerprintV1 } from '@happier-dev/protocol/machines/machineOwnerEnvelopeFingerprintV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { signAccountContentKeyBindingV1 } from '@happier-dev/protocol/crypto/accountContentKeyBindingV1';
import { signMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { installationRecipientAnswerFixture, installationXWingSeedFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { DaemonFilesystemListDirectoryResponseSchema } from '@happier-dev/protocol/machines/fileBrowser';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { callSocketRpc } from '@happier-dev/sync-client';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { FilesystemDownloadOutputSchema, FilesystemUploadOutputSchema } from '@happier-dev/protocol/actions/filesystemActionFamily';
import { PreparedTransferRpcResponseV1Schema, type PreparedTransferRpcRequestV1 } from '@happier-dev/protocol/machines/transfer/preparedTransferRpcV1';
import { createFiniteTransferRecipient, createFiniteUploadSender } from '@happier-dev/transfers/node';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { Fastify as AppFastify } from '../../../../server/sources/app/api/types';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';
import { setEligibleMachineAccessGrantInTx } from '../../../../server/sources/testkit/machineAccessGrant.testkit';
import { createSessionMachineAccessKeyInTx } from '../../../../server/sources/app/accessKeys/sessionMachineAccessKeyMutations';
import { inTx } from '../../../../server/sources/storage/inTx';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, MachineUpdateOperationProtocolCapabilitiesResponseV1Schema } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { enableSchemaValidation } from '../../../../server/sources/app/api/utils/enableSchemaValidation';
import { enableErrorHandlers } from '../../../../server/sources/app/api/utils/enableErrorHandlers';
import { enableAuthentication } from '../../../../server/sources/app/api/utils/enableAuthentication';
import { currentAccountStoredContentCompatibilitySocketAuth } from '../../../../server/sources/app/api/testkit/accountStoredContentCompatibility';
import { registerAccountProfileRoute } from '../../../../server/sources/app/api/routes/account/registerAccountProfileRoute';
import { registerAccountEncryptionRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { registerAccountSettingsRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountSettingsRoutes';
import { registerExternalActionRoutes } from '../../../../server/sources/app/api/routes/actions/registerExternalActionRoutes';
import { registerAuthPingRoute } from '../../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { registerSessionListingRoutes } from '../../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionReadBatchRoute } from '../../../../server/sources/app/api/routes/session/registerSessionReadBatchRoute';
import { machinesRoutes } from '../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { startSocket } from '../../../../server/sources/app/api/socket';
import { auth } from '../../../../server/sources/app/auth/auth';
import { db } from '../../../../server/sources/storage/db';
import { getOrCreateServerIdentityId } from '../../../../server/sources/app/serverIdentity/serverIdentity';
import { RpcHandlerManager } from '../../../../cli/src/api/rpc/RpcHandlerManager';
import { createSessionRpcAuthorization } from '../../../../cli/src/api/session/client/sessionRpcAuthorization';
import * as installationStore from '../../../../cli/src/daemon/identity/store';
import { registerSessionHandlers } from '../../../../cli/src/rpc/handlers/registerSessionHandlers';
import { createFilesystemEffectAdmission } from '../../../../cli/src/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { createHostActionOperationRuntime } from '../../../../cli/src/daemon/actionOperations/createHostActionOperationRuntime';
import { createDaemonTransferRuntimeState } from '../../../../cli/src/daemon/transferRuntimeState';
import { createDirectTransferServerLifecycle } from '../../../../cli/src/machines/transfer/directTransferServerLifecycle';
import { createPreparedFilesystemTransferActionExecutor, projectPreparedFilesystemActionResult } from '../../../../cli/src/machines/transfer/createPreparedFilesystemTransferActionExecutor';
import { registerMachinePreparedTransferRpcHandlers } from '../../../../cli/src/api/machine/rpcHandlers.preparedTransfers';
import { executeConfiguredFilesystemEffect } from '../../../../cli/src/rpc/handlers/fileSystem/filesystemEffectOperation';
import { registerMachineFileBrowserHandlers } from '../../../../cli/src/rpc/handlers/machineFileBrowser/registerMachineFileBrowserHandlers';
import { authorizeMachineRpcRequest, verifyMachineRpcAdmissionCurrent } from '../../../../cli/src/api/machine/machineRpcAuthorization';
import { encrypt } from '../../../../cli/src/api/encryption';
import { registerExternalActionRpcHandler } from '../../../../cli/src/rpc/handlers/externalAction';
import { createDaemonExternalActionTargetResolver } from '../../../../cli/src/daemon/externalActions/daemonExternalActionTargetResolver';
import { verifyExternalActionExecutionAuthorizationCurrent } from '../../../../cli/src/api/externalActionExecutionAuthorization';
import { prepareRequesterAccountActionContext } from '../../../../cli/src/daemon/sessionEncryption/requesterAccountActionProjection';
import { createCliActionDeps } from '../../../../cli/src/session/actions/createCliActionDeps';
import type { StoredCredentials } from '../../../../cli/src/persistence';
import { runWithServerHttpBaseUrl } from '../../../../cli/src/api/client/serverHttpBaseUrl';
import { observeServerFeaturesSnapshot } from '../../../../cli/src/features/serverFeaturesClient';
import { Encryption } from '@/sync/encryption/encryption';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { installLocalStorageMock, installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { adoptHomeProfile, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { machineFilesystemListDirectory } from './machineFileBrowser';
import { machineWorkspaceFileList } from './machineWorkspaceFileList';
import { workspaceGetDirectoryTree, workspaceListDirectory } from './workspaceFileSystem/directoryBrowsing';
import { workspaceReadFile, workspaceWriteFile } from './workspaceFileSystem/fileReadWrite';
import { storage } from '@/sync/domains/state/storage';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { serverScopedRpcSocketPool } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool';
import { resetServerReachabilitySupervisors } from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import integrationConfig from '../../../vitest.integration.config';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { Modal } from '@/modal';
import { captureLazyActionAccountContext } from './actions/actionAccountContext';
import { uploadDaemonWorkspaceFileFromReader, downloadDaemonWorkspaceFileToDestination } from '@/sync/domains/transfers/runtime/transferRuntime/families/workspaceFileTransfers';
import { callFilesystemTransferAction } from '@/sync/domains/transfers/runtime/transferRuntime/plumbing/filesystemTransferActionClient';
import { createSessionAttachmentTransferRouting, uploadDaemonSessionAttachmentFromReader } from '@/sync/domains/transfers/runtime/transferRuntime/families/sessionAttachmentTransfers';
import { sessionRpcWithServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';

vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

describe('recipient directory through real Home, socket and daemon filesystem owners', () => {
    let database: LightSqliteHarness;
    let browserStorage: ReturnType<typeof installLocalStorageMock>;
    let browserLocks: ReturnType<typeof installWebLockManagerMock>;
    beforeAll(async () => {
        browserStorage = installLocalStorageMock();
        browserLocks = installWebLockManagerMock();
        database = await createLightSqliteHarness({ tempDirPrefix: 'happier-recipient-directory-', initAuth: true,
            initEncrypt: true, env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '' } });
    }, 180_000);
    afterAll(async () => {
        browserLocks?.restore();
        browserStorage?.restore();
        await serverScopedRpcSocketPool.stopAll();
        await resetServerReachabilitySupervisors();
        if (database) await database.close();
    });

    it.each([
        ['full', 'e2ee', 'reads'],
        ['restricted', 'e2ee', 'reads'],
        ['full', 'e2ee', 'reads from an installation without a recipient'],
        ['full', 'e2ee', 'transfers'],
        ['restricted', 'e2ee', 'transfers'],
        ['full', 'plain', 'transfers'],
        ['restricted', 'plain', 'transfers'],
        ['full', 'e2ee', 'attachments'],
        ['restricted', 'e2ee', 'attachments'],
        ['full', 'plain', 'attachments'],
        ['restricted', 'plain', 'attachments'],
    ] as const)('uses the guest admission with %s access, %s storage, for %s', async (accessClass, mode, scenario) => {
        const ownerEncryption = mode === 'e2ee' ? await Encryption.create(new Uint8Array(randomBytes(32))) : null;
        const requesterSecret = mode === 'e2ee' ? new Uint8Array(randomBytes(32)) : null;
        const requesterEncryption = requesterSecret ? await Encryption.create(requesterSecret) : null;
        async function account(encryption: Encryption | null) {
            if (!encryption) return db.account.create({ data: { encryptionMode: 'plain' } });
            const signing = tweetnacl.sign.keyPair();
            return db.account.create({ data: { encryptionMode: 'e2ee', publicKey: Buffer.from(signing.publicKey).toString('hex'),
                contentPublicKey: new Uint8Array(encryption.contentDataKey), contentPublicKeySig: signAccountContentKeyBindingV1({
                    accountSigningSecretKey: signing.secretKey, contentPublicKey: encryption.contentDataKey,
                }) } });
        }
        const owner = await account(ownerEncryption);
        const requester = await account(requesterEncryption);
        const outsider = await db.account.create({ data: { encryptionMode: 'plain' } });
        const installed = await db.accountSignIn.create({ data: { accountId: owner.id, kind: 'terminal', method: 'approval' } });
        const ownerToken = await auth.createToken(owner.id, undefined, { kind: 'terminal', authority: 'account_automation', signIn: { existing: installed.id } });
        const requesterToken = await auth.createToken(requester.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const outsiderToken = await auth.createToken(outsider.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const installationKeys = tweetnacl.sign.keyPair();
        const installationId = crypto.randomUUID();
        const installationPrivateKey = encodeBase64(installationKeys.secretKey, 'base64url');
        const lacksRecipient = scenario === 'reads from an installation without a recipient';
        const installation = installationRecipientAnswerFixture(installationKeys, installationId);
        if (!installation.installationXWingKeySignature) throw new Error('Unsigned installation recipient fixture');
        const readInstallationSeed = vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(async identity => {
            expect(identity).toMatchObject({ installationId, publicKey: installation.installationPublicKey });
            return installationXWingSeedFixture(installationKeys.publicKey);
        });
        onTestFinished(() => { readInstallationSeed.mockRestore(); });
        const machineKey = new Uint8Array(randomBytes(32));
        const ownerEnvelope = ownerEncryption
            ? await ownerEncryption.encryptEncryptionKey(machineKey, { suite: 'legacy', purpose: 'machine' })
            : decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64');
        const requesterEnvelope = await requesterEncryption?.encryptEncryptionKey(machineKey, { suite: 'legacy', purpose: 'machine' });
        const root = join(database.baseDir, 'project', crypto.randomUUID());
        await mkdir(join(root, 'src'), { recursive: true });
        await writeFile(join(root, 'src', 'notes.md'), 'Read by a guest');
        const metadata = { host: 'recipient-directory', platform: 'linux', happyCliVersion: '0.3',
            homeDir: database.baseDir, happyHomeDir: database.baseDir };
        const capabilities = { externalActionExecutionAuthorization: { protocolVersions: [1] },
            ...(scenario === 'transfers' ? { finiteTransferRpc: { protocolVersions: [1] } } : {}),
            ...(scenario === 'attachments' ? { sessionInputAdmission: { protocolVersions: [1, 2] } } : {}) };
        const machine = await db.machine.create({ data: { id: crypto.randomUUID(), accountId: owner.id, signInId: installed.id, active: true,
            installationId, installationPublicKey: new Uint8Array(installationKeys.publicKey),
            ...(!lacksRecipient ? {
                installationXWingPublicKey: Uint8Array.from(decodeBase64(installation.installationXWingPublicKey, 'base64url')),
                installationXWingKeySignature: Uint8Array.from(decodeBase64(installation.installationXWingKeySignature, 'base64url')),
            } : {}),
            operationProtocolCapabilitiesRevision: 1,
            operationProtocolCapabilities: capabilities,
            dataEncryptionKey: new Uint8Array(ownerEnvelope), metadata: mode === 'e2ee'
                ? encodeBase64(encrypt(machineKey, 'dataKey', metadata)) : encodePlainMachineStoredContent(metadata) } });
        expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, {
            actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'account', accountId: requester.id }, level: 'view', accessClass,
        }))).toMatchObject({ kind: 'saved' });
        if (requesterEncryption && requesterEnvelope) await db.machineKeyEnvelope.create({ data: { machineId: machine.id, recipientAccountId: requester.id,
            encryptedDataKey: new Uint8Array(requesterEnvelope), machineOwnerEnvelopeFingerprint: computeMachineOwnerEnvelopeFingerprintV1(ownerEnvelope),
            recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(requesterEncryption.contentDataKey) } });
        const app = Fastify({ logger: false }) as unknown as AppFastify;
        enableSchemaValidation(app); enableErrorHandlers(app); enableAuthentication(app);
        registerAccountProfileRoute(app); registerAccountEncryptionRoutes(app); registerAuthPingRoute(app);
        registerAccountSettingsRoutes(app);
        machinesRoutes(app); featuresRoutes(app); startSocket(app);
        registerExternalActionRoutes(app);
        registerSessionListingRoutes(app);
        registerSessionReadBatchRoute(app);
        onTestFinished(async () => { await app.close(); });
        const endpoint = await app.listen({ host: '127.0.0.1', port: 0 });
        const snapshot = await observeServerFeaturesSnapshot({ serverUrl: endpoint });
        if (snapshot.status !== 'ready') throw new Error('Machine Home features did not settle');
        const serverIdentityId = await getOrCreateServerIdentityId();
        const daemonRefusals: Array<{ errorCode?: string; failureCause?: unknown }> = [];
        const manager = new RpcHandlerManager({ scopePrefix: machine.id, localMachineId: machine.id,
            ...(mode === 'e2ee' ? { encryptionKey: machineKey, encryptionVariant: 'dataKey' } as const : { encryptionMode: 'plain' } as const),
            authorizeRequest: async (request, source) => {
                const admission = await authorizeMachineRpcRequest(request, {
                    machineId: machine.id, resolveCustodianAccountId: async () => owner.id, resolveInstallationId: () => installationId,
                    resolveHomeServerIdentityId: async () => serverIdentityId,
                    readAgentIsolation: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }),
                    verifyMachineAdmission: input => verifyMachineRpcAdmissionCurrent({ ...input, serverHttpBaseUrl: endpoint,
                        daemonToken: ownerToken, privateKey: installationPrivateKey }),
                }, source);
                if (!admission.ok) daemonRefusals.push({ errorCode: admission.errorCode, failureCause: admission.failureCause });
                return admission;
            } });
        registerMachineFileBrowserHandlers({ rpcHandlerManager: manager, workingDirectory: root });
        const ownerCredentials: StoredCredentials = { token: ownerToken, encryption: ownerEncryption ? { type: 'dataKey',
            machineKey: ownerEncryption.getContentPrivateKey(), publicKey: ownerEncryption.contentDataKey } : null };
        const nativeTarget = { machineId: machine.id,
            invoke: (method: string, input: unknown, options: Parameters<RpcHandlerManager['invokeLocal']>[2]) =>
                manager.invokeLocal(method, input, options),
        };
        const actionParams = { token: ownerToken, credentials: ownerCredentials, sessionId: '',
            ...(mode === 'e2ee' ? { mode, ctx: { encryptionKey: machineKey, encryptionVariant: 'dataKey' as const } } : { mode, ctx: null }),
            serverId: serverIdentityId, serverIdentityId, serverHttpBaseUrl: endpoint,
            machineActionDirectTargetTransport: nativeTarget,
            externalActionMachineInstallationId: installationId,
            externalActionMachineRequestPrivateKey: installationPrivateKey,
        };
        // What the daemon does with a file Action: one admission, then the read on its own disk. Isolation is off here.
        const fileAdmission = createFilesystemEffectAdmission({ readAgentIsolation: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }),
            resolveHomeServerIdentityId: async () => serverIdentityId,
            resolveHostIdentity: async () => ({ custodianAccountId: owner.id, machineId: machine.id, installationId }) });
        const accessPolicy = { kind: 'restrictedRoots', roots: [root] } as const;
        const lifecycle = scenario === 'transfers' ? createDirectTransferServerLifecycle({
            bindPort: 0, listenerClasses: ['loopback_http'], accessPolicy,
        }) : null;
        const transfer = lifecycle ? createPreparedFilesystemTransferActionExecutor({ lifecycle, workingDirectory: root, accessPolicy }) : null;
        if (lifecycle) {
            onTestFinished(() => lifecycle.stop());
            registerMachinePreparedTransferRpcHandlers({ rpcHandlerManager: manager, request: lifecycle.requestPreparedTransfer,
                readHomeId: async () => serverIdentityId });
        }
        const operations = createHostActionOperationRuntime({ serverId: serverIdentityId, machineId: machine.id,
            custodyBinding: { serverId: serverIdentityId, installationId },
            resolveAccountId: async () => owner.id });
        const filesystemActionExecute: NonNullable<Parameters<typeof createActionExecutor>[0]['filesystemActionExecute']> = async ({ actionId, input, context }) => {
            const refusal = await fileAdmission.action(context);
            if (refusal) return { ok: false, ...refusal };
            if (transfer && (actionId === 'daemon.filesystem.upload' || actionId === 'daemon.filesystem.download' || actionId === 'daemon.filesystem.transfer.cancel')) {
                const result = await transfer({ actionId, input, context });
                return result.success ? result : projectPreparedFilesystemActionResult(result);
            }
            return executeConfiguredFilesystemEffect({ workingDirectory: root, accessPolicy }, { actionId, input }, context.signal);
        };
        const verifyRoot: Parameters<typeof registerExternalActionRpcHandler>[1]['verifyExecutionAuthorization'] = input =>
            verifyExternalActionExecutionAuthorizationCurrent({ ...input, privateKey: installationPrivateKey,
                installationId, serverHttpBaseUrl: endpoint });
        registerExternalActionRpcHandler(manager, { machineId: machine.id, currentServerId: serverIdentityId,
            currentServerHttpBaseUrl: endpoint, resolveAccountId: async () => owner.id,
            resolveInstallationId: () => installationId, externalActionMachineRequestPrivateKey: installationPrivateKey,
            verifyExecutionAuthorization: verifyRoot,
            resolveTarget: createDaemonExternalActionTargetResolver({ credentials: ownerCredentials, serverApiUrl: endpoint }),
            executor: createActionExecutor({ ...createCliActionDeps(actionParams), filesystemActionExecute, runActionOperation: operations.runActionOperation }),
            prepareRequesterAccountContext: request => prepareRequesterAccountActionContext({ ...request,
                purpose: request.purpose ?? { kind: 'external_action' }, machineId: machine.id, installationId,
                installationPrivateKey: installationKeys.secretKey, serverId: serverIdentityId, serverIdentityId,
                serverHttpBaseUrl: endpoint, ownCredentials: ownerCredentials,
                isCurrent: () => verifyRoot({ authorization: request.authorization,
                    effectActionId: request.authorization.binding.actionId,
                    target: request.authorization.binding.target, signal: request.signal }),
                createExecutor: context => createActionExecutor({ ...createCliActionDeps({ ...actionParams,
                    token: context.credentials.token, credentials: context.credentials,
                    savedSecretOperationContext: context.savedSecretOperationContext,
                    actionsSettingsProvider: { getActionsSettings: () => context.accountSettingsContext.settings.actionsSettingsV1,
                        getAccountSettings: () => context.accountSettingsContext.settings },
                }), filesystemActionExecute, runActionOperation: operations.runActionOperation }),
            }),
        });
        const daemonSocket = io(endpoint, { path: '/v1/updates', transports: ['websocket'], reconnection: false, autoConnect: false,
            auth: { ...currentAccountStoredContentCompatibilitySocketAuth, token: ownerToken, clientType: 'machine-scoped',
                machineId: machine.id, installationId, installationPublicKey: encodeBase64(installationKeys.publicKey, 'base64url'),
                installationProof: signMachineInstallationProof({ payload: { version: 1, installationId,
                    machineId: machine.id, accountId: owner.id }, privateKey: installationPrivateKey }) } });
        onTestFinished(() => { daemonSocket.disconnect(); });
        let daemonReceipts = 0;
        daemonSocket.on(SOCKET_RPC_EVENTS.REQUEST, (request: SocketRpcRequestPayload, acknowledge: (reply: unknown) => void) => {
            daemonReceipts += 1;
            void runWithServerHttpBaseUrl(endpoint, () => manager.handleRequest(request, undefined, 'authenticated_home_socket'))
                .then(acknowledge, error => acknowledge({ error: String(error) }));
        });
        daemonSocket.on('connect', () => manager.onSocketConnect(daemonSocket));
        daemonSocket.on('disconnect', () => manager.onSocketDisconnect());
        await new Promise<void>((resolve, reject) => { daemonSocket.once('connect', resolve); daemonSocket.once('connect_error', reject); daemonSocket.connect(); });
        expect(await manager.waitForRegisteredHandlers([RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY,
            EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1], { timeoutMs: integrationConfig.test!.testTimeout! })).toEqual({ status: 'ready' });
        // Connection claims withdraw connection-owned facts. Publish the installed
        // authorization boundary's support through the current socket after registration.
        expect(MachineUpdateOperationProtocolCapabilitiesResponseV1Schema.parse(await daemonSocket.emitWithAck(
            MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, { machineId: machine.id,
                capabilities: { ...capabilities,
                    requesterExecutionIsolation: snapshot.features.capabilities?.machines?.requesterExecutionIsolation } },
        ))).toMatchObject({ result: 'success' });
        const profile = await adoptHomeProfile({ descriptor: { serverUrl: endpoint, homeServerIdentityId: serverIdentityId,
            displayName: 'Recipient directory' }, source: 'manual' });
        const credentials = await TokenStorage.setCredentialsForServerUrl(endpoint, { serverId: profile.id }, {
            token: requesterToken, ...(requesterSecret ? { secret: encodeBase64(requesterSecret, 'base64url') } : {}),
        });
        if (!credentials) throw new Error('Requester credentials unavailable');
        onTestFinished(async () => { await TokenStorage.removeCredentialsForServerUrl(endpoint, { serverId: profile.id, deliberateSignOut: true }); });
        if (scenario === 'attachments') {
            // The composed daemon has no on-disk installation. Its registered identity is the host boundary for this test.
            const installedIdentity = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({
                version: 1, installationId, createdAt: Date.now(),
                publicKey: encodeBase64(installationKeys.publicKey, 'base64url'), privateKey: installationPrivateKey,
            });
            onTestFinished(() => { installedIdentity.mockRestore(); });
            const sessionKey = new Uint8Array(randomBytes(32));
            const sessionEnvelope = await requesterEncryption?.encryptEncryptionKey(sessionKey, { suite: 'legacy', purpose: 'session' });
            const sessionMetadata = { path: root, host: metadata.host, machineId: machine.id };
            const session = await db.session.create({ data: {
                accountId: requester.id, tag: crypto.randomUUID(), encryptionMode: mode, active: true,
                metadata: sessionEnvelope ? encodeBase64(encrypt(sessionKey, 'dataKey', sessionMetadata)) : JSON.stringify(sessionMetadata),
            } });
            if (sessionEnvelope) await db.sessionDataKeyEnvelope.create({ data: { sessionId: session.id,
                recipientAccountId: requester.id, encryptedDataKey: new Uint8Array(sessionEnvelope) } });
            expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, {
                accountId: requester.id, machineId: machine.id, sessionId: session.id, data: 'session-key-binding',
            }))).toMatchObject({ ok: true });
            const sessionManager = new RpcHandlerManager({ scopeKind: 'session', scopePrefix: session.id,
                localMachineId: machine.id, encryptionMode: mode, encryptionKey: sessionKey, encryptionVariant: 'dataKey',
                authorizeRequest: createSessionRpcAuthorization({ sessionId: session.id, localMachineId: machine.id,
                    serverUrl: endpoint, isClosed: () => false, readHomeServerIdentityId: () => serverIdentityId,
                    readSessionAttachmentRequester: (method, actor) => sessionHandlers.readSessionAttachmentRequester(method, actor),
                }),
            });
            const sessionHandlers = registerSessionHandlers(sessionManager, root, {
                sessionId: session.id,
                readSessionAttachmentNativeRuntime: () => ({ requester: {
                    sessionId: session.id, homeServerIdentityId: serverIdentityId,
                    identity: { kind: 'isolated', separationRequired: true, requester: {
                        serverId: profile.id, accountId: requester.id, machineId: machine.id, installationId,
                    } },
                } }),
            });
            onTestFinished(() => sessionHandlers.dispose());
            const sessionSocket = io(endpoint, { path: '/v1/updates', transports: ['websocket'], reconnection: false, autoConnect: false,
                auth: { ...currentAccountStoredContentCompatibilitySocketAuth, token: requesterToken, clientType: 'session-scoped',
                    sessionId: session.id, machineId: machine.id },
            });
            onTestFinished(() => { sessionSocket.disconnect(); });
            sessionSocket.on(SOCKET_RPC_EVENTS.REQUEST, (request: SocketRpcRequestPayload, acknowledge: (reply: unknown) => void) => {
                void runWithServerHttpBaseUrl(endpoint, () => sessionManager.handleRequest(request, undefined, 'authenticated_home_socket'))
                    .then(acknowledge, error => acknowledge({ error: String(error) }));
            });
            sessionSocket.on('connect', () => sessionManager.onSocketConnect(sessionSocket));
            sessionSocket.on('disconnect', () => sessionManager.onSocketDisconnect());
            await new Promise<void>((resolve, reject) => {
                sessionSocket.once('connect', resolve);
                sessionSocket.once('connect_error', reject);
                sessionSocket.connect();
            });
            expect(await sessionManager.waitForRegisteredHandlers([RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT,
                RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK, RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE],
            { timeoutMs: integrationConfig.test!.testTimeout! })).toEqual({ status: 'ready' });
            const bytes = Buffer.from('Attached from the guest App');
            const scope = { serverId: resolveServerProfileScopeIdForIdentifier(profile.id), accountId: requester.id };
            const result = await uploadDaemonSessionAttachmentFromReader({ sessionId: session.id,
                transferContext: { kind: 'sessionBound', sessionId: session.id,
                    call: <T,>(method: string, payload: unknown, signal?: AbortSignal | null) =>
                        sessionRpcWithServerAccountScope<T, unknown>({
                            sessionId: session.id, scope, method, payload,
                            signal: signal ?? undefined, transferRouting: createSessionAttachmentTransferRouting(session.id, method),
                        }),
                },
                fileReader: { sizeBytes: bytes.length, readBytes: async (offset, length) => bytes.subarray(offset, offset + length), close: async () => {} },
                request: { messageLocalId: crypto.randomUUID(), fileName: 'guest.txt', sizeBytes: bytes.length,
                    uploadLocation: 'workspace', workspaceRelativeDir: '.happier/attachments',
                    vcsIgnoreStrategy: 'none', vcsIgnoreWritesEnabled: false },
            });
            expect(result).toMatchObject({ success: true, attachmentHandle: { sessionId: session.id } });
            if (!result.success || !result.attachmentHandle) throw new Error('Session attachment handle missing');
            const attachment = sessionHandlers.resolveSessionAttachment(result.attachmentHandle);
            if (!attachment) throw new Error('Guest Session could not resolve its attachment');
            expect(await readFile(attachment.filePath)).toEqual(bytes);
            expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);
            return;
        }
        if (lifecycle) {
            const sync = await loadSyncSingletonForTests();
            const machinesBefore = storage.getState().machineListByServerId;
            onTestFinished(() => { storage.setState({ machineListByServerId: machinesBefore }); sync.dispose(); });
            storage.setState({ machineListByServerId: { [profile.id]: [createMachineFixture({ id: machine.id,
                operationProtocolCapabilities: capabilities, operationProtocolCapabilitiesRevision: 1,
                daemonState: { status: 'running', transfer: createDaemonTransferRuntimeState({
                    directPeer: { featureEnabled: false, serverEnabled: false },
                }) },
            })] } });
            const scope = await captureLazyActionAccountContext(profile.id);
            onTestFinished(() => scope.dispose());
            const chooseUpload = (choice: 'off' | 'ask' | 'allow') => scope.mutateRawSettings(raw => ({ ...raw,
                actionsSettingsV1: normalizeActionsSettingsV1({ v: 1,
                    actions: { 'daemon.filesystem.upload': choice === 'off' ? { disabledSurfaces: ['ui'] }
                        : choice === 'ask' ? { approvalRequiredSurfaces: ['ui'] } : {} },
                    approvalWaivedSurfaces: { 'daemon.filesystem.download': ['ui'], 'daemon.filesystem.transfer.cancel': ['ui'],
                        ...(choice === 'allow' ? { 'daemon.filesystem.upload': ['ui'] } : {}) },
                }),
            }));
            const folder = { machineId: machine.id, serverId: profile.id, rootPath: root };
            const bytes = Buffer.from('Uploaded by the guest');
            const other = mode === 'plain' && accessClass === 'restricted' ? io(endpoint, {
                path: '/v1/updates', transports: ['websocket'], reconnection: false, autoConnect: false,
                auth: { ...currentAccountStoredContentCompatibilitySocketAuth, token: outsiderToken, clientType: 'user-scoped' },
            }) : null;
            if (other) {
                expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, {
                    actorAccountId: owner.id, machineId: machine.id,
                    principal: { kind: 'account', accountId: outsider.id }, level: 'view', accessClass,
                }))).toMatchObject({ kind: 'saved' });
                onTestFinished(() => { other.disconnect(); });
                await new Promise<void>((resolve, reject) => {
                    other.once('connect', resolve); other.once('connect_error', reject); other.connect();
                });
            }
            const otherPhase = async (socket: NonNullable<typeof other>, method: string, params: PreparedTransferRpcRequestV1) =>
                PreparedTransferRpcResponseV1Schema.parse(await callSocketRpc({ socket,
                    target: { kind: 'machine', id: machine.id }, method, params, content: { mode: 'plain' }, timeoutMs: 10_000,
                }));
            const callAdmittedAction: typeof callFilesystemTransferAction = async request => {
                const result = await callFilesystemTransferAction(request);
                if (!other) return result;
                if (request.actionId === 'daemon.filesystem.upload') {
                    const receipt = FilesystemUploadOutputSchema.safeParse(result);
                    if (!receipt.success || !receipt.data.success || receipt.data.status !== 'accepted') return result;
                    const { prepared } = receipt.data;
                    const candidate = prepared.endpointCandidates[0];
                    if (!candidate) throw new Error('Prepared upload endpoint missing');
                    const sender = createFiniteUploadSender(prepared, {
                        homeId: serverIdentityId, accountId: requester.id, grantId: prepared.uploadId,
                    });
                    if (!sender) throw new Error('Prepared upload recipient missing');
                    const path = new URL(candidate.url).pathname;
                    const refusedChunk = await otherPhase(other, RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK, {
                        t: 'prepared_machine_transfer_v1', path: `${path}/chunks/0`, httpMethod: 'PUT',
                        body: await sender.prepareChunk(0, bytes),
                    });
                    expect(refusedChunk.status).toBe(400);
                    expect(JSON.parse(refusedChunk.body)).toMatchObject({ success: false });
                    expect((await otherPhase(other, RPC_METHODS.DAEMON_TRANSFER_UPLOAD_ABORT, {
                        t: 'prepared_machine_transfer_v1', path: `${path}/abort`, httpMethod: 'POST',
                    })).status).toBe(400);
                } else if (request.actionId === 'daemon.filesystem.download') {
                    const receipt = FilesystemDownloadOutputSchema.safeParse(result);
                    if (!receipt.success || !receipt.data.success || receipt.data.status !== 'accepted') return result;
                    const candidate = receipt.data.prepared.endpointCandidates[0];
                    if (!candidate?.authorizationToken) throw new Error('Prepared download endpoint missing');
                    const recipient = await createFiniteTransferRecipient();
                    const path = new URL(candidate.url).pathname;
                    expect((await otherPhase(other, RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT, {
                        t: 'prepared_machine_transfer_v1', path: `${path}/open`, httpMethod: 'POST',
                        authorizationToken: candidate.authorizationToken,
                        recipientPublicKeyBase64: recipient.recipientPublicKeyBase64,
                    })).status).toBe(401);
                    expect((await otherPhase(other, RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_ABORT, {
                        t: 'prepared_machine_transfer_v1', path: `${path}/complete`, httpMethod: 'POST',
                        authorizationToken: candidate.authorizationToken,
                        body: { destinationId: receipt.data.destinationId, success: false, error: 'Download cancelled' },
                    })).status).toBe(400);
                }
                return result;
            };
            const upload = () => uploadDaemonWorkspaceFileFromReader({ ...folder, callAdmittedAction,
                fileReader: { sizeBytes: bytes.length, readBytes: async (offset, length) => bytes.subarray(offset, offset + length), close: async () => {} },
                request: { path: 'src/transfer.txt', sizeBytes: bytes.length, overwrite: true },
            });
            if (accessClass === 'restricted' && mode === 'e2ee') {
                const prompt = vi.mocked(Modal.confirm);
                prompt.mockClear();
                const before = daemonReceipts;
                await chooseUpload('off');
                expect(await upload()).toMatchObject({ success: false, errorCode: 'action_disabled' });
                expect(daemonReceipts).toBe(before);
                expect(prompt).not.toHaveBeenCalled();
                await chooseUpload('ask');
                const confirmation = createDeferred<boolean>();
                prompt.mockReturnValueOnce(confirmation.promise);
                const uploading = upload();
                try {
                    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
                    expect(daemonReceipts).toBe(before);
                } finally {
                    confirmation.resolve(true);
                }
                expect(await uploading).toMatchObject({ success: true });
                expect(await readFile(join(root, 'src', 'transfer.txt'))).toEqual(bytes);
                prompt.mockClear();
            }
            await chooseUpload('allow');
            const uploaded = await upload();
            if (accessClass === 'restricted' && mode === 'e2ee') expect(Modal.confirm).not.toHaveBeenCalled();
            const downloadedBytes: Uint8Array[] = [];
            const downloaded = await downloadDaemonWorkspaceFileToDestination({ ...folder, callAdmittedAction,
                request: { path: 'src/notes.md', asZip: false },
                destination: { writeBytes: async part => { downloadedBytes.push(part); }, close: async () => {},
                    cleanup: async () => { downloadedBytes.length = 0; } },
            });
            const pending = FilesystemUploadOutputSchema.parse(await callFilesystemTransferAction({ ...folder,
                accountId: requester.id, actionId: 'daemon.filesystem.upload',
                input: { rootPath: root, path: 'src/canceled.txt', overwrite: false,
                    source: { sourceId: crypto.randomUUID(), sizeBytes: bytes.length } },
            }));
            if (!pending.success || pending.status !== 'accepted') throw new Error('Second workspace upload was not accepted');
            const canceled = await callFilesystemTransferAction({ ...folder, accountId: requester.id, actionId: 'daemon.filesystem.transfer.cancel',
                input: { rootPath: root, direction: 'upload', transferId: pending.prepared.uploadId } });
            expect({ uploaded, downloaded, canceled }, JSON.stringify({ uploaded, downloaded, canceled, daemonRefusals })).toMatchObject({
                uploaded: { success: true }, downloaded: { ok: true }, canceled: { success: true, aborted: true },
            });
            expect(await readFile(join(root, 'src', 'transfer.txt'))).toEqual(bytes);
            expect(Buffer.concat(downloadedBytes).toString()).toBe('Read by a guest');
            expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);
            return;
        }
        const result = await machineFilesystemListDirectory(machine.id, { path: root, includeFiles: false }, {
            serverId: profile.id, accountId: requester.id,
        });
        if (lacksRecipient) {
            expect(result).toMatchObject({ ok: false, errorCode: 'daemon_upgrade_required' });
            expect(daemonReceipts).toBe(0);
            return;
        }
        expect(result, JSON.stringify({ result, daemonReceipts })).toMatchObject({ ok: true, path: root,
            entries: [expect.objectContaining({ name: 'src', type: 'directory' })] });
        expect(DaemonFilesystemListDirectoryResponseSchema.parse(result)).toEqual(result);
        // Only this device is signed in: the look into a folder made no sign-in for the other person's computer.
        expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);
        expect(daemonReceipts).toBe(1);
        // The Files view, the "@" file search and an opened file: read from the computer's own disk, so no sign-in either.
        const folder = { machineId: machine.id, serverId: profile.id, rootPath: root };
        // Reading a file looks the computer up in the App's list first.
        const sync = await loadSyncSingletonForTests();
        const machinesBefore = storage.getState().machineListByServerId;
        onTestFinished(() => { storage.setState({ machineListByServerId: machinesBefore }); sync.dispose(); });
        storage.setState({ machineListByServerId: { [profile.id]: [createMachineFixture({ id: machine.id })] } });
        const prompt = vi.mocked(Modal.confirm);
        prompt.mockClear();
        const reads = {
            listed: await workspaceListDirectory(folder, 'src', { accountId: requester.id }),
            tree: await workspaceGetDirectoryTree(folder, 'src', 1, { accountId: requester.id }),
            found: await machineWorkspaceFileList(machine.id, { rootPath: root, query: 'notes' }, { serverId: profile.id, accountId: requester.id }),
            file: await workspaceReadFile(folder, 'src/notes.md'),
        };
        expect(reads, JSON.stringify(reads)).toMatchObject({
            listed: { success: true, entries: [expect.objectContaining({ name: 'notes.md', type: 'file' })] },
            tree: { success: true, tree: { children: [expect.objectContaining({ name: 'notes.md' })] } },
            found: { ok: true, paths: ['src/notes.md'] },
            file: { success: true, content: Buffer.from('Read by a guest').toString('base64') },
        });
        expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);
        expect(daemonReceipts).toBe(5);
        expect(prompt).not.toHaveBeenCalled();

        const actionId = 'daemon.filesystem.readFile';
        const scope = await captureLazyActionAccountContext(profile.id);
        onTestFinished(() => scope.dispose());
        const choose = (choice: 'off' | 'ask' | 'allow',
            policyActionId: typeof actionId | 'daemon.filesystem.writeFile' = actionId) => scope.mutateRawSettings(raw => ({
            ...raw,
            actionsSettingsV1: normalizeActionsSettingsV1({
                v: 1,
                actions: { [policyActionId]: choice === 'off' ? { disabledSurfaces: ['ui'] }
                    : choice === 'ask' ? { approvalRequiredSurfaces: ['ui'] } : {} },
                ...(choice === 'allow' ? { approvalWaivedSurfaces: { [policyActionId]: ['ui'] } } : {}),
            }),
        }));
        const read = () => workspaceReadFile(folder, 'src/notes.md');
        const file = { success: true, content: Buffer.from('Read by a guest').toString('base64') };
        await choose('off');
        expect(await read()).toMatchObject({ success: false, errorCode: 'action_disabled' });
        expect(daemonReceipts).toBe(5);
        expect(prompt).not.toHaveBeenCalled();

        await choose('ask');
        const confirmation = createDeferred<boolean>();
        prompt.mockReturnValueOnce(confirmation.promise);
        const reading = read();
        try {
            await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
            expect(daemonReceipts).toBe(5);
        } finally {
            confirmation.resolve(true);
        }
        expect(await reading).toEqual(file);
        expect(daemonReceipts).toBe(6);

        await choose('allow');
        expect(await read()).toEqual(file);
        expect(prompt).toHaveBeenCalledTimes(1);
        expect(daemonReceipts).toBe(7);
        expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);

        const outsiderSocket = io(endpoint, { path: '/v1/updates', transports: ['websocket'], reconnection: false, autoConnect: false,
            auth: { ...currentAccountStoredContentCompatibilitySocketAuth, token: outsiderToken, clientType: 'user-scoped' } });
        onTestFinished(() => { outsiderSocket.disconnect(); });
        await new Promise<void>((resolve, reject) => { outsiderSocket.once('connect', resolve); outsiderSocket.once('connect_error', reject); outsiderSocket.connect(); });
        await expect(callSocketRpc({ socket: outsiderSocket, target: { kind: 'machine', id: machine.id },
            method: RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY, params: { path: root }, content: { mode: 'plain' }, timeoutMs: 10_000,
        })).rejects.toMatchObject({ rpcErrorCode: 'RPC_FORBIDDEN' });
        expect(daemonReceipts).toBe(7);

        if (accessClass === 'restricted') {
            const writeActionId = 'daemon.filesystem.writeFile';
            const relativePath = 'src/guest.md';
            const absolutePath = join(root, relativePath);
            const write = (content: string, expectedHash: string | null) =>
                workspaceWriteFile(folder, relativePath, content, expectedHash, { accountId: requester.id });
            prompt.mockClear();

            await choose('off', writeActionId);
            expect(await write('Refused', null)).toMatchObject({ success: false, errorCode: 'action_disabled' });
            await expect(readFile(absolutePath)).rejects.toMatchObject({ code: 'ENOENT' });
            expect(daemonReceipts).toBe(7);
            expect(prompt).not.toHaveBeenCalled();

            await choose('ask', writeActionId);
            const writeConfirmation = createDeferred<boolean>();
            prompt.mockReturnValueOnce(writeConfirmation.promise);
            const writing = write('Approved by the guest', null);
            try {
                await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
                expect(daemonReceipts).toBe(7);
                await expect(readFile(absolutePath)).rejects.toMatchObject({ code: 'ENOENT' });
            } finally {
                writeConfirmation.resolve(true);
            }
            const written = await writing;
            expect(written, JSON.stringify(written)).toMatchObject({ success: true, hash: expect.any(String) });
            expect(await readFile(absolutePath, 'utf8')).toBe('Approved by the guest');
            expect(daemonReceipts).toBe(8);
            if (!written.success) throw new Error('The approved write failed');

            await choose('allow', writeActionId);
            const allowed = await write('Updated by the guest', written.hash);
            expect(allowed, JSON.stringify(allowed)).toMatchObject({ success: true });
            expect(await readFile(absolutePath, 'utf8')).toBe('Updated by the guest');
            expect(daemonReceipts).toBe(9);
            expect(prompt).toHaveBeenCalledTimes(1);
            expect(await db.accountSignIn.count({ where: { accountId: requester.id } })).toBe(1);
        }
    });
});
