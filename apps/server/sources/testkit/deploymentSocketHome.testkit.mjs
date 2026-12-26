import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import nacl from 'tweetnacl';
import * as privacyKit from 'privacy-kit';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol';
import { encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { createLightSqliteHarness } from './lightSqliteHarness.ts';
import { createDatabaseIntegrationHarness } from './databaseIntegrationHarness.ts';
import { createAuthenticatedTestApp } from '../app/api/testkit/sqliteFastify.ts';
import { registerDeploymentRoutes } from '../app/api/routes/deployments/deploymentRoutes.ts';
import { projectSourceRoutes } from '../app/api/routes/projects/projectSourceRoutes.ts';
import { artifactsRoutes } from '../app/api/routes/artifacts/artifactsRoutes.ts';
import { machinesRoutes } from '../app/api/routes/machines/machinesRoutes.ts';
import { authRoutes } from '../app/api/routes/auth/authRoutes.ts';
import { accountRoutes } from '../app/api/routes/account/accountRoutes.ts';
import { changesRoutes } from '../app/api/routes/changes/changesRoutes.ts';
import { featuresRoutes } from '../app/api/routes/features/featuresRoutes.ts';
import { registerExternalActionRoutes } from '../app/api/routes/actions/registerExternalActionRoutes.ts';
import { registerPluginAvailabilityRoutes } from '../app/plugins/availability/routes.ts';
import { createSignedAccountContentBinding } from './accountEncryption.ts';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { signMachineInstallationXWingKeyV1 } from '@happier-dev/protocol/machines/identity/installationXWingKeySignatureV1';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { AccountPqEnrollmentMutationResponseV1Schema, enrollAccountFromRecoverySecretV1 } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { startSocket } from '../app/api/socket.ts';
import { auth } from '../app/auth/auth.ts';
import { readCachedServerIdentityIdForHotPath } from '../app/serverIdentity/serverIdentity.ts';
import { createArtifact } from '../app/artifacts/artifactWriteService.ts';
import { db } from '../storage/db.ts';
import { PluginManifestV2Schema } from '@happier-dev/protocol/plugins/manifest';
import { createReleaseLessDeclarationV1 } from '../app/plugins/availability/currentDeclaration.ts';
import { createHomeConnectionDescriptorContinuityStoreForServer } from '../app/features/homeConnectionDescriptorContinuity.ts';
import { sealMachineInstallationKeySelfBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { readHomeConnectionDescriptor } from '../app/features/homeConnectionDescriptorPublication.ts';
import { createEphemeralTlsServerFixture } from '../../../../packages/tests/src/testkit/tls/ephemeralTlsServerFixture.mjs';

/** Real storage/auth/Socket boundary. No CLI source is imported into the server. */
export async function createDeploymentSocketHome({ encryptionMode = 'plain', credentialVariant = 'dataKey', dbProvider = 'sqlite', requireE2ee = false, enrollPqAccount = false, prepareMachineContent, configureApp, socketOrigin,
    serverId = readCachedServerIdentityIdForHotPath() ?? `srv_${randomUUID().replaceAll('-', '')}` } = {}) {
    if (dbProvider === 'postgres' && (process.env.HAPPIER_DB_PROVIDER !== 'postgres' || !process.env.HAPPIER_DB_CONTRACT_CONTAINER_ID)) {
        throw new Error('The PostgreSQL deployment journey requires the disposable DB-contract runner');
    }
    const harness = await (dbProvider === 'postgres' ? createDatabaseIntegrationHarness : createLightSqliteHarness)({
        tempDirPrefix: 'happier-deployment-socket-home-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_SERVER_IDENTITY_ID: serverId, AUTH_REQUIRED_LOGIN_PROVIDERS: '',
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: requireE2ee ? 'required_e2ee' : 'optional', HAPPIER_FEATURE_ENCRYPTION__PLAIN_ACCOUNT_CREDENTIALS_AT_REST: 'none' },
    });
    let home;
    let closeSocket;
    let tls;
    const pqRecoverySecret = encryptionMode === 'e2ee' && enrollPqAccount ? nacl.randomBytes(32) : undefined;
    const previousCaCertificates = getCACertificates('default');
    const closeListener = async () => {
        if (!home) return;
        const listener = home;
        home = undefined;
        listener.server.closeAllConnections();
        try { await closeSocket?.(); }
        finally { await listener.close(); }
    };
    const close = async () => {
        try { await closeListener(); }
        finally {
            try { await harness.close(); }
            finally {
                setDefaultCACertificates(previousCaCertificates);
                await tls?.cleanup();
            }
        }
    };
    try {
        // Qualification happens before guest effects. Give the source guest a
        // real remote-capable HTTPS route instead of exempting this fixture's
        // controller-only loopback address from the production guard.
        const host = socketOrigin?.listenHost ?? Object.values(networkInterfaces()).flat()
            .find(address => address?.family === 'IPv4' && !address.internal)?.address;
        if (!host) throw new Error('The deployment journey requires a non-loopback IPv4 interface');
        tls = await createEphemeralTlsServerFixture({ additionalIpAddresses: [host],
            ...(socketOrigin ? { additionalDnsNames: [socketOrigin.hostname] } : {}) });
        const [cert, key, ca] = await Promise.all([
            readFile(tls.leafCertificatePath), readFile(tls.privateKeyPath), readFile(tls.caCertificatePath, 'utf8'),
        ]);
        setDefaultCACertificates([...previousCaCertificates, ca]);
        // Node reads this at process startup, including the fresh source guest.
        // The harness restores the original environment when it closes.
        process.env.NODE_EXTRA_CA_CERTS = tls.caCertificatePath;
        const legacySecret = encryptionMode === 'e2ee' && credentialVariant === 'legacy'
            ? pqRecoverySecret?.slice() ?? nacl.randomBytes(32) : null;
        const recoverySecret = pqRecoverySecret ?? legacySecret;
        const contentKeys = encryptionMode === 'e2ee' ? recoverySecret
            ? nacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(recoverySecret))
            : nacl.box.keyPair() : null;
        const signing = pqRecoverySecret ? nacl.sign.keyPair.fromSeed(pqRecoverySecret) : undefined;
        const accountBinding = contentKeys ? createSignedAccountContentBinding(contentKeys.publicKey, signing) : {};
        signing?.secretKey.fill(0);
        const account = await db.account.create({ data: { encryptionMode, ...accountBinding } });
        const token = await auth.createToken(account.id, undefined, {
            signIn: pqRecoverySecret ? 'new' : { none: 'readiness' }, kind: 'account', authority: 'present_user',
            authenticationEvidence: [{ kind: 'home_method', methodId: 'key_challenge' }] });
        const daemonToken = await auth.createToken(account.id, undefined, { signIn: 'new', kind: 'terminal', authority: 'account_automation' });
        const signInId = (await auth.verifyToken(daemonToken))?.signIn?.id;
        if (!signInId) throw new Error('The deployment fixture requires a terminal sign-in for its controller Machine');
        const keys = nacl.sign.keyPair();
        // As `installationXWingSeedFixture` makes it for every other test installation.
        const xWingSeed = new Uint8Array(createHash('sha256').update(keys.publicKey).digest());
        const xWingRecipient = await createXWingDraft11Recipient(xWingSeed);
        xWingRecipient.secretKey.fill(0);
        const installationId = randomUUID();
        const machineEncryptionKey = contentKeys ? nacl.randomBytes(32) : null;
        // This fixture creates only the already paired acquisition controller.
        // The journey obtains its deployment target through public enrollment.
        const metadata = {
            host: 'S0 acquisition controller', platform: 'linux', happyCliVersion: 'test',
            homeDir: harness.baseDir, happyHomeDir: harness.baseDir,
            installationPublicKey: Buffer.from(keys.publicKey).toString('base64url'),
        };
        let controllerProvisionerManifest;
        if (machineEncryptionKey && !prepareMachineContent) throw new Error('E2EE fixture requires the owning client Machine codec');
        const machineId = randomUUID();
        // An own computer receives the person's sign-in only when their Account key confirmed its installation key.
        const contentRoot = recoverySecret ? deriveAccountContentRootV2(recoverySecret) : contentKeys ? nacl.randomBytes(32) : null;
        const machine = await db.machine.create({ data: {
            id: machineId, accountId: account.id, signInId, active: true, installationId,
            installationPublicKey: new Uint8Array(keys.publicKey),
            installationXWingPublicKey: new Uint8Array(xWingRecipient.publicKey),
            installationXWingKeySignature: Uint8Array.from(Buffer.from(signMachineInstallationXWingKeyV1({ installationId,
                installationXWingPublicKey: Buffer.from(xWingRecipient.publicKey).toString('base64url') }, keys.secretKey), 'base64url')),
            ...(contentRoot ? { installationKeySelfBindingV1: Uint8Array.from(Buffer.from(sealMachineInstallationKeySelfBindingV1({ contentRoot, randomBytes: nacl.randomBytes,
                target: { homeId: serverId, accountId: account.id, machineId, installationId,
                    installationPublicKey: new Uint8Array(keys.publicKey), installationXWingPublicKey: new Uint8Array(xWingRecipient.publicKey) } }), 'base64')) } : {}),
            metadata: machineEncryptionKey ? await prepareMachineContent(machineEncryptionKey, metadata) : encodePlainMachineStoredContent(metadata),
            dataEncryptionKey: contentKeys && machineEncryptionKey ? sealEncryptedDataKeyEnvelopeV1({
                purpose: 'machine',
                suite: 'legacy',
                dataKey: machineEncryptionKey, recipientPublicKey: contentKeys.publicKey, randomBytes: nacl.randomBytes,
            }) : privacyKit.decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER),
        } });
        const homeConnectionDescriptorContinuityStore = createHomeConnectionDescriptorContinuityStoreForServer(process.env);
        if (!homeConnectionDescriptorContinuityStore) throw new Error('Home descriptor continuity unavailable');
        const listen = async port => {
            home = createAuthenticatedTestApp({ authentication: 'real', https: { cert, key } });
            // Routes capture the presence port during registration, as in startApi.
            closeSocket = startSocket(home);
            registerDeploymentRoutes(home);
            projectSourceRoutes(home);
            artifactsRoutes(home);
            machinesRoutes(home);
            authRoutes(home);
            accountRoutes(home);
            changesRoutes(home);
            featuresRoutes(home, { homeConnectionDescriptorContinuityStore });
            registerExternalActionRoutes(home);
            registerPluginAvailabilityRoutes(home);
            await configureApp?.(home);
            await home.listen({ host, port });
            const address = home.server.address();
            if (!address || typeof address === 'string') throw new Error('Home listener unavailable');
            return address;
        };
        const address = await listen(socketOrigin?.port ?? 0);
        const baseUrl = `https://${socketOrigin?.hostname ?? host}:${address.port}`;
        process.env.HAPPIER_CANONICAL_SERVER_URL = baseUrl;
        process.env.HAPPIER_PUBLIC_SERVER_URL = baseUrl;
        // The real server startup publishes this durable fact before accepting
        // first-contact enrollment; public discovery itself cannot create it.
        const descriptor = await readHomeConnectionDescriptor({ continuityStore: homeConnectionDescriptorContinuityStore,
            visibility: 'authenticated' });
        if (!descriptor) throw new Error('Home descriptor publication unavailable');
        if (pqRecoverySecret) {
            await enrollAccountFromRecoverySecretV1({
                homeId: serverId, accountId: account.id, recoverySecret: pqRecoverySecret, randomBytes: nacl.randomBytes,
                credentialIsCurrent: async () => true,
                mutate: async payload => {
                    const response = await home.inject({ method: 'PATCH', url: '/v1/account/encryption',
                        headers: { authorization: `Bearer ${token}` }, payload });
                    if (response.statusCode !== 200) throw new Error(`Fixture Account PQ enrollment refused (HTTP ${response.statusCode})`);
                    return AccountPqEnrollmentMutationResponseV1Schema.parse(response.json());
                },
            });
        }
        return {
            baseDir: harness.baseDir, baseUrl,
            accountId: account.id, serverId, machineId: machine.id, token, daemonToken, keys, installationId, encryptionMode,
            machineEncryptionKey, encryption: contentKeys ? legacySecret
                ? { type: 'legacy', secret: legacySecret, publicKey: new Uint8Array(contentKeys.publicKey) }
                : { type: 'dataKey', machineKey: new Uint8Array(contentKeys.secretKey),
                    publicKey: new Uint8Array(contentKeys.publicKey),
                    contentRoot } : null,
            async prepareControllerProvisioner(rawManifest) {
                // The already installed controller is the fixture precondition;
                // managed admission, allocation and guest registration remain live.
                const manifest = PluginManifestV2Schema.parse(rawManifest);
                controllerProvisionerManifest = manifest;
                const declaration = createReleaseLessDeclarationV1(manifest);
                await db.accountPluginIntent.create({ data: { accountId: account.id, pluginId: manifest.id, enabled: true,
                    writableCollections: [], releaseLessDeclaration: declaration } });
                await db.pluginMachineMaterialization.create({ data: { accountId: account.id, serverIdentityId: serverId,
                    machineId: machine.id, materializationId: installationId, pluginId: manifest.id, version: manifest.version,
                    sourceClass: 'bundledFirstParty', portableRelease: false, archiveDigestSha256: declaration.manifestDigestSha256,
                    uiArtifacts: [], enabled: true, trustState: 'trusted', observedAt: new Date() } });
                await db.machine.update({ where: { id: machine.id }, data: { pluginMaterializationRevision: BigInt(1) } });
            },
            async setControllerProvisionerFiniteOnly(finiteOnly) {
                if (!controllerProvisionerManifest) throw new Error('The controller provisioner must be installed first');
                // The installed declaration is the real provider-support boundary;
                // capability admission, Action execution and storage stay live.
                const manifest = PluginManifestV2Schema.parse({ ...controllerProvisionerManifest,
                    contributes: { ...controllerProvisionerManifest.contributes,
                        machineProvisioners: controllerProvisionerManifest.contributes.machineProvisioners.map(provisioner => ({
                            ...provisioner, retention: { ...provisioner.retention, finiteOnly },
                        })),
                    },
                });
                const declaration = createReleaseLessDeclarationV1(manifest);
                await db.$transaction([
                    db.accountPluginIntent.updateMany({ where: { accountId: account.id, pluginId: manifest.id },
                        data: { releaseLessDeclaration: declaration } }),
                    db.pluginMachineMaterialization.updateMany({ where: { accountId: account.id, serverIdentityId: serverId,
                        machineId: machine.id, materializationId: installationId, pluginId: manifest.id },
                        data: { archiveDigestSha256: declaration.manifestDigestSha256 } }),
                    db.machine.update({ where: { id: machine.id }, data: { pluginMaterializationRevision: { increment: BigInt(1) } } }),
                ]);
                controllerProvisionerManifest = manifest;
            },
            async readManagedEnrollment(machineId) {
                const row = await db.managedMachine.findFirst({ where: { enrolledMachineId: machineId, custodianAccountId: account.id } });
                return row ? { managedId: row.id, enrolledMachineId: row.enrolledMachineId,
                    controllerMachineId: row.controllerMachineId, allocation: row.allocation } : null;
            },
            async createContentArtifact(content, kind) {
                if (encryptionMode !== 'plain') throw new Error('E2EE Artifacts must be prepared by the owning client codec');
                const result = await createArtifact({ actorUserId: account.id, artifactId: randomUUID(),
                    header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ kind, title: 'Deployment content' })),
                    body: privacyKit.decodeBase64(encodePlainArtifactStoredContent(content)),
                    dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) });
                if (!result.ok) throw new Error(`Deployment Artifact preparation failed: ${result.error}`);
                return { contentArtifactId: result.artifact.id, contentHeaderVersion: result.artifact.headerVersion, contentBodyVersion: result.artifact.bodyVersion };
            },
            async replaceListener() {
                await closeListener();
                await listen(address.port);
            },
            close,
        };
    } catch (error) { await close(); throw error; }
    finally { pqRecoverySecret?.fill(0); }
}
