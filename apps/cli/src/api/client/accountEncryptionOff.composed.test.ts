import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import tweetnacl from 'tweetnacl';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { sealAccountEncryptionOffStatementV1 } from '@happier-dev/protocol/account/encryptionOffStatementV1';
import { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { createRequesterAccountKeyProofV1 } from '@happier-dev/protocol/crypto/accountKeyProofV1';
import { deriveEd25519KeyPair } from '@happier-dev/protocol/crypto/ed25519';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { withTempDir } from '@/testkit/fs/tempDir';
import { createEphemeralTlsServerFixture } from '../../../../../packages/tests/src/testkit/tls/ephemeralTlsServerFixture.mjs';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';
import { createSignedAccountContentBinding } from '../../../../server/sources/testkit/accountEncryption';
import { createAuthenticatedTestApp } from '../../../../server/sources/app/api/testkit/sqliteFastify';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { registerAccountEncryptionRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { registerAccountEncryptionMigrateRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionMigrateRoutes';
import { registerProjectAccountRowRoutes } from '../../../../server/sources/app/api/routes/projects/registerProjectAccountRowRoutes';
import { applyAccountEncryptionTransitionInTx, deriveAccountEncryptionMigrationKeyFingerprints } from '../../../../server/sources/app/encryption/accountEncryptionTransition';
import { auth } from '../../../../server/sources/app/auth/auth';
import { getOrCreateServerIdentityId } from '../../../../server/sources/app/serverIdentity/serverIdentity';
import { db } from '../../../../server/sources/storage/db';
import { inTx } from '../../../../server/sources/storage/inTx';

// The Home is real: HTTP, sign-in, conversion and SQLite. The computer's stored sign-in and its readers are real too.
// Only the App's request is written here, with the statement function the App itself uses.
const env = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_SERVER_URL', 'HAPPIER_API_TOKEN', 'HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE', 'NO_PROXY']);
const REFUSED = { code: 'account_mode_downgrade_unverified', canTryAgain: false };
const empty = { action: 'assert_empty' as const };

describe('turning encryption off reaches the person\'s own computers', () => {
  let database: LightSqliteHarness;
  let app: ReturnType<typeof createAuthenticatedTestApp>;
  let serverUrl: string;
  let homeId: string;
  beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'encryption-off-', initAuth: true, initEncrypt: true,
      env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT: '1' } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    featuresRoutes(app);
    registerAccountEncryptionRoutes(app);
    registerAccountEncryptionMigrateRoutes(app);
    registerProjectAccountRowRoutes(app);
    await app.listen({ host: '127.0.0.1', port: 0 });
    serverUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    homeId = await getOrCreateServerIdentityId();
  }, 120_000);
  afterAll(async () => { await app?.close(); await database?.close(); });
  afterEach(() => { env.restore(); vi.resetModules(); });

  /** `paired02`: 0.2 connected this computer, so it holds the content key and never the Account secret. */
  async function withComputer(run: (computer: Awaited<ReturnType<typeof open>>) => Promise<void>, paired02 = false): Promise<void> {
    await withTempDir('encryption-off-', async home => {
      env.patch({ HAPPIER_HOME_DIR: home, HAPPIER_SERVER_URL: serverUrl, HAPPIER_API_TOKEN: undefined, HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE: undefined });
      vi.resetModules();
      await run(await open(paired02));
    });
  }

  async function open(paired02: boolean) {
    const secret = new Uint8Array(randomBytes(32));
    const content = tweetnacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(secret));
    const signing = deriveEd25519KeyPair(secret);
    const account = await db.account.create({ data: { ...createSignedAccountContentBinding(content.publicKey, signing), encryptionMode: 'e2ee' } });
    const extras = { session: `computer-${account.id}` };
    const token = await auth.createToken(account.id, extras, { signIn: 'new', kind: 'terminal', authority: 'account_automation' });
    const appToken = await auth.createToken(account.id, undefined, { signIn: 'new', kind: 'account', authority: 'present_user' });
    const persistence = await import('@/persistence');
    const { configuration } = await import('@/configuration');
    const { fetchAccountEncryptionCurrentnessFromServer } = await import('./accountEncryptionCurrentness');
    const { readAccountEncryptionModeOnce } = await import('./accountEncryptionMode');
    const { readOwnSignInForEncryptedRequest } = await import('./accountModeAdmission');
    const { attachOwnMachineAccountKeys } = await import('@/daemon/sessionEncryption/ownMachineAccountKeys');
    const { resolveAccountProofKeys } = await import('@/auth/accountProofKeys');
    const serverId = configuration.activeServerId;
    await (paired02 ? persistence.writeCredentialsDataKey({ token, publicKey: content.publicKey, machineKey: content.secretKey })
      : persistence.writeCredentialsLegacy({ token, secret }));
    await persistence.saveHttpHomeIdentityId({ serverId, serverUrl, homeServerIdentityId: homeId });
    const pairedAtMs = Date.now();
    // What a running daemon holds: the sign-in it started with.
    let started = (await persistence.readStoredCredentialsForServerId(serverId))!;
    const restart = async () => { started = (await persistence.readStoredCredentialsForServerId(serverId))!; };
    const custody = async () => persistence.readAccountE2eeCustody((await persistence.readStoredCredentialCustodyForServerId(serverId))!);
    const readHome = async () => (await fetchAccountEncryptionCurrentnessFromServer({ token, credentials: started, serverBaseUrl: serverUrl })).mode;
    /** The person's App turned encryption off so many milliseconds after this computer was paired. */
    const statement = (afterPairingMs: number, changed: Partial<{ accountId: string; homeId: string; secret: Uint8Array }> = {}) =>
      sealAccountEncryptionOffStatementV1({
        accountId: changed.accountId ?? account.id, homeId: changed.homeId ?? homeId, offAtMs: pairedAtMs + afterPairingMs,
        material: { type: 'legacy', secret: changed.secret ?? secret }, randomBytes: length => new Uint8Array(randomBytes(length)),
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
      });
    return {
      /** A second saved entry whose Home names itself the same. */
      saveSecondEntry: async () => {
        const { setServerProfileEndpointsById } = await import('@/server/serverProfiles');
        const other = 'https://second-entry.example.test';
        await setServerProfileEndpointsById({ id: serverId, serverUrl, webappUrl: serverUrl, use: true });
        await setServerProfileEndpointsById({ id: 'second-entry', serverUrl: other, webappUrl: other });
        await persistence.saveHttpHomeIdentityId({ serverId, serverUrl, homeServerIdentityId: homeId });
        await persistence.saveHttpHomeIdentityId({ serverId: 'second-entry', serverUrl: other, homeServerIdentityId: homeId });
      },
      accountId: account.id, custody, readHome, restart, statement,
      bootForNewSession: async () => {
        const { prepareDaemonBootstrapContext } = await import('@/daemon/startup/prepareDaemonBootstrapContext');
        const { createSessionBirthProjectLookup } = await import('@/workspaces/resolveSessionProjectKey');
        const lock = await persistence.acquireDaemonLock();
        if (!lock) throw new Error('The previous daemon still has the lock');
        try {
          const home = configuration.happyHomeDir;
          const bootstrap = await prepareDaemonBootstrapContext({
            daemonLockHandle: lock,
            initialMachineMetadata: { host: 'fixture', platform: 'linux', happyCliVersion: '0.0.0',
              homeDir: home, happyHomeDir: home, happyLibDir: home },
          });
          await bootstrap.approvalRecovery;
          const initialCustody = persistence.readAccountE2eeCustody(bootstrap.credentials);
          const birth = createSessionBirthProjectLookup({ credentials: bootstrap.credentials, machineId: bootstrap.machineId });
          return { initialCustody, association: await birth.readAssociation(home) };
        } finally {
          await persistence.releaseDaemonLock(lock);
        }
      },
      confirmByHand: async () => persistence.writeAccountE2eeCustodyForServerId(serverId, token, 'historical'),
      saved: async () => (await persistence.readStoredCredentialCustodyForServerId(serverId))!.encryption,
      /** The person's App asks this computer for something, as a message to an open Session does. */
      answerOwnRequest: async () => {
        const request = { requestId: 'message', input: { text: 'next' } };
        const proof = createRequesterAccountKeyProofV1(request, resolveAccountProofKeys({ token: appToken, encryption: { type: 'legacy', secret } }));
        const installed = await readOwnSignInForEncryptedRequest(started, serverUrl);
        return (await attachOwnMachineAccountKeys({ requester: { token: appToken, encryption: null }, requesterAccountId: account.id,
          installed, evidence: { kind: 'request', proven: { request, proof } } })).encryption;
      },
      /** The other reader of the mode: its route carries no statement. */
      readMode: async () => await readAccountEncryptionModeOnce({
        credentials: started, scope: { token, serverBaseUrl: serverUrl },
        request: async () => {
          const response = await fetch(`${serverUrl}/v1/account/encryption`, { headers: { Authorization: `Bearer ${token}` } });
          return { status: response.status, data: await response.json() };
        },
      }),
      turnOff: async (encryptionOffStatement?: string) => {
        const source = await db.account.findUniqueOrThrow({ where: { id: account.id } });
        const keys = deriveAccountEncryptionMigrationKeyFingerprints(source);
        const response = await fetch(`${serverUrl}/v1/account/encryption/migrate`, {
          method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${appToken}` },
          body: JSON.stringify({
            toMode: 'plain', expectedAccountVersion: source.seq, expectedSigningKeyFingerprint: keys.signingKeyFingerprint,
            expectedContentKeyFingerprint: keys.contentKeyFingerprint, expectedSettingsVersion: source.settingsVersion,
            settingsContent: source.settings === null ? null : { t: 'plain', v: {} },
            connectedServices: empty, automations: empty, machines: empty, todos: empty, artifacts: empty, sessions: empty,
            reviewComments: empty, sessionOrganization: empty, pets: empty,
            ...(encryptionOffStatement === undefined ? {} : { encryptionOffStatement }),
          }),
        });
        expect(response.status, await response.text()).toBe(200);
      },
      turnOn: async () => {
        const { seq } = await db.account.findUniqueOrThrow({ where: { id: account.id }, select: { seq: true } });
        await inTx(tx => applyAccountEncryptionTransitionInTx(tx, { accountId: account.id, expectedVersion: seq, toMode: 'e2ee', contentKey: { kind: 'preserve' } }));
      },
      /** A dishonest Home: it says Plain by itself and shows whatever statement it still has. */
      claimPlain: async (encryptionOffStatement: string | null) => {
        await db.account.update({ where: { id: account.id }, data: { encryptionMode: 'plain', seq: { increment: 1 }, encryptionOffStatement } });
      },
    };
  }

  it('boots after the App turned encryption off and on while the computer was stopped', async () => {
    await withComputer(async computer => {
      await computer.turnOff(computer.statement(1_000));
      expect(await computer.custody()).toBe('active');
      expect(await computer.bootForNewSession()).toEqual({ initialCustody: 'historical', association: { kind: 'none' } });
      await computer.turnOn();
      expect(await computer.custody()).toBe('historical');
      expect(await computer.bootForNewSession()).toEqual({ initialCustody: 'active', association: { kind: 'none' } });
    });
  });

  it('goes on by itself after the App turned encryption off, also with the sign-in a running daemon started with', async () => {
    await withComputer(async computer => {
      expect(await computer.readHome()).toBe('e2ee');
      await computer.turnOff(computer.statement(1_000));
      // The mode route alone is enough to notice it.
      await expect(computer.readMode()).resolves.toEqual({ kind: 'resolved', mode: 'plain' });
      expect(await computer.custody()).toBe('historical');
      // Every later read shows the same statement to the same running process.
      await expect(computer.readHome()).resolves.toBe('plain');
      await expect(computer.readHome()).resolves.toBe('plain');
    });
  });

  /** The same Home behind a certificate, as at an https address. */
  async function atHttps(run: () => Promise<void>): Promise<void> {
    const plainUrl = serverUrl;
    const certificate = await createEphemeralTlsServerFixture();
    const trusted = getCACertificates('default');
    const home = createServer({ key: await readFile(certificate.privateKeyPath), cert: await readFile(certificate.leafCertificatePath) },
      (request, response) => { app.server.emit('request', request, response); });
    try {
      await new Promise<void>(resolve => { home.listen(0, '127.0.0.1', resolve); });
      setDefaultCACertificates([...trusted, await readFile(certificate.caCertificatePath, 'utf8')]);
      env.patch({ NO_PROXY: '127.0.0.1' });
      serverUrl = `https://127.0.0.1:${(home.address() as AddressInfo).port}`;
      await run();
    } finally {
      serverUrl = plainUrl;
      setDefaultCACertificates(trusted);
      home.closeAllConnections();
      await new Promise<void>(resolve => { home.close(() => resolve()); });
      await certificate.cleanup();
    }
  }

  it.each(['http', 'https'] as const)('follows the statement at an %s Home that publishes no connection record, also beside a second entry for it', async scheme => {
    const follow = async () => {
      for (const second of [false, true]) await withComputer(async computer => {
        if (second) await computer.saveSecondEntry();
        await computer.claimPlain(computer.statement(1_000, { homeId: 'another-home' }));
        await expect(computer.readHome()).rejects.toMatchObject(REFUSED);
        await computer.claimPlain(computer.statement(1_000));
        await expect(computer.readHome(), second ? 'two entries' : 'one entry').resolves.toBe('plain');
        expect(await computer.custody()).toBe('historical');
      });
    };
    await (scheme === 'https' ? atHttps(follow) : follow());
  });

  it('goes on by itself on a computer 0.2 connected, when a newer App turned encryption off', async () => {
    await withComputer(async computer => {
      const keys = await computer.saved();
      expect(keys).toMatchObject({ type: 'dataKey' });
      await computer.turnOff(computer.statement(1_000));
      await expect(computer.readHome()).resolves.toBe('plain');
      expect(await computer.custody()).toBe('historical');
      expect(await computer.saved(), 'its key stays for older history').toEqual(keys);
    }, true);
  });

  it('shows the statement to a signed-in device only, never to an API token', async () => {
    await withComputer(async computer => {
      const sealed = computer.statement(1_000);
      await computer.turnOff(sealed);
      const byHeader = createAuthenticatedTestApp();
      registerAccountEncryptionRoutes(byHeader);
      await byHeader.ready();
      try {
        const read = async (kind: string, path = '/v1/account/encryption/currentness') => (await byHeader.inject({ method: 'GET', url: path,
          headers: { 'x-test-user-id': computer.accountId, 'x-test-auth-token-kind': kind } })).json();
        expect(await read('terminal')).toMatchObject({ mode: 'plain', encryptionOffStatement: sealed });
        const token = await read('api_token');
        expect(token).toMatchObject({ mode: 'plain' });
        expect(token).not.toHaveProperty('encryptionOffStatement');
        expect(await read('terminal', '/v1/account/encryption')).not.toHaveProperty('encryptionOffStatement');
      } finally { await byHeader.close(); }
    });
  });

  it('still refuses a Plain report without the person\'s statement', async () => {
    await withComputer(async computer => {
      await computer.turnOff();
      await expect(computer.readHome()).rejects.toMatchObject(REFUSED);
      await expect(computer.readMode()).rejects.toMatchObject(REFUSED);
      expect(await computer.custody()).toBe('active');
    });
  });

  it('refuses a statement of another Account, another Home or other keys', async () => {
    await withComputer(async computer => {
      for (const foreign of [{ accountId: 'another-account' }, { homeId: 'another-home' }, { secret: new Uint8Array(32).fill(9) }]) {
        await computer.claimPlain(computer.statement(1_000, foreign));
        await expect(computer.readHome(), Object.keys(foreign)[0]).rejects.toMatchObject(REFUSED);
        expect(await computer.custody()).toBe('active');
      }
      await computer.claimPlain(computer.statement(1_000));
      await expect(computer.readHome()).resolves.toBe('plain');
    });
  });

  it('protects again after encryption is turned on, and refuses the statement it already used', async () => {
    await withComputer(async computer => {
      const first = computer.statement(1_000);
      await computer.turnOff(first);
      await expect(computer.readHome()).resolves.toBe('plain');
      await computer.restart();
      await computer.turnOn();
      expect((await db.account.findUniqueOrThrow({ where: { id: computer.accountId } })).encryptionOffStatement).toBeNull();
      await expect(computer.readHome()).resolves.toBe('e2ee');
      expect(await computer.custody(), 'its keys count again').toBe('active');
      for (const used of [first, computer.statement(999)]) {
        // Also the process that still holds the sign-in from before is held to the saved one.
        await computer.claimPlain(used);
        await expect(computer.readHome()).rejects.toMatchObject(REFUSED);
        expect(await computer.custody()).toBe('active');
      }
      await computer.restart();
      await computer.turnOn();
      await computer.turnOff(computer.statement(2_000));
      await expect(computer.readHome()).resolves.toBe('plain');
    });
  });

  it('refuses a statement from before this computer was paired', async () => {
    await withComputer(async computer => {
      await computer.claimPlain(computer.statement(-60_000));
      await expect(computer.readHome()).rejects.toMatchObject(REFUSED);
      expect(await computer.custody()).toBe('active');
    });
  });

  it('refuses the statement after encryption came on again, also when the person had confirmed by hand first', async () => {
    await withComputer(async computer => {
      const replayed = computer.statement(1_000);
      await computer.turnOff(replayed);
      expect(await computer.confirmByHand()).toBe(true);
      await computer.restart();
      await expect(computer.readHome()).resolves.toBe('plain');
      await computer.turnOn();
      await expect(computer.readHome()).resolves.toBe('e2ee');
      expect(await computer.custody()).toBe('active');
      await computer.claimPlain(replayed);
      await expect(computer.readHome()).rejects.toMatchObject(REFUSED);
    });
  });

  it('answers the person\'s next request with the keys it kept, before a fresh daemon took over', async () => {
    await withComputer(async computer => {
      await computer.turnOff(computer.statement(1_000));
      await expect(computer.readHome()).resolves.toBe('plain');
      await computer.restart();
      await computer.turnOn();
      // No push has arrived yet, and the running process still holds its keys as history.
      expect(await computer.answerOwnRequest()).toMatchObject({ type: 'dataKey' });
      expect(await computer.custody()).toBe('active');
    });
  });

  it('keeps its older keys in history when the Account came back with other keys', async () => {
    await withComputer(async computer => {
      await computer.turnOff(computer.statement(1_000));
      await expect(computer.readHome()).resolves.toBe('plain');
      await computer.restart();
      await db.account.update({ where: { id: computer.accountId }, data: createSignedAccountContentBinding() });
      await computer.turnOn();
      // The person is asked to pair this computer again, by name and not as an unknown failure.
      await expect(computer.answerOwnRequest()).rejects.toMatchObject({ code: 're_link_required', effectAttempted: false,
        failureCause: { phase: 'requester.own_machine_keys', errorCode: 're_link_required' } });
      expect(await computer.custody()).toBe('historical');
    });
  });
});
