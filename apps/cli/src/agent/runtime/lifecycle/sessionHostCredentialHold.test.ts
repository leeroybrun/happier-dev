import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const testHome = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/happier-host-credential-hold-${process.pid}-${Date.now()}`;
  process.env.HAPPIER_HOME_DIR = home;
  return home;
});

import { configuration } from '@/configuration';
import { readAccountE2eeCustody, readStoredCredentials, writeAccountE2eeCustodyForServerId, writeCredentialsLegacy } from '@/persistence';
import { createSessionHostCredentialHold, SessionHostLaunchAccountChangedError } from './sessionHostCredentialHold';

function token(accountId: string, tokenEpoch: number, exp?: number): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  // A terminal sign-in bearer as the Home mints it (the signature is never checked locally).
  return `${encode({ alg: 'none' })}.${encode({ sub: accountId, tokenEpoch, session: `terminal-${accountId}`, ...(exp === undefined ? {} : { exp }) })}.sig`;
}

async function signIn(accountId: string, tokenEpoch: number): Promise<void> {
  await mkdir(dirname(configuration.privateKeyFile), { recursive: true });
  await writeFile(configuration.privateKeyFile, JSON.stringify({ token: token(accountId, tokenEpoch) }), { mode: 0o600 });
}

const encryptedIdentity = {
  mode: 'e2ee', updatedAt: 1, signingKeyFingerprint: 'signer', contentKeyFingerprint: 'content',
} as const;

describe('session host credential hold', () => {
  afterAll(async () => { await rm(testHome, { recursive: true, force: true }); });

  it('reads the credential once per (Home, Account) and never starts a Session under the previous Account', async () => {
    let reads = 0;
    const hold = createSessionHostCredentialHold(() => encryptedIdentity, async () => { reads += 1; return await readStoredCredentials(); });
    const accountA = { accountId: 'account-a', credentialEpoch: 0, machineId: 'machine-1' };
    const accountB = { accountId: 'account-b', credentialEpoch: 3, machineId: 'machine-1' };

    await signIn('account-a', 0);
    for (let added = 0; added < 3; added += 1) {
      expect((await hold.resolve(accountA)).token).toBe(token('account-a', 0));
    }
    expect(reads).toBe(1);

    // Sign out A, sign in B: the daemon now admits B; the host's held A is never used for it.
    await rm(configuration.privateKeyFile);
    await signIn('account-b', 3);
    expect((await hold.resolve(accountB)).token).toBe(token('account-b', 3));
    expect(reads).toBe(2);

    // A launch admitted for A while only B is signed in on disk: typed refusal, never A's held bearer.
    const fresh = createSessionHostCredentialHold(() => encryptedIdentity, async () => { reads += 1; return await readStoredCredentials(); });
    await expect(fresh.resolve(accountA)).rejects.toBeInstanceOf(SessionHostLaunchAccountChangedError);

    // Same Account, retired epoch (sign out everywhere): the held bearer is dropped and re-read once.
    await signIn('account-b', 4);
    const reread = await hold.resolve({ ...accountB, credentialEpoch: 4 });
    expect(reread.token).toBe(token('account-b', 4));
    expect(reads).toBe(4);

    // Each Session gets its own object: custody bound onto one never reaches the next.
    const first = await hold.resolve({ ...accountB, credentialEpoch: 4 });
    const second = await hold.resolve({ ...accountB, credentialEpoch: 4 });
    expect(first).not.toBe(second);
    expect(reads).toBe(4);
  });

  it('reads saved custody again when the installed encryption identity changes or becomes unavailable', async () => {
    const account = { accountId: 'account-mode-switch', credentialEpoch: 0, machineId: 'machine-1' };
    const bearer = token(account.accountId, account.credentialEpoch);
    await writeCredentialsLegacy({ token: bearer, secret: new Uint8Array(32).fill(7) });
    const plainIdentity = { mode: 'plain', updatedAt: 2, signingKeyFingerprint: null, contentKeyFingerprint: null } as const;
    let identity: typeof encryptedIdentity | typeof plainIdentity | undefined = encryptedIdentity;
    let reads = 0;
    const hold = createSessionHostCredentialHold(() => identity, async () => { reads += 1; return await readStoredCredentials(); });
    const original = await hold.resolve(account);
    expect(readAccountE2eeCustody(original)).toBe('active');
    expect(reads).toBe(1);

    expect(await writeAccountE2eeCustodyForServerId(configuration.activeServerId, bearer, 'historical')).toBe(true);
    identity = plainIdentity;
    for (let added = 0; added < 2; added++) {
      const next = await hold.resolve(account);
      expect(next.token).toBe(bearer);
      expect(readAccountE2eeCustody(next)).toBe('historical');
    }
    expect(readAccountE2eeCustody(original)).toBe('active');
    expect(reads).toBe(2);

    expect(await writeAccountE2eeCustodyForServerId(configuration.activeServerId, bearer, 'active')).toBe(true);
    identity = undefined;
    expect(readAccountE2eeCustody(await hold.resolve(account))).toBe('active');
    expect(reads).toBe(3);
  });

  it('reads the stored sign-in again once the held token nears expiry', async () => {
    const now = Math.floor(Date.now() / 1000);
    let stored = token('account-c', 0, now + 60);
    const hold = createSessionHostCredentialHold(() => encryptedIdentity,
      async () => ({ token: stored, encryption: null, credentialProvenance: 'stored_session' }));
    const account = { accountId: 'account-c', credentialEpoch: 0, machineId: 'machine-1' };
    expect((await hold.resolve(account)).token).toBe(stored);
    stored = token('account-c', 0, now + 24 * 60 * 60);
    expect((await hold.resolve(account)).token).toBe(stored);
  });
});
