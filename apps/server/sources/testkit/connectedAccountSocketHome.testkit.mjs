import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import nacl from 'tweetnacl';
import { MACHINE_PLAIN_DATA_KEY_MARKER, decodeBase64 } from '@happier-dev/protocol';

import { createAccountTokenForTests, createLightSqliteHarness } from './lightSqliteHarness.ts';
import { createAuthenticatedTestApp } from '../app/api/testkit/sqliteFastify.ts';
import { registerQualifiedConnectedAccountCredentialRoutesV4 } from '../app/api/routes/connect/qualifiedConnectedAccounts/registerQualifiedConnectedAccountCredentialRoutesV4.ts';
import { registerConnectedAccountAttemptTransactionRoutes } from '../app/api/routes/connect/connectedAccountAttemptTransactions/registerConnectedAccountAttemptTransactionRoutes.ts';
import { machinesRoutes } from '../app/api/routes/machines/machinesRoutes.ts';
import { sessionRoutes } from '../app/api/routes/session/sessionRoutes.ts';
import { registerPluginAvailabilityRoutes } from '../app/plugins/availability/routes.ts';
import { featuresRoutes } from '../app/api/routes/features/featuresRoutes.ts';
import { accountRoutes } from '../app/api/routes/account/accountRoutes.ts';
import { startSocket } from '../app/api/socket.ts';
import { db } from '../storage/db.ts';
import { initiateShutdown } from '../utils/process/shutdown.ts';
import { createMachineTerminalTokenForTests } from './machineTerminal.testkit.ts';
import { changesRoutes } from '../app/api/routes/changes/changesRoutes.ts';
import { createEnrolledE2eeFixtureAccount } from './accountEncryption.ts';
import { createMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { readOrCreateInstallationIdentity } from '../../../cli/src/daemon/identity/store.ts';
import { createMachineContentCodec } from '../../../cli/src/api/machine/machineStoredContent.ts';

// The executable fixture stays with the server so its @ alias resolves to
// server source. Its declaration lets composed CLI tests retain strict types
// without treating both apps as one TypeScript alias namespace.
export async function createConnectedAccountSocketHome({ encryptionMode = 'plain' } = {}) {
    const harness = await createLightSqliteHarness({
        tempDirPrefix: 'happier-connected-account-socket-home-', initAuth: true, initEncrypt: true,
        env: {
            HAPPIER_SERVER_IDENTITY_ID: `srv_${randomUUID().replaceAll('-', '')}`,
            AUTH_REQUIRED_LOGIN_PROVIDERS: '',
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_FEATURE_ENCRYPTION__PLAIN_ACCOUNT_CREDENTIALS_AT_REST: 'none',
        },
    });
    const home = createAuthenticatedTestApp({ authentication: 'real' });
    const close = async () => {
        try {
            // startSocket registers its Socket.IO/tunnel teardown with the
            // real server shutdown owner, not Fastify onClose. This harness
            // owns the server process in its isolated Vitest worker.
            home.server.closeAllConnections();
            try { await initiateShutdown('connected-account-socket-fixture'); }
            finally { await home.close(); }
        } finally { await harness.close(); }
    };
    try {
        const encrypted = encryptionMode === 'e2ee' ? await createEnrolledE2eeFixtureAccount() : null;
        const account = encrypted ?? await db.account.create({ data: { encryptionMode } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const installationIdentityFile = join(harness.baseDir, 'installation-identity.json');
        const installation = await readOrCreateInstallationIdentity(installationIdentityFile);
        const keys = { publicKey: decodeBase64(installation.publicKey, 'base64url'), secretKey: decodeBase64(installation.privateKey, 'base64url') };
        const { installationId } = installation;
        const machineKey = encrypted ? createMachineDataEncryptionKeyV1({ contentRoot: encrypted.cliEncryption.contentRoot,
            randomBytes: nacl.randomBytes }) : null;
        const machineCodec = createMachineContentCodec(machineKey ? { encryptionMode: 'e2ee', ...machineKey } : { encryptionMode: 'plain' });
        const machine = await db.machine.create({ data: {
            id: randomUUID(), accountId: account.id, active: true,
            installationId, installationPublicKey: new Uint8Array(keys.publicKey),
            metadata: machineCodec.encodeStored({ host: 'OAuth fixture', platform: 'linux', happyCliVersion: 'test',
                homeDir: harness.baseDir, happyHomeDir: harness.baseDir }),
            dataEncryptionKey: new Uint8Array(machineKey?.dataEncryptionKey ?? decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')),
        } });
        const terminalToken = await createMachineTerminalTokenForTests({ accountId: account.id, machineId: machine.id });
        registerQualifiedConnectedAccountCredentialRoutesV4(home);
        registerConnectedAccountAttemptTransactionRoutes(home);
        const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}' } });
        machinesRoutes(home);
        sessionRoutes(home);
        registerPluginAvailabilityRoutes(home);
        accountRoutes(home);
        changesRoutes(home);
        featuresRoutes(home);
        startSocket(home);
        await home.listen({ host: '127.0.0.1', port: 0 });
        const address = home.server.address();
        if (!address || typeof address === 'string') throw new Error('Home listener unavailable');
        return {
            baseDir: harness.baseDir,
            baseUrl: `http://127.0.0.1:${address.port}`,
            accountId: account.id,
            machineId: machine.id,
            token, terminalToken, keys, installationId, installationIdentityFile, encryptionMode, sessionId: session.id,
            machineEncryptionKey: machineKey?.encryptionKey ?? null,
            encryption: encrypted?.cliEncryption ?? null,
            close,
        };
    } catch (error) {
        await close();
        throw error;
    }
}
